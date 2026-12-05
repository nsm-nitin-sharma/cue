import base64
import json
import re
from datetime import timedelta
from typing import Any

import httpx

from app.core.config import get_settings
from app.core.logging import get_logger
from app.core.time_utils import get_business_today
from app.services.entity_resolver import resolve_product

logger = get_logger("cue.enterprise")


def build_store_insights(db: Any, business_id: str, timezone_name: str = "Asia/Kolkata") -> dict[str, Any]:
    """Compute real-time Morning Briefing, Reorder List, Margin, Dead Stock, and Expiry alerts."""
    today = get_business_today(timezone_name)
    today_str = today.isoformat()
    week_ago_str = (today - timedelta(days=7)).isoformat()
    two_weeks_ago_str = (today - timedelta(days=14)).isoformat()
    two_weeks_ahead_str = (today + timedelta(days=14)).isoformat()

    prods = (
        db.table("products")
        .select("*, inventory(current_quantity)")
        .eq("business_id", business_id)
        .eq("is_active", True)
        .execute()
        .data
        or []
    )
    sales = (
        db.table("sales")
        .select("*")
        .eq("business_id", business_id)
        .eq("status", "active")
        .gte("transaction_date", two_weeks_ago_str)
        .execute()
        .data
        or []
    )
    sale_items = (
        db.table("sale_items")
        .select("product_id, quantity, line_total, sale_id")
        .eq("business_id", business_id)
        .limit(500)
        .execute()
        .data
        or []
    )
    expenses = (
        db.table("expenses")
        .select("*")
        .eq("business_id", business_id)
        .eq("status", "active")
        .gte("transaction_date", week_ago_str)
        .execute()
        .data
        or []
    )
    customers = (
        db.table("customers")
        .select("*")
        .eq("business_id", business_id)
        .eq("is_active", True)
        .execute()
        .data
        or []
    )

    today_sales = [s for s in sales if str(s.get("transaction_date")) == today_str]
    today_revenue = round(sum(float(s.get("total_amount") or 0) for s in today_sales), 2)
    today_collected = round(sum(float(s.get("paid_amount") or 0) for s in today_sales), 2)
    today_credit = round(max(0.0, today_revenue - today_collected), 2)
    today_expenses = round(
        sum(float(e.get("amount") or 0) for e in expenses if str(e.get("transaction_date")) == today_str),
        2,
    )

    prod_by_id: dict[str, dict[str, Any]] = {}
    low_stock: list[dict[str, Any]] = []
    expiring_soon: list[dict[str, Any]] = []
    inventory_value = 0.0

    for p in prods:
        pid = str(p["id"])
        inv = p.get("inventory")
        stock = (
            float(inv[0].get("current_quantity") or 0)
            if isinstance(inv, list) and inv
            else float((inv or {}).get("current_quantity") or 0)
        )
        cost = float(p.get("default_cost_price") or 0)
        sell = float(p.get("default_selling_price") or 0)
        thresh = float(p.get("low_stock_threshold") or 5)
        inventory_value += stock * cost
        p_norm = {**p, "current_stock": stock}
        prod_by_id[pid] = p_norm

        if stock <= thresh:
            suggested_qty = max(10, int(round((thresh * 3) - stock)))
            low_stock.append(
                {
                    "id": pid,
                    "name": p["name"],
                    "stock": stock,
                    "threshold": thresh,
                    "unit": p.get("base_unit", "piece"),
                    "cost_price": cost,
                    "suggested_reorder_qty": suggested_qty,
                    "estimated_cost": round(suggested_qty * cost, 2),
                }
            )

        exp_raw = p.get("expiry_date")
        if exp_raw and str(exp_raw) <= two_weeks_ahead_str:
            expiring_soon.append(
                {
                    "id": pid,
                    "name": p["name"],
                    "stock": stock,
                    "expiry_date": str(exp_raw),
                }
            )

    active_sale_ids_today = {str(s["id"]) for s in today_sales}
    today_cogs = 0.0
    sold_qty_by_prod: dict[str, float] = {}
    recent_sale_ids = {str(s["id"]) for s in sales}
    for it in sale_items:
        sid = str(it.get("sale_id") or "")
        pid = str(it.get("product_id") or "")
        qty = float(it.get("quantity") or 0)
        if sid in recent_sale_ids:
            sold_qty_by_prod[pid] = sold_qty_by_prod.get(pid, 0.0) + qty
        if sid in active_sale_ids_today and pid in prod_by_id:
            today_cogs += qty * float(prod_by_id[pid].get("default_cost_price") or 0)

    today_est_profit = round(today_revenue - today_cogs - today_expenses, 2)

    dead_stock = [
        {
            "id": pid,
            "name": p["name"],
            "stock": p["current_stock"],
            "unit": p.get("base_unit", "piece"),
            "tied_up_value": round(p["current_stock"] * float(p.get("default_cost_price") or 0), 2),
        }
        for pid, p in prod_by_id.items()
        if p["current_stock"] > 0 and sold_qty_by_prod.get(pid, 0.0) == 0.0
    ][:8]

    non_suppliers = [c for c in customers if not str(c.get("area_note") or "").startswith("[SUPPLIER]")]
    suppliers = [c for c in customers if str(c.get("area_note") or "").startswith("[SUPPLIER]")]
    top_dues = sorted(
        [c for c in non_suppliers if float(c.get("outstanding_balance") or 0) > 0],
        key=lambda x: float(x.get("outstanding_balance") or 0),
        reverse=True,
    )[:5]
    total_receivable = round(sum(float(c.get("outstanding_balance") or 0) for c in non_suppliers), 2)
    total_payable = round(sum(float(c.get("outstanding_balance") or 0) for c in suppliers), 2)

    briefing_parts = [
        f"Aaj abhi tak {len(today_sales)} sales hui hain (₹{today_revenue:g} total, ₹{today_collected:g} collected, ₹{today_credit:g} udhaar).",
    ]
    if today_expenses > 0:
        briefing_parts.append(f"Aaj ka kharcha ₹{today_expenses:g} aur estimated net profit ₹{today_est_profit:g} hai.")
    if low_stock:
        names = ", ".join(item["name"] for item in low_stock[:3])
        briefing_parts.append(f"{len(low_stock)} items low-stock par hain ({names}).")
    if total_receivable > 0:
        briefing_parts.append(f"Customers par kul ₹{total_receivable:g} udhaar baki hai.")

    return {
        "date": today_str,
        "today_sales_count": len(today_sales),
        "today_revenue": today_revenue,
        "today_collected": today_collected,
        "today_credit": today_credit,
        "today_expenses": today_expenses,
        "today_estimated_profit": today_est_profit,
        "inventory_value": round(inventory_value, 2),
        "low_stock_items": low_stock,
        "dead_stock_items": dead_stock,
        "expiring_soon": expiring_soon,
        "total_receivable": total_receivable,
        "total_payable": total_payable,
        "top_due_customers": [
            {
                "id": c["id"],
                "name": c["name"],
                "phone": c.get("phone") or "",
                "balance": float(c.get("outstanding_balance") or 0),
            }
            for c in top_dues
        ],
        "briefing_text": " ".join(briefing_parts),
    }


async def parse_supplier_bill_with_gemini(
    *,
    image_bytes: bytes,
    mime_type: str,
    products: list[dict[str, Any]],
    aliases: list[dict[str, Any]],
) -> dict[str, Any]:
    """Use Gemini Vision to extract structured supplier invoice line items for 1-click stock receive."""
    settings = get_settings()
    if not settings.gemini_configured:
        return {
            "gemini_configured": False,
            "supplier_name": None,
            "items": [],
            "note": "GEMINI_API_KEY is not configured on the server. Enter items manually or add your Gemini key.",
        }

    b64 = base64.b64encode(image_bytes).decode("ascii")
    clean_mime = (mime_type or "image/jpeg").split(";")[0].strip()
    catalog_names = [str(p.get("name")) for p in products[:40]]

    prompt = (
        "You are an OCR & structured invoice parser for an Indian kirana/retail shop. "
        "Extract the supplier name (if visible) and all purchased product line items from this bill photo. "
        f"Known store catalog items for reference: {json.dumps(catalog_names, ensure_ascii=False)}. "
        "Output ONLY valid JSON with this exact structure:\n"
        '{"supplier_name": string|null, "items": [{"name": string, "quantity": number, "unit": "piece"|"packet"|"kg"|"litre"|"box", "unit_cost": number, "line_total": number}]}'
    )

    body = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {"text": prompt},
                    {"inlineData": {"mimeType": clean_mime, "data": b64}},
                ],
            }
        ],
        "generationConfig": {
            "temperature": 0.1,
            "responseMimeType": "application/json",
        },
    }

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{settings.GEMINI_MODEL}:generateContent?key={settings.GEMINI_API_KEY}"
    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(url, json=body)

    if resp.status_code != 200:
        logger.warning("Gemini Vision scan failed (HTTP %s): %s", resp.status_code, resp.text[:250])
        return {
            "gemini_configured": True,
            "supplier_name": None,
            "items": [],
            "note": "Could not read invoice clearly. Please try a sharper photo.",
        }

    data = resp.json()
    raw_text = (
        data.get("candidates", [{}])[0]
        .get("content", {})
        .get("parts", [{}])[0]
        .get("text", "")
    ).strip()
    if raw_text.startswith("```"):
        raw_text = re.sub(r"^```(?:json)?\s*", "", raw_text)
        raw_text = re.sub(r"\s*```$", "", raw_text)

    try:
        parsed = json.loads(raw_text)
    except Exception:
        return {
            "gemini_configured": True,
            "supplier_name": None,
            "items": [],
            "note": "Invoice format unclear. Please retry with a clearer photo.",
        }

    matched_items: list[dict[str, Any]] = []
    for raw_item in parsed.get("items") or []:
        name = str(raw_item.get("name") or "").strip()
        if not name:
            continue
        qty = float(raw_item.get("quantity") or 1)
        unit = str(raw_item.get("unit") or "piece").lower()
        if unit not in {"piece", "packet", "kg", "litre", "box"}:
            unit = "piece"
        unit_cost = float(raw_item.get("unit_cost") or 0)
        line_total = float(raw_item.get("line_total") or round(qty * unit_cost, 2))
        if unit_cost <= 0 and line_total > 0 and qty > 0:
            unit_cost = round(line_total / qty, 2)

        pres = resolve_product(name, products, aliases)
        matched_prod = pres.product if pres.status in {"exact", "verify_alias"} else None
        matched_items.append(
            {
                "spoken_name": name,
                "matched_product_id": str(matched_prod["id"]) if matched_prod else None,
                "matched_product_name": str(matched_prod["name"]) if matched_prod else None,
                "quantity": qty,
                "unit": str(matched_prod.get("base_unit", unit)) if matched_prod else unit,
                "unit_cost": unit_cost,
                "line_total": line_total,
            }
        )

    return {
        "gemini_configured": True,
        "supplier_name": parsed.get("supplier_name"),
        "items": matched_items,
        "note": None,
    }
