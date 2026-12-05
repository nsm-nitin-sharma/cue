from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app.api.deps import get_active_business_id, get_current_user
from app.core.time_utils import get_business_today
from app.db.supabase_client import get_admin_supabase
from app.services.enterprise_insights import (
    build_store_insights,
    parse_supplier_bill_with_gemini,
)

router = APIRouter(prefix="/enterprise", tags=["enterprise"])

_ALLOWED_IMAGE_MIME = {"image/jpeg", "image/jpg", "image/png", "image/webp"}


class OpenShiftRequest(BaseModel):
    opening_cash: float = Field(ge=0, le=10000000)
    notes: str | None = Field(default=None, max_length=240)


class CloseShiftRequest(BaseModel):
    counted_cash: float = Field(ge=0, le=10000000)
    notes: str | None = Field(default=None, max_length=240)


@router.get("/insights")
def get_enterprise_insights(
    user: dict = Depends(get_current_user),
    business_id: str = Depends(get_active_business_id),
) -> dict[str, Any]:
    _ = user
    db = get_admin_supabase()
    return build_store_insights(db, business_id)


@router.post("/scan-bill")
async def scan_supplier_bill(
    image: UploadFile = File(...),
    user: dict = Depends(get_current_user),
    business_id: str = Depends(get_active_business_id),
) -> dict[str, Any]:
    _ = user
    ct = (image.content_type or "image/jpeg").split(";")[0].strip().lower()
    if ct not in _ALLOWED_IMAGE_MIME:
        raise HTTPException(status_code=400, detail="Upload a JPG, PNG, or WebP invoice photo.")
    img_bytes = await image.read()
    if not img_bytes or len(img_bytes) > 8 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Image must be between 1 byte and 8 MB.")

    db = get_admin_supabase()
    prods = (
        db.table("products")
        .select("*")
        .eq("business_id", business_id)
        .eq("is_active", True)
        .execute()
        .data
        or []
    )
    aliases = (
        db.table("product_aliases")
        .select("*")
        .eq("business_id", business_id)
        .execute()
        .data
        or []
    )
    return await parse_supplier_bill_with_gemini(
        image_bytes=img_bytes,
        mime_type=ct,
        products=prods,
        aliases=aliases,
    )


def _compute_expected_drawer_cash(db: Any, business_id: str, opening_cash: float) -> float:
    today_str = get_business_today("Asia/Kolkata").isoformat()
    sales = (
        db.table("sales")
        .select("paid_amount, notes, payment_status")
        .eq("business_id", business_id)
        .eq("status", "active")
        .eq("transaction_date", today_str)
        .execute()
        .data
        or []
    )
    cash_sales = sum(
        float(s.get("paid_amount") or 0)
        for s in sales
        if "ONLINE" not in str(s.get("notes") or "").upper()
        and "BANK" not in str(s.get("notes") or "").upper()
    )
    payments = (
        db.table("customer_payments")
        .select("amount, payment_method")
        .eq("business_id", business_id)
        .eq("status", "active")
        .eq("transaction_date", today_str)
        .execute()
        .data
        or []
    )
    cash_collections = sum(
        float(p.get("amount") or 0)
        for p in payments
        if str(p.get("payment_method") or "cash") == "cash"
    )
    expenses = (
        db.table("expenses")
        .select("amount, payment_method")
        .eq("business_id", business_id)
        .eq("status", "active")
        .eq("transaction_date", today_str)
        .execute()
        .data
        or []
    )
    cash_expenses = sum(
        float(e.get("amount") or 0)
        for e in expenses
        if str(e.get("payment_method") or "cash") == "cash"
    )
    return round(opening_cash + cash_sales + cash_collections - cash_expenses, 2)


@router.get("/shifts")
def list_shifts(
    user: dict = Depends(get_current_user),
    business_id: str = Depends(get_active_business_id),
) -> dict[str, Any]:
    _ = user
    db = get_admin_supabase()
    try:
        rows = (
            db.table("shift_registers")
            .select("*")
            .eq("business_id", business_id)
            .order("opened_at", desc=True)
            .limit(20)
            .execute()
            .data
            or []
        )
    except Exception:
        return {"migration_required": True, "active_shift": None, "shifts": []}

    active = next((r for r in rows if r.get("status") == "open"), None)
    if active:
        active = {
            **active,
            "live_expected_cash": _compute_expected_drawer_cash(
                db, business_id, float(active.get("opening_cash") or 0)
            ),
        }
    return {"migration_required": False, "active_shift": active, "shifts": rows}


@router.post("/shifts/open")
def open_shift(
    req: OpenShiftRequest,
    user: dict = Depends(get_current_user),
    business_id: str = Depends(get_active_business_id),
) -> dict[str, Any]:
    db = get_admin_supabase()
    try:
        existing = (
            db.table("shift_registers")
            .select("*")
            .eq("business_id", business_id)
            .eq("status", "open")
            .limit(1)
            .execute()
            .data
        )
        if existing:
            return {"shift": existing[0], "already_open": True}
        created = (
            db.table("shift_registers")
            .insert(
                {
                    "business_id": business_id,
                    "opened_by": user["user_id"],
                    "opening_cash": req.opening_cash,
                    "status": "open",
                    "notes": req.notes,
                }
            )
            .execute()
            .data
        )
        return {"shift": created[0] if created else None}
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Shift register table not initialized yet. Run 005_enterprise_os.sql in Supabase ({exc}).",
        ) from exc


@router.post("/shifts/close")
def close_shift(
    req: CloseShiftRequest,
    user: dict = Depends(get_current_user),
    business_id: str = Depends(get_active_business_id),
) -> dict[str, Any]:
    _ = user
    db = get_admin_supabase()
    try:
        open_rows = (
            db.table("shift_registers")
            .select("*")
            .eq("business_id", business_id)
            .eq("status", "open")
            .limit(1)
            .execute()
            .data
        )
        if not open_rows:
            raise HTTPException(status_code=404, detail="No open cash drawer shift found.")
        shift = open_rows[0]
        expected = _compute_expected_drawer_cash(db, business_id, float(shift.get("opening_cash") or 0))
        variance = round(req.counted_cash - expected, 2)
        updated = (
            db.table("shift_registers")
            .update(
                {
                    "expected_cash": expected,
                    "counted_cash": req.counted_cash,
                    "variance": variance,
                    "status": "closed",
                    "notes": req.notes or shift.get("notes"),
                    "closed_at": datetime.now(timezone.utc).isoformat(),
                }
            )
            .eq("id", shift["id"])
            .execute()
            .data
        )
        return {"shift": updated[0] if updated else None}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Unable to close shift: {exc}") from exc


@router.get("/audit-log")
def get_audit_log(
    user: dict = Depends(get_current_user),
    business_id: str = Depends(get_active_business_id),
) -> dict[str, Any]:
    """Unified chronological audit trail across sales, inventory movements, expenses, and payments."""
    _ = user
    db = get_admin_supabase()
    events: list[dict[str, Any]] = []

    sales = (
        db.table("sales")
        .select("id, total_amount, paid_amount, payment_status, transaction_date, status, created_at, customers(name)")
        .eq("business_id", business_id)
        .order("created_at", desc=True)
        .limit(25)
        .execute()
        .data
        or []
    )
    for s in sales:
        cust = (s.get("customers") or {}).get("name") or "Walk-in"
        events.append(
            {
                "id": f"sale-{s['id']}",
                "kind": "sale",
                "title": f"Sale · {cust}",
                "detail": f"₹{float(s.get('total_amount') or 0):g} ({s.get('payment_status')})",
                "status": s.get("status", "active"),
                "created_at": s.get("created_at") or s.get("transaction_date"),
            }
        )

    moves = (
        db.table("inventory_movements")
        .select("id, movement_type, quantity_delta, notes, transaction_date, created_at, products(name)")
        .eq("business_id", business_id)
        .order("created_at", desc=True)
        .limit(25)
        .execute()
        .data
        or []
    )
    for m in moves:
        pname = (m.get("products") or {}).get("name") or "Item"
        delta = float(m.get("quantity_delta") or 0)
        sign = "+" if delta > 0 else ""
        events.append(
            {
                "id": f"mv-{m['id']}",
                "kind": "inventory",
                "title": f"{str(m.get('movement_type') or 'stock').title()} · {pname}",
                "detail": f"{sign}{delta:g} units · {m.get('notes') or ''}".strip(" ·"),
                "status": "active",
                "created_at": m.get("created_at") or m.get("transaction_date"),
            }
        )

    exps = (
        db.table("expenses")
        .select("id, category, description, amount, payment_method, transaction_date, status, created_at")
        .eq("business_id", business_id)
        .order("created_at", desc=True)
        .limit(20)
        .execute()
        .data
        or []
    )
    for e in exps:
        events.append(
            {
                "id": f"exp-{e['id']}",
                "kind": "expense",
                "title": f"Expense · {e.get('category', 'Shop')}",
                "detail": f"₹{float(e.get('amount') or 0):g} ({e.get('payment_method', 'cash')}) · {e.get('description', '')}",
                "status": e.get("status", "active"),
                "created_at": e.get("created_at") or e.get("transaction_date"),
            }
        )

    events.sort(key=lambda item: str(item.get("created_at") or ""), reverse=True)
    return {"events": events[:50]}
