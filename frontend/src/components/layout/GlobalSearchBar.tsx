"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Search, Package, ReceiptText, Users, X, ArrowUpRight } from "lucide-react";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { formatINR, formatShortOp } from "@/lib/format";
import type { Customer, Product, Sale } from "@/types/cue";

type SearchHit =
  | { kind: "product"; id: string; product: Product }
  | { kind: "sale"; id: string; sale: Sale }
  | { kind: "customer"; id: string; customer: Customer; isSupplier: boolean };

/**
 * Global search across inventory products, sales bills, and customers/suppliers.
 * Supports Ctrl/Cmd+K everywhere and '/' when outside the Voice Console page.
 */
export function GlobalSearchBar() {
  const router = useRouter();
  const pathname = usePathname();
  const { products, sales, customers, suppliers, setPrintableSale } = useCueWorkspace();

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const results = useMemo<{
    matchedProducts: Product[];
    matchedSales: Sale[];
    matchedContacts: { customer: Customer; isSupplier: boolean }[];
    flat: SearchHit[];
  }>(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return { matchedProducts: [], matchedSales: [], matchedContacts: [], flat: [] };
    }

    const matchedProducts = products
      .filter((p) => {
        if (p.name.toLowerCase().includes(q)) return true;
        if (p.skuCode.toLowerCase().includes(q)) return true;
        if (p.category.toLowerCase().includes(q)) return true;
        if ((p.sizeLabel || "").toLowerCase().includes(q)) return true;
        if ((p.barcode || "").toLowerCase().includes(q)) return true;
        return p.aliases.some((a) => a.toLowerCase().includes(q));
      })
      .slice(0, 4);

    const matchedSales = sales
      .filter((s) => s.status !== "voided")
      .filter((s) => {
        const shortOp = formatShortOp(s.operationId).toLowerCase();
        if (shortOp.includes(q) || s.operationId.toLowerCase().includes(q)) return true;
        if (s.customerName.toLowerCase().includes(q)) return true;
        if (s.transactionDate.includes(q)) return true;
        if (String(s.totalAmount).includes(q)) return true;
        return s.items.some((it) => it.productName.toLowerCase().includes(q));
      })
      .slice(0, 4);

    const allContacts = [
      ...customers.map((customer) => ({ customer, isSupplier: false })),
      ...suppliers.map((customer) => ({ customer, isSupplier: true })),
    ];
    const matchedContacts = allContacts
      .filter(({ customer }) => {
        if (customer.name.toLowerCase().includes(q)) return true;
        if ((customer.phone || "").toLowerCase().includes(q)) return true;
        return (customer.areaNote || "").toLowerCase().includes(q);
      })
      .slice(0, 4);

    const flat: SearchHit[] = [
      ...matchedProducts.map((product) => ({ kind: "product" as const, id: `p-${product.id}`, product })),
      ...matchedSales.map((sale) => ({ kind: "sale" as const, id: `s-${sale.id}`, sale })),
      ...matchedContacts.map(({ customer, isSupplier }) => ({
        kind: "customer" as const,
        id: `c-${customer.id}`,
        customer,
        isSupplier,
      })),
    ];

    return { matchedProducts, matchedSales, matchedContacts, flat };
  }, [customers, products, query, sales, suppliers]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
        inputRef.current?.focus();
        return;
      }
      if (e.key === "/" && !inInput && pathname !== "/") {
        e.preventDefault();
        setOpen(true);
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pathname]);

  const handleSelectHit = (hit: SearchHit) => {
    setOpen(false);
    setQuery("");
    if (hit.kind === "product") {
      window.dispatchEvent(new CustomEvent("cue:inventory-search", { detail: hit.product.name }));
      window.dispatchEvent(
        new CustomEvent("cue:navigate", { detail: `/inventory?q=${encodeURIComponent(hit.product.name)}` })
      );
      return;
    }
    if (hit.kind === "sale") {
      setPrintableSale(hit.sale);
      return;
    }
    window.dispatchEvent(new CustomEvent("cue:navigate", { detail: "/customers" }));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setOpen(false);
      inputRef.current?.blur();
      return;
    }
    if (!results.flat.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % results.flat.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => (i - 1 + results.flat.length) % results.flat.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = results.flat[activeIdx];
      if (target) handleSelectHit(target);
    }
  };

  const hasQuery = query.trim().length > 0;
  const flatIndexOf = (id: string) => results.flat.findIndex((item) => item.id === id);

  return (
    <div ref={containerRef} className="relative flex-1 max-w-[340px] min-w-0">
      <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-paper border border-rule focus-within:border-rule-strong focus-within:bg-white transition-colors">
        <Search className="w-3.5 h-3.5 text-ink-muted shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search item, bill, or customer..."
          aria-label="Search item, bill, or customer"
          className="min-w-0 flex-1 bg-transparent text-xs text-ink placeholder:text-ink-muted focus:outline-none"
        />
        {hasQuery ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            className="p-0.5 rounded text-ink-muted hover:text-ink"
            aria-label="Clear search"
          >
            <X className="w-3 h-3" />
          </button>
        ) : (
          <kbd className="hidden sm:inline-flex items-center justify-center px-1.5 py-0.5 rounded bg-paper-elevated border border-rule text-[10px] font-mono text-ink-muted shrink-0">
            /
          </kbd>
        )}
      </div>

      {open && hasQuery && (
        <div
          role="listbox"
          className="absolute left-0 right-0 mt-1.5 rounded-2xl bg-paper-elevated border border-rule-strong shadow-dock overflow-hidden z-50 max-h-[380px] overflow-y-auto"
        >
          {results.flat.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-ink-muted">
              No items, bills, or customers match &ldquo;{query.trim()}&rdquo;.
            </div>
          ) : (
            <div className="p-2 space-y-2">
              {results.matchedProducts.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                    Inventory Items
                  </p>
                  <div className="space-y-0.5">
                    {results.matchedProducts.map((prod) => {
                      const idx = flatIndexOf(`p-${prod.id}`);
                      return (
                        <button
                          key={prod.id}
                          type="button"
                          onClick={() => handleSelectHit({ kind: "product", id: `p-${prod.id}`, product: prod })}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors ${
                            idx === activeIdx ? "bg-paper-subtle" : "hover:bg-paper"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-7 h-7 rounded-lg bg-vermilion-soft text-vermilion flex items-center justify-center shrink-0">
                              <Package className="w-3.5 h-3.5" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-ink truncate">
                                {prod.name}
                                {prod.sizeLabel ? ` · ${prod.sizeLabel}` : ""}
                              </p>
                              <p className="text-[10px] text-ink-muted truncate">
                                {prod.stock} {prod.baseUnit} in stock · {prod.category}
                              </p>
                            </div>
                          </div>
                          <span className="text-xs font-mono font-semibold text-ink shrink-0">
                            {formatINR(prod.sellingPrice)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {results.matchedSales.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                    Bills &amp; Sales
                  </p>
                  <div className="space-y-0.5">
                    {results.matchedSales.map((sale) => {
                      const idx = flatIndexOf(`s-${sale.id}`);
                      const summary =
                        sale.items.map((it) => `${it.quantity}× ${it.productName}`).join(", ") ||
                        "Recorded sale";
                      return (
                        <button
                          key={sale.id}
                          type="button"
                          onClick={() => handleSelectHit({ kind: "sale", id: `s-${sale.id}`, sale })}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors ${
                            idx === activeIdx ? "bg-paper-subtle" : "hover:bg-paper"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-7 h-7 rounded-lg bg-sage-soft text-sage flex items-center justify-center shrink-0">
                              <ReceiptText className="w-3.5 h-3.5" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-ink truncate">
                                {sale.customerName || "Walk-in"} · {formatShortOp(sale.operationId)}
                              </p>
                              <p className="text-[10px] text-ink-muted truncate">
                                {summary} · {sale.transactionDate}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-xs font-mono font-semibold text-ink">
                              {formatINR(sale.totalAmount)}
                            </span>
                            <ArrowUpRight className="w-3 h-3 text-ink-muted" />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {results.matchedContacts.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                    Customers &amp; Suppliers
                  </p>
                  <div className="space-y-0.5">
                    {results.matchedContacts.map(({ customer, isSupplier }) => {
                      const idx = flatIndexOf(`c-${customer.id}`);
                      return (
                        <button
                          key={customer.id}
                          type="button"
                          onClick={() =>
                            handleSelectHit({
                              kind: "customer",
                              id: `c-${customer.id}`,
                              customer,
                              isSupplier,
                            })
                          }
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors ${
                            idx === activeIdx ? "bg-paper-subtle" : "hover:bg-paper"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-7 h-7 rounded-lg bg-ochre-soft text-ochre flex items-center justify-center shrink-0">
                              <Users className="w-3.5 h-3.5" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-ink truncate">
                                {customer.name}
                                {isSupplier ? " (Supplier)" : ""}
                              </p>
                              <p className="text-[10px] text-ink-muted truncate">
                                {customer.phone || customer.areaNote || "Ledger profile"}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`text-xs font-mono font-semibold shrink-0 ${
                              customer.outstandingBalance > 0 ? "text-ochre" : "text-sage"
                            }`}
                          >
                            {customer.outstandingBalance > 0
                              ? formatINR(customer.outstandingBalance)
                              : "Settled"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
