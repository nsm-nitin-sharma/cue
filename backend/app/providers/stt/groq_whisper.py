import re
import httpx

from app.core.config import get_settings
from app.core.exceptions import AudioValidationError
from app.core.i18n_replies import romanize_devanagari_to_hinglish
from app.providers.stt.base import STTProvider, STTResult

_PROMPTS_BY_LANG: dict[str, str] = {
    "en": (
        "Indian retail and kirana store conversation in English only. "
        "Products: Pepsi, Coca-Cola, Coke, Maggie Masala 70g, Maggie Masala 250g, Maggie Masala 500g, Chini, Tata Salt, Fortune Oil, Amul Milk, Nescafe Gold, Surf Excel. "
        "Terms: pieces, packets, kg, 70 gram, 250 gram, 500 gram, 750ml, litre, box, cash, online, GPay, Google Pay, PhonePe, Paytm, credit, 5000 each, 10000, sold, received, damaged, expired, returned."
    ),
    "hi": (
        "भारतीय किराना दुकान की बातचीत शुद्ध हिंदी (देवनागरी) में। "
        "प्रोडक्ट्स: पेप्सी, कोका-कोला, मैगी मसाला 70 ग्राम, ढाई सौ ग्राम (250g), पांच सौ ग्राम (500g), चीनी, टाटा नमक, अमूल दूध, नेस्कैफे गोल्ड, सर्फ एक्सेल। "
        "शब्द: दो पैकेट, एक पीस, किलो, सत्तर ग्राम, ढाई सौ ग्राम, पांच सौ ग्राम, पांच हजार, पांच-पांच हजार, दस हजार, लीटर, पेटी, कैश, ऑनलाइन, उधार, बिका, आया, खराब, एक्सपायर, वापस कर गया, 1 किलो के रुपये दिए और 1 किलो उधार।"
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


class GroqWhisperProvider(STTProvider):
    """Zero-PC-load free cloud STT powered by Groq Whisper Large v3."""

    async def transcribe(
        self,
        audio_bytes: bytes,
        filename: str = "audio.webm",
        content_type: str = "audio/webm",
        language_hint: str = "hinglish",
    ) -> STTResult:
        settings = get_settings()
        if not settings.GROQ_API_KEY:
            raise AudioValidationError("GROQ_API_KEY is not configured on the server.")

        headers = {
            "Authorization": f"Bearer {settings.GROQ_API_KEY}",
            "User-Agent": "Cue-Backend/1.0",
        }
        files = {
            "file": (filename or "recording.webm", audio_bytes, content_type or "audio/webm"),
        }
        lang_mode = language_hint if language_hint in {"en", "hi", "hinglish"} else "hinglish"
        data = {
            "model": settings.GROQ_WHISPER_MODEL,
            "response_format": "verbose_json",
            "prompt": _PROMPTS_BY_LANG[lang_mode],
            "temperature": "0",
        }
        if lang_mode == "hi":
            data["language"] = "hi"
        elif lang_mode == "en":
            data["language"] = "en"

        async with httpx.AsyncClient(timeout=25.0) as client:
            resp = await client.post(
                "https://api.groq.com/openai/v1/audio/transcriptions",
                headers=headers,
                files=files,
                data=data,
            )

        if resp.status_code != 200:
            raise AudioValidationError("Speech transcription service temporarily unavailable. Please retry.")

        payload = resp.json()
        text = (payload.get("text") or "").strip()

        # Whisper shares acoustic space between Hindi and Urdu; when auto-detect picks Urdu/Arabic script
        # in Hinglish mode, re-run with language='hi' so romanize_devanagari_to_hinglish outputs clean Hinglish.
        if lang_mode == "hinglish" and text and re.search(r"[\u0600-\u06FF]", text):
            hi_data = {
                "model": settings.GROQ_WHISPER_MODEL,
                "response_format": "verbose_json",
                "prompt": _PROMPTS_BY_LANG["hi"],
                "temperature": "0",
                "language": "hi",
            }
            hi_files = {
                "file": (filename or "recording.webm", audio_bytes, content_type or "audio/webm"),
            }
            async with httpx.AsyncClient(timeout=25.0) as client:
                hi_resp = await client.post(
                    "https://api.groq.com/openai/v1/audio/transcriptions",
                    headers=headers,
                    files=hi_files,
                    data=hi_data,
                )
            if hi_resp.status_code == 200:
                hi_payload = hi_resp.json()
                hi_text = (hi_payload.get("text") or "").strip()
                if hi_text:
                    payload = hi_payload
                    text = hi_text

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
