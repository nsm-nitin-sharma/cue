"use client";

import React, { useEffect, useState } from "react";
import { Search, Plus, Tag, ArrowDownUp, Archive, Pencil, X, AlertTriangle } from "lucide-react";
import { StatusPill, Amount } from "@/components/ui/LedgerPrimitives";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { formatINR, formatShortOp } from "@/lib/format";
import type { BaseUnit, Product } from "@/types/cue";

export function InventoryView() {
  const { products, movements, addManualProduct, updateProduct, archiveProduct, uiTheme } =
    useCueWorkspace();
  const isConsole = uiTheme === "console";

  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"stock" | "movements" | "losses">("stock");

  const reversedMovementIds = new Set(
    movements
      .filter((m) => m.movementType === "reversal" && m.referenceId)
      .map((m) => m.referenceId as string)
  );
  const lossMovements = movements.filter(
    (m) => (m.movementType === "damage" || m.movementType === "expiry") && !reversedMovementIds.has(m.id)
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
  const healthyCount = products.length - lowStockCount;
  const stockValueCost = products.reduce((acc, p) => acc + Math.max(0, p.stock) * p.costPrice, 0);

  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [baseUnit, setBaseUnit] = useState<BaseUnit>("piece");
  const [costPrice, setCostPrice] = useState("");
  const [sellingPrice, setSellingPrice] = useState("");
  const [stock, setStock] = useState("");
  const [lowThreshold, setLowThreshold] = useState("");
  const [sizeLabel, setSizeLabel] = useState("");
  const [aliases, setAliases] = useState("");

  const filteredProducts = products.filter(
    (p) =>
      p.name.toLowerCase().includes(query.toLowerCase()) ||
      (p.sizeLabel || "").toLowerCase().includes(query.toLowerCase()) ||
      p.aliases.some((a) => a.toLowerCase().includes(query.toLowerCase())) ||
      p.category.toLowerCase().includes(query.toLowerCase())
  );

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setCategory("");
    setBaseUnit("piece");
    setCostPrice("");
    setSellingPrice("");
    setStock("");
    setLowThreshold("");
    setSizeLabel("");
    setAliases("");
    setShowAdd(false);
  };

  const openEditProduct = (p: Product) => {
    setEditingId(p.id);
    setName(p.name);
    setCategory(p.category);
    setBaseUnit(p.baseUnit);
    setCostPrice(String(p.costPrice));
    setSellingPrice(String(p.sellingPrice));
    setStock(String(p.stock));
    setLowThreshold(String(p.lowStockThreshold));
    setSizeLabel(p.sizeLabel ?? "");
    setAliases(p.aliases.join(", "));
    setShowAdd(true);
  };

  useEffect(() => {
    if (!showAdd || !editingId) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") resetForm();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showAdd, editingId]);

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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const parsedAliases = aliases
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (editingId) {
      await updateProduct(editingId, {
        name: name.trim(),
        category: category.trim() || "General",
        baseUnit,
        costPrice: Number(costPrice) || 0,
        sellingPrice: Number(sellingPrice) || 0,
        stock: Number(stock) || 0,
        lowStockThreshold: Number(lowThreshold) || 5,
        sizeLabel: sizeLabel.trim() || undefined,
        aliases: parsedAliases,
      });
      setActionMsg(`Updated ${name.trim()}.`);
    } else {
      addManualProduct({
        skuCode: `SKU-${Math.floor(100 + Math.random() * 899)}`,
        name: name.trim(),
        category: category.trim() || "General",
        baseUnit,
        costPrice: Number(costPrice) || 0,
        sellingPrice: Number(sellingPrice) || 0,
        stock: Number(stock) || 0,
        lowStockThreshold: Number(lowThreshold) || 5,
        sizeLabel: sizeLabel.trim() || undefined,
        aliases: parsedAliases,
      });
    }
    resetForm();
  };

  const productFormCard = (
    <form
      onSubmit={handleCreate}
      onClick={(e) => e.stopPropagation()}
      className={`bg-paper-elevated border border-rule-strong rounded-2xl p-5 shadow-slip grid grid-cols-1 sm:grid-cols-6 gap-3 animate-panel-expand ${
        editingId ? "w-full max-w-3xl max-h-[90vh] overflow-y-auto shadow-2xl" : ""
      }`}
    >
      <div className="sm:col-span-6 flex items-center justify-between">
        <span className="text-xs font-semibold text-ink">
          {editingId ? "Edit Inventory Product" : "Add New Inventory Product"}
        </span>
        <button
          type="button"
          onClick={resetForm}
          className="p-1 rounded-md text-ink-muted hover:text-ink"
          aria-label="Close product form"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="sm:col-span-2 space-y-1">
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-muted">
          Product Name *
        </label>
        <input
          type="text"
          required
          autoFocus={Boolean(editingId)}
          placeholder="e.g. Maggi Masala 70g"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full px-3 py-2 text-sm rounded-xl bg-white border border-rule"
        />
      </div>
      <div className="space-y-1">
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-muted">
          Category
        </label>
        <input
          type="text"
          placeholder="e.g. Noodles"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="w-full px-3 py-2 text-sm rounded-xl bg-white border border-rule"
        />
      </div>
      <div className="space-y-1">
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-muted">
          Unit
        </label>
        <select
          value={baseUnit}
          onChange={(e) => setBaseUnit(e.target.value as BaseUnit)}
          className="w-full px-3 py-2 text-sm rounded-xl bg-white border border-rule"
        >
          <option value="piece">piece</option>
          <option value="packet">packet</option>
          <option value="kg">kg</option>
          <option value="litre">litre</option>
          <option value="box">box</option>
        </select>
      </div>
      <div className="space-y-1">
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-muted">
          Cost Price (₹)
        </label>
        <input
          type="number"
          min="0"
          step="any"
          placeholder="0"
          value={costPrice}
          onChange={(e) => setCostPrice(e.target.value)}
          className="w-full px-3 py-2 text-sm font-mono rounded-xl bg-white border border-rule"
        />
      </div>
      <div className="space-y-1">
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-muted">
          Selling Price (₹)
        </label>
        <input
          type="number"
          min="0"
          step="any"
          placeholder="0"
          value={sellingPrice}
          onChange={(e) => setSellingPrice(e.target.value)}
          className="w-full px-3 py-2 text-sm font-mono rounded-xl bg-white border border-rule"
        />
      </div>
      <div className="space-y-1">
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-muted">
          {editingId ? "Current Stock" : "Opening Qty"}
        </label>
        <input
          type="number"
          min="0"
          step="any"
          placeholder="0"
          value={stock}
          onChange={(e) => setStock(e.target.value)}
          className="w-full px-3 py-2 text-sm font-mono rounded-xl bg-white border border-rule"
        />
      </div>
      <div className="space-y-1">
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-muted">
          Low-Stock Alert
        </label>
        <input
          type="number"
          min="0"
          step="any"
          placeholder="5"
          value={lowThreshold}
          onChange={(e) => setLowThreshold(e.target.value)}
          className="w-full px-3 py-2 text-sm font-mono rounded-xl bg-white border border-rule"
        />
      </div>
      <div className="space-y-1">
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-muted">
          Weight / Size
        </label>
        <input
          type="text"
          placeholder="e.g. 750ml, 70g, 1kg"
          value={sizeLabel}
          onChange={(e) => setSizeLabel(e.target.value)}
          className="w-full px-3 py-2 text-sm font-mono rounded-xl bg-white border border-rule"
        />
      </div>
      <div className="sm:col-span-2 space-y-1">
        <label className="block text-[10px] font-mono uppercase tracking-wider text-ink-muted">
          Voice Aliases
        </label>
        <input
          type="text"
          placeholder="e.g. coke, cold drink (comma separated)"
          value={aliases}
          onChange={(e) => setAliases(e.target.value)}
          className="w-full px-3 py-2 text-sm rounded-xl bg-white border border-rule"
        />
      </div>
      <div className="flex items-end gap-2">
        {editingId && (
          <button
            type="button"
            onClick={resetForm}
            className="px-3 py-2.5 rounded-xl text-xs font-medium text-ink-secondary bg-white border border-rule hover:border-rule-strong transition-colors"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          className="flex-1 px-4 py-2.5 rounded-xl text-xs font-medium bg-ink text-paper-elevated hover:bg-vermilion transition-colors"
        >
          {editingId ? "Save Changes" : "Save Item"}
        </button>
      </div>
    </form>
  );

  return (
    <div
      className={`flex-1 overflow-y-auto ${
        isConsole ? "px-4 sm:px-6 py-4" : "px-5 py-8 sm:px-8 sm:py-10"
      }`}
    >
      <div className={`${isConsole ? "max-w-[1440px]" : "max-w-5xl"} mx-auto space-y-4`}>
        {/* Console OS Hero KPI Strip */}
        {isConsole && (
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-[#181614] text-white p-4 shadow-[0_2px_6px_rgba(24,22,20,0.08)] flex flex-col justify-between min-h-[96px]">
              <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#9C958B]">
                CATALOG · SKUS
              </p>
              <p className="text-2xl sm:text-[28px] font-bold tracking-tight tabular-nums leading-none mt-1">
                {products.length} items
              </p>
              <p className="text-[11px] text-[#9C958B] mt-2 truncate">
                {movements.length} recorded stock movements
              </p>
            </div>
            <div className="rounded-2xl bg-paper-elevated border border-rule p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-col justify-between min-h-[96px]">
              <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                HEALTHY STOCK
              </p>
              <p className="text-2xl sm:text-[28px] font-bold tracking-tight text-sage tabular-nums leading-none mt-1">
                {healthyCount}
              </p>
              <p className="text-[11px] text-ink-muted mt-2 truncate">
                Above low-stock alert threshold
              </p>
            </div>
            <div className="rounded-2xl bg-paper-elevated border border-rule p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-col justify-between min-h-[96px]">
              <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                LOW STOCK ALERTS
              </p>
              <p
                className={`text-2xl sm:text-[28px] font-bold tracking-tight tabular-nums leading-none mt-1 ${
                  lowStockCount > 0 ? "text-crimson" : "text-sage"
                }`}
              >
                {lowStockCount} {lowStockCount === 1 ? "item" : "items"}
              </p>
              <p className="text-[11px] text-ink-muted mt-2 truncate">
                {outOfStockCount} out of stock · {Math.max(0, lowStockCount - outOfStockCount)} running low
              </p>
            </div>
            <div className="rounded-2xl bg-paper-elevated border border-rule p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-col justify-between min-h-[96px]">
              <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                STOCK VALUE (COST)
              </p>
              <p className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink tabular-nums leading-none mt-1">
                {formatINR(stockValueCost)}
              </p>
              <p className="text-[11px] text-ink-muted mt-2 truncate">
                {lossMovements.length} damaged / expired losses
              </p>
            </div>
          </section>
        )}

        {/* Header & View Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            {!isConsole && (
              <p className="text-[11px] font-mono uppercase tracking-wider text-vermilion">
                Catalog &amp; Stock Ledger
              </p>
            )}
            <h1 className={`${isConsole ? "text-lg" : "text-2xl"} font-semibold tracking-tight text-ink`}>
              Inventory &amp; Voice Aliases
            </h1>
            <p className="text-xs text-ink-secondary mt-0.5">
              Verified product aliases, stock thresholds, and immutable ledger movements.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center bg-paper-subtle p-1 rounded-xl border border-rule">
              <button
                type="button"
                onClick={() => setTab("stock")}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  tab === "stock"
                    ? "bg-white text-ink shadow-xs font-semibold"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                Current Stock ({products.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("movements")}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-1.5 ${
                  tab === "movements"
                    ? "bg-white text-ink shadow-xs font-semibold"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                <ArrowDownUp className="w-3.5 h-3.5" />
                Movements ({movements.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("losses")}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors inline-flex items-center gap-1.5 ${
                  tab === "losses"
                    ? "bg-crimson text-white shadow-xs"
                    : lossMovements.length > 0
                      ? "text-crimson hover:bg-crimson-soft/40"
                      : "text-ink-secondary hover:text-ink"
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                Damaged / Expired ({lossMovements.length})
              </button>
            </div>

            <button
              type="button"
              onClick={() => (showAdd ? resetForm() : setShowAdd(true))}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-ink hover:bg-vermilion text-white transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Product
            </button>
          </div>
        </div>

        {actionMsg && (
          <div className="px-4 py-2.5 rounded-xl bg-paper-elevated border border-rule text-xs text-ink-secondary flex items-center justify-between">
            <span>{actionMsg}</span>
            <button
              type="button"
              onClick={() => setActionMsg(null)}
              className="text-ink-muted hover:text-ink text-[11px] font-mono"
            >
              Dismiss
            </button>
          </div>
        )}

        {showAdd && !editingId && productFormCard}

        {showAdd && editingId && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Edit Inventory Product"
            onClick={resetForm}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          >
            {productFormCard}
          </div>
        )}

        {tab === "stock" ? (
          <div className="bg-paper-elevated border border-rule rounded-2xl shadow-slip overflow-hidden">
            <div className="p-3.5 border-b border-rule flex items-center gap-3 bg-white/50">
              <Search className="w-4 h-4 text-ink-muted" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by product, size, alias, or category..."
                className="flex-1 text-sm bg-transparent focus:outline-none placeholder:text-ink-muted"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="text-xs text-ink-muted hover:text-ink"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-rule bg-paper-subtle/60 text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                    <th className="py-3 px-4">Product</th>
                    <th className="py-3 px-4">Size</th>
                    <th className="py-3 px-4">Verified Aliases</th>
                    <th className="py-3 px-4 text-right">Cost</th>
                    <th className="py-3 px-4 text-right">Selling</th>
                    <th className="py-3 px-4 text-right">In Stock</th>
                    <th className="py-3 px-4 text-right">Health</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule text-sm bg-white/60">
                  {filteredProducts.map((p) => {
                    const low = p.stock <= p.lowStockThreshold;
                    return (
                      <tr key={p.id} className="hover:bg-paper-subtle/35 transition-colors">
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-ink">{p.name}</p>
                          <p className="text-[11px] font-mono text-ink-muted">
                            {p.skuCode} · {p.category}
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          {p.sizeLabel ? (
                            <span className="px-2 py-0.5 rounded-md text-xs font-mono bg-paper-subtle border border-rule text-ink">
                              {p.sizeLabel}
                            </span>
                          ) : (
                            <span className="text-xs text-ink-faint">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex flex-wrap gap-1.5">
                            {p.aliases.map((al) => (
                              <span
                                key={al}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] bg-paper-subtle text-ink-secondary border border-rule"
                              >
                                <Tag className="w-2.5 h-2.5 text-ink-muted" />
                                {al}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <Amount value={p.costPrice} className="text-ink-secondary text-xs" />
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <Amount value={p.sellingPrice} className="text-ink text-xs font-medium" />
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-ink">
                          {p.stock}{" "}
                          <span className="text-[11px] font-normal text-ink-muted">{p.baseUnit}</span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <StatusPill tone={low ? "crimson" : "sage"}>
                            {p.stock <= 0 ? "Out of Stock" : low ? "Low Stock" : "Healthy"}
                          </StatusPill>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditProduct(p)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-ink-secondary hover:text-ink bg-white border border-rule hover:border-ink transition-colors"
                              title={`Edit ${p.name}`}
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => archiveProduct(p.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-ink-muted hover:text-crimson bg-white border border-rule hover:border-crimson/40 transition-colors"
                              title={`Archive ${p.name}`}
                            >
                              <Archive className="w-3 h-3" />
                              Archive
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ) : tab === "movements" ? (
          <div className="bg-paper-elevated border border-rule rounded-2xl shadow-slip overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-rule bg-paper-subtle/60 text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Product</th>
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4 text-right">Delta</th>
                    <th className="py-3 px-4">Notes</th>
                    <th className="py-3 px-4 text-right">Op ID</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule text-sm bg-white/60">
                  {movements.map((m) => (
                    <tr key={m.id} className="hover:bg-paper-subtle/35 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs text-ink-secondary">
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
                      <td className="py-3 px-4 text-xs text-ink-secondary">{m.notes}</td>
                      <td className="py-3 px-4 text-right font-mono text-[11px] text-ink-muted">
                        {formatShortOp(m.operationId)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-4 rounded-2xl bg-paper-elevated border border-rule">
                <p className="text-[10px] font-mono uppercase text-ink-muted">Damaged Units</p>
                <p className="text-lg font-mono font-semibold text-crimson mt-0.5">{damagedCount}</p>
              </div>
              <div className="p-4 rounded-2xl bg-paper-elevated border border-rule">
                <p className="text-[10px] font-mono uppercase text-ink-muted">Expired Units</p>
                <p className="text-lg font-mono font-semibold text-ochre mt-0.5">{expiredCount}</p>
              </div>
              <div className="p-4 rounded-2xl bg-paper-elevated border border-rule">
                <p className="text-[10px] font-mono uppercase text-ink-muted">Estimated Loss Value</p>
                <Amount value={lossValue} className="text-lg font-semibold text-crimson mt-0.5 block" />
              </div>
            </div>

            <div className="bg-paper-elevated border border-rule rounded-2xl shadow-slip overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-rule bg-paper-subtle/60 text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Product</th>
                      <th className="py-3 px-4">Reason</th>
                      <th className="py-3 px-4 text-right">Qty Lost</th>
                      <th className="py-3 px-4">Notes</th>
                      <th className="py-3 px-4 text-right">Op ID</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-rule text-sm bg-white/60">
                    {lossMovements.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-10 px-4 text-center text-xs text-ink-muted">
                          No damaged or expired items logged yet. Speak a damage or expiry note in Cue Console to log losses.
                        </td>
                      </tr>
                    )}
                    {lossMovements.map((m) => (
                      <tr key={m.id} className="hover:bg-paper-subtle/35 transition-colors">
                        <td className="py-3 px-4 font-mono text-xs text-ink-secondary">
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
                        <td className="py-3 px-4 text-xs text-ink-secondary">{m.notes}</td>
                        <td className="py-3 px-4 text-right font-mono text-[11px] text-ink-muted">
                          {formatShortOp(m.operationId)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
