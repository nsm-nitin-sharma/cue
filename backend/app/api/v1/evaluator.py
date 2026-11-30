import hashlib
import hmac
import json
import re
import uuid
from typing import Any

import edge_tts
import httpx
from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.core.exceptions import PolicyBlockedError
from app.core.i18n_replies import localize_reply_async
from app.core.policy import SecurityPolicyEngine
from app.core.security import rate_limiter, validate_audio_upload
from app.core.time_utils import get_business_today
from app.db.supabase_client import get_admin_supabase
from app.domain.schemas.intents import TtsRequest
from app.providers.llm.factory import get_llm_provider
from app.providers.stt.factory import get_stt_provider
from app.services.transaction_engine import TransactionEngine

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


def _get_evaluator_credentials() -> tuple[str, str]:
    settings = get_settings()
    email = (settings.EVALUATOR_EMAIL or "evaluator@cue.orderdash.in").strip().lower()
    if settings.EVALUATOR_PASSWORD.strip():
        return email, settings.EVALUATOR_PASSWORD.strip()
    digest = hmac.new(
        settings.SUPABASE_SERVICE_ROLE_KEY.encode("utf-8"),
        f"cue-evaluator-v1:{email}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return email, f"CueEval!{digest[:20]}"


def _seed_evaluator_sample_activity(db: Any, business_id: str, user_id: str) -> None:
    """Seed realistic sample sales, khata, and expenses if the evaluator store has no sales yet."""
    existing_sales = db.table("sales").select("id").eq("business_id", business_id).limit(1).execute().data
    if existing_sales:
        return

    today_str = get_business_today("Asia/Kolkata").isoformat()
    prods = (
        db.table("products")
        .select("id, name, base_unit, default_selling_price")
        .eq("business_id", business_id)
        .eq("is_active", True)
        .execute()
        .data
        or []
    )
    if not prods:
        return

    by_name = {str(p["name"]).lower(): p for p in prods}
    maggi = next((p for k, p in by_name.items() if "maggi" in k), prods[0])
    coke = next((p for k, p in by_name.items() if "coca" in k or "coke" in k), prods[-1])

    cust_rows = (
        db.table("customers")
        .select("id, name")
        .eq("business_id", business_id)
        .eq("is_active", True)
        .execute()
        .data
        or []
    )
    ramesh = next((c for c in cust_rows if "ramesh" in str(c.get("name", "")).lower()), None)
    if not ramesh:
        ramesh_res = (
            db.table("customers")
            .insert(
                {
                    "business_id": business_id,
                    "name": "Ramesh Gupta",
                    "normalized_name": "ramesh gupta",
                    "phone": "9876543210",
                    "area_note": "Near Hanuman Mandir",
                    "outstanding_balance": 0.0,
                }
            )
            .execute()
        )
        ramesh = (ramesh_res.data or [None])[0]

    suresh = next((c for c in cust_rows if "suresh" in str(c.get("name", "")).lower()), None)
    if not suresh:
        db.table("customers").insert(
            {
                "business_id": business_id,
                "name": "Suresh Verma",
                "normalized_name": "suresh verma",
                "phone": "9811223344",
                "area_note": "Sector 4",
                "outstanding_balance": 240.0,
            }
        ).execute()

    tx = TransactionEngine(db)
    maggi_price = float(maggi.get("default_selling_price") or 14.0)
    tx.record_sale(
        business_id=business_id,
        user_id=user_id,
        product_id=str(maggi["id"]),
        product_name=str(maggi["name"]),
        quantity=4.0,
        unit=str(maggi.get("base_unit") or "packet"),
        unit_price=maggi_price,
        payment_status="paid",
        paid_amount=round(4 * maggi_price, 2),
        customer_id=None,
        transaction_date=today_str,
        operation_id=str(uuid.uuid4()),
    )

    if ramesh:
        coke_price = float(coke.get("default_selling_price") or 40.0)
        tx.record_sale(
            business_id=business_id,
            user_id=user_id,
            product_id=str(coke["id"]),
            product_name=str(coke["name"]),
            quantity=3.0,
            unit=str(coke.get("base_unit") or "piece"),
            unit_price=coke_price,
            payment_status="credit",
            paid_amount=0.0,
            customer_id=str(ramesh["id"]),
            transaction_date=today_str,
            operation_id=str(uuid.uuid4()),
        )

    tx.record_expense(
        business_id=business_id,
        user_id=user_id,
        category="Utilities",
        description="Shop tea & electricity misc",
        amount=180.0,
        payment_method="cash",
        transaction_date=today_str,
        operation_id=str(uuid.uuid4()),
    )


@router.post("/login")
async def evaluator_one_click_login(request: Request) -> dict[str, Any]:
    """
    Sign into a real, dedicated Supabase evaluator account with pre-seeded store data
    so 1-Click Evaluator Login reads and writes live Supabase, Groq, and Gemini.
    """
    _check_eval_rate_limit(request)
    settings = get_settings()
    if not settings.supabase_configured or not settings.supabase_admin_configured:
        raise HTTPException(status_code=503, detail="Supabase is not configured on this server.")

    eval_email, eval_password = _get_evaluator_credentials()
    base_url = settings.SUPABASE_URL.rstrip("/")
    token_url = f"{base_url}/auth/v1/token?grant_type=password"
    anon_headers = {
        "apikey": settings.SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
    }
    admin_headers = {
        "apikey": settings.SUPABASE_SERVICE_ROLE_KEY,
        "Content-Type": "application/json",
    }
    if settings.SUPABASE_SERVICE_ROLE_KEY.startswith("eyJ"):
        admin_headers["Authorization"] = f"Bearer {settings.SUPABASE_SERVICE_ROLE_KEY}"

    async with httpx.AsyncClient(timeout=15.0) as client:
        sign_in_resp = await client.post(
            token_url,
            headers=anon_headers,
            json={"email": eval_email, "password": eval_password},
        )
        if sign_in_resp.status_code != 200:
            create_resp = await client.post(
                f"{base_url}/auth/v1/admin/users",
                headers=admin_headers,
                json={
                    "email": eval_email,
                    "password": eval_password,
                    "email_confirm": True,
                    "user_metadata": {"full_name": "Evaluator"},
                },
            )
            if create_resp.status_code not in (200, 201, 422):
                raise HTTPException(
                    status_code=502,
                    detail=f"Failed to provision evaluator account ({create_resp.status_code}).",
                )
            sign_in_resp = await client.post(
                token_url,
                headers=anon_headers,
                json={"email": eval_email, "password": eval_password},
            )

        if sign_in_resp.status_code != 200:
            raise HTTPException(
                status_code=502,
                detail="Unable to sign into Supabase evaluator account.",
            )
        auth_data = sign_in_resp.json()

    user_id = str((auth_data.get("user") or {}).get("id") or "")
    access_token = str(auth_data.get("access_token") or "")
    refresh_token = str(auth_data.get("refresh_token") or "")
    if not user_id or not access_token or not refresh_token:
        raise HTTPException(status_code=502, detail="Incomplete Supabase session returned.")

    db = get_admin_supabase()
    existing_member = (
        db.table("business_members")
        .select("business_id")
        .eq("user_id", user_id)
        .eq("is_active", True)
        .limit(1)
        .execute()
        .data
    )
    if existing_member:
        business_id = str(existing_member[0]["business_id"])
    else:
        onboard_res = db.rpc(
            "rpc_onboard_business",
            {
                "p_user_id": user_id,
                "p_name": "Sharma Kirana & General Store",
                "p_city": "Jaipur, RJ",
                "p_plan_code": "free",
                "p_seed_sample_catalog": True,
            },
        ).execute()
        business_id = str((onboard_res.data or {}).get("business_id") or "")
        if not business_id:
            retry_member = (
                db.table("business_members")
                .select("business_id")
                .eq("user_id", user_id)
                .eq("is_active", True)
                .limit(1)
                .execute()
                .data
            )
            business_id = str(retry_member[0]["business_id"]) if retry_member else ""

    if business_id:
        try:
            _seed_evaluator_sample_activity(db, business_id, user_id)
        except Exception:
            pass

    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "email": eval_email,
        "business_id": business_id,
    }
