import httpx

from app.core.config import get_settings
from app.core.exceptions import AudioValidationError
from app.core.i18n_replies import romanize_devanagari_to_hinglish
from app.core.logging import get_logger
from app.providers.stt.base import STTProvider, STTResult
from app.providers.stt.gemini_audio import GeminiAudioSTTProvider

logger = get_logger("cue.stt.groq")

_PROMPTS_BY_LANG: dict[str, str] = {
    "en": (
        "Indian retail and kirana store conversation in English only. "
        "Products: Pepsi, Coca-Cola, Coke, Maggie Masala 70g, Maggie Masala 250g, Maggie Masala 500g, Chini, Tata Salt, Fortune Oil, Amul Milk, Nescafe Gold, Surf Excel. "
        "Terms: pieces, packets, kg, 70 gram, 250 gram, 500 gram, 750ml, litre, box, cash, online, GPay, Google Pay, PhonePe, Paytm, credit, 5000 each, 10000, sold, received, damaged, expired, returned."
    ),
    "hi": (
        "किराना और दुकान का रोज़ का हिसाब, खर्चा, बिजली का बिल, किराया, नया प्रोडक्ट, सेल और उधार खाता। "
        "किस-किस का उधार पेंडिंग है? आज कितनी सेल हुई? परसों कितनी सेल हुई थी? "
        "एक पैकेट मैगी मसाला बिक गई, दो पीस कोक कैश में बेची, 1 किलो चीनी उधार, 10 रुपये वाली मैगी, "
        "कस्टमर वापस कर गया, दोनों का उधार वापस कर दिया, ऑनलाइन यूपीआई, जीपे, खर्चा, डैमेज, एक्सपायर।"
    ),
    "hinglish": (
        "Maggie Masala 70 gram, 250 gram, 500 gram packet, Coca-Cola 750ml, Pepsi, Chini kg, "
        "Surf Excel, Tata Salt, Fortune Oil, Amul Milk, Nescafe Gold. "
        "Ek packet Maggie Masala bik gayi, 2 piece Coke cash mein bechi, 1 kg chini udhaar. "
        "Customer wapas kar gaya, wapas de gaya, refund diya. "
        "Supplier Sharma ji se 10000 ka maal udhaar aaya, Supplier Rahul aur Gita dono ka udhaar waapas kar diya, chuka diya. "
        "Nitin ke khata mein 500 rupaye udhaar, 200 cash aur 300 udhaar split payment. "
        "Online UPI, GPay, PhonePe, Paytm, cash, khata, baki hai, inventory stock."
    ),
}


def build_whisper_prompt(prompt_key: str, vocab_hints: list[str] | None = None) -> str:
    """
    Balances general business/expense/query phrases with concise store names (capped at ~120 chars)
    so Whisper recognizes catalog items & customers without tunnel-visioning on unrelated speech.
    """
    base = _PROMPTS_BY_LANG.get(prompt_key, _PROMPTS_BY_LANG["hi"])
    if not vocab_hints:
        return base
    seen: set[str] = set()
    compact: list[str] = []
    total_len = 0
    for raw in vocab_hints:
        item = " ".join(str(raw or "").split()).strip()
        if not item:
            continue
        key = item.lower()
        if key in seen:
            continue
        seen.add(key)
        if total_len + len(item) + 2 > 120:
            break
        compact.append(item)
        total_len += len(item) + 2
    if not compact:
        return base
    return f"{base} Store names: {', '.join(compact)}."


class GroqWhisperProvider(STTProvider):
    """Zero-PC-load free cloud STT powered by Groq Whisper Large v3."""

    async def transcribe(
        self,
        audio_bytes: bytes,
        filename: str = "audio.webm",
        content_type: str = "audio/webm",
        language_hint: str = "hinglish",
        vocab_hints: list[str] | None = None,
    ) -> STTResult:
        settings = get_settings()
        clean_ct = (content_type or "audio/webm").split(";")[0].strip() or "audio/webm"
        lang_mode = language_hint if language_hint in {"en", "hi", "hinglish"} else "hinglish"
        # Explicitly pin Whisper's language parameter so it never auto-detects Urdu/Arabic or
        # forces Hindi speech into English phonetic spellings. Hinglish uses Hindi acoustics + romanization.
        whisper_lang = "en" if lang_mode == "en" else "hi"
        prompt_key = "en" if lang_mode == "en" else "hi"

        if settings.groq_configured:
            headers = {
                "Authorization": f"Bearer {settings.GROQ_API_KEY}",
                "User-Agent": "Cue-Backend/1.0",
            }
            files = {
                "file": (filename or "recording.webm", audio_bytes, clean_ct),
            }
            data = {
                "model": settings.GROQ_WHISPER_MODEL,
                "response_format": "verbose_json",
                "prompt": build_whisper_prompt(prompt_key, vocab_hints),
                "temperature": "0",
                "language": whisper_lang,
            }
            try:
                async with httpx.AsyncClient(timeout=25.0) as client:
                    resp = await client.post(
                        "https://api.groq.com/openai/v1/audio/transcriptions",
                        headers=headers,
                        files=files,
                        data=data,
                    )
                if resp.status_code == 200:
                    payload = resp.json()
                    text = (payload.get("text") or "").strip()

                    if lang_mode == "hinglish" and text:
                        text = romanize_devanagari_to_hinglish(text)
                    segments = payload.get("segments") or []

                    # Guard against pure background noise / silence hallucinations
                    avg_no_speech = 0.0
                    if segments:
                        avg_no_speech = sum(float(s.get("no_speech_prob", 0.0)) for s in segments) / len(segments)

                    if not text or len(text) < 2 or avg_no_speech > 0.78:
                        return STTResult(
                            text="",
                            detected_language=lang_mode,
                            confidence=0.1,
                            provider="groq_whisper",
                            is_unclear=True,
                        )

                    confidence = max(0.05, min(0.99, 1.0 - avg_no_speech))
                    return STTResult(
                        text=text,
                        detected_language=lang_mode,
                        confidence=round(confidence, 3),
                        provider="groq_whisper",
                        is_unclear=False,
                    )
                logger.warning("Groq STT failed (HTTP %s): %s", resp.status_code, resp.text[:300])
            except Exception as exc:
                logger.warning("Groq STT request error: %s", exc)

        if settings.gemini_configured:
            try:
                gem_res = await GeminiAudioSTTProvider().transcribe(
                    audio_bytes,
                    filename=filename,
                    content_type=clean_ct,
                    language_hint=lang_mode,
                    vocab_hints=vocab_hints,
                )
                if lang_mode == "hinglish" and gem_res.text:
                    gem_res = STTResult(
                        text=romanize_devanagari_to_hinglish(gem_res.text),
                        detected_language=gem_res.detected_language,
                        confidence=gem_res.confidence,
                        provider=gem_res.provider,
                        is_unclear=gem_res.is_unclear,
                    )
                return gem_res
            except Exception as exc:
                logger.warning("Gemini Audio STT fallback failed: %s", exc)

        if not settings.groq_configured:
            raise AudioValidationError("GROQ_API_KEY is not configured on the server.")
        raise AudioValidationError("Speech transcription service temporarily unavailable. Please retry.")
