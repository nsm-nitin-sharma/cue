"use client";

import React, { useEffect, useState } from "react";
import { Wallet, X, Lock, Unlock, Loader2, CheckCircle2, AlertTriangle } from "lucide-react";
import {
  closeShiftRemote,
  fetchShiftsRemote,
  openShiftRemote,
  type ShiftRecord,
} from "@/lib/api";
import { formatINR } from "@/lib/format";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";

export function ShiftDrawerModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { isLiveBackend, todayStats } = useCueWorkspace();
  const [loading, setLoading] = useState(false);
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [activeShift, setActiveShift] = useState<ShiftRecord | null>(null);
  const [shifts, setShifts] = useState<ShiftRecord[]>([]);
  const [cashInput, setCashInput] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loadShifts = async () => {
    if (!isLiveBackend) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchShiftsRemote();
      setMigrationMissing(res.migration_required);
      setActiveShift(res.active_shift);
      setShifts(res.shifts || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load shifts.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) loadShifts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isLiveBackend]);

  if (!open) return null;

  const handleOpenShift = async () => {
    const val = Number(cashInput || 0);
    if (Number.isNaN(val) || val < 0) return;
    setLoading(true);
    setError(null);
    try {
      await openShiftRemote(val, notes || undefined);
      setCashInput("");
      setNotes("");
      await loadShifts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open shift.");
      setLoading(false);
    }
  };

  const handleCloseShift = async () => {
    const val = Number(cashInput || 0);
    if (Number.isNaN(val) || val < 0) return;
    setLoading(true);
    setError(null);
    try {
      await closeShiftRemote(val, notes || undefined);
      setCashInput("");
      setNotes("");
      await loadShifts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not close shift.");
      setLoading(false);
    }
  };

  const expectedCash = activeShift?.live_expected_cash ?? todayStats.cashTotal - todayStats.expensesTotal;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 backdrop-blur-sm p-4">
      <div className="w-full max-w-md bg-paper-elevated border border-rule-strong rounded-2xl shadow-dock overflow-hidden">
        <div className="px-5 py-3.5 border-b border-rule flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-vermilion" />
            <h2 className="text-sm font-semibold text-ink">Cash Drawer & Shift Register</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-paper-subtle"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[72vh] overflow-y-auto">
          {!isLiveBackend ? (
            <p className="text-xs text-ink-secondary bg-paper-subtle border border-rule rounded-xl p-3">
              Live Cash Drawer reconciliation syncs with Supabase. Today&apos;s estimated net cash in local view:{" "}
              <strong className="font-mono">{formatINR(expectedCash)}</strong>.
            </p>
          ) : migrationMissing ? (
            <div className="text-xs text-ochre bg-ochre-soft border border-ochre/25 rounded-xl p-3 flex gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Run <code>005_enterprise_os.sql</code> in Supabase SQL Editor to enable persistent Shift Register
                closing logs.
              </span>
            </div>
          ) : loading && shifts.length === 0 ? (
            <div className="py-8 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-ink-muted" />
            </div>
          ) : (
            <>
              <div className="p-3.5 rounded-xl bg-paper border border-rule space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink">
                    {activeShift ? "Active Counter Shift" : "Start New Counter Shift"}
                  </span>
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                      activeShift ? "bg-sage-soft text-sage" : "bg-paper-subtle text-ink-muted"
                    }`}
                  >
                    {activeShift ? "OPEN" : "CLOSED"}
                  </span>
                </div>
                {activeShift && (
                  <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                    <div className="p-2 rounded-lg bg-paper-subtle">
                      <p className="text-[10px] text-ink-muted">Opening Cash</p>
                      <p className="font-mono font-semibold text-ink">{formatINR(activeShift.opening_cash)}</p>
                    </div>
                    <div className="p-2 rounded-lg bg-paper-subtle">
                      <p className="text-[10px] text-ink-muted">Expected Drawer</p>
                      <p className="font-mono font-semibold text-sage">{formatINR(expectedCash)}</p>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <label className="block text-xs font-medium text-ink">
                  {activeShift ? "Physical Counted Cash (₹)" : "Opening Cash in Galla (₹)"}
                </label>
                <input
                  type="number"
                  min={0}
                  value={cashInput}
                  onChange={(e) => setCashInput(e.target.value)}
                  placeholder={activeShift ? `Expected ${expectedCash}` : "e.g. 2000"}
                  className="w-full px-3 py-2 rounded-lg bg-paper border border-rule text-xs font-mono text-ink focus:outline-none focus:border-vermilion"
                />
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional shift note..."
                  className="w-full px-3 py-2 rounded-lg bg-paper border border-rule text-xs text-ink focus:outline-none focus:border-vermilion"
                />
                {error && <p className="text-xs text-crimson">{error}</p>}
                <button
                  type="button"
                  disabled={loading}
                  onClick={activeShift ? handleCloseShift : handleOpenShift}
                  className={`w-full py-2.5 px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                    activeShift ? "bg-ink text-paper" : "bg-sage text-white"
                  }`}
                >
                  {activeShift ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                  {activeShift ? "Close Shift & Reconcile" : "Open Counter Shift"}
                </button>
              </div>

              {shifts.filter((s) => s.status === "closed").length > 0 && (
                <div className="space-y-2 pt-2 border-t border-rule">
                  <p className="text-[11px] font-mono uppercase tracking-wider text-ink-muted">
                    Recent Closed Shifts
                  </p>
                  {shifts
                    .filter((s) => s.status === "closed")
                    .slice(0, 4)
                    .map((s) => (
                      <div
                        key={s.id}
                        className="p-2.5 rounded-lg bg-paper border border-rule flex items-center justify-between text-xs"
                      >
                        <div>
                          <p className="font-medium text-ink inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-sage" />
                            Counted {formatINR(Number(s.counted_cash ?? 0))}
                          </p>
                          <p className="text-[10px] text-ink-muted">
                            Expected {formatINR(Number(s.expected_cash ?? 0))}
                          </p>
                        </div>
                        <span
                          className={`font-mono text-[11px] font-semibold ${
                            Number(s.variance ?? 0) === 0
                              ? "text-sage"
                              : Number(s.variance ?? 0) > 0
                                ? "text-ochre"
                                : "text-crimson"
                          }`}
                        >
                          {Number(s.variance ?? 0) >= 0 ? "+" : ""}
                          {formatINR(Number(s.variance ?? 0))}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
