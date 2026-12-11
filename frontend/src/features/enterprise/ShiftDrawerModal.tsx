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
      variant="dialog"
      maxWidthClass="max-w-md"
      ariaLabel="Cash Drawer & Shift Register"
    >
      <div className="bg-white p-6 space-y-5 rounded-[inherit]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[12px] font-medium text-[#6E6E73]">Cash Drawer</p>
            <h2 className="text-[22px] font-bold tracking-[-0.025em] text-[#1D1D1F] mt-0.5">
              {activeShift ? "Close Counter Shift" : "Shift Register"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shift register"
            className="w-8 h-8 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#6E6E73] hover:text-[#1D1D1F] inline-flex items-center justify-center transition-colors apple-pressable apple-focus-ring shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!isLiveBackend ? (
          <div className="space-y-4">
            <div className="bg-[#F6F6F8] rounded-2xl p-4 space-y-1.5">
              <p className="text-[13px] font-medium text-[#1D1D1F]">Local Preview Mode</p>
              <p className="text-[12px] text-[#6E6E73] leading-relaxed">
                Live Cash Drawer reconciliation syncs with Supabase. Today&apos;s estimated net cash in local view:{" "}
                <strong className="font-mono tabular-nums text-[#1D1D1F]">{formatINR(expectedCash)}</strong>.
              </p>
            </div>
            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={onClose}
                className="apple-pressable apple-focus-ring inline-flex items-center justify-center h-10 px-5 rounded-full text-[13px] font-medium bg-[#EFEFF4] hover:bg-[#E5E5EA] text-[#1D1D1F] transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        ) : migrationMissing ? (
          <div className="space-y-4">
            <div className="text-[12px] text-[#B25E09] bg-[#FDF2E4] rounded-2xl p-4 flex gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Run <code>005_enterprise_os.sql</code> in Supabase SQL Editor to enable persistent Shift Register
                closing logs.
              </span>
            </div>
            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={onClose}
                className="apple-pressable apple-focus-ring inline-flex items-center justify-center h-10 px-5 rounded-full text-[13px] font-medium bg-[#EFEFF4] hover:bg-[#E5E5EA] text-[#1D1D1F] transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        ) : loading && shifts.length === 0 ? (
          <div className="py-10 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-[#86868B]" />
          </div>
        ) : (
          <div className="space-y-4">
            {/* Shift Status Pill Row */}
            <div className="bg-[#F6F6F8] rounded-2xl divide-y divide-black/[0.06]">
              <div className="px-4 min-h-[46px] flex items-center justify-between gap-3">
                <span className="text-[13px] font-medium text-[#1D1D1F]">
                  {activeShift ? "Active shift" : "Counter status"}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                    activeShift
                      ? "bg-[#EAF6EC] text-[#1C8742]"
                      : "bg-white text-[#6E6E73]"
                  }`}
                >
                  {activeShift ? "OPEN" : "CLOSED"}
                </span>
              </div>
              {activeShift && (
                <>
                  <div className="px-4 min-h-[44px] flex items-center justify-between gap-3">
                    <span className="text-[13px] text-[#6E6E73]">Opening cash</span>
                    <span className="font-mono font-semibold tabular-nums text-[14px] text-[#1D1D1F]">
                      {formatINR(activeShift.opening_cash)}
                    </span>
                  </div>
                  <div className="px-4 min-h-[44px] flex items-center justify-between gap-3">
                    <span className="text-[13px] text-[#6E6E73]">Expected drawer</span>
                    <span className="font-mono font-semibold tabular-nums text-[14px] text-[#1C8742]">
                      {formatINR(expectedCash)}
                    </span>
                  </div>
                </>
              )}
            </div>

            {/* Grouped Input Rows */}
            <div className="bg-[#F6F6F8] rounded-2xl divide-y divide-black/[0.06]">
              <div className="flex items-center px-4 min-h-[48px] gap-3">
                <label htmlFor="shift-cash-input" className="w-28 shrink-0 text-[13px] text-[#6E6E73]">
                  {activeShift ? "Counted cash" : "Opening cash"}
                </label>
                <div className="flex items-center gap-1 flex-1 min-w-0">
                  <span className="text-[15px] font-semibold text-[#1D1D1F]">₹</span>
                  <input
                    id="shift-cash-input"
                    type="number"
                    min={0}
                    value={cashInput}
                    onChange={(e) => setCashInput(e.target.value)}
                    placeholder={activeShift ? String(expectedCash) : "2000"}
                    className="w-full bg-transparent text-[15px] font-semibold font-mono tabular-nums text-[#1D1D1F] placeholder:font-normal placeholder:text-[#8E8E93] focus:outline-none py-2"
                  />
                </div>
              </div>
              <div className="flex items-center px-4 min-h-[46px] gap-3">
                <label htmlFor="shift-notes-input" className="w-28 shrink-0 text-[13px] text-[#6E6E73]">
                  Note
                </label>
                <input
                  id="shift-notes-input"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional shift note"
                  className="flex-1 min-w-0 bg-transparent text-[14px] text-[#1D1D1F] placeholder:text-[#8E8E93] focus:outline-none py-2"
                />
              </div>
            </div>

            {error && <p className="px-1 text-[12px] text-crimson">{error}</p>}

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={loading}
                className="apple-pressable apple-focus-ring inline-flex items-center justify-center h-10 px-5 rounded-full text-[13px] font-medium bg-[#EFEFF4] hover:bg-[#E5E5EA] text-[#1D1D1F] transition-colors disabled:opacity-45"
              >
                Cancel
              </button>
              <AppleButton
                variant="primary"
                size="md"
                loading={loading}
                onClick={activeShift ? handleCloseShift : handleOpenShift}
                className={`flex-1 h-10 rounded-full text-white px-5 text-[13px] ${
                  activeShift
                    ? "bg-[#1D1D1F] hover:bg-[#1D1D1F]/90"
                    : "bg-[#1C8742] hover:bg-[#1C8742]/90"
                }`}
              >
                {activeShift ? "Close Shift & Reconcile" : "Open Counter Shift"}
              </AppleButton>
            </div>

            {shifts.filter((s) => s.status === "closed").length > 0 && (
              <div className="space-y-2 pt-2">
                <p className="px-1 text-[12px] font-medium text-[#6E6E73]">
                  Recent closed shifts
                </p>
                <div className="bg-[#F6F6F8] rounded-2xl divide-y divide-black/[0.06]">
                  {shifts
                    .filter((s) => s.status === "closed")
                    .slice(0, 4)
                    .map((s) => (
                      <div
                        key={s.id}
                        className="px-4 py-3 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-[#1D1D1F] inline-flex items-center gap-1.5 tabular-nums">
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#1C8742] shrink-0" />
                            Counted {formatINR(Number(s.counted_cash ?? 0))}
                          </p>
                          <p className="text-[11px] text-[#6E6E73] tabular-nums mt-0.5">
                            Expected {formatINR(Number(s.expected_cash ?? 0))}
                          </p>
                        </div>
                        <span
                          className={`font-mono text-[12px] font-semibold tabular-nums shrink-0 ${
                            Number(s.variance ?? 0) === 0
                              ? "text-[#1C8742]"
                              : Number(s.variance ?? 0) > 0
                                ? "text-[#B25E09]"
                                : "text-crimson"
                          }`}
                        >
                          {Number(s.variance ?? 0) >= 0 ? "+" : ""}
                          {formatINR(Number(s.variance ?? 0))}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </AppleSheetModal>
  );
}
