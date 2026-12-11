"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Search, Package, ReceiptText, Users, X, ArrowUpRight } from "lucide-react";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { formatINR, formatShortOp } from "@/lib/format";
import {
  APPLE_SPRINGS,
  computeAnchoredOrigin,
  createSpringStepper,
  prefersReducedMotion,
  triggerHaptic,
  type SpringStepper,
} from "@/lib/applePhysics";
import type { Customer, Product, Sale } from "@/types/cue";

type SearchHit =
  | { kind: "product"; id: string; product: Product }
  | { kind: "sale"; id: string; sale: Sale }
  | { kind: "customer"; id: string; customer: Customer; isSupplier: boolean };

/**
 * Global Spotlight-style search across inventory products, sales bills, and customers/suppliers.
 * Supports Ctrl/Cmd+K everywhere and '/' when outside the Voice Console page.
 */
export function GlobalSearchBar() {
  const pathname = usePathname();
  const { products, sales, customers, suppliers, setPrintableSale } = useCueWorkspace();

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerBoxRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const progressRef = useRef(0);
  const originRef = useRef("50% 0%");
  const closingRef = useRef(false);

  const renderPopoverTransform = useCallback(() => {
    const el = popoverRef.current;
    if (!el) return;
    const p = progressRef.current;
    if (prefersReducedMotion()) {
      el.style.transform = "none";
      el.style.opacity = String(Math.max(0, Math.min(1, p)));
      return;
    }
    const inv = 1 - p;
    const scale = 0.96 + 0.04 * p;
    const ty = -6 * inv;
    el.style.transformOrigin = originRef.current;
    el.style.transform = `translate3d(0px, ${ty.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
    el.style.opacity = String(Math.max(0, Math.min(1, p * 1.15)));
  }, []);

  const springRef = useRef<SpringStepper | null>(null);
  const getSpring = useCallback(() => {
    if (!springRef.current) {
      springRef.current = createSpringStepper({
        ...APPLE_SPRINGS.snappy,
        initialValue: progressRef.current,
        restDelta: 0.002,
        restSpeed: 0.01,
        onUpdate: (val) => {
          progressRef.current = val;
          renderPopoverTransform();
        },
        onComplete: () => {
          if (closingRef.current) {
            progressRef.current = 0;
            setMounted(false);
          }
        },
      });
    }
    return springRef.current;
  }, [renderPopoverTransform]);

  useEffect(() => {
    getSpring();
    return () => {
      springRef.current?.destroy();
      springRef.current = null;
    };
  }, [getSpring]);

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

  const hasQuery = query.trim().length > 0;
  const showPopover = open && hasQuery;

  useEffect(() => {
    if (showPopover) {
      closingRef.current = false;
      setMounted(true);
    } else if (mounted) {
      closingRef.current = true;
      if (prefersReducedMotion()) {
        progressRef.current = 0;
        renderPopoverTransform();
        setMounted(false);
        return;
      }
      getSpring().setTarget(0, {
        ...APPLE_SPRINGS.snappy,
        restDelta: 0.003,
        restSpeed: 0.02,
      });
      const safetyTimer = window.setTimeout(() => {
        if (closingRef.current) {
          progressRef.current = 0;
          setMounted(false);
        }
      }, 260);
      return () => window.clearTimeout(safetyTimer);
    }
  }, [getSpring, mounted, renderPopoverTransform, showPopover]);

  useLayoutEffect(() => {
    if (!mounted || !showPopover) return;
    const anchored = computeAnchoredOrigin(triggerBoxRef.current, popoverRef.current);
    originRef.current = anchored.transformOrigin || "50% 0%";

    if (prefersReducedMotion()) {
      progressRef.current = 1;
      getSpring().jump(1, 0);
      renderPopoverTransform();
      return;
    }

    renderPopoverTransform();
    getSpring().setTarget(1, {
      ...APPLE_SPRINGS.snappy,
      restDelta: 0.002,
      restSpeed: 0.01,
    });
  }, [getSpring, mounted, renderPopoverTransform, showPopover]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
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

  const dismissSpotlight = useCallback(() => {
    closingRef.current = true;
    progressRef.current = 0;
    springRef.current?.stop();
    setOpen(false);
    setMounted(false);
    inputRef.current?.blur();
    const active = document.activeElement;
    if (active instanceof HTMLElement && containerRef.current?.contains(active)) {
      active.blur();
    }
  }, []);

  useEffect(() => {
    if (!open && !mounted) return;
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "Esc" || e.code === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        dismissSpotlight();
      }
    };
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, [dismissSpotlight, open, mounted]);

  const handleSelectHit = (hit: SearchHit) => {
    triggerHaptic("selection");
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
    if (e.key === "Escape" || e.key === "Esc" || e.code === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      dismissSpotlight();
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

  const flatIndexOf = (id: string) => results.flat.findIndex((item) => item.id === id);

  return (
    <div
      ref={containerRef}
      className="relative order-3 w-full sm:order-2 sm:flex-1 sm:max-w-[400px] sm:mx-auto min-w-0"
    >
      <div
        ref={triggerBoxRef}
        className={`flex items-center gap-2.5 h-[40px] sm:h-[42px] px-3.5 rounded-full border transition-all duration-150 ${
          open
            ? "bg-paper-elevated border-[#0071E3] ring-[3px] ring-[#0071E3]/18 shadow-sm"
            : "bg-paper-subtle border-transparent hover:border-rule focus-within:bg-paper-elevated focus-within:border-[#0071E3] focus-within:ring-[3px] focus-within:ring-[#0071E3]/18 focus-within:shadow-sm"
        }`}
      >
        <Search className="w-4 h-4 text-ink-muted shrink-0" />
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
          placeholder="Search items, bills, customers"
          aria-label="Search items, bills, customers"
          aria-expanded={showPopover}
          aria-controls="global-spotlight-results"
          className="min-w-0 flex-1 bg-transparent type-subheadline text-ink placeholder:text-ink-muted focus:outline-none"
        />
        {hasQuery ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            className="apple-pressable apple-hit-target apple-focus-ring p-1 rounded-full text-ink-muted hover:text-ink hover:bg-paper-subtle/80"
            aria-label="Clear search"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <kbd className="hidden md:inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-paper-elevated/90 border border-rule text-[11px] leading-none font-mono text-ink-muted shrink-0">
            ctr+k
          </kbd>
        )}
      </div>

      {mounted && (
        <div
          id="global-spotlight-results"
          ref={popoverRef}
          role="listbox"
          className="absolute left-0 right-0 top-full mt-2 rounded-[1.125rem] apple-material-sheet overflow-hidden z-50 max-h-[min(70dvh,420px)] overflow-y-auto apple-scroll-fade-y"
          style={{ willChange: "transform, opacity" }}
        >
          {results.flat.length === 0 ? (
            <div className="px-4 py-6 text-center type-footnote text-ink-muted">
              No items, bills, or customers match &ldquo;{query.trim()}&rdquo;.
            </div>
          ) : (
            <div className="p-2.5 space-y-2.5">
              {results.matchedProducts.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 type-caption font-mono uppercase tracking-[0.06em] text-ink-muted apple-vibrancy-muted">
                    Inventory Items
                  </p>
                  <div className="space-y-0.5">
                    {results.matchedProducts.map((prod) => {
                      const idx = flatIndexOf(`p-${prod.id}`);
                      const isActive = idx === activeIdx;
                      return (
                        <button
                          key={prod.id}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          onMouseEnter={() => setActiveIdx(idx)}
                          onClick={() => handleSelectHit({ kind: "product", id: `p-${prod.id}`, product: prod })}
                          className={`w-full min-h-[2.75rem] flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-[0.75rem] text-left apple-pressable apple-focus-ring ${
                            isActive
                              ? "bg-vermilion-soft/90 text-ink"
                              : "hover:bg-paper-subtle/75 text-ink"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-8 h-8 rounded-[0.625rem] bg-vermilion-soft text-vermilion border border-vermilion/20 flex items-center justify-center shrink-0">
                              <Package className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="type-subheadline font-medium text-ink truncate">
                                {prod.name}
                                {prod.sizeLabel ? ` · ${prod.sizeLabel}` : ""}
                              </p>
                              <p className="type-caption text-ink-secondary truncate">
                                {prod.stock} {prod.baseUnit} in stock · {prod.category}
                              </p>
                            </div>
                          </div>
                          <span className="type-subheadline font-mono font-semibold tabular-nums text-ink shrink-0">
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
                  <p className="px-2.5 py-1 type-caption font-mono uppercase tracking-[0.06em] text-ink-muted apple-vibrancy-muted">
                    Bills &amp; Sales
                  </p>
                  <div className="space-y-0.5">
                    {results.matchedSales.map((sale) => {
                      const idx = flatIndexOf(`s-${sale.id}`);
                      const isActive = idx === activeIdx;
                      const summary =
                        sale.items.map((it) => `${it.quantity}× ${it.productName}`).join(", ") ||
                        "Recorded sale";
                      return (
                        <button
                          key={sale.id}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          onMouseEnter={() => setActiveIdx(idx)}
                          onClick={() => handleSelectHit({ kind: "sale", id: `s-${sale.id}`, sale })}
                          className={`w-full min-h-[2.75rem] flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-[0.75rem] text-left apple-pressable apple-focus-ring ${
                            isActive
                              ? "bg-vermilion-soft/90 text-ink"
                              : "hover:bg-paper-subtle/75 text-ink"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-8 h-8 rounded-[0.625rem] bg-sage-soft text-sage border border-sage/20 flex items-center justify-center shrink-0">
                              <ReceiptText className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="type-subheadline font-medium text-ink truncate">
                                {sale.customerName || "Walk-in"} · {formatShortOp(sale.operationId)}
                              </p>
                              <p className="type-caption text-ink-secondary truncate">
                                {summary} · {sale.transactionDate}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="type-subheadline font-mono font-semibold tabular-nums text-ink">
                              {formatINR(sale.totalAmount)}
                            </span>
                            <ArrowUpRight className="w-3.5 h-3.5 text-ink-muted" />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {results.matchedContacts.length > 0 && (
                <div>
                  <p className="px-2.5 py-1 type-caption font-mono uppercase tracking-[0.06em] text-ink-muted apple-vibrancy-muted">
                    Customers &amp; Suppliers
                  </p>
                  <div className="space-y-0.5">
                    {results.matchedContacts.map(({ customer, isSupplier }) => {
                      const idx = flatIndexOf(`c-${customer.id}`);
                      const isActive = idx === activeIdx;
                      return (
                        <button
                          key={customer.id}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          onMouseEnter={() => setActiveIdx(idx)}
                          onClick={() =>
                            handleSelectHit({
                              kind: "customer",
                              id: `c-${customer.id}`,
                              customer,
                              isSupplier,
                            })
                          }
                          className={`w-full min-h-[2.75rem] flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-[0.75rem] text-left apple-pressable apple-focus-ring ${
                            isActive
                              ? "bg-vermilion-soft/90 text-ink"
                              : "hover:bg-paper-subtle/75 text-ink"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-8 h-8 rounded-[0.625rem] bg-ochre-soft text-ochre border border-ochre/20 flex items-center justify-center shrink-0">
                              <Users className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="type-subheadline font-medium text-ink truncate">
                                {customer.name}
                                {isSupplier ? " (Supplier)" : ""}
                              </p>
                              <p className="type-caption text-ink-secondary truncate">
                                {customer.phone || customer.areaNote || "Ledger profile"}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`type-subheadline font-mono font-semibold tabular-nums shrink-0 ${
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
