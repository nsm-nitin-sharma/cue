"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  Plus,
  Minus,
  Mic,
  MicOff,
  Barcode,
  ArrowDownUp,
  Archive,
  Pencil,
  X,
  AlertTriangle,
  MoreHorizontal,
  PackagePlus,
  PackageMinus,
  Check,
} from "lucide-react";
import {
  Amount,
  AppleBadge,
  AppleButton,
  AppleCard,
  AppleInput,
  AppleSegmentedControl,
  AppleSheetModal,
  StatusPill,
} from "@/components/ui/LedgerPrimitives";
import { triggerHaptic } from "@/lib/applePhysics";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { formatINR, formatShortOp } from "@/lib/format";
import type { BaseUnit, Product } from "@/types/cue";

const DEFAULT_CATEGORIES = [
  "Snacks & Instant",
  "Beverages",
  "General",
  "Medicine",
  "Cleaning",
  "Perfume",
  "Dairy & Bakery",
  "Staples",
];

const DEFAULT_VISIBLE_ROWS = 12;

type UnitSegment = "piece" | "packet" | "kg" | "other";

function toUnitSegment(unit: BaseUnit): UnitSegment {
  if (unit === "piece" || unit === "packet" || unit === "kg") return unit;
  return "other";
}

function getStockMeterSteps(stock: number, threshold: number): number {
  if (stock <= 0) return 0;
  const safeThreshold = Math.max(1, threshold);
  const ratio = stock / safeThreshold;
  return Math.max(1, Math.min(5, Math.ceil(ratio * 5)));
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function InventoryView() {
  const {
    products,
    movements,
    addManualProduct,
    updateProduct,
    archiveProduct,
    submitCommand,
    setScannerOpen,
    uiTheme,
  } = useCueWorkspace();
  void uiTheme;

  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("All");
  const [tab, setTab] = useState<"stock" | "movements" | "losses">("stock");
  const [showAll, setShowAll] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const reversedMovementIds = useMemo(
    () =>
      new Set(
        movements
          .filter((m) => m.movementType === "reversal" && m.referenceId)
          .map((m) => m.referenceId as string)
      ),
    [movements]
  );

  const lossMovements = useMemo(
    () =>
      movements.filter(
        (m) =>
          (m.movementType === "damage" || m.movementType === "expiry") &&
          !reversedMovementIds.has(m.id)
      ),
    [movements, reversedMovementIds]
  );

  const damagedCount = lossMovements
    .filter((m) => m.movementType === "damage")
    .reduce((acc, m) => acc + Math.abs(m.quantityDelta), 0);
  const expiredCount = lossMovements
    .filter((m) => m.movementType === "expiry")
    .reduce((acc, m) => acc + Math.abs(m.quantityDelta), 0);
  const lossValue = lossMovements.reduce((acc, m) => {
    const prod = products.find((p) => p.id === m.productId);
    const rate = m.unitCost ?? prod?.costPrice ?? 0;
    return acc + Math.abs(m.quantityDelta) * rate;
  }, 0);

  const lowStockCount = products.filter((p) => p.stock <= p.lowStockThreshold).length;
  const outOfStockCount = products.filter((p) => p.stock <= 0).length;
  const healthyCount = Math.max(0, products.length - lowStockCount);
  const healthyPct =
    products.length > 0 ? Math.min(100, Math.round((healthyCount / products.length) * 100)) : 100;
  const stockValueCost = products.reduce(
    (acc, p) => acc + Math.max(0, p.stock) * p.costPrice,
    0
  );

  const categories = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const p of products) {
      const cat = (p.category || "General").trim();
      if (cat && !seen.has(cat)) {
        seen.add(cat);
        ordered.push(cat);
      }
    }
    return ["All", ...ordered];
  }, [products]);

  const modalCategories = useMemo(() => {
    const set = new Set<string>([...DEFAULT_CATEGORIES]);
    for (const p of products) {
      if (p.category?.trim()) set.add(p.category.trim());
    }
    return Array.from(set);
  }, [products]);

  // Modal state (Add / Edit)
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [modalAnchorEl, setModalAnchorEl] = useState<HTMLElement | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [formSubmitted, setFormSubmitted] = useState(false);

  const [name, setName] = useState("");
  const [sizeLabel, setSizeLabel] = useState("");
  const [category, setCategory] = useState("General");
  const [baseUnit, setBaseUnit] = useState<BaseUnit>("piece");
  const [otherUnit, setOtherUnit] = useState<"box" | "litre">("box");
  const [barcode, setBarcode] = useState("");
  const [aliases, setAliases] = useState("");
  const [costPrice, setCostPrice] = useState("");
  const [sellingPrice, setSellingPrice] = useState("");
  const [stock, setStock] = useState("0");
  const [lowThreshold, setLowThreshold] = useState("5");

  // Inline stock adjustment inside Edit modal
  const [stockActionMode, setStockActionMode] = useState<"none" | "add" | "loss">("none");
  const [stockDeltaQty, setStockDeltaQty] = useState("1");
  const [lossReason, setLossReason] = useState<"damage" | "expiry">("damage");
  const [stockActionBusy, setStockActionBusy] = useState(false);

  // Voice alias dictation & barcode scan helpers
  const [listeningAlias, setListeningAlias] = useState(false);
  const [aliasHint, setAliasHint] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const aliasesInputRef = useRef<HTMLInputElement | null>(null);

  const editingProduct = useMemo(
    () => (editingId ? products.find((p) => p.id === editingId) ?? null : null),
    [editingId, products]
  );

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== "All" && (p.category || "General") !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sizeLabel || "").toLowerCase().includes(q) ||
        p.aliases.some((a) => a.toLowerCase().includes(q)) ||
        p.category.toLowerCase().includes(q) ||
        (p.barcode || "").toLowerCase().includes(q) ||
        p.skuCode.toLowerCase().includes(q)
      );
    });
  }, [products, query, selectedCategory]);

  const needsAttentionProducts = useMemo(
    () => filteredProducts.filter((p) => p.stock <= p.lowStockThreshold),
    [filteredProducts]
  );
  const healthyProducts = useMemo(
    () => filteredProducts.filter((p) => p.stock > p.lowStockThreshold),
    [filteredProducts]
  );

  const { visibleLowStock, visibleHealthy } = useMemo(() => {
    if (showAll || filteredProducts.length <= DEFAULT_VISIBLE_ROWS) {
      return {
        visibleLowStock: needsAttentionProducts,
        visibleHealthy: healthyProducts,
      };
    }
    const lowSlice = needsAttentionProducts.slice(0, DEFAULT_VISIBLE_ROWS);
    const remainingSlots = Math.max(0, DEFAULT_VISIBLE_ROWS - lowSlice.length);
    const healthySlice = healthyProducts.slice(0, remainingSlots);
    return {
      visibleLowStock: lowSlice,
      visibleHealthy: healthySlice,
    };
  }, [filteredProducts.length, healthyProducts, needsAttentionProducts, showAll]);

  const visibleCount = visibleLowStock.length + visibleHealthy.length;

  useEffect(() => {
    if (!openMenuId) return;
    const onDocClick = () => setOpenMenuId(null);
    window.addEventListener("click", onDocClick);
    return () => window.removeEventListener("click", onDocClick);
  }, [openMenuId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncFromUrl = () => {
      const initialQ = new URLSearchParams(window.location.search).get("q");
      if (initialQ) setQuery(initialQ);
    };
    syncFromUrl();
    const onSearchEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      if (typeof detail === "string") setQuery(detail);
    };
    window.addEventListener("cue:inventory-search", onSearchEvent);
    return () => window.removeEventListener("cue:inventory-search", onSearchEvent);
  }, []);

  const stopAliasListening = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setListeningAlias(false);
  };

  const resetForm = () => {
    stopAliasListening();
    setEditingId(null);
    setModalAnchorEl(null);
    setFormSubmitted(false);
    setName("");
    setSizeLabel("");
    setCategory("General");
    setBaseUnit("piece");
    setOtherUnit("box");
    setBarcode("");
    setAliases("");
    setCostPrice("");
    setSellingPrice("");
    setStock("0");
    setLowThreshold("5");
    setStockActionMode("none");
    setStockDeltaQty("1");
    setLossReason("damage");
    setAliasHint(null);
    setShowModal(false);
  };

  const openAddProduct = (trigger?: HTMLElement | null) => {
    resetForm();
    setModalAnchorEl(trigger ?? null);
    setShowModal(true);
  };

  const openEditProduct = (
    p: Product,
    trigger?: HTMLElement | null,
    opts?: { focusAliases?: boolean; initialStockAction?: "none" | "add" | "loss" }
  ) => {
    stopAliasListening();
    setFormSubmitted(false);
    setEditingId(p.id);
    setModalAnchorEl(trigger ?? null);
    setName(p.name);
    setSizeLabel(p.sizeLabel ?? "");
    setCategory(p.category || "General");
    setBaseUnit(p.baseUnit);
    if (p.baseUnit === "litre" || p.baseUnit === "box") {
      setOtherUnit(p.baseUnit);
    }
    setBarcode(p.barcode ?? "");
    setAliases(p.aliases.join(", "));
    setCostPrice(String(p.costPrice));
    setSellingPrice(String(p.sellingPrice));
    setStock(String(p.stock));
    setLowThreshold(String(p.lowStockThreshold));
    setStockActionMode(opts?.initialStockAction ?? "none");
    setStockDeltaQty("1");
    setLossReason("damage");
    setAliasHint(null);
    setShowModal(true);

    if (opts?.focusAliases) {
      setTimeout(() => aliasesInputRef.current?.focus(), 140);
    }
  };

  const handleSayAlias = () => {
    if (typeof window === "undefined") return;
    if (listeningAlias) {
      stopAliasListening();
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setAliasHint("Voice input is unavailable in this browser. Type aliases separated by commas.");
      aliasesInputRef.current?.focus();
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = "en-IN";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const spoken = ev.results?.[0]?.[0]?.transcript?.trim().toLowerCase();
        if (spoken) {
          setAliases((prev) => {
            const existing = prev
              .split(",")
              .map((s) => s.trim().toLowerCase())
              .filter(Boolean);
            if (!existing.includes(spoken)) existing.push(spoken);
            return existing.join(", ");
          });
          setAliasHint(`Added "${spoken}"`);
          triggerHaptic("success");
        }
      };
      rec.onerror = () => {
        setListeningAlias(false);
        setAliasHint("Could not hear clearly. Try again or type the alias.");
      };
      rec.onend = () => {
        setListeningAlias(false);
      };
      recognitionRef.current = rec;
      setListeningAlias(true);
      setAliasHint("Listening… speak a local name for this item");
      rec.start();
    } catch {
      setListeningAlias(false);
      setAliasHint("Could not start microphone. Type aliases separated by commas.");
    }
  };

  const handleScanBarcode = () => {
    triggerHaptic("light");
    barcodeInputRef.current?.focus();
    setScannerOpen(true);
  };

  const handleInlineStockLedgerAction = async () => {
    if (!editingProduct || stockActionMode === "none") return;
    const qty = Number(stockDeltaQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      triggerHaptic("error");
      return;
    }
    setStockActionBusy(true);
    try {
      const unitWord = editingProduct.baseUnit;
      const commandText =
        stockActionMode === "add"
          ? `received ${qty} ${unitWord} ${editingProduct.name}`
          : `${lossReason === "damage" ? "damaged" : "expired"} ${qty} ${unitWord} ${editingProduct.name}`;
      await submitCommand(commandText);
      const nextStock =
        stockActionMode === "add"
          ? (Number(stock) || 0) + qty
          : Math.max(0, (Number(stock) || 0) - qty);
      setStock(String(nextStock));
      setActionMsg(
        stockActionMode === "add"
          ? `Recorded +${qty} ${unitWord} stock for ${editingProduct.name}.`
          : `Recorded ${qty} ${unitWord} ${lossReason} loss for ${editingProduct.name}.`
      );
      setStockActionMode("none");
      setStockDeltaQty("1");
      triggerHaptic("success");
    } finally {
      setStockActionBusy(false);
    }
  };

  const handleReorderClick = (p: Product, trigger?: HTMLElement | null) => {
    triggerHaptic("light");
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("cue:open-reorder", { detail: p }));
    }
    openEditProduct(p, trigger, { initialStockAction: "add" });
  };

  const handleSubmitProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormSubmitted(true);
    if (!name.trim()) {
      triggerHaptic("error");
      return;
    }

    const parsedAliases = aliases
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const thresholdNum = Math.max(0, Number(lowThreshold) || 0);

    if (editingId) {
      await updateProduct(editingId, {
        name: name.trim(),
        category: category.trim() || "General",
        baseUnit,
        costPrice: Number(costPrice) || 0,
        sellingPrice: Number(sellingPrice) || 0,
        lowStockThreshold: thresholdNum,
        sizeLabel: sizeLabel.trim() || undefined,
        barcode: barcode.trim() || undefined,
        aliases: parsedAliases,
      });
      triggerHaptic("success");
      setActionMsg(`Updated ${name.trim()}.`);
    } else {
      addManualProduct({
        skuCode: `SKU-${Math.floor(100 + Math.random() * 899)}`,
        name: name.trim(),
        category: category.trim() || "General",
        baseUnit,
        costPrice: Number(costPrice) || 0,
        sellingPrice: Number(sellingPrice) || 0,
        stock: Math.max(0, Number(stock) || 0),
        lowStockThreshold: thresholdNum,
        sizeLabel: sizeLabel.trim() || undefined,
        barcode: barcode.trim() || undefined,
        aliases: parsedAliases,
      });
      triggerHaptic("success");
      setActionMsg(`Added ${name.trim()} to catalog.`);
    }
    resetForm();
  };

  const costNum = Number(costPrice) || 0;
  const sellingNum = Number(sellingPrice) || 0;
  const unitMargin = sellingNum - costNum;
  const thresholdVal = Math.max(0, Number(lowThreshold) || 0);
  const nameError = formSubmitted && !name.trim() ? "Product name is required." : undefined;

  const renderProductRow = (p: Product, isAttention: boolean) => {
    const steps = getStockMeterSteps(p.stock, p.lowStockThreshold);
    return (
      <tr key={p.id} className="group hover:bg-paper-subtle/40 transition-colors">
        <td className="py-3.5 px-4">
          <div className="min-w-0">
            <p className="text-[0.875rem] font-medium text-ink truncate">{p.name}</p>
            <p className="text-[0.75rem] font-mono text-ink-muted mt-0.5">
              {p.skuCode} · {p.category || "General"}
            </p>
          </div>
        </td>

        <td className="py-3.5 px-4 whitespace-nowrap">
          {p.sizeLabel ? (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[0.75rem] font-mono bg-paper-subtle border border-rule text-ink">
              {p.sizeLabel}
            </span>
          ) : (
            <span className="text-[0.75rem] text-ink-faint">—</span>
          )}
        </td>

        <td className="py-3.5 px-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {p.aliases.length > 0 ? (
              p.aliases.map((al) => (
                <span
                  key={al}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[0.6875rem] font-medium bg-[#EBF4FF] text-[#0071E3] border border-[#0071E3]/15"
                >
                  <Mic className="w-2.5 h-2.5 shrink-0" />
                  <span>{al}</span>
                </span>
              ))
            ) : (
              <button
                type="button"
                onClick={(e) => openEditProduct(p, e.currentTarget, { focusAliases: true })}
                className="text-[0.75rem] text-[#0071E3] hover:underline font-medium apple-focus-ring rounded"
              >
                + Add voice alias
              </button>
            )}

            {p.barcode && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.6875rem] font-mono bg-paper-subtle text-ink-secondary border border-rule">
                <Barcode className="w-2.5 h-2.5 shrink-0 text-ink-muted" />
                <span>{p.barcode}</span>
              </span>
            )}
          </div>
        </td>

        <td className="py-3.5 px-4 text-right whitespace-nowrap">
          <Amount value={p.costPrice} className="text-[0.8125rem] text-ink-secondary" />
        </td>

        <td className="py-3.5 px-4 text-right whitespace-nowrap">
          <Amount value={p.sellingPrice} className="text-[0.8125rem] font-medium text-ink" />
        </td>

        <td className="py-3.5 px-4 text-right whitespace-nowrap">
          <div className="inline-flex items-center justify-end gap-2.5">
            {isAttention && (
              <span
                className="inline-flex items-center gap-0.5"
                aria-label={`Stock level ${steps} of 5`}
              >
                {[1, 2, 3, 4, 5].map((idx) => (
                  <span
                    key={idx}
                    className={`w-1.5 h-3 rounded-full ${
                      idx <= steps ? "bg-[#E07A22]" : "bg-[#E5E5EA]"
                    }`}
                  />
                ))}
              </span>
            )}
            <span
              className={`font-mono tabular-nums text-[0.8125rem] font-semibold ${
                p.stock <= 0
                  ? "text-crimson"
                  : isAttention
                    ? "text-[#B25E09]"
                    : "text-ink"
              }`}
            >
              {p.stock}{" "}
              <span className="text-[0.75rem] font-normal text-ink-muted">{p.baseUnit}</span>
            </span>
          </div>
        </td>

        <td className="py-3.5 px-4 text-right whitespace-nowrap">
          <div className="relative inline-flex items-center justify-end gap-1">
            {isAttention && (
              <button
                type="button"
                onClick={(e) => handleReorderClick(p, e.currentTarget)}
                className="inline-flex items-center px-3 py-1 rounded-full text-[0.75rem] font-medium bg-[#FFF4EC] hover:bg-[#FFE8D6] text-[#B25E09] border border-[#F0C8A0] transition-colors apple-pressable apple-focus-ring mr-1"
              >
                Order
              </button>
            )}

            <button
              type="button"
              onClick={(e) => openEditProduct(p, e.currentTarget)}
              title={`Edit ${p.name}`}
              aria-label={`Edit ${p.name}`}
              className="w-8 h-8 rounded-full inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-paper-subtle transition-colors apple-pressable apple-focus-ring"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setOpenMenuId((cur) => (cur === p.id ? null : p.id));
              }}
              title={`More actions for ${p.name}`}
              aria-label={`More actions for ${p.name}`}
              className="w-8 h-8 rounded-full inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-paper-subtle transition-colors apple-pressable apple-focus-ring"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {openMenuId === p.id && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-9 z-30 w-44 rounded-xl bg-paper-elevated border border-rule shadow-lg py-1 text-left"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    setOpenMenuId(null);
                    openEditProduct(p, e.currentTarget);
                  }}
                  className="w-full px-3 py-2 text-[0.8125rem] text-ink hover:bg-paper-subtle flex items-center gap-2"
                >
                  <Pencil className="w-3.5 h-3.5 text-ink-muted" />
                  <span>Edit product</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    setOpenMenuId(null);
                    openEditProduct(p, e.currentTarget, { initialStockAction: "add" });
                  }}
                  className="w-full px-3 py-2 text-[0.8125rem] text-ink hover:bg-paper-subtle flex items-center gap-2"
                >
                  <PackagePlus className="w-3.5 h-3.5 text-sage" />
                  <span>Add stock</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    setOpenMenuId(null);
                    openEditProduct(p, e.currentTarget, { initialStockAction: "loss" });
                  }}
                  className="w-full px-3 py-2 text-[0.8125rem] text-ink hover:bg-paper-subtle flex items-center gap-2"
                >
                  <PackageMinus className="w-3.5 h-3.5 text-[#B25E09]" />
                  <span>Record loss</span>
                </button>
                <div className="my-1 border-t border-rule" />
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenuId(null);
                    triggerHaptic("warning");
                    archiveProduct(p.id);
                    setActionMsg(`Archived ${p.name}.`);
                  }}
                  className="w-full px-3 py-2 text-[0.8125rem] text-crimson hover:bg-crimson-soft/60 flex items-center gap-2"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>Archive product</span>
                </button>
              </div>
            )}
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
      <div className="max-w-[1360px] mx-auto space-y-5">
        {/* 4 Separate White Stat Boxes */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-paper-elevated border border-rule rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(29,29,31,0.04)] flex flex-col justify-between min-h-[6.5rem]">
            <p className="text-[0.75rem] font-medium text-ink-secondary">Catalog</p>
            <p className="text-[1.625rem] sm:text-[1.75rem] leading-tight font-semibold tracking-[-0.025em] tabular-nums text-ink mt-1">
              {products.length}{" "}
              <span className="text-[0.9375rem] font-normal text-ink-secondary">
                {products.length === 1 ? "item" : "items"}
              </span>
            </p>
            <p className="text-[0.75rem] text-ink-muted mt-1.5 truncate">
              {movements.length} recorded stock movements
            </p>
          </div>

          <div className="bg-paper-elevated border border-rule rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(29,29,31,0.04)] flex flex-col justify-between min-h-[6.5rem]">
            <p className="text-[0.75rem] font-medium text-ink-secondary">Healthy stock</p>
            <p className="text-[1.625rem] sm:text-[1.75rem] leading-tight font-semibold tracking-[-0.025em] tabular-nums text-sage mt-1">
              {healthyCount}
            </p>
            <div className="mt-2 space-y-1.5">
              <div className="h-1.5 w-full rounded-full bg-paper-subtle overflow-hidden">
                <div
                  className="h-full rounded-full bg-sage transition-all"
                  style={{ width: `${healthyPct}%` }}
                />
              </div>
              <p className="text-[0.75rem] text-ink-muted truncate">
                Above low-stock alert threshold
              </p>
            </div>
          </div>

          <div className="bg-paper-elevated border border-rule rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(29,29,31,0.04)] flex flex-col justify-between min-h-[6.5rem]">
            <p className="text-[0.75rem] font-medium text-ink-secondary">Low stock alerts</p>
            <p
              className={`text-[1.625rem] sm:text-[1.75rem] leading-tight font-semibold tracking-[-0.025em] tabular-nums mt-1 ${
                lowStockCount > 0 ? "text-[#B25E09]" : "text-sage"
              }`}
            >
              {lowStockCount}{" "}
              <span className="text-[0.9375rem] font-normal">
                {lowStockCount === 1 ? "item" : "items"}
              </span>
            </p>
            <p className="text-[0.75rem] text-ink-muted mt-1.5 truncate">
              {outOfStockCount} out · {Math.max(0, lowStockCount - outOfStockCount)} running low
            </p>
          </div>

          <div className="bg-paper-elevated border border-rule rounded-2xl p-4 sm:p-5 shadow-[0_1px_2px_rgba(29,29,31,0.04)] flex flex-col justify-between min-h-[6.5rem]">
            <p className="text-[0.75rem] font-medium text-ink-secondary">Stock value (cost)</p>
            <Amount
              value={stockValueCost}
              className="text-[1.625rem] sm:text-[1.75rem] leading-tight font-semibold tracking-[-0.025em] text-ink mt-1 block"
            />
            <p className="text-[0.75rem] text-ink-muted mt-1.5 truncate">
              {lossMovements.length} damaged / expired loss
            </p>
          </div>
        </section>

        {/* Header & View Switcher */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5">
          <div>
            <h1 className="text-[1.75rem] font-semibold tracking-[-0.025em] text-ink">
              Inventory
            </h1>
            <p className="text-[0.875rem] text-ink-secondary mt-0.5">
              Voice aliases, stock thresholds and an immutable ledger of every movement.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="overflow-x-auto no-scrollbar max-w-full">
              <AppleSegmentedControl
                ariaLabel="Inventory views"
                value={tab}
                onChange={setTab}
                options={[
                  { value: "stock", label: "Stock", badge: products.length },
                  {
                    value: "movements",
                    label: "Movements",
                    badge: movements.length,
                    icon: <ArrowDownUp className="w-3.5 h-3.5" />,
                  },
                  {
                    value: "losses",
                    label: "Losses",
                    badge: lossMovements.length,
                    icon: <AlertTriangle className="w-3.5 h-3.5" />,
                  },
                ]}
              />
            </div>

            <button
              type="button"
              onClick={(e) => openAddProduct(e.currentTarget)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#1D1D1F] hover:bg-[#1D1D1F]/90 text-white px-4 py-2 text-[0.8125rem] font-medium shadow-sm apple-pressable apple-focus-ring"
            >
              <Plus className="w-4 h-4" />
              <span>Add product</span>
            </button>
          </div>
        </div>

        {actionMsg && (
          <div className="rounded-xl bg-paper-elevated border border-rule px-4 py-2.5 flex items-center justify-between gap-3 text-[0.8125rem] text-ink-secondary shadow-sm">
            <span>{actionMsg}</span>
            <button
              type="button"
              onClick={() => setActionMsg(null)}
              className="text-[0.75rem] font-medium text-ink-muted hover:text-ink"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Centered Blurred Edit / New Product Modal */}
        <AppleSheetModal
          open={showModal}
          onClose={resetForm}
          anchorEl={modalAnchorEl}
          variant="dialog"
          maxWidthClass="max-w-2xl"
          ariaLabel={editingId ? "Edit product" : "New product"}
        >
          <form onSubmit={handleSubmitProduct} noValidate className="bg-[#F5F5F7] rounded-[inherit]">
            {/* Modal Header */}
            <div className="px-5 pt-5 pb-4 sm:px-6 sm:pt-6 flex items-start justify-between gap-3 border-b border-rule/80 bg-paper-elevated/90 rounded-t-[inherit]">
              <div className="min-w-0">
                <p className="text-[0.75rem] font-medium text-ink-secondary">
                  {editingId ? "Edit product" : "New product"}
                </p>
                <h2 className="text-[1.375rem] font-semibold tracking-[-0.02em] text-ink mt-0.5 truncate">
                  {editingId ? name.trim() || editingProduct?.name || "Product" : name.trim() || "Add a product"}
                </h2>
                <p className="text-[0.75rem] font-mono text-ink-muted mt-0.5">
                  {editingId && editingProduct
                    ? `${editingProduct.skuCode} · made by Cue`
                    : "Cue creates the SKU for you"}
                </p>
              </div>
              <button
                type="button"
                onClick={resetForm}
                aria-label="Close product modal"
                className="w-8 h-8 rounded-full bg-paper-subtle hover:bg-paper-wash text-ink-secondary hover:text-ink inline-flex items-center justify-center transition-colors apple-pressable apple-focus-ring shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4">
              {/* Basics Section */}
              <div className="space-y-1.5">
                <p className="px-1 text-[0.75rem] font-medium text-ink-secondary">Basics</p>
                <div className="bg-paper-elevated border border-rule rounded-2xl p-4 space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <AppleInput
                      label="Name"
                      type="text"
                      required
                      autoFocus
                      placeholder="e.g. Maggi Masala"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      error={nameError}
                      containerClassName="sm:col-span-6"
                    />
                    <AppleInput
                      label="Size"
                      type="text"
                      placeholder="e.g. 70g, 500ml"
                      value={sizeLabel}
                      onChange={(e) => setSizeLabel(e.target.value)}
                      className="font-mono"
                      containerClassName="sm:col-span-3"
                    />
                    <div className="space-y-1.5 sm:col-span-3">
                      <label
                        htmlFor="inv-category-select"
                        className="block text-[0.75rem] font-medium tracking-[0.008em] text-ink-secondary"
                      >
                        Category
                      </label>
                      <select
                        id="inv-category-select"
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="w-full min-h-[2.5rem] px-3 rounded-[0.75rem] bg-paper-elevated/90 border border-rule-strong text-[0.875rem] text-ink focus:outline-none focus:border-vermilion focus:ring-2 focus:ring-vermilion-ring"
                      >
                        {modalCategories.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[0.75rem] font-medium text-ink-secondary">Unit</span>
                    <div className="flex items-center gap-2">
                      <AppleSegmentedControl<UnitSegment>
                        ariaLabel="Base unit"
                        size="sm"
                        value={toUnitSegment(baseUnit)}
                        onChange={(seg) => {
                          if (seg === "other") {
                            setBaseUnit(otherUnit);
                          } else {
                            setBaseUnit(seg);
                          }
                        }}
                        options={[
                          { value: "piece", label: "piece" },
                          { value: "packet", label: "packet" },
                          { value: "kg", label: "kg" },
                          { value: "other", label: "other" },
                        ]}
                      />
                      {toUnitSegment(baseUnit) === "other" && (
                        <select
                          aria-label="Other unit type"
                          value={otherUnit}
                          onChange={(e) => {
                            const next = e.target.value as "box" | "litre";
                            setOtherUnit(next);
                            setBaseUnit(next);
                          }}
                          className="h-8 px-2.5 rounded-lg bg-paper-subtle border border-rule text-[0.75rem] font-medium text-ink focus:outline-none"
                        >
                          <option value="box">box</option>
                          <option value="litre">litre</option>
                        </select>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* How you find it Section */}
              <div className="space-y-1.5">
                <p className="px-1 text-[0.75rem] font-medium text-ink-secondary">How you find it</p>
                <div className="bg-paper-elevated border border-rule rounded-2xl p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <AppleInput
                      ref={barcodeInputRef}
                      label="Barcode"
                      type="text"
                      placeholder="Scan or enter EAN/UPC"
                      value={barcode}
                      onChange={(e) => setBarcode(e.target.value)}
                      className="font-mono"
                      rightSlot={
                        <button
                          type="button"
                          onClick={handleScanBarcode}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[0.75rem] font-medium bg-paper-subtle hover:bg-paper-wash text-ink border border-rule transition-colors"
                        >
                          <Barcode className="w-3.5 h-3.5" />
                          <span>Scan</span>
                        </button>
                      }
                    />

                    <AppleInput
                      ref={aliasesInputRef}
                      label="Voice aliases"
                      type="text"
                      placeholder="chhoti maggi, yellow maggi"
                      value={aliases}
                      onChange={(e) => setAliases(e.target.value)}
                      hint={aliasHint ?? undefined}
                      rightSlot={
                        <button
                          type="button"
                          onClick={handleSayAlias}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[0.75rem] font-medium border transition-colors ${
                            listeningAlias
                              ? "bg-crimson-soft text-crimson border-crimson/25"
                              : "bg-[#EBF4FF] hover:bg-[#DCEEFF] text-[#0071E3] border-[#0071E3]/20"
                          }`}
                        >
                          {listeningAlias ? (
                            <>
                              <MicOff className="w-3.5 h-3.5" />
                              <span>Stop</span>
                            </>
                          ) : (
                            <>
                              <Mic className="w-3.5 h-3.5" />
                              <span>Say it</span>
                            </>
                          )}
                        </button>
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Price (left) + Stock (right) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <p className="px-1 text-[0.75rem] font-medium text-ink-secondary">Price</p>
                  <div className="bg-paper-elevated border border-rule rounded-2xl p-4 space-y-3 h-[calc(100%-1.5rem)] flex flex-col justify-between">
                    <div className="grid grid-cols-2 gap-2.5">
                      <AppleInput
                        label="Cost (₹)"
                        type="number"
                        min="0"
                        step="any"
                        placeholder="0"
                        value={costPrice}
                        onChange={(e) => setCostPrice(e.target.value)}
                        className="font-mono tabular-nums"
                      />
                      <AppleInput
                        label="Selling (₹)"
                        type="number"
                        min="0"
                        step="any"
                        placeholder="0"
                        value={sellingPrice}
                        onChange={(e) => setSellingPrice(e.target.value)}
                        className="font-mono tabular-nums"
                      />
                    </div>
                    <p
                      className={`text-[0.75rem] font-medium ${
                        unitMargin >= 0 ? "text-sage" : "text-crimson"
                      }`}
                    >
                      {formatINR(unitMargin)} profit on every {baseUnit}
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="px-1 text-[0.75rem] font-medium text-ink-secondary">Stock</p>
                  <div className="bg-paper-elevated border border-rule rounded-2xl p-4 space-y-3 h-[calc(100%-1.5rem)] flex flex-col justify-between">
                    {editingId ? (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-[0.75rem] text-ink-secondary">In stock</p>
                            <p className="text-[1.25rem] font-semibold font-mono tabular-nums text-ink">
                              {stock}{" "}
                              <span className="text-[0.8125rem] font-normal text-ink-muted">
                                {baseUnit}
                              </span>
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setStockActionMode((m) => (m === "add" ? "none" : "add"))
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[0.75rem] font-medium border transition-colors ${
                                stockActionMode === "add"
                                  ? "bg-sage text-white border-sage"
                                  : "bg-sage-soft text-sage border-sage/20 hover:bg-sage/15"
                              }`}
                            >
                              <PackagePlus className="w-3.5 h-3.5" />
                              <span>Add stock</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setStockActionMode((m) => (m === "loss" ? "none" : "loss"))
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[0.75rem] font-medium border transition-colors ${
                                stockActionMode === "loss"
                                  ? "bg-[#B25E09] text-white border-[#B25E09]"
                                  : "bg-[#FFF4EC] text-[#B25E09] border-[#F0C8A0] hover:bg-[#FFE8D6]"
                              }`}
                            >
                              <PackageMinus className="w-3.5 h-3.5" />
                              <span>Record loss</span>
                            </button>
                          </div>
                        </div>

                        {stockActionMode !== "none" && (
                          <div className="rounded-xl bg-paper-subtle/70 border border-rule p-2.5 space-y-2">
                            {stockActionMode === "loss" && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setLossReason("damage")}
                                  className={`px-2.5 py-1 rounded-full text-[0.75rem] font-medium border ${
                                    lossReason === "damage"
                                      ? "bg-crimson text-white border-crimson"
                                      : "bg-paper-elevated text-ink-secondary border-rule"
                                  }`}
                                >
                                  Damaged
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setLossReason("expiry")}
                                  className={`px-2.5 py-1 rounded-full text-[0.75rem] font-medium border ${
                                    lossReason === "expiry"
                                      ? "bg-[#B25E09] text-white border-[#B25E09]"
                                      : "bg-paper-elevated text-ink-secondary border-rule"
                                  }`}
                                >
                                  Expired
                                </button>
                              </div>
                            )}
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min="1"
                                step="any"
                                value={stockDeltaQty}
                                onChange={(e) => setStockDeltaQty(e.target.value)}
                                aria-label="Stock quantity"
                                className="w-20 h-8 px-2.5 rounded-lg bg-paper-elevated border border-rule-strong font-mono text-[0.8125rem] text-ink focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={stockActionBusy}
                                onClick={handleInlineStockLedgerAction}
                                className="inline-flex items-center gap-1 px-3 h-8 rounded-lg bg-[#1D1D1F] text-white text-[0.75rem] font-medium disabled:opacity-50"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>{stockActionBusy ? "Saving…" : "Confirm"}</span>
                              </button>
                            </div>
                          </div>
                        )}

                        <p className="text-[0.75rem] text-ink-muted leading-snug">
                          Stock is never overwritten. Every change goes into the ledger.
                        </p>
                      </>
                    ) : (
                      <>
                        <AppleInput
                          label="Opening stock"
                          type="number"
                          min="0"
                          step="any"
                          placeholder="0"
                          value={stock}
                          onChange={(e) => setStock(e.target.value)}
                          className="font-mono tabular-nums"
                        />
                        <p className="text-[0.75rem] text-ink-muted leading-snug">
                          Recorded as your opening balance in the stock ledger.
                        </p>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Low-stock alert Stepper */}
              <div className="bg-paper-elevated border border-rule rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[0.875rem] font-medium text-ink">Low-stock alert</p>
                  <p className="text-[0.75rem] text-ink-muted">
                    Highlight when stock drops to or below this level
                  </p>
                </div>
                <div className="inline-flex items-center gap-1 rounded-full bg-paper-subtle border border-rule p-1">
                  <button
                    type="button"
                    aria-label="Decrease low-stock alert"
                    onClick={() => setLowThreshold(String(Math.max(0, thresholdVal - 1)))}
                    className="w-7 h-7 rounded-full bg-paper-elevated hover:bg-paper-wash text-ink inline-flex items-center justify-center shadow-sm apple-pressable"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-10 text-center font-mono tabular-nums text-[0.875rem] font-semibold text-ink">
                    {thresholdVal}
                  </span>
                  <button
                    type="button"
                    aria-label="Increase low-stock alert"
                    onClick={() => setLowThreshold(String(thresholdVal + 1))}
                    className="w-7 h-7 rounded-full bg-paper-elevated hover:bg-paper-wash text-ink inline-flex items-center justify-center shadow-sm apple-pressable"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-4 sm:px-6 border-t border-rule/80 bg-paper-elevated/90 rounded-b-[inherit] flex flex-wrap items-center justify-between gap-3">
              {editingId && editingProduct ? (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("warning");
                    archiveProduct(editingProduct.id);
                    setActionMsg(`Archived ${editingProduct.name}.`);
                    resetForm();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[0.8125rem] font-medium text-crimson hover:bg-crimson-soft transition-colors apple-pressable"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>Archive product</span>
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <AppleButton variant="secondary" size="md" onClick={resetForm}>
                  Cancel
                </AppleButton>
                <button
                  type="submit"
                  className="inline-flex items-center justify-center rounded-full bg-[#1D1D1F] hover:bg-[#1D1D1F]/90 text-white px-5 py-2 text-[0.8125rem] font-medium shadow-sm apple-pressable apple-focus-ring"
                >
                  {editingId ? "Save changes" : "Add product"}
                </button>
              </div>
            </div>
          </form>
        </AppleSheetModal>

        {tab === "stock" ? (
          <div className="space-y-3.5">
            {/* Search & Category Pills */}
            <div className="space-y-2.5">
              <AppleInput
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter by product, size, alias or category"
                leftIcon={<Search className="w-4 h-4" />}
                rightSlot={
                  query ? (
                    <AppleButton
                      variant="ghost"
                      size="sm"
                      hitPadding
                      onClick={() => setQuery("")}
                    >
                      Clear
                    </AppleButton>
                  ) : undefined
                }
              />

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {categories.map((cat) => {
                  const active = selectedCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        triggerHaptic("selection");
                        setSelectedCategory(cat);
                      }}
                      className={`px-3 py-1.5 rounded-full text-[0.75rem] font-medium whitespace-nowrap transition-colors apple-pressable ${
                        active
                          ? "bg-[#1D1D1F] text-white shadow-sm"
                          : "bg-paper-elevated border border-rule text-ink-secondary hover:text-ink"
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mobile & Tablet Card Layout (<1024px) */}
            <div className="space-y-3 lg:hidden">
              {filteredProducts.length === 0 && (
                <AppleCard
                  variant="elevated"
                  padding="lg"
                  className="text-center type-subheadline text-ink-muted"
                >
                  No products match your filter.
                </AppleCard>
              )}

              {visibleLowStock.length > 0 && (
                <div className="space-y-2.5">
                  <div className="px-3.5 py-2 rounded-xl bg-[#FFF4EC] border border-[#F5DFC8] flex items-center justify-between">
                    <span className="text-[0.75rem] font-semibold text-[#B25E09]">
                      Needs attention · {needsAttentionProducts.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {visibleLowStock.map((p) => {
                      const steps = getStockMeterSteps(p.stock, p.lowStockThreshold);
                      return (
                        <AppleCard key={p.id} variant="elevated" padding="md" className="space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="type-headline text-ink truncate">{p.name}</h3>
                                {p.sizeLabel && (
                                  <span className="px-2 py-0.5 rounded-md text-[0.75rem] font-mono bg-paper-subtle border border-rule text-ink">
                                    {p.sizeLabel}
                                  </span>
                                )}
                              </div>
                              <p className="text-[0.75rem] font-mono text-ink-muted mt-0.5">
                                {p.skuCode} · {p.category}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => handleReorderClick(p, e.currentTarget)}
                              className="px-3 py-1 rounded-full text-[0.75rem] font-medium bg-[#FFF4EC] text-[#B25E09] border border-[#F0C8A0] shrink-0"
                            >
                              Order
                            </button>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {p.aliases.length > 0 ? (
                              p.aliases.map((al) => (
                                <span
                                  key={al}
                                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[0.6875rem] font-medium bg-[#EBF4FF] text-[#0071E3] border border-[#0071E3]/15"
                                >
                                  <Mic className="w-2.5 h-2.5" />
                                  {al}
                                </span>
                              ))
                            ) : (
                              <button
                                type="button"
                                onClick={(e) =>
                                  openEditProduct(p, e.currentTarget, { focusAliases: true })
                                }
                                className="text-[0.75rem] text-[#0071E3] hover:underline font-medium"
                              >
                                + Add voice alias
                              </button>
                            )}
                            {p.barcode && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.6875rem] font-mono bg-paper-subtle text-ink-secondary border border-rule">
                                <Barcode className="w-2.5 h-2.5" />
                                {p.barcode}
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-rule items-end">
                            <div>
                              <p className="text-[0.75rem] text-ink-muted">Cost</p>
                              <Amount value={p.costPrice} className="text-[0.875rem] text-ink-secondary" />
                            </div>
                            <div>
                              <p className="text-[0.75rem] text-ink-muted">Selling</p>
                              <Amount value={p.sellingPrice} className="text-[0.875rem] font-semibold text-ink" />
                            </div>
                            <div className="text-right">
                              <div className="inline-flex items-center gap-0.5 mb-0.5">
                                {[1, 2, 3, 4, 5].map((idx) => (
                                  <span
                                    key={idx}
                                    className={`w-1.5 h-2.5 rounded-full ${
                                      idx <= steps ? "bg-[#E07A22]" : "bg-[#E5E5EA]"
                                    }`}
                                  />
                                ))}
                              </div>
                              <p className="text-[0.875rem] font-mono tabular-nums font-semibold text-[#B25E09]">
                                {p.stock}{" "}
                                <span className="text-[0.75rem] font-normal text-ink-muted">
                                  {p.baseUnit}
                                </span>
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center justify-end gap-2 pt-1">
                            <AppleButton
                              variant="secondary"
                              size="sm"
                              hitPadding
                              onClick={(e) => openEditProduct(p, e.currentTarget)}
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </AppleButton>
                          </div>
                        </AppleCard>
                      );
                    })}
                  </div>
                </div>
              )}

              {visibleHealthy.length > 0 && (
                <div className="space-y-2.5">
                  <div className="px-1 text-[0.75rem] font-medium text-ink-secondary">
                    All products
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {visibleHealthy.map((p) => (
                      <AppleCard key={p.id} variant="elevated" padding="md" className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="type-headline text-ink truncate">{p.name}</h3>
                              {p.sizeLabel && (
                                <span className="px-2 py-0.5 rounded-md text-[0.75rem] font-mono bg-paper-subtle border border-rule text-ink">
                                  {p.sizeLabel}
                                </span>
                              )}
                            </div>
                            <p className="text-[0.75rem] font-mono text-ink-muted mt-0.5">
                              {p.skuCode} · {p.category}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => openEditProduct(p, e.currentTarget)}
                            aria-label={`Edit ${p.name}`}
                            className="w-8 h-8 rounded-full inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-paper-subtle"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {p.aliases.length > 0 ? (
                            p.aliases.map((al) => (
                              <span
                                key={al}
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[0.6875rem] font-medium bg-[#EBF4FF] text-[#0071E3] border border-[#0071E3]/15"
                              >
                                <Mic className="w-2.5 h-2.5" />
                                {al}
                              </span>
                            ))
                          ) : (
                            <button
                              type="button"
                              onClick={(e) =>
                                openEditProduct(p, e.currentTarget, { focusAliases: true })
                              }
                              className="text-[0.75rem] text-[#0071E3] hover:underline font-medium"
                            >
                              + Add voice alias
                            </button>
                          )}
                          {p.barcode && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.6875rem] font-mono bg-paper-subtle text-ink-secondary border border-rule">
                              <Barcode className="w-2.5 h-2.5" />
                              {p.barcode}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-rule">
                          <div>
                            <p className="text-[0.75rem] text-ink-muted">Cost</p>
                            <Amount value={p.costPrice} className="text-[0.875rem] text-ink-secondary" />
                          </div>
                          <div>
                            <p className="text-[0.75rem] text-ink-muted">Selling</p>
                            <Amount value={p.sellingPrice} className="text-[0.875rem] font-semibold text-ink" />
                          </div>
                          <div className="text-right">
                            <p className="text-[0.75rem] text-ink-muted">In stock</p>
                            <p className="text-[0.875rem] font-mono tabular-nums font-semibold text-ink">
                              {p.stock}{" "}
                              <span className="text-[0.75rem] font-normal text-ink-muted">
                                {p.baseUnit}
                              </span>
                            </p>
                          </div>
                        </div>
                      </AppleCard>
                    ))}
                  </div>
                </div>
              )}

              {filteredProducts.length > 0 && (
                <div className="flex items-center justify-between px-1 pt-1 text-[0.75rem] text-ink-muted">
                  <span>
                    Showing {visibleCount} of {filteredProducts.length}
                  </span>
                  {filteredProducts.length > DEFAULT_VISIBLE_ROWS && (
                    <button
                      type="button"
                      onClick={() => setShowAll((v) => !v)}
                      className="font-medium text-[#0071E3] hover:underline"
                    >
                      {showAll ? "Show less" : "Show all"}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Desktop Table (>=1024px) */}
            <div className="hidden lg:block bg-paper-elevated border border-rule rounded-2xl shadow-[0_1px_2px_rgba(29,29,31,0.04)] overflow-visible">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-rule bg-paper-subtle/60 text-[0.6875rem] font-mono uppercase tracking-[0.06em] text-ink-muted">
                      <th className="py-3 px-4">Product</th>
                      <th className="py-3 px-4">Size</th>
                      <th className="py-3 px-4">Voice aliases &amp; Barcode</th>
                      <th className="py-3 px-4 text-right">Cost</th>
                      <th className="py-3 px-4 text-right">Selling</th>
                      <th className="py-3 px-4 text-right">In stock</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule">
                    {filteredProducts.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-12 px-4 text-center text-[0.875rem] text-ink-muted">
                          No products match your filter.
                        </td>
                      </tr>
                    )}

                    {visibleLowStock.length > 0 && (
                      <tr className="bg-[#FFF4EC] border-b border-[#F5DFC8]">
                        <td colSpan={7} className="py-2 px-4">
                          <span className="text-[0.75rem] font-semibold text-[#B25E09]">
                            Needs attention · {needsAttentionProducts.length}
                          </span>
                        </td>
                      </tr>
                    )}
                    {visibleLowStock.map((p) => renderProductRow(p, true))}

                    {visibleHealthy.length > 0 && (
                      <tr className="bg-paper-subtle/40 border-b border-rule">
                        <td colSpan={7} className="py-2 px-4">
                          <span className="text-[0.75rem] font-medium text-ink-secondary">
                            All products
                          </span>
                        </td>
                      </tr>
                    )}
                    {visibleHealthy.map((p) => renderProductRow(p, false))}
                  </tbody>
                </table>
              </div>

              {filteredProducts.length > 0 && (
                <div className="px-4 py-3 border-t border-rule bg-paper-subtle/30 flex items-center justify-between text-[0.75rem] text-ink-muted rounded-b-2xl">
                  <span>
                    Showing {visibleCount} of {filteredProducts.length}
                  </span>
                  {filteredProducts.length > DEFAULT_VISIBLE_ROWS && (
                    <button
                      type="button"
                      onClick={() => setShowAll((v) => !v)}
                      className="font-medium text-[#0071E3] hover:underline"
                    >
                      {showAll ? "Show less" : "Show all"}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : tab === "movements" ? (
          <>
            {/* Mobile & Tablet Card Layout (<1024px) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 lg:hidden">
              {movements.length === 0 && (
                <AppleCard
                  variant="elevated"
                  padding="lg"
                  className="md:col-span-2 text-center type-subheadline text-ink-muted"
                >
                  No stock movements recorded yet.
                </AppleCard>
              )}
              {movements.map((m) => (
                <AppleCard key={m.id} variant="elevated" padding="md" className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="type-headline text-ink">{m.productName}</p>
                      <p className="type-caption font-mono text-ink-muted">
                        {m.transactionDate} · {formatShortOp(m.operationId)}
                      </p>
                    </div>
                    <span
                      className={`font-mono tabular-nums type-headline ${
                        m.quantityDelta >= 0 ? "text-sage" : "text-crimson"
                      }`}
                    >
                      {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta} {m.unit}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-rule">
                    <StatusPill
                      tone={
                        m.movementType === "receive"
                          ? "sage"
                          : m.movementType === "damage" || m.movementType === "expiry"
                            ? "crimson"
                            : m.movementType === "reversal"
                              ? "ochre"
                              : "neutral"
                      }
                    >
                      {m.movementType}
                    </StatusPill>
                    {m.notes && (
                      <p className="type-footnote text-ink-secondary truncate">{m.notes}</p>
                    )}
                  </div>
                </AppleCard>
              ))}
            </div>

            {/* Desktop Table (>=1024px) */}
            <AppleCard variant="elevated" padding="none" className="hidden lg:block overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-rule bg-paper-subtle/70 type-caption font-mono uppercase tracking-[0.06em] text-ink-muted">
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Product</th>
                      <th className="py-3 px-4">Type</th>
                      <th className="py-3 px-4 text-right">Delta</th>
                      <th className="py-3 px-4">Notes</th>
                      <th className="py-3 px-4 text-right">Op ID</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule type-callout">
                    {movements.map((m) => (
                      <tr key={m.id} className="hover:bg-paper-subtle/40 transition-colors">
                        <td className="py-3 px-4 font-mono type-footnote text-ink-secondary">
                          {m.transactionDate}
                        </td>
                        <td className="py-3 px-4 font-medium text-ink">{m.productName}</td>
                        <td className="py-3 px-4">
                          <StatusPill
                            tone={
                              m.movementType === "receive"
                                ? "sage"
                                : m.movementType === "damage" || m.movementType === "expiry"
                                  ? "crimson"
                                  : m.movementType === "reversal"
                                    ? "ochre"
                                    : "neutral"
                            }
                          >
                            {m.movementType}
                          </StatusPill>
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                            m.quantityDelta >= 0 ? "text-sage" : "text-crimson"
                          }`}
                        >
                          {m.quantityDelta >= 0 ? `+${m.quantityDelta}` : m.quantityDelta} {m.unit}
                        </td>
                        <td className="py-3 px-4 type-footnote text-ink-secondary">{m.notes}</td>
                        <td className="py-3 px-4 text-right font-mono type-caption text-ink-muted">
                          {formatShortOp(m.operationId)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </AppleCard>
          </>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <AppleCard variant="elevated" padding="md">
                <p className="type-caption font-mono uppercase tracking-[0.06em] text-ink-muted">
                  Damaged Units
                </p>
                <p className="type-title-2 type-metric text-crimson mt-1">{damagedCount}</p>
              </AppleCard>
              <AppleCard variant="elevated" padding="md">
                <p className="type-caption font-mono uppercase tracking-[0.06em] text-ink-muted">
                  Expired Units
                </p>
                <p className="type-title-2 type-metric text-ochre mt-1">{expiredCount}</p>
              </AppleCard>
              <AppleCard variant="elevated" padding="md">
                <p className="type-caption font-mono uppercase tracking-[0.06em] text-ink-muted">
                  Estimated Loss Value
                </p>
                <Amount value={lossValue} className="type-title-2 type-metric text-crimson mt-1 block" />
              </AppleCard>
            </div>

            {/* Mobile & Tablet Card Layout (<1024px) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 lg:hidden">
              {lossMovements.length === 0 && (
                <AppleCard
                  variant="elevated"
                  padding="lg"
                  className="md:col-span-2 text-center type-subheadline text-ink-muted"
                >
                  No damaged or expired items logged yet. Speak a damage or expiry note in Cue Console to log losses.
                </AppleCard>
              )}
              {lossMovements.map((m) => (
                <AppleCard key={m.id} variant="elevated" padding="md" className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="type-headline text-ink">{m.productName}</p>
                      <p className="type-caption font-mono text-ink-muted">
                        {m.transactionDate} · {formatShortOp(m.operationId)}
                      </p>
                    </div>
                    <span className="font-mono tabular-nums type-headline text-crimson">
                      {Math.abs(m.quantityDelta)} {m.unit}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-rule">
                    <StatusPill tone={m.movementType === "damage" ? "crimson" : "ochre"}>
                      {m.movementType === "damage" ? "Damaged" : "Expired"}
                    </StatusPill>
                    {m.notes && (
                      <p className="type-footnote text-ink-secondary truncate">{m.notes}</p>
                    )}
                  </div>
                </AppleCard>
              ))}
            </div>

            {/* Desktop Table (>=1024px) */}
            <AppleCard variant="elevated" padding="none" className="hidden lg:block overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-rule bg-paper-subtle/70 type-caption font-mono uppercase tracking-[0.06em] text-ink-muted">
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Product</th>
                      <th className="py-3 px-4">Reason</th>
                      <th className="py-3 px-4 text-right">Qty Lost</th>
                      <th className="py-3 px-4">Notes</th>
                      <th className="py-3 px-4 text-right">Op ID</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule type-callout">
                    {lossMovements.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-10 px-4 text-center type-subheadline text-ink-muted">
                          No damaged or expired items logged yet. Speak a damage or expiry note in Cue Console to log losses.
                        </td>
                      </tr>
                    )}
                    {lossMovements.map((m) => (
                      <tr key={m.id} className="hover:bg-paper-subtle/40 transition-colors">
                        <td className="py-3 px-4 font-mono type-footnote text-ink-secondary">
                          {m.transactionDate}
                        </td>
                        <td className="py-3 px-4 font-medium text-ink">{m.productName}</td>
                        <td className="py-3 px-4">
                          <StatusPill tone={m.movementType === "damage" ? "crimson" : "ochre"}>
                            {m.movementType === "damage" ? "Damaged" : "Expired"}
                          </StatusPill>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-crimson">
                          {Math.abs(m.quantityDelta)} {m.unit}
                        </td>
                        <td className="py-3 px-4 type-footnote text-ink-secondary">{m.notes}</td>
                        <td className="py-3 px-4 text-right font-mono type-caption text-ink-muted">
                          {formatShortOp(m.operationId)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </AppleCard>
          </div>
        )}
      </div>
    </div>
  );
}
