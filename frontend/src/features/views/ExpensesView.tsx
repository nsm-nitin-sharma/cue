"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Plus, Pencil, X } from "lucide-react";
import { Amount, StatusPill } from "@/components/ui/LedgerPrimitives";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { formatPaymentMethod, getTodayIST, isDateInPeriod, type TimePeriodFilter } from "@/lib/format";
import type { Expense } from "@/types/cue";

const EXPENSE_FILTERS: { code: TimePeriodFilter; label: string }[] = [
  { code: "today", label: "Today" },
  { code: "week", label: "Weekly" },
  { code: "month", label: "Monthly" },
  { code: "prev_month", label: "Previous Month" },
  { code: "year", label: "Yearly" },
  { code: "all", label: "All Time" },
];

export function ExpensesView() {
  const { expenses, addManualExpense, updateExpense, uiTheme } = useCueWorkspace();
  const isConsole = uiTheme === "console";
  const [period, setPeriod] = useState<TimePeriodFilter>("today");
  const [showAdd, setShowAdd] = useState(false);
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

  const openEdit = (ex: Expense) => {
    setEditingId(ex.id);
    setCategory(ex.category);
    setDescription(ex.description);
    setAmount(String(ex.amount));
    setMethod(ex.paymentMethod);
    setShowAdd(true);
  };

  const resetForm = () => {
    setEditingId(null);
    setCategory("Daily Expense");
    setDescription("");
    setAmount("");
    setMethod("cash");
    setShowAdd(false);
  };

  useEffect(() => {
    if (!showAdd || !editingId) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") resetForm();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showAdd, editingId]);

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
    resetForm();
  };

  const expenseFormCard = (
    <form
      onSubmit={handleSubmit}
      onClick={(e) => e.stopPropagation()}
      className={`bg-paper-elevated border border-rule-strong rounded-2xl p-5 shadow-slip grid grid-cols-1 sm:grid-cols-5 gap-3 animate-panel-expand ${
        editingId ? "w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl" : ""
      }`}
    >
      {editingId && (
        <div className="sm:col-span-5 flex items-center justify-between">
          <span className="text-xs font-semibold text-ink">Edit Expense</span>
          <button
            type="button"
            onClick={resetForm}
            className="p-1 rounded-md text-ink-muted hover:text-ink"
            aria-label="Close expense form"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <select
        value={category}
        onChange={(e) => setCategory(e.target.value)}
        className="px-3 py-2 text-sm rounded-xl bg-white border border-rule"
      >
        <option value="Daily Expense">Daily Expense</option>
        <option value="Weekly Expense">Weekly Expense</option>
        <option value="Monthly Expense">Monthly Expense</option>
        <option value="Yearly Expense">Yearly Expense</option>
        <option value="Utilities">Utilities</option>
        <option value="Transport / Tempo">Transport / Tempo</option>
        <option value="Rent">Rent</option>
      </select>
      <input
        type="text"
        required
        autoFocus={Boolean(editingId)}
        placeholder="Description (e.g. Electricity bill)"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        className="sm:col-span-2 px-3 py-2 text-sm rounded-xl bg-white border border-rule"
      />
      <input
        type="number"
        required
        min={1}
        placeholder="Amount ₹"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        className="px-3 py-2 text-sm font-mono rounded-xl bg-white border border-rule"
      />
      <div className="flex gap-2">
        <select
          value={method}
          onChange={(e) => setMethod(e.target.value as "cash" | "upi" | "bank")}
          className="px-2.5 py-2 text-sm rounded-xl bg-white border border-rule"
        >
          <option value="cash">Cash</option>
          <option value="upi">Online</option>
          <option value="bank">Bank</option>
        </select>
        <button
          type="submit"
          className="flex-1 px-3 py-2 rounded-xl text-xs font-medium bg-ink hover:bg-vermilion text-paper-elevated transition-colors"
        >
          {editingId ? "Update" : "Save"}
        </button>
        {editingId && (
          <button
            type="button"
            onClick={resetForm}
            className="px-2.5 py-2 rounded-xl text-xs text-ink-secondary bg-white border border-rule"
          >
            Cancel
          </button>
        )}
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
                OUTFLOW · {EXPENSE_FILTERS.find((f) => f.code === period)?.label.toUpperCase()}
              </p>
              <Amount value={periodTotal} className="text-2xl sm:text-[28px] font-bold tracking-tight mt-1 block" />
              <p className="text-[11px] text-[#9C958B] mt-2 truncate">
                {filteredExpenses.length} expense {filteredExpenses.length === 1 ? "entry" : "entries"}
              </p>
            </div>
            <div className="rounded-2xl bg-paper-elevated border border-rule p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-col justify-between min-h-[96px]">
              <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                CASH SPEND
              </p>
              <Amount value={cashOutflow} className="text-2xl sm:text-[28px] font-bold text-ink tracking-tight mt-1 block" />
              <p className="text-[11px] text-ink-muted mt-2 truncate">Paid from shop cash drawer</p>
            </div>
            <div className="rounded-2xl bg-paper-elevated border border-rule p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-col justify-between min-h-[96px]">
              <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                ONLINE / BANK
              </p>
              <Amount value={digitalOutflow} className="text-2xl sm:text-[28px] font-bold text-ink tracking-tight mt-1 block" />
              <p className="text-[11px] text-ink-muted mt-2 truncate">UPI &amp; bank transfers</p>
            </div>
            <div className="rounded-2xl bg-paper-elevated border border-rule p-4 shadow-[0_1px_2px_rgba(24,22,20,0.03)] flex flex-col justify-between min-h-[96px]">
              <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-ink-muted">
                ACTIVE ENTRIES
              </p>
              <p className="text-2xl sm:text-[28px] font-bold text-crimson tabular-nums leading-none mt-1">
                {filteredExpenses.length}
              </p>
              <p className="text-[11px] text-ink-muted mt-2 truncate">Audited shop expenses</p>
            </div>
          </section>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            {!isConsole && (
              <p className="text-[11px] font-mono uppercase tracking-wider text-vermilion">
                Shop Outflows
              </p>
            )}
            <h1 className={`${isConsole ? "text-lg" : "text-2xl"} font-semibold tracking-tight text-ink`}>
              Expenses Ledger
            </h1>
            <p className="text-xs text-ink-secondary mt-0.5">
              Daily, weekly, monthly, and yearly shop expenses via Cash or Online.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex flex-wrap items-center gap-1 bg-paper-subtle p-1 rounded-xl border border-rule">
              {EXPENSE_FILTERS.map((f) => (
                <button
                  key={f.code}
                  type="button"
                  onClick={() => setPeriod(f.code)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    period === f.code
                      ? "bg-white text-ink shadow-xs font-semibold"
                      : "text-ink-secondary hover:text-ink"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => (showAdd ? resetForm() : setShowAdd(true))}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-ink hover:bg-vermilion text-white transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Expense
            </button>
          </div>
        </div>

        {showAdd && !editingId && expenseFormCard}

        {showAdd && editingId && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Edit Expense"
            onClick={resetForm}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4"
          >
            {expenseFormCard}
          </div>
        )}

        <div className="bg-paper-elevated border border-rule rounded-2xl shadow-slip overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-rule bg-paper-subtle/60 text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4">Method</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule text-sm bg-white/60">
                {filteredExpenses.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 px-4 text-center text-xs text-ink-muted">
                      No expenses recorded for this period yet.
                    </td>
                  </tr>
                )}
                {filteredExpenses.map((ex) => (
                  <tr key={ex.id} className="hover:bg-paper-subtle/35 transition-colors">
                    <td className="py-3.5 px-4 font-mono text-xs text-ink-secondary">
                      {ex.transactionDate}
                    </td>
                    <td className="py-3.5 px-4 font-medium text-ink">{ex.category}</td>
                    <td className="py-3.5 px-4 text-xs text-ink-secondary">{ex.description}</td>
                    <td className="py-3.5 px-4">
                      <StatusPill tone="neutral">{formatPaymentMethod(ex.paymentMethod)}</StatusPill>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <Amount value={ex.amount} className="font-semibold text-ink" />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openEdit(ex)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium text-ink-secondary hover:text-ink bg-white border border-rule hover:border-ink transition-colors"
                        title="Edit expense"
                      >
                        <Pencil className="w-3 h-3" />
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
