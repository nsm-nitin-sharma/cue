"use client";

import React, { useMemo, useState } from "react";
import { Pencil, MessageCircle, X, Search, Check } from "lucide-react";
import {
  Amount,
  AppleBadge,
  AppleButton,
  AppleCard,
  AppleInput,
  AppleSegmentedControl,
  AppleSheetModal,
} from "@/components/ui/LedgerPrimitives";
import { triggerHaptic } from "@/lib/applePhysics";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { formatINR, formatTimeIST } from "@/lib/format";
import { buildKhataReminderMessage, buildWhatsAppUrl } from "@/lib/whatsapp";
import type { Customer } from "@/types/cue";

export function CustomersView() {
  const {
    customers,
    suppliers,
    sales,
    store,
    language,
    recordManualCustomerPayment,
    recordManualSupplierPayment,
    updateCustomer,
    todayStats,
  } = useCueWorkspace();

  const [ledgerTab, setLedgerTab] = useState<"customers" | "suppliers">("customers");
  const [activeCustomer, setActiveCustomer] = useState<Customer | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [remindCustomer, setRemindCustomer] = useState<Customer | null>(null);
  const [focusPhoneOnEdit, setFocusPhoneOnEdit] = useState(false);

  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editArea, setEditArea] = useState("");

  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<"cash" | "upi">("cash");

  const [remindPhone, setRemindPhone] = useState("");
  const [remindMessage, setRemindMessage] = useState("");

  const [showSettled, setShowSettled] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const activeList = ledgerTab === "customers" ? customers : suppliers;
  const pendingCustomers = useMemo(
    () => activeList.filter((c) => c.outstandingBalance > 0.009),
    [activeList]
  );
  const settledCount = activeList.length - pendingCustomers.length;

  const visibleCustomers = useMemo(() => {
    const base = showSettled ? activeList : pendingCustomers;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.phone && c.phone.toLowerCase().includes(q)) ||
        (c.areaNote && c.areaNote.toLowerCase().includes(q))
    );
  }, [activeList, pendingCustomers, searchQuery, showSettled]);

  const openEdit = (c: Customer, focusPhone = false) => {
    triggerHaptic("light");
    setActiveCustomer(null);
    setRemindCustomer(null);
    setEditingCustomer(c);
    setFocusPhoneOnEdit(focusPhone);
    setEditName(c.name);
    setEditPhone(c.phone ?? "");
    setEditArea(
      ledgerTab === "suppliers"
        ? (c.areaNote ?? "").replace(/\[SUPPLIER\]/gi, "").trim()
        : (c.areaNote ?? "")
    );
  };

  const openCollect = (c: Customer) => {
    triggerHaptic("light");
    setEditingCustomer(null);
    setRemindCustomer(null);
    setActiveCustomer(c);
    setPayAmount(String(c.outstandingBalance));
    setPayMethod("cash");
  };

  const openRemind = (c: Customer) => {
    triggerHaptic("light");
    setEditingCustomer(null);
    setActiveCustomer(null);
    setRemindCustomer(c);
    setRemindPhone(c.phone ?? "");
    setRemindMessage(buildKhataReminderMessage(c, store.name, language));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer || !editName.trim()) return;
    const rawNote = editArea.trim();
    const finalNote =
      ledgerTab === "suppliers"
        ? `[SUPPLIER] ${rawNote.replace(/\[SUPPLIER\]/gi, "").trim()}`.trim()
        : rawNote;
    await updateCustomer(editingCustomer.id, {
      name: editName.trim(),
      phone: editPhone.trim(),
      areaNote: finalNote,
    });
    triggerHaptic("success");
    setEditingCustomer(null);
  };

  const handleCollect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCustomer) return;
    const amt = Number(payAmount);
    if (amt <= 0) return;
    if (ledgerTab === "suppliers") {
      recordManualSupplierPayment(activeCustomer.id, amt, payMethod);
    } else {
      recordManualCustomerPayment(activeCustomer.id, amt, payMethod);
    }
    triggerHaptic("success");
    setActiveCustomer(null);
    setPayAmount("");
  };

  const handleSendWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remindCustomer || !remindPhone.trim()) return;
    const cleanPhone = remindPhone.trim();
    if (cleanPhone !== (remindCustomer.phone ?? "").trim()) {
      await updateCustomer(remindCustomer.id, {
        name: remindCustomer.name,
        phone: cleanPhone,
        areaNote: remindCustomer.areaNote ?? "",
      });
    }
    const url = buildWhatsAppUrl(cleanPhone, remindMessage);
    window.open(url, "_blank", "noopener,noreferrer");
    triggerHaptic("success");
    setRemindCustomer(null);
  };

  const totalPendingAmt =
    ledgerTab === "customers" ? todayStats.outstandingTotal : todayStats.supplierPayableTotal;

  const getCustomerCreditSales = (customerId: string) =>
    ledgerTab === "customers"
      ? sales.filter(
          (s) =>
            s.customerId === customerId &&
            s.status === "active" &&
            s.paymentStatus !== "paid" &&
            s.totalAmount - s.paidAmount > 0.009
        )
      : [];

  const pendingNamesSummary = useMemo(() => {
    if (pendingCustomers.length === 0) return "All accounts settled";
    const names = pendingCustomers.map((c) => c.name);
    if (names.length <= 3) return names.join(", ");
    return `${names.slice(0, 2).join(", ")} +${names.length - 2} more`;
  }, [pendingCustomers]);

  const receivedNum = Math.max(0, Number(payAmount) || 0);
  const balanceAfter = activeCustomer
    ? Math.max(0, activeCustomer.outstandingBalance - receivedNum)
    : 0;

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <div className="max-w-[1360px] mx-auto space-y-6">
        {/* Page Header */}
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="type-large-title text-ink">Khata</h1>
            <p className="type-subheadline text-ink-secondary mt-1">
              {ledgerTab === "customers"
                ? "Who owes you, what for, and a WhatsApp reminder in one tap."
                : "Who you owe, what for, and outgoing supplier settlements."}
            </p>
          </div>

          <AppleSegmentedControl
            ariaLabel="Ledger type"
            value={ledgerTab}
            onChange={(next) => {
              setLedgerTab(next);
              setActiveCustomer(null);
              setEditingCustomer(null);
              setRemindCustomer(null);
            }}
            options={[
              { value: "customers", label: "Customers", badge: customers.length },
              { value: "suppliers", label: "Suppliers", badge: suppliers.length },
            ]}
          />
        </header>

        {/* 4 Separate White Stat Boxes */}
        <section
          aria-label="Ledger summary"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
        >
          <AppleCard
            variant="elevated"
            padding="md"
            className="bg-paper-elevated flex flex-col justify-between min-h-[108px]"
          >
            <p className="text-[0.8125rem] font-medium text-ink-secondary">
              {ledgerTab === "customers" ? "Total receivable" : "Total payable"}
            </p>
            <Amount
              value={totalPendingAmt}
              className="type-metric text-[1.625rem] sm:text-[1.875rem] font-bold text-ochre mt-1.5 block"
            />
            <p className="type-footnote text-ink-muted mt-1.5 truncate">
              From {pendingCustomers.length}{" "}
              {ledgerTab === "customers"
                ? pendingCustomers.length === 1
                  ? "customer"
                  : "customers"
                : pendingCustomers.length === 1
                  ? "supplier"
                  : "suppliers"}
            </p>
          </AppleCard>

          <AppleCard
            variant="elevated"
            padding="md"
            className="bg-paper-elevated flex flex-col justify-between min-h-[108px]"
          >
            <p className="text-[0.8125rem] font-medium text-ink-secondary">
              {ledgerTab === "customers" ? "Customers" : "Suppliers"}
            </p>
            <p className="type-metric text-[1.625rem] sm:text-[1.875rem] font-bold text-ink mt-1.5">
              {activeList.length}
            </p>
            <p className="type-footnote text-ink-muted mt-1.5 truncate">
              {ledgerTab === "customers"
                ? `${suppliers.length} ${suppliers.length === 1 ? "supplier" : "suppliers"} listed separately`
                : `${customers.length} ${customers.length === 1 ? "customer" : "customers"} listed separately`}
            </p>
          </AppleCard>

          <AppleCard
            variant="elevated"
            padding="md"
            className="bg-paper-elevated flex flex-col justify-between min-h-[108px]"
          >
            <p className="text-[0.8125rem] font-medium text-ink-secondary">Payment pending</p>
            <p
              className={`type-metric text-[1.625rem] sm:text-[1.875rem] font-bold mt-1.5 ${
                pendingCustomers.length > 0 ? "text-ochre" : "text-sage"
              }`}
            >
              {pendingCustomers.length}
            </p>
            <p className="type-footnote text-ink-muted mt-1.5 truncate" title={pendingNamesSummary}>
              {pendingNamesSummary}
            </p>
          </AppleCard>

          <AppleCard
            variant="elevated"
            padding="md"
            className="bg-paper-elevated flex flex-col justify-between min-h-[108px]"
          >
            <p className="text-[0.8125rem] font-medium text-ink-secondary">Settled accounts</p>
            <p className="type-metric text-[1.625rem] sm:text-[1.875rem] font-bold text-sage mt-1.5">
              {settledCount}
            </p>
            <p className="type-footnote text-ink-muted mt-1.5 truncate">
              Zero balance remaining
            </p>
          </AppleCard>
        </section>

        {/* Filter Bar */}
        {activeList.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="w-full sm:max-w-sm">
              <AppleInput
                type="search"
                placeholder="Search by name, phone or area"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                leftIcon={<Search className="w-4 h-4" />}
              />
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic("selection");
                setShowSettled((v) => !v);
              }}
              className={`apple-pressable apple-focus-ring inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full text-[0.8125rem] font-medium border transition-colors self-start sm:self-auto ${
                showSettled
                  ? "bg-[#1D1D1F] text-white border-[#1D1D1F]"
                  : "bg-paper-elevated text-ink-secondary border-rule hover:text-ink"
              }`}
            >
              Show settled ({settledCount})
            </button>
          </div>
        )}

        {/* Empty State */}
        {visibleCustomers.length === 0 && (
          <AppleCard variant="elevated" padding="lg" className="bg-paper-elevated text-center py-12">
            <p className="type-body text-ink-secondary">
              {activeList.length === 0
                ? ledgerTab === "customers"
                  ? "No customers in Khata yet. Record a credit sale via voice or type bar to start tracking."
                  : "No suppliers recorded yet. Log supplier credit purchases via voice or type bar to track payables."
                : searchQuery.trim()
                  ? `No ${ledgerTab} matching "${searchQuery.trim()}".`
                  : "All balances are settled! Tap Show settled above to view zero-balance accounts."}
            </p>
          </AppleCard>
        )}

        {/* Mobile & Tablet Cards (<1024px) */}
        {visibleCustomers.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 lg:hidden">
            {visibleCustomers.map((c) => {
              const customerCreditSales = getCustomerCreditSales(c.id);
              const latestCredit = customerCreditSales[0];
              const cleanArea =
                ledgerTab === "suppliers"
                  ? (c.areaNote ?? "").replace(/\[SUPPLIER\]/gi, "").trim()
                  : c.areaNote;
              return (
                <AppleCard key={c.id} variant="elevated" padding="md" className="bg-paper-elevated space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="type-headline text-ink truncate">{c.name}</h3>
                        {cleanArea && (
                          <AppleBadge tone="neutral" size="sm">
                            {cleanArea}
                          </AppleBadge>
                        )}
                      </div>
                      {c.phone ? (
                        <p className="type-footnote font-mono text-ink-secondary mt-1">{c.phone}</p>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openEdit(c, true)}
                          className="mt-1 text-[0.75rem] font-medium text-[#0071E3] hover:underline"
                        >
                          Add phone number
                        </button>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-[0.6875rem] font-medium text-ink-muted">Balance</p>
                      <Amount
                        value={c.outstandingBalance}
                        className={`type-metric text-[1.25rem] font-semibold block mt-0.5 ${
                          c.outstandingBalance > 0 ? "text-ochre" : "text-sage"
                        }`}
                      />
                    </div>
                  </div>

                  {latestCredit && (
                    <div className="px-3 py-2 rounded-xl bg-paper-subtle/60 border border-rule/70">
                      <p className="text-[0.6875rem] font-medium text-ink-muted">Last credit</p>
                      <p className="text-[0.8125rem] text-ink font-medium truncate mt-0.5">
                        {latestCredit.items.length > 0
                          ? latestCredit.items
                              .map((it) => `${it.quantity} ${it.unit} ${it.productName}`)
                              .join(", ")
                          : "Direct credit entry"}
                      </p>
                      <p className="type-caption font-mono text-ink-muted mt-0.5">
                        {latestCredit.transactionDate} · {formatTimeIST(latestCredit.createdAt)}
                      </p>
                    </div>
                  )}

                  {/* Mobile Actions */}
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openEdit(c, false)}
                      className="apple-pressable apple-focus-ring inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-full text-[0.8125rem] font-medium bg-paper-subtle/80 text-ink hover:bg-paper-wash transition-colors"
                    >
                      Edit
                    </button>
                    {c.outstandingBalance > 0 && (
                      <>
                        {ledgerTab === "customers" && (
                          <button
                            type="button"
                            onClick={() => openRemind(c)}
                            className="apple-pressable apple-focus-ring inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-full text-[0.8125rem] font-medium bg-sage-soft text-sage border border-sage/25 hover:opacity-90 transition-opacity"
                          >
                            Remind
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openCollect(c)}
                          className="apple-pressable apple-focus-ring inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-full text-[0.8125rem] font-medium bg-[#1D1D1F] text-white hover:bg-[#1D1D1F]/90 transition-colors"
                        >
                          Settle
                        </button>
                      </>
                    )}
                  </div>
                </AppleCard>
              );
            })}
          </div>
        )}

        {/* Desktop Table (>=1024px) */}
        {visibleCustomers.length > 0 && (
          <AppleCard
            variant="elevated"
            padding="none"
            className="hidden lg:block bg-paper-elevated overflow-hidden"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-rule text-[0.75rem] font-medium text-ink-muted">
                    <th className="py-3.5 px-5 font-medium">
                      {ledgerTab === "customers" ? "Customer" : "Supplier"}
                    </th>
                    {ledgerTab === "customers" && (
                      <th className="py-3.5 px-4 font-medium">Last credit</th>
                    )}
                    <th className="py-3.5 px-4 font-medium text-right">Balance</th>
                    <th className="py-3.5 px-5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {visibleCustomers.map((c) => {
                    const customerCreditSales = getCustomerCreditSales(c.id);
                    const latestCredit = customerCreditSales[0];
                    const cleanArea =
                      ledgerTab === "suppliers"
                        ? (c.areaNote ?? "").replace(/\[SUPPLIER\]/gi, "").trim()
                        : c.areaNote;
                    return (
                      <tr key={c.id} className="hover:bg-paper-subtle/30 transition-colors align-middle">
                        <td className="py-4 px-5">
                          <div className="flex items-center gap-2">
                            <span className="type-headline text-ink">{c.name}</span>
                            {cleanArea && (
                              <span className="text-[0.75rem] text-ink-muted">· {cleanArea}</span>
                            )}
                          </div>
                          {c.phone ? (
                            <p className="type-footnote font-mono text-ink-secondary mt-0.5">
                              {c.phone}
                            </p>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openEdit(c, true)}
                              className="mt-0.5 text-[0.75rem] font-medium text-[#0071E3] hover:underline"
                            >
                              Add phone number
                            </button>
                          )}
                        </td>

                        {ledgerTab === "customers" && (
                          <td className="py-4 px-4 max-w-[320px]">
                            {latestCredit ? (
                              <div>
                                <p className="text-[0.875rem] text-ink truncate">
                                  {latestCredit.items.length > 0
                                    ? latestCredit.items
                                        .map((it) => `${it.quantity} ${it.unit} ${it.productName}`)
                                        .join(", ")
                                    : "Direct credit"}
                                </p>
                                <p className="text-[0.75rem] font-mono text-ink-muted mt-0.5">
                                  {latestCredit.transactionDate} · {formatTimeIST(latestCredit.createdAt)}
                                  {customerCreditSales.length > 1 &&
                                    ` · +${customerCreditSales.length - 1} more`}
                                </p>
                              </div>
                            ) : (
                              <span className="text-[0.8125rem] text-ink-faint">—</span>
                            )}
                          </td>
                        )}

                        <td className="py-4 px-4 text-right">
                          <Amount
                            value={c.outstandingBalance}
                            className={`type-metric text-[1rem] font-semibold ${
                              c.outstandingBalance > 0 ? "text-ochre" : "text-sage"
                            }`}
                          />
                        </td>

                        <td className="py-4 px-5 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => openEdit(c, false)}
                              className="apple-pressable apple-focus-ring inline-flex items-center justify-center px-3.5 py-1.5 rounded-full text-[0.8125rem] font-medium bg-paper-subtle/80 text-ink hover:bg-paper-wash transition-colors"
                            >
                              Edit
                            </button>
                            {c.outstandingBalance > 0 && (
                              <>
                                {ledgerTab === "customers" && (
                                  <button
                                    type="button"
                                    onClick={() => openRemind(c)}
                                    className="apple-pressable apple-focus-ring inline-flex items-center justify-center px-3.5 py-1.5 rounded-full text-[0.8125rem] font-medium bg-sage-soft text-sage border border-sage/25 hover:opacity-90 transition-opacity"
                                  >
                                    Remind
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openCollect(c)}
                                  className="apple-pressable apple-focus-ring inline-flex items-center justify-center px-4 py-1.5 rounded-full text-[0.8125rem] font-medium bg-[#1D1D1F] text-white hover:bg-[#1D1D1F]/90 transition-colors"
                                >
                                  Settle
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </AppleCard>
        )}

        {/* Settle with <Name> Modal (Page 10) */}
        <AppleSheetModal
          open={Boolean(activeCustomer)}
          onClose={() => setActiveCustomer(null)}
          variant="dialog"
          maxWidthClass="max-w-md"
          ariaLabel={activeCustomer ? `Settle with ${activeCustomer.name}` : "Settle payment"}
        >
          {activeCustomer && (
            <form onSubmit={handleCollect} className="bg-white p-6 space-y-5 rounded-[inherit]">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[12px] font-medium text-[#6E6E73]">
                    {formatINR(activeCustomer.outstandingBalance)} due
                  </p>
                  <h2 className="text-[22px] font-bold tracking-[-0.025em] text-[#1D1D1F] mt-0.5">
                    Settle with {activeCustomer.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveCustomer(null)}
                  aria-label="Close settle dialog"
                  className="w-8 h-8 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#6E6E73] hover:text-[#1D1D1F] inline-flex items-center justify-center transition-colors apple-pressable apple-focus-ring shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2.5">
                <div className="bg-[#F6F6F8] rounded-2xl divide-y divide-black/[0.06]">
                  <div className="flex items-center px-4 min-h-[50px] gap-3">
                    <label htmlFor="khata-received" className="w-24 shrink-0 text-[13px] text-[#6E6E73]">
                      Received
                    </label>
                    <div className="flex items-center gap-1 flex-1 min-w-0">
                      <span className="text-[18px] font-bold text-[#1D1D1F]">₹</span>
                      <input
                        id="khata-received"
                        type="number"
                        required
                        autoFocus
                        min={1}
                        step="any"
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        className="w-full bg-transparent text-[19px] font-bold font-mono tabular-nums text-[#1D1D1F] focus:outline-none py-1.5"
                      />
                    </div>
                  </div>

                  <div className="flex items-center px-4 min-h-[48px] gap-3">
                    <span className="w-24 shrink-0 text-[13px] text-[#6E6E73]">Paid by</span>
                    <AppleSegmentedControl
                      ariaLabel="Paid by"
                      size="sm"
                      value={payMethod}
                      onChange={setPayMethod}
                      options={[
                        { value: "cash", label: "Cash" },
                        { value: "upi", label: "Online" },
                      ]}
                    />
                  </div>

                  <div className="flex items-center px-4 min-h-[46px] gap-3">
                    <span className="w-24 shrink-0 text-[13px] text-[#6E6E73]">Balance after</span>
                    <span className="text-[13px] font-semibold text-[#1C8742]">
                      {balanceAfter <= 0.009
                        ? "₹0, fully settled"
                        : `${formatINR(balanceAfter)} remaining`}
                    </span>
                  </div>
                </div>
                <p className="px-1 text-[11px] text-[#86868B]">
                  For a part payment, type a smaller amount.
                </p>
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setActiveCustomer(null)}
                  className="apple-pressable apple-focus-ring inline-flex items-center justify-center h-10 px-5 rounded-full text-[13px] font-medium bg-[#EFEFF4] hover:bg-[#E5E5EA] text-[#1D1D1F] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 apple-pressable apple-focus-ring inline-flex items-center justify-center h-10 px-5 rounded-full text-[13px] font-medium bg-[#1D1D1F] text-white hover:bg-[#1D1D1F]/90 transition-colors"
                >
                  Settle {formatINR(receivedNum > 0 ? receivedNum : activeCustomer.outstandingBalance)}
                </button>
              </div>
            </form>
          )}
        </AppleSheetModal>

        {/* Remind <Name> Modal (Page 11) */}
        <AppleSheetModal
          open={Boolean(remindCustomer)}
          onClose={() => setRemindCustomer(null)}
          variant="dialog"
          maxWidthClass="max-w-md"
          ariaLabel={remindCustomer ? `Remind ${remindCustomer.name}` : "WhatsApp reminder"}
        >
          {remindCustomer && (
            <form onSubmit={handleSendWhatsApp} className="bg-white p-6 space-y-5 rounded-[inherit]">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[12px] font-medium text-[#6E6E73]">WhatsApp reminder</p>
                  <h2 className="text-[22px] font-bold tracking-[-0.025em] text-[#1D1D1F] mt-0.5">
                    Remind {remindCustomer.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setRemindCustomer(null)}
                  aria-label="Close reminder dialog"
                  className="w-8 h-8 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#6E6E73] hover:text-[#1D1D1F] inline-flex items-center justify-center transition-colors apple-pressable apple-focus-ring shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3.5">
                <div className="space-y-1.5">
                  <div className="bg-[#F6F6F8] rounded-2xl px-4 min-h-[46px] flex items-center gap-3">
                    <label htmlFor="remind-phone" className="w-20 shrink-0 text-[13px] text-[#6E6E73]">
                      Phone
                    </label>
                    <input
                      id="remind-phone"
                      type="tel"
                      placeholder={`Add ${remindCustomer.name}'s number`}
                      value={remindPhone}
                      onChange={(e) => setRemindPhone(e.target.value)}
                      className="flex-1 min-w-0 bg-transparent text-[14px] font-mono text-[#1D1D1F] placeholder:font-sans placeholder:text-[#8E8E93] focus:outline-none py-2"
                    />
                  </div>
                  {!remindPhone.trim() && (
                    <p className="px-1 text-[11px] text-[#86868B]">
                      A number is needed before this can be sent.
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="whatsapp-reminder-msg"
                    className="block px-1 text-[12px] font-medium text-[#6E6E73]"
                  >
                    Message
                  </label>
                  <textarea
                    id="whatsapp-reminder-msg"
                    rows={4}
                    value={remindMessage}
                    onChange={(e) => setRemindMessage(e.target.value)}
                    className="w-full px-4 py-3 rounded-2xl bg-[#EAF6EC] text-[13px] text-[#1D1D1F] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#1C8742]/20"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setRemindCustomer(null)}
                  className="apple-pressable apple-focus-ring inline-flex items-center justify-center h-10 px-5 rounded-full text-[13px] font-medium bg-[#EFEFF4] hover:bg-[#E5E5EA] text-[#1D1D1F] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!remindPhone.trim()}
                  className="flex-1 apple-pressable apple-focus-ring inline-flex items-center justify-center h-10 px-5 rounded-full text-[13px] font-medium bg-[#1C8742] text-white hover:opacity-90 disabled:bg-[#B4B4B8] disabled:cursor-not-allowed transition-colors"
                >
                  Send on WhatsApp
                </button>
              </div>
            </form>
          )}
        </AppleSheetModal>

        {/* Edit Customer / Supplier Modal (Page 12) */}
        <AppleSheetModal
          open={Boolean(editingCustomer)}
          onClose={() => setEditingCustomer(null)}
          variant="dialog"
          maxWidthClass="max-w-md"
          ariaLabel={ledgerTab === "suppliers" ? "Edit supplier" : "Edit customer"}
        >
          {editingCustomer && (
            <form onSubmit={handleSaveEdit} className="bg-white p-6 space-y-5 rounded-[inherit]">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[12px] font-medium text-[#6E6E73]">
                    {ledgerTab === "suppliers" ? "Edit supplier" : "Edit customer"}
                  </p>
                  <h2 className="text-[22px] font-bold tracking-[-0.025em] text-[#1D1D1F] mt-0.5">
                    {editName.trim() || editingCustomer.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingCustomer(null)}
                  aria-label="Close edit dialog"
                  className="w-8 h-8 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#6E6E73] hover:text-[#1D1D1F] inline-flex items-center justify-center transition-colors apple-pressable apple-focus-ring shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                <div className="bg-[#F6F6F8] rounded-2xl divide-y divide-black/[0.06]">
                  <div className="flex items-center px-4 min-h-[46px] gap-3">
                    <label htmlFor="edit-cust-name" className="w-20 shrink-0 text-[13px] text-[#6E6E73]">
                      Name
                    </label>
                    <input
                      id="edit-cust-name"
                      type="text"
                      required
                      autoFocus={!focusPhoneOnEdit}
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="flex-1 min-w-0 bg-transparent text-[14px] text-[#1D1D1F] focus:outline-none py-2"
                    />
                  </div>
                  <div className="flex items-center px-4 min-h-[46px] gap-3">
                    <label htmlFor="edit-cust-phone" className="w-20 shrink-0 text-[13px] text-[#6E6E73]">
                      Phone
                    </label>
                    <input
                      id="edit-cust-phone"
                      type="tel"
                      autoFocus={focusPhoneOnEdit}
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      placeholder="10-digit mobile number"
                      className="flex-1 min-w-0 bg-transparent text-[14px] font-mono text-[#1D1D1F] placeholder:font-sans placeholder:text-[#8E8E93] focus:outline-none py-2"
                    />
                  </div>
                  <div className="flex items-center px-4 min-h-[46px] gap-3">
                    <label htmlFor="edit-cust-area" className="w-20 shrink-0 text-[13px] text-[#6E6E73]">
                      Area
                    </label>
                    <input
                      id="edit-cust-area"
                      type="text"
                      value={editArea}
                      onChange={(e) => setEditArea(e.target.value)}
                      placeholder="Street or locality"
                      className="flex-1 min-w-0 bg-transparent text-[14px] text-[#1D1D1F] placeholder:text-[#8E8E93] focus:outline-none py-2"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="bg-[#F6F6F8] rounded-2xl px-4 min-h-[46px] flex items-center gap-3">
                    <span className="w-20 shrink-0 text-[13px] text-[#6E6E73]">Balance</span>
                    <span className="text-[14px] font-bold font-mono tabular-nums text-[#1D1D1F]">
                      {formatINR(editingCustomer.outstandingBalance)}
                    </span>
                  </div>
                  <p className="px-1 text-[11px] text-[#86868B]">
                    The balance changes only through bills and payments.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingCustomer(null)}
                  className="apple-pressable apple-focus-ring inline-flex items-center justify-center h-10 px-5 rounded-full text-[13px] font-medium bg-[#EFEFF4] hover:bg-[#E5E5EA] text-[#1D1D1F] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 apple-pressable apple-focus-ring inline-flex items-center justify-center h-10 px-5 rounded-full text-[13px] font-medium bg-[#1D1D1F] text-white hover:bg-[#1D1D1F]/90 transition-colors"
                >
                  Save changes
                </button>
              </div>
            </form>
          )}
        </AppleSheetModal>
      </div>
    </div>
  );
}
