from datetime import datetime, timezone
from typing import Any
import uuid

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app.api.deps import get_active_business_id, get_current_user
from app.core.time_utils import get_business_today
from app.db.supabase_client import get_admin_supabase
from app.services.enterprise_insights import (
    build_store_insights,
    parse_supplier_bill_with_gemini,
)
from app.services.transaction_engine import TransactionEngine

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


class PosCartLine(BaseModel):
    product_id: str = Field(min_length=4, max_length=64)
    quantity: float = Field(gt=0, le=10000)
    unit_price: float = Field(ge=0, le=1000000)


class PosCheckoutRequest(BaseModel):
    items: list[PosCartLine] = Field(min_length=1, max_length=50)
    payment_status: str = Field(default="paid")
    payment_method: str = Field(default="cash")
    paid_amount: float | None = Field(default=None, ge=0, le=10000000)
    customer_id: str | None = Field(default=None, max_length=64)
    notes: str | None = Field(default=None, max_length=240)


def _infer_category_from_off(categories: list[str]) -> str:
    joined = " ".join(categories).lower()
    if any(k in joined for k in ("beverage", "soda", "drink", "juice", "tea", "coffee")):
        return "Beverages"
    if any(k in joined for k in ("snack", "biscuit", "chip", "noodle", "chocolate", "sweet")):
        return "Snacks & Instant"
    if any(k in joined for k in ("dairy", "milk", "butter", "cheese", "paneer", "curd")):
        return "Dairy"
    if any(k in joined for k in ("rice", "flour", "atta", "sugar", "salt", "oil", "dal", "spice", "masala")):
        return "Staples & Grocery"
    if any(k in joined for k in ("soap", "shampoo", "toothpaste", "cosmetic", "skin", "hygiene")):
        return "Personal Care"
    if any(k in joined for k in ("detergent", "cleaner", "wash", "household")):
        return "Household"
    return "General"


def _infer_unit_from_qty_text(qty_text: str) -> str:
    low = qty_text.lower()
    if "kg" in low:
        return "kg"
    if "litre" in low or "liter" in low or " l" in low:
        return "litre"
    if "g" in low or "pack" in low or "pouch" in low:
        return "packet"
    if "box" in low:
        return "box"
    return "piece"


@router.get("/barcode/{barcode}")
async def lookup_barcode(
    barcode: str,
    user: dict = Depends(get_current_user),
    business_id: str = Depends(get_active_business_id),
) -> dict[str, Any]:
    """
    Look up a barcode in the merchant's Supabase inventory first; if not found,
    query the free Open Food Facts database to auto-fill product name, category, and unit.
    """
    _ = user
    code = barcode.strip()
    if not code:
        raise HTTPException(status_code=400, detail="Barcode cannot be empty.")

    db = get_admin_supabase()
    prods = (
        db.table("products")
        .select("*, inventory(current_quantity), product_aliases(alias_text)")
        .eq("business_id", business_id)
        .eq("is_active", True)
        .execute()
        .data
        or []
    )

    norm = code.lstrip("0") or code
    for p in prods:
        p_bc = str(p.get("barcode") or "").strip()
        p_sku = str(p.get("sku_code") or "").strip()
        aliases = [str(a.get("alias_text") or "").strip() for a in (p.get("product_aliases") or [])]
        if (
            (p_bc and (p_bc == code or p_bc.lstrip("0") == norm))
            or (p_sku and p_sku.lower() == code.lower())
            or any(al.lower() == code.lower() for al in aliases)
        ):
            inv = p.get("inventory")
            stock = (
                float(inv[0].get("current_quantity") or 0)
                if isinstance(inv, list) and inv
                else float((inv or {}).get("current_quantity") or 0)
            )
            return {
                "found_in_store": True,
                "barcode": code,
                "product": {
                    "id": p["id"],
                    "sku_code": p.get("sku_code") or "",
                    "barcode": p_bc or code,
                    "size_label": p.get("size_label") or "",
                    "name": p["name"],
                    "category": p.get("category") or "General",
                    "base_unit": p.get("base_unit") or "piece",
                    "cost_price": float(p.get("default_cost_price") or 0),
                    "selling_price": float(p.get("default_selling_price") or 0),
                    "stock": stock,
                },
                "suggestion": None,
            }

    # Not in store inventory -> Free Open Food Facts lookup
    suggestion: dict[str, Any] | None = None
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                f"https://world.openfoodfacts.org/api/v2/product/{code}.json",
                headers={"User-Agent": "Cue-BusinessOS/1.0"},
            )
        if resp.status_code == 200:
            payload = resp.json()
            if payload.get("status") == 1 and isinstance(payload.get("product"), dict):
                off = payload["product"]
                raw_name = str(off.get("product_name") or off.get("product_name_en") or "").strip()
                brand = str(off.get("brands") or "").split(",")[0].strip()
                qty_label = str(off.get("quantity") or "").strip()
                full_name = raw_name
                if brand and brand.lower() not in raw_name.lower():
                    full_name = f"{brand} {raw_name}".strip()
                if qty_label and qty_label.lower() not in full_name.lower():
                    full_name = f"{full_name} {qty_label}".strip()
                cats = off.get("categories_tags") or []
                suggestion = {
                    "name": full_name or f"Item {code}",
                    "brand": brand,
                    "category": _infer_category_from_off([str(c) for c in cats]),
                    "base_unit": _infer_unit_from_qty_text(qty_label),
                    "size_label": qty_label,
                    "pack_label": qty_label,
                    "image_url": off.get("image_front_small_url") or off.get("image_url"),
                    "source": "openfoodfacts",
                }
    except Exception:
        suggestion = None

    return {
        "found_in_store": False,
        "barcode": code,
        "product": None,
        "suggestion": suggestion,
    }


@router.post("/pos-checkout")
def pos_cart_checkout(
    req: PosCheckoutRequest,
    user: dict = Depends(get_current_user),
    business_id: str = Depends(get_active_business_id),
) -> dict[str, Any]:
    """Atomically check stock and record all items in a scanned POS cart."""
    db = get_admin_supabase()
    tx = TransactionEngine(db)
    today_str = get_business_today("Asia/Kolkata").isoformat()

    prods = (
        db.table("products")
        .select("*, inventory(current_quantity)")
        .eq("business_id", business_id)
        .eq("is_active", True)
        .execute()
        .data
        or []
    )
    prod_map = {str(p["id"]): p for p in prods}

    grand_total = 0.0
    resolved_lines: list[dict[str, Any]] = []
    for line in req.items:
        p = prod_map.get(line.product_id)
        if not p:
            raise HTTPException(status_code=404, detail=f"Product {line.product_id} not found.")
        inv = p.get("inventory")
        stock = (
            float(inv[0].get("current_quantity") or 0)
            if isinstance(inv, list) and inv
            else float((inv or {}).get("current_quantity") or 0)
        )
        if line.quantity > stock:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient stock for {p['name']} ({stock:g} available, requested {line.quantity:g}).",
            )
        line_total = round(line.quantity * line.unit_price, 2)
        grand_total = round(grand_total + line_total, 2)
        resolved_lines.append({"product": p, "line": line, "line_total": line_total})

    p_status = req.payment_status if req.payment_status in {"paid", "partial", "credit"} else "paid"
    if p_status == "credit" and not req.customer_id:
        raise HTTPException(status_code=400, detail="Select a customer for Udhaar checkout.")

    remaining_paid = (
        grand_total
        if p_status == "paid"
        else (0.0 if p_status == "credit" else min(grand_total, float(req.paid_amount or 0)))
    )

    pm_tag = "[ONLINE] " if req.payment_method == "upi" else ("[BANK] " if req.payment_method == "bank" else "")
    sale_ids: list[str] = []
    if len(resolved_lines) >= 2:
        combined_items = [
            {
                "product_id": str(entry["product"]["id"]),
                "product_name": str(entry["product"]["name"]),
                "quantity": entry["line"].quantity,
                "unit": str(entry["product"].get("base_unit") or "piece"),
                "unit_price": entry["line"].unit_price,
            }
            for entry in resolved_lines
        ]
        res = tx.record_combined_bill(
            business_id=business_id,
            user_id=user["user_id"],
            items=combined_items,
            customer_id=req.customer_id,
            bill_total_amount=grand_total,
            paid_amount=remaining_paid,
            payment_status=p_status,
            payment_method=req.payment_method,
            transaction_date=today_str,
            operation_id=str(uuid.uuid4()),
            notes=req.notes or "Barcode POS Combined Bill",
        )
        if isinstance(res, dict) and res.get("sale_id"):
            sale_ids.append(str(res["sale_id"]))
    else:
        entry = resolved_lines[0]
        p = entry["product"]
        line = entry["line"]
        lt = entry["line_total"]
        line_paid = min(lt, remaining_paid)
        line_status = "paid" if line_paid >= lt - 0.01 else ("credit" if line_paid <= 0.01 else "partial")
        res = tx.record_sale(
            business_id=business_id,
            user_id=user["user_id"],
            product_id=str(p["id"]),
            product_name=str(p["name"]),
            quantity=line.quantity,
            unit=str(p.get("base_unit") or "piece"),
            unit_price=line.unit_price,
            payment_status=line_status,
            paid_amount=line_paid,
            customer_id=req.customer_id,
            transaction_date=today_str,
            operation_id=str(uuid.uuid4()),
            notes=f"{pm_tag}{req.notes or 'Barcode POS Checkout'}",
        )
        if isinstance(res, dict) and res.get("sale_id"):
            sale_ids.append(str(res["sale_id"]))

    return {
        "status": "executed",
        "items_count": len(resolved_lines),
        "total_amount": grand_total,
        "sale_ids": sale_ids,
    }


class PosReceiveLine(BaseModel):
    product_id: str = Field(min_length=4, max_length=64)
    quantity: float = Field(gt=0, le=10000)
    unit_cost: float = Field(ge=0, le=1000000)


class PosReceiveRequest(BaseModel):
    items: list[PosReceiveLine] = Field(min_length=1, max_length=50)
    notes: str | None = Field(default=None, max_length=240)


@router.post("/pos-receive")
def pos_batch_receive(
    req: PosReceiveRequest,
    user: dict = Depends(get_current_user),
    business_id: str = Depends(get_active_business_id),
) -> dict[str, Any]:
    """Fast direct stock-receive for barcode POS batches (bypasses LLM latency)."""
    db = get_admin_supabase()
    tx = TransactionEngine(db)
    today_str = get_business_today("Asia/Kolkata").isoformat()

    prods = (
        db.table("products")
        .select("id, name, base_unit")
        .eq("business_id", business_id)
        .eq("is_active", True)
        .execute()
        .data
        or []
    )
    prod_map = {str(p["id"]): p for p in prods}

    received_count = 0
    for line in req.items:
        p = prod_map.get(line.product_id)
        if not p:
            raise HTTPException(status_code=404, detail=f"Product {line.product_id} not found.")
        tx.receive_stock(
            business_id=business_id,
            user_id=user["user_id"],
            product_id=str(p["id"]),
            quantity=line.quantity,
            unit=str(p.get("base_unit") or "piece"),
            unit_cost=line.unit_cost,
            transaction_date=today_str,
            operation_id=str(uuid.uuid4()),
            notes=req.notes or "Barcode POS Stock Receive",
        )
        received_count += 1

    return {"status": "executed", "items_count": received_count}
