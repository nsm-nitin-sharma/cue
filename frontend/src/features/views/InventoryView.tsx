"use client";

import React, { useEffect, useState } from "react";
import {
  Search,
  Plus,
  Tag,
  ArrowDownUp,
  Archive,
  Pencil,
  X,
  AlertTriangle,
  Package,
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

export function InventoryView() {
  const { products, movements, addManualProduct, updateProduct, archiveProduct, uiTheme } =
    useCueWorkspace();
  // Preserve uiTheme subscription while unifying into Apple Silver/White Glass
  void uiTheme;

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
  const [modalAnchorEl, setModalAnchorEl] = useState<HTMLElement | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [formSubmitted, setFormSubmitted] = useState(false);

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
    setModalAnchorEl(null);
    setFormSubmitted(false);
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

  const openAddProduct = (trigger?: HTMLElement | null) => {
    resetForm();
    setModalAnchorEl(trigger ?? null);
    setShowAdd(true);
  };

  const openEditProduct = (p: Product, trigger?: HTMLElement | null) => {
    setFormSubmitted(false);
    setEditingId(p.id);
    setModalAnchorEl(trigger ?? null);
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
    setFormSubmitted(true);
    if (!name.trim()) {
      triggerHaptic("error");
      return;
    }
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
        stock: Number(stock) || 0,
        lowStockThreshold: Number(lowThreshold) || 5,
        sizeLabel: sizeLabel.trim() || undefined,
        aliases: parsedAliases,
      });
      triggerHaptic("success");
      setActionMsg(`Added ${name.trim()} to catalog.`);
    }
    resetForm();
  };

  const nameError = formSubmitted && !name.trim() ? "Product name is required." : undefined;

  return (
    <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
      <div className="max-w-[1360px] mx-auto space-y-5">
        {/* KPI Summary Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <AppleCard variant="elevated" padding="md" className="flex flex-col justify-between min-h-[6.25rem]">
            <p className="type-caption font-mono uppercase tracking-[0.08em] text-ink-muted">
              Catalog · SKUs
            </p>
            <p className="type-title-1 type-metric text-ink mt-1">
              {products.length} <span className="type-subheadline text-ink-secondary font-normal">items</span>
            </p>
            <p className="type-footnote text-ink-muted mt-1.5 truncate">
              {movements.length} recorded stock movements
            </p>
          </AppleCard>

          <AppleCard variant="elevated" padding="md" className="flex flex-col justify-between min-h-[6.25rem]">
            <p className="type-caption font-mono uppercase tracking-[0.08em] text-ink-muted">
              Healthy Stock
            </p>
            <p className="type-title-1 type-metric text-sage mt-1">{healthyCount}</p>
            <p className="type-footnote text-ink-muted mt-1.5 truncate">
              Above low-stock alert threshold
            </p>
          </AppleCard>

          <AppleCard variant="elevated" padding="md" className="flex flex-col justify-between min-h-[6.25rem]">
            <p className="type-caption font-mono uppercase tracking-[0.08em] text-ink-muted">
              Low Stock Alerts
            </p>
            <p
              className={`type-title-1 type-metric mt-1 ${
                lowStockCount > 0 ? "text-crimson" : "text-sage"
              }`}
            >
              {lowStockCount}{" "}
              <span className="type-subheadline font-normal">
                {lowStockCount === 1 ? "item" : "items"}
              </span>
            </p>
            <p className="type-footnote text-ink-muted mt-1.5 truncate">
              {outOfStockCount} out · {Math.max(0, lowStockCount - outOfStockCount)} running low
            </p>
          </AppleCard>

          <AppleCard variant="elevated" padding="md" className="flex flex-col justify-between min-h-[6.25rem]">
            <p className="type-caption font-mono uppercase tracking-[0.08em] text-ink-muted">
              Stock Value (Cost)
            </p>
            <Amount value={stockValueCost} className="type-title-1 type-metric text-ink mt-1 block" />
            <p className="type-footnote text-ink-muted mt-1.5 truncate">
              {lossMovements.length} damaged / expired losses
            </p>
          </AppleCard>
        </section>

        {/* Header & View Switcher */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5">
          <div>
            <p className="type-caption font-mono uppercase tracking-[0.08em] text-vermilion">
              Catalog &amp; Stock Ledger
            </p>
            <h1 className="type-title-1 text-ink mt-0.5">
              Inventory &amp; Voice Aliases
            </h1>
            <p className="type-subheadline text-ink-secondary mt-0.5">
              Verified product aliases, stock thresholds, and immutable ledger movements.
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

            <AppleButton
              variant="primary"
              size="md"
              onClick={(e) => openAddProduct(e.currentTarget)}
            >
              <Plus className="w-4 h-4" />
              <span>Add Product</span>
            </AppleButton>
          </div>
        </div>

        {actionMsg && (
          <AppleCard
            variant="translucent"
            padding="sm"
            className="flex items-center justify-between gap-3 type-footnote text-ink-secondary"
          >
            <span>{actionMsg}</span>
            <AppleButton
              variant="ghost"
              size="sm"
              hitPadding
              onClick={() => setActionMsg(null)}
            >
              Dismiss
            </AppleButton>
          </AppleCard>
        )}

        {/* Add / Edit Product AppleSheetModal */}
        <AppleSheetModal
          open={showAdd}
          onClose={resetForm}
          anchorEl={modalAnchorEl}
          variant="adaptive"
          maxWidthClass="max-w-2xl"
          ariaLabel={editingId ? "Edit Inventory Product" : "Add New Inventory Product"}
        >
          <form onSubmit={handleCreate} noValidate className="p-5 sm:p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-[0.6875rem] bg-vermilion-soft text-vermilion flex items-center justify-center border border-vermilion/20 shrink-0">
                  <Package className="w-4 h-4" />
                </div>
                <div>
                  <p className="type-caption font-mono uppercase tracking-[0.06em] text-vermilion">
                    {editingId ? "Update Catalog Item" : "New Catalog Item"}
                  </p>
                  <h2 className="type-title-3 text-ink mt-0.5">
                    {editingId ? "Edit Inventory Product" : "Add Inventory Product"}
                  </h2>
                </div>
              </div>
              <AppleButton
                variant="ghost"
                size="icon"
                hitPadding
                onClick={resetForm}
                aria-label="Close product form"
              >
                <X className="w-4 h-4" />
              </AppleButton>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-6 gap-3.5">
              <AppleInput
                label="Product Name *"
                type="text"
                required
                autoFocus={Boolean(editingId)}
                placeholder="e.g. Maggi Masala 70g"
                value={name}
                onChange={(e) => setName(e.target.value)}
                error={nameError}
                containerClassName="sm:col-span-3"
              />

              <AppleInput
                label="Category"
                type="text"
                placeholder="e.g. Noodles"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                containerClassName="sm:col-span-2"
              />

              <div className="space-y-1.5 sm:col-span-1">
                <label
                  htmlFor="inv-base-unit"
                  className="block text-[0.75rem] font-medium tracking-[0.008em] text-ink-secondary"
                >
                  Unit
                </label>
                <select
                  id="inv-base-unit"
                  value={baseUnit}
                  onChange={(e) => setBaseUnit(e.target.value as BaseUnit)}
                  className="w-full min-h-[2.5rem] px-3 rounded-[0.75rem] bg-paper-elevated/90 border border-rule-strong text-[0.9375rem] text-ink focus:outline-none focus:border-vermilion focus:ring-2 focus:ring-vermilion-ring"
                >
                  <option value="piece">piece</option>
                  <option value="packet">packet</option>
                  <option value="kg">kg</option>
                  <option value="litre">litre</option>
                  <option value="box">box</option>
                </select>
              </div>

              <AppleInput
                label="Cost Price (₹)"
                type="number"
                min="0"
                step="any"
                placeholder="0"
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                className="font-mono tabular-nums"
                containerClassName="sm:col-span-2"
              />

              <AppleInput
                label="Selling Price (₹)"
                type="number"
                min="0"
                step="any"
                placeholder="0"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                className="font-mono tabular-nums"
                containerClassName="sm:col-span-2"
              />

              <AppleInput
                label={editingId ? "Current Stock" : "Opening Qty"}
                type="number"
                min="0"
                step="any"
                placeholder="0"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="font-mono tabular-nums"
                containerClassName="sm:col-span-2"
              />

              <AppleInput
                label="Low-Stock Alert"
                type="number"
                min="0"
                step="any"
                placeholder="5"
                value={lowThreshold}
                onChange={(e) => setLowThreshold(e.target.value)}
                className="font-mono tabular-nums"
                containerClassName="sm:col-span-2"
              />

              <AppleInput
                label="Weight / Size"
                type="text"
                placeholder="e.g. 750ml, 70g"
                value={sizeLabel}
                onChange={(e) => setSizeLabel(e.target.value)}
                className="font-mono"
                containerClassName="sm:col-span-2"
              />

              <AppleInput
                label="Voice Aliases"
                type="text"
                placeholder="coke, cold drink (comma separated)"
                value={aliases}
                onChange={(e) => setAliases(e.target.value)}
                containerClassName="sm:col-span-2"
              />
            </div>

            <div className="pt-2 border-t border-rule flex items-center justify-end gap-2.5">
              <AppleButton variant="secondary" size="md" onClick={resetForm}>
                Cancel
              </AppleButton>
              <AppleButton type="submit" variant="primary" size="md">
                {editingId ? "Save Changes" : "Save Item"}
              </AppleButton>
            </div>
          </form>
        </AppleSheetModal>

        {tab === "stock" ? (
          <div className="space-y-3">
            {/* Search Filter */}
            <AppleInput
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by product, size, alias, or category…"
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

            {/* Mobile & Tablet Card Layout (<1024px) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 lg:hidden">
              {filteredProducts.length === 0 && (
                <AppleCard variant="elevated" padding="lg" className="md:col-span-2 text-center type-subheadline text-ink-muted">
                  No products match your search.
                </AppleCard>
              )}
              {filteredProducts.map((p) => {
                const low = p.stock <= p.lowStockThreshold;
                const statusLabel = p.stock <= 0 ? "Out of Stock" : low ? "Low Stock" : "Healthy";
                return (
                  <AppleCard key={p.id} variant="elevated" padding="md" className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="type-headline text-ink truncate">{p.name}</h3>
                          {p.sizeLabel && (
                            <span className="px-2 py-0.5 rounded-md type-caption font-mono bg-paper-subtle border border-rule text-ink">
                              {p.sizeLabel}
                            </span>
                          )}
                        </div>
                        <p className="type-footnote font-mono text-ink-muted mt-0.5">
                          {p.skuCode} · {p.category}
                        </p>
                      </div>
                      <AppleBadge tone={low ? "crimson" : "sage"} dot size="sm" className="shrink-0">
                        {statusLabel}
                      </AppleBadge>
                    </div>

                    {p.aliases.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {p.aliases.map((al) => (
                          <span
                            key={al}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md type-caption bg-paper-subtle text-ink-secondary border border-rule"
                          >
                            <Tag className="w-2.5 h-2.5 text-ink-muted" />
                            {al}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-rule">
                      <div>
                        <p className="type-caption text-ink-muted">Cost</p>
                        <Amount value={p.costPrice} className="type-subheadline text-ink-secondary" />
                      </div>
                      <div>
                        <p className="type-caption text-ink-muted">Selling</p>
                        <Amount value={p.sellingPrice} className="type-subheadline font-semibold text-ink" />
                      </div>
                      <div className="text-right">
                        <p className="type-caption text-ink-muted">In Stock</p>
                        <p className="type-subheadline font-mono tabular-nums font-semibold text-ink">
                          {p.stock} <span className="type-caption font-normal text-ink-muted">{p.baseUnit}</span>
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
                      <AppleButton
                        variant="ghost"
                        size="sm"
                        hitPadding
                        onClick={() => {
                          triggerHaptic("warning");
                          archiveProduct(p.id);
                        }}
                        className="text-ink-muted hover:text-crimson"
                      >
                        <Archive className="w-3 h-3" />
                        <span>Archive</span>
                      </AppleButton>
                    </div>
                  </AppleCard>
                );
              })}
            </div>

            {/* Desktop Table (>=1024px) */}
            <AppleCard variant="elevated" padding="none" className="hidden lg:block overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-rule bg-paper-subtle/70 type-caption font-mono uppercase tracking-[0.06em] text-ink-muted">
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
                  <tbody className="divide-y divide-rule type-callout">
                    {filteredProducts.length === 0 && (
                      <tr>
                        <td colSpan={8} className="py-10 px-4 text-center type-subheadline text-ink-muted">
                          No products match your search.
                        </td>
                      </tr>
                    )}
                    {filteredProducts.map((p) => {
                      const low = p.stock <= p.lowStockThreshold;
                      return (
                        <tr key={p.id} className="hover:bg-paper-subtle/40 transition-colors">
                          <td className="py-3.5 px-4">
                            <p className="font-medium text-ink">{p.name}</p>
                            <p className="type-caption font-mono text-ink-muted">
                              {p.skuCode} · {p.category}
                            </p>
                          </td>
                          <td className="py-3.5 px-4">
                            {p.sizeLabel ? (
                              <span className="px-2 py-0.5 rounded-md type-footnote font-mono bg-paper-subtle border border-rule text-ink">
                                {p.sizeLabel}
                              </span>
                            ) : (
                              <span className="type-footnote text-ink-faint">—</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex flex-wrap gap-1.5">
                              {p.aliases.map((al) => (
                                <span
                                  key={al}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md type-caption bg-paper-subtle text-ink-secondary border border-rule"
                                >
                                  <Tag className="w-2.5 h-2.5 text-ink-muted" />
                                  {al}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <Amount value={p.costPrice} className="text-ink-secondary type-footnote" />
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <Amount value={p.sellingPrice} className="text-ink type-footnote font-medium" />
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-ink">
                            {p.stock}{" "}
                            <span className="type-caption font-normal text-ink-muted">{p.baseUnit}</span>
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <StatusPill tone={low ? "crimson" : "sage"} dot>
                              {p.stock <= 0 ? "Out of Stock" : low ? "Low Stock" : "Healthy"}
                            </StatusPill>
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <AppleButton
                                variant="secondary"
                                size="sm"
                                hitPadding
                                onClick={(e) => openEditProduct(p, e.currentTarget)}
                                title={`Edit ${p.name}`}
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </AppleButton>
                              <AppleButton
                                variant="ghost"
                                size="sm"
                                hitPadding
                                onClick={() => {
                                  triggerHaptic("warning");
                                  archiveProduct(p.id);
                                }}
                                title={`Archive ${p.name}`}
                                className="text-ink-muted hover:text-crimson"
                              >
                                <Archive className="w-3 h-3" />
                                <span>Archive</span>
                              </AppleButton>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </AppleCard>
          </div>
        ) : tab === "movements" ? (
          <>
            {/* Mobile & Tablet Card Layout (<1024px) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 lg:hidden">
              {movements.length === 0 && (
                <AppleCard variant="elevated" padding="lg" className="md:col-span-2 text-center type-subheadline text-ink-muted">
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
                <AppleCard variant="elevated" padding="lg" className="md:col-span-2 text-center type-subheadline text-ink-muted">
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
