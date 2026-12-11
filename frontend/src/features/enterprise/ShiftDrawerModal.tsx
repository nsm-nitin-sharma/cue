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
import { triggerHaptic } from "@/lib/applePhysics";
import { AppleBadge, AppleButton, AppleSheetModal } from "@/components/ui/LedgerPrimitives";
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

  const handleOpenShift = async () => {
    const val = Number(cashInput || 0);
    if (Number.isNaN(val) || val < 0) return;
    triggerHaptic("success");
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
    triggerHaptic("success");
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
    <AppleSheetModal
      open={open}
      onClose={onClose}
      variant="adaptive"
      maxWidthClass="max-w-md"
      ariaLabel="Cash Drawer & Shift Register"
    >
      <div className="px-5 py-3.5 border-b border-rule/80 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Wallet className="w-4 h-4 text-vermilion" />
          <h2 className="type-title-3 text-ink">Cash Drawer &amp; Shift Register</h2>
        </div>
        <AppleButton
          variant="ghost"
          size="icon"
          hitPadding
          onClick={onClose}
          aria-label="Close shift register"
        >
          <X className="w-4 h-4" />
        </AppleButton>
      </div>

      <div className="p-5 space-y-4">
        {!isLiveBackend ? (
          <p className="type-footnote text-ink-secondary bg-paper-subtle/80 border border-rule rounded-[0.875rem] p-3.5">
            Live Cash Drawer reconciliation syncs with Supabase. Today&apos;s estimated net cash in local view:{" "}
            <strong className="font-mono tabular-nums text-ink">{formatINR(expectedCash)}</strong>.
          </p>
        ) : migrationMissing ? (
          <div className="type-footnote text-ochre bg-ochre-soft border border-ochre/25 rounded-[0.875rem] p-3.5 flex gap-2">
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
            <div className="p-3.5 rounded-[0.875rem] bg-paper/85 border border-rule space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="type-subheadline font-semibold text-ink">
                  {activeShift ? "Active Counter Shift" : "Start New Counter Shift"}
                </span>
                <AppleBadge tone={activeShift ? "sage" : "neutral"} dot>
                  {activeShift ? "OPEN" : "CLOSED"}
                </AppleBadge>
              </div>
              {activeShift && (
                <div className="grid grid-cols-2 gap-2.5 pt-1 text-xs">
                  <div className="p-2.5 rounded-[0.75rem] bg-paper-subtle/80">
                    <p className="text-[10px] text-ink-muted">Opening Cash</p>
                    <p className="font-mono font-semibold tabular-nums text-ink mt-0.5">
                      {formatINR(activeShift.opening_cash)}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-[0.75rem] bg-paper-subtle/80">
                    <p className="text-[10px] text-ink-muted">Expected Drawer</p>
                    <p className="font-mono font-semibold tabular-nums text-sage mt-0.5">
                      {formatINR(expectedCash)}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <label className="block text-[0.75rem] font-medium text-ink-secondary">
                {activeShift ? "Physical Counted Cash (₹)" : "Opening Cash in Galla (₹)"}
              </label>
              <input
                type="number"
                min={0}
                value={cashInput}
                onChange={(e) => setCashInput(e.target.value)}
                placeholder={activeShift ? `Expected ${expectedCash}` : "e.g. 2000"}
                className="w-full px-3 py-2.5 rounded-[0.75rem] bg-paper-elevated/90 border border-rule-strong text-[0.9375rem] font-mono tabular-nums text-ink focus:outline-none focus:border-vermilion focus:ring-2 focus:ring-vermilion-ring"
              />
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional shift note..."
                className="w-full px-3 py-2.5 rounded-[0.75rem] bg-paper-elevated/90 border border-rule-strong text-[0.9375rem] text-ink focus:outline-none focus:border-vermilion focus:ring-2 focus:ring-vermilion-ring"
              />
              {error && <p className="type-footnote text-crimson">{error}</p>}
              <AppleButton
                variant={activeShift ? "primary" : "tinted"}
                size="lg"
                disabled={loading}
                onClick={activeShift ? handleCloseShift : handleOpenShift}
                className={`w-full ${!activeShift ? "!bg-sage !text-white !border-transparent hover:!bg-sage/90" : ""}`}
              >
                {activeShift ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                {activeShift ? "Close Shift & Reconcile" : "Open Counter Shift"}
              </AppleButton>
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
                      className="p-2.5 rounded-[0.75rem] bg-paper/85 border border-rule flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-ink inline-flex items-center gap-1 tabular-nums">
                          <CheckCircle2 className="w-3.5 h-3.5 text-sage shrink-0" />
                          Counted {formatINR(Number(s.counted_cash ?? 0))}
                        </p>
                        <p className="text-[10px] text-ink-muted tabular-nums">
                          Expected {formatINR(Number(s.expected_cash ?? 0))}
                        </p>
                      </div>
                      <span
                        className={`font-mono text-[11px] font-semibold tabular-nums shrink-0 ${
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
    </AppleSheetModal>
  );
}
