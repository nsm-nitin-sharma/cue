"use client";

import React, { useMemo, useState } from "react";
import { Plus, X, Check } from "lucide-react";
import {
  Amount,
  AppleButton,
  AppleCard,
  AppleInput,
  AppleSegmentedControl,
  AppleSheetModal,
  StatusPill,
} from "@/components/ui/LedgerPrimitives";
import { triggerHaptic } from "@/lib/applePhysics";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { formatPaymentMethod, getTodayIST, isDateInPeriod, type TimePeriodFilter } from "@/lib/format";
import type { Expense } from "@/types/cue";

const EXPENSE_FILTERS: { code: TimePeriodFilter; label: string }[] = [
  { code: "today", label: "Today" },
  { code: "week", label: "Weekly" },
  { code: "month", label: "Monthly" },
  { code: "prev_month", label: "Prev Month" },
  { code: "year", label: "Yearly" },
  { code: "all", label: "All Time" },
];

const EXPENSE_CATEGORIES = [
  "Daily Expense",
  "Weekly Expense",
  "Monthly Expense",
  "Yearly Expense",
  "Utilities",
  "Transport / Tempo",
  "Rent",
];

export function ExpensesView() {
  const { expenses, addManualExpense, updateExpense } = useCueWorkspace();
  const [period, setPeriod] = useState<TimePeriodFilter>("today");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [category, setCategory] = useState("Daily Expense");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"cash" | "upi" | "bank">("cash");
  const todayYmd = useMemo(() => getTodayIST(), []);

  const filteredExpenses = useMemo(
    () =>
      expenses.filter(
        (ex) => ex.status === "active" && isDateInPeriod(ex.transactionDate, period, todayYmd)
      ),
    [expenses, period, todayYmd]
  );

  const periodTotal = useMemo(
    () => filteredExpenses.reduce((acc, ex) => acc + ex.amount, 0),
    [filteredExpenses]
  );
  const cashOutflow = useMemo(
    () =>
      filteredExpenses
        .filter((ex) => ex.paymentMethod === "cash")
        .reduce((acc, ex) => acc + ex.amount, 0),
    [filteredExpenses]
  );
  const digitalOutflow = periodTotal - cashOutflow;

  const openAdd = () => {
    triggerHaptic("light");
    setEditingId(null);
    setCategory("Daily Expense");
    setDescription("");
    setAmount("");
    setMethod("cash");
    setModalOpen(true);
  };

  const openEdit = (ex: Expense) => {
    triggerHaptic("light");
    setEditingId(ex.id);
    setCategory(ex.category);
    setDescription(ex.description);
    setAmount(String(ex.amount));
    setMethod(ex.paymentMethod);
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditingId(null);
    setCategory("Daily Expense");
    setDescription("");
    setAmount("");
    setMethod("cash");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(amount);
    if (!description.trim() || amt <= 0) return;
    if (editingId) {
      await updateExpense(editingId, {
        category,
        description: description.trim(),
        amount: amt,
        paymentMethod: method,
      });
    } else {
      addManualExpense({
        category,
        description: description.trim(),
        amount: amt,
        paymentMethod: method,
        transactionDate: todayYmd,
      });
    }
    triggerHaptic("success");
    closeModal();
  };

  const activeFilterLabel = EXPENSE_FILTERS.find((f) => f.code === period)?.label ?? "Today";

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <div className="max-w-[1360px] mx-auto space-y-6">
        {/* Page Header */}
        <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="type-large-title text-ink">Expenses</h1>
            <p className="type-subheadline text-ink-secondary mt-1">
              Daily, weekly, monthly, and yearly shop outflows via Cash or Online.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="overflow-x-auto no-scrollbar apple-scroll-fade-x pb-0.5 sm:pb-0">
              <AppleSegmentedControl
                ariaLabel="Expense period filter"
                size="sm"
                value={period}
                onChange={setPeriod}
                options={EXPENSE_FILTERS.map((f) => ({ value: f.code, label: f.label }))}
              />
            </div>
            <button
              type="button"
              onClick={openAdd}
              className="apple-pressable apple-focus-ring inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 py-2 rounded-full text-[0.8125rem] font-medium bg-[#1D1D1F] text-white hover:bg-[#1D1D1F]/90 transition-colors shrink-0 self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              Add expense
            </button>
          </div>
        </header>

        {/* 4 Separate White Stat Boxes */}
        <section
          aria-label="Expense summary"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
        >
          <AppleCard
            variant="elevated"
            padding="md"
            className="bg-paper-elevated flex flex-col justify-between min-h-[108px]"
          >
            <p className="text-[0.8125rem] font-medium text-ink-secondary">
              Total outflow · {activeFilterLabel}
            </p>
            <Amount
              value={periodTotal}
              className={`type-metric text-[1.625rem] sm:text-[1.875rem] font-bold mt-1.5 block ${
                periodTotal > 0 ? "text-ochre" : "text-ink"
              }`}
            />
            <p className="type-footnote text-ink-muted mt-1.5 truncate">
              {filteredExpenses.length}{" "}
              {filteredExpenses.length === 1 ? "expense entry" : "expense entries"}
            </p>
          </AppleCard>

          <AppleCard
            variant="elevated"
            padding="md"
            className="bg-paper-elevated flex flex-col justify-between min-h-[108px]"
          >
            <p className="text-[0.8125rem] font-medium text-ink-secondary">Cash spend</p>
            <Amount
              value={cashOutflow}
              className="type-metric text-[1.625rem] sm:text-[1.875rem] font-bold text-ink mt-1.5 block"
            />
            <p className="type-footnote text-ink-muted mt-1.5 truncate">
              Paid from shop cash drawer
            </p>
          </AppleCard>

          <AppleCard
            variant="elevated"
            padding="md"
            className="bg-paper-elevated flex flex-col justify-between min-h-[108px]"
          >
            <p className="text-[0.8125rem] font-medium text-ink-secondary">Online / Bank</p>
            <Amount
              value={digitalOutflow}
              className="type-metric text-[1.625rem] sm:text-[1.875rem] font-bold text-[#0071E3] mt-1.5 block"
            />
            <p className="type-footnote text-ink-muted mt-1.5 truncate">
              UPI &amp; bank transfers
            </p>
          </AppleCard>

          <AppleCard
            variant="elevated"
            padding="md"
            className="bg-paper-elevated flex flex-col justify-between min-h-[108px]"
          >
            <p className="text-[0.8125rem] font-medium text-ink-secondary">Active entries</p>
            <p className="type-metric text-[1.625rem] sm:text-[1.875rem] font-bold text-sage mt-1.5">
              {filteredExpenses.length}
            </p>
            <p className="type-footnote text-ink-muted mt-1.5 truncate">
              Audited shop expenses
            </p>
          </AppleCard>
        </section>

        {/* Empty State */}
        {filteredExpenses.length === 0 && (
          <AppleCard variant="elevated" padding="lg" className="bg-paper-elevated text-center py-12">
            <p className="type-body text-ink-secondary">
              No expenses recorded for {activeFilterLabel.toLowerCase()} yet.
            </p>
            <div className="mt-4">
              <button
                type="button"
                onClick={openAdd}
                className="apple-pressable apple-focus-ring inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full text-[0.8125rem] font-medium bg-[#EBF4FF] text-[#0071E3] hover:opacity-90 transition-opacity"
              >
                <Plus className="w-4 h-4" />
                Record first expense
              </button>
            </div>
          </AppleCard>
        )}

        {/* Mobile & Tablet Cards (<1024px) */}
        {filteredExpenses.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 lg:hidden">
            {filteredExpenses.map((ex) => (
              <AppleCard key={ex.id} variant="elevated" padding="md" className="bg-paper-elevated space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="type-headline text-ink">{ex.category}</span>
                      <StatusPill tone="neutral">{formatPaymentMethod(ex.paymentMethod)}</StatusPill>
                    </div>
                    <p className="type-body text-ink-secondary mt-1">{ex.description}</p>
                    <p className="type-footnote font-mono text-ink-muted mt-1">
                      {ex.transactionDate}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <Amount
                      value={ex.amount}
                      className="type-metric text-[1.125rem] font-semibold text-ochre block"
                    />
                  </div>
                </div>
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => openEdit(ex)}
                    className="apple-pressable apple-focus-ring inline-flex items-center justify-center min-h-[38px] px-3.5 py-1.5 rounded-full text-[0.8125rem] font-medium bg-paper-subtle/80 text-ink hover:bg-paper-wash transition-colors"
                  >
                    Edit
                  </button>
                </div>
              </AppleCard>
            ))}
          </div>
        )}

        {/* Desktop Table (>=1024px) */}
        {filteredExpenses.length > 0 && (
          <AppleCard
            variant="elevated"
            padding="none"
            className="hidden lg:block bg-paper-elevated overflow-hidden"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-rule text-[0.75rem] font-medium text-ink-muted">
                    <th className="py-3.5 px-5 font-medium">Date</th>
                    <th className="py-3.5 px-4 font-medium">Category</th>
                    <th className="py-3.5 px-4 font-medium">Description</th>
                    <th className="py-3.5 px-4 font-medium">Method</th>
                    <th className="py-3.5 px-4 font-medium text-right">Amount</th>
                    <th className="py-3.5 px-5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {filteredExpenses.map((ex) => (
                    <tr key={ex.id} className="hover:bg-paper-subtle/30 transition-colors align-middle">
                      <td className="py-4 px-5 font-mono type-subheadline text-ink-secondary">
                        {ex.transactionDate}
                      </td>
                      <td className="py-4 px-4 type-headline text-ink">{ex.category}</td>
                      <td className="py-4 px-4 type-subheadline text-ink-secondary">
                        {ex.description}
                      </td>
                      <td className="py-4 px-4">
                        <StatusPill tone="neutral">{formatPaymentMethod(ex.paymentMethod)}</StatusPill>
                      </td>
                      <td className="py-4 px-4 text-right">
                        <Amount value={ex.amount} className="type-metric font-semibold text-ochre" />
                      </td>
                      <td className="py-4 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => openEdit(ex)}
                          className="apple-pressable apple-focus-ring inline-flex items-center justify-center px-3.5 py-1.5 rounded-full text-[0.8125rem] font-medium bg-paper-subtle/80 text-ink hover:bg-paper-wash transition-colors"
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </AppleCard>
        )}

        {/* Centered Blurred Add / Edit Expense Modal */}
        <AppleSheetModal
          open={modalOpen}
          onClose={closeModal}
          variant="dialog"
          maxWidthClass="max-w-md"
          ariaLabel={editingId ? "Edit expense" : "Add expense"}
        >
          <form onSubmit={handleSubmit} className="p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="type-title-2 text-ink">
                  {editingId ? "Edit expense" : "Add expense"}
                </h2>
                <p className="text-[0.8125rem] text-ink-secondary mt-0.5">
                  {editingId ? "Update shop outflow entry" : "Record a new shop outflow"}
                </p>
              </div>
              <AppleButton
                variant="ghost"
                size="icon"
                hitPadding
                onClick={closeModal}
                aria-label="Close expense form"
              >
                <X className="w-4 h-4" />
              </AppleButton>
            </div>

            <div className="space-y-3.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="expense-category"
                  className="block text-[0.75rem] font-medium text-ink-secondary"
                >
                  Category
                </label>
                <select
                  id="expense-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full min-h-[2.5rem] px-3 rounded-[0.75rem] bg-paper-elevated/90 border border-rule-strong text-[0.9375rem] text-ink focus:outline-none focus:border-[#0071E3] focus:ring-2 focus:ring-vermilion-ring"
                >
                  {EXPENSE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <AppleInput
                label="Description"
                type="text"
                required
                autoFocus
                placeholder="e.g. Electricity bill, Tempo freight"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />

              <AppleInput
                label="Amount (₹)"
                type="number"
                required
                min={1}
                step="any"
                placeholder="0"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="font-mono type-metric"
              />

              <div className="space-y-1.5">
                <span className="block text-[0.75rem] font-medium text-ink-secondary">
                  Paid by
                </span>
                <AppleSegmentedControl
                  ariaLabel="Expense payment method"
                  value={method}
                  onChange={setMethod}
                  className="w-full justify-between"
                  options={[
                    { value: "cash", label: "Cash" },
                    { value: "upi", label: "Online" },
                    { value: "bank", label: "Bank" },
                  ]}
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <AppleButton variant="secondary" size="md" onClick={closeModal}>
                Cancel
              </AppleButton>
              <button
                type="submit"
                className="apple-pressable apple-focus-ring inline-flex items-center justify-center gap-1.5 min-h-[40px] px-5 py-2 rounded-full text-[0.875rem] font-medium bg-[#1D1D1F] text-white hover:bg-[#1D1D1F]/90 transition-colors"
              >
                <Check className="w-4 h-4" />
                {editingId ? "Save changes" : "Save expense"}
              </button>
            </div>
          </form>
        </AppleSheetModal>
      </div>
    </div>
  );
}
