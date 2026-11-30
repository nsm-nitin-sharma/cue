import json
import re
from typing import Any

import edge_tts
from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.core.exceptions import PolicyBlockedError
from app.core.i18n_replies import localize_reply_async
from app.core.policy import SecurityPolicyEngine
from app.core.security import rate_limiter, validate_audio_upload
from app.domain.schemas.intents import TtsRequest
from app.providers.llm.factory import get_llm_provider
from app.providers.stt.factory import get_stt_provider

router = APIRouter(prefix="/evaluator", tags=["evaluator"])


class EvaluatorParseRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=1000)
    language: str = Field(default="hinglish")
    context_summary: dict[str, Any] = Field(default_factory=dict)
    catalog_hints: list[dict[str, Any]] = Field(default_factory=list)
    customer_hints: list[dict[str, Any]] = Field(default_factory=list)


def _check_eval_rate_limit(request: Request) -> None:
    client_ip = request.client.host if request.client else "unknown"
    if not rate_limiter.check(f"eval:{client_ip}"):
        raise HTTPException(status_code=429, detail="Rate limit exceeded. Please wait a moment.")


@router.post("/transcribe")
async def evaluator_transcribe_audio(
    request: Request,
    audio: UploadFile = File(...),
    language: str = Form("hinglish"),
    vocab_hints: str = Form("[]"),
) -> dict[str, Any]:
    """Stateless evaluator STT endpoint powered by the configured STT provider (Groq Whisper)."""
    _check_eval_rate_limit(request)
    audio_bytes = await audio.read()
    validate_audio_upload(audio_bytes, audio.content_type)
    selected_lang = language if language in {"hinglish", "hi", "en"} else "hinglish"

    parsed_hints: list[str] = []
    try:
        raw_list = json.loads(vocab_hints)
        if isinstance(raw_list, list):
            parsed_hints = [str(item) for item in raw_list[:20] if str(item).strip()]
    except Exception:
        parsed_hints = []

    stt = get_stt_provider()
    stt_res = await stt.transcribe(
        audio_bytes,
        filename=audio.filename or "recording.webm",
        content_type=audio.content_type or "audio/webm",
        language_hint=selected_lang,
        vocab_hints=parsed_hints or None,
    )
    return {
        "text": stt_res.text,
        "detected_language": stt_res.detected_language,
        "confidence": stt_res.confidence,
        "provider": stt_res.provider,
        "is_unclear": stt_res.is_unclear,
    }


@router.post("/parse")
async def evaluator_parse_command(
    request: Request,
    req: EvaluatorParseRequest,
) -> dict[str, Any]:
    """Stateless evaluator NLU endpoint powered by SecurityPolicyEngine + Gemini LLM."""
    _check_eval_rate_limit(request)
    selected_lang = req.language if req.language in {"hinglish", "hi", "en"} else "hinglish"
    try:
        SecurityPolicyEngine.assert_safe_utterance(req.text)
    except PolicyBlockedError as exc:
        blocked_msg = await localize_reply_async(exc.message or "Command blocked by security policy.", selected_lang)
        return {
            "blocked": True,
            "reason": blocked_msg,
            "proposal": None,
            "llm_provider": get_settings().LLM_PROVIDER,
            "llm_configured": get_settings().gemini_configured,
        }

    llm = get_llm_provider()
    proposal = await llm.parse_utterance(
        utterance=req.text.strip(),
        language_hint=selected_lang,
        context_summary=req.context_summary,
        catalog_hints=req.catalog_hints[:25],
        customer_hints=req.customer_hints[:15],
    )
    settings = get_settings()
    return {
        "blocked": False,
        "reason": None,
        "proposal": proposal.model_dump(),
        "llm_provider": settings.LLM_PROVIDER,
        "llm_configured": settings.gemini_configured,
    }


def _clean_tts_text(text: str, language: str) -> str:
    rupee_word = "rupees" if language == "en" else "rupaye"
    cleaned = re.sub(r"₹\s*([\d,]+(?:\.\d+)?)", lambda m: f"{m.group(1).replace(',', '')} {rupee_word}", text)
    cleaned = cleaned.replace("→", " to ")
    return re.sub(r"\s+", " ", cleaned).strip()


@router.post("/tts")
async def evaluator_tts(request: Request, req: TtsRequest) -> Response:
    """Stateless Indian Neural TTS for evaluator mode."""
    _check_eval_rate_limit(request)
    spoken = _clean_tts_text(req.text, req.language)
    has_devanagari = any("\u0900" <= ch <= "\u097f" for ch in spoken)
    voice = "hi-IN-SwaraNeural" if (req.language == "hi" or has_devanagari) else "en-IN-NeerjaExpressiveNeural"
    try:
        comm = edge_tts.Communicate(spoken, voice, rate="+2%")
        audio_chunks: list[bytes] = []
        async for chunk in comm.stream():
            if chunk["type"] == "audio":
                audio_chunks.append(chunk["data"])
        audio_bytes = b"".join(audio_chunks)
        if not audio_bytes:
            raise HTTPException(status_code=502, detail="Empty TTS stream")
        return Response(content=audio_bytes, media_type="audio/mpeg")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Neural TTS unavailable: {exc}") from exc
