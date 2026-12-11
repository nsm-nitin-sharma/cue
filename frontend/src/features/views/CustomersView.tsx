"use client";

import React, { useMemo, useState } from "react";
import { IndianRupee, Check, Pencil, MessageCircle, X, Search } from "lucide-react";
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
import { formatTimeIST } from "@/lib/format";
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
  const [modalAnchor, setModalAnchor] = useState<HTMLElement | null>(null);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editArea, setEditArea] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<"cash" | "upi" | "bank">("cash");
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

  const openEdit = (c: Customer, anchor?: HTMLElement | null) => {
    triggerHaptic("light");
    setModalAnchor(anchor ?? null);
    setActiveCustomer(null);
    setEditingCustomer(c);
    setEditName(c.name);
    setEditPhone(c.phone ?? "");
    setEditArea(c.areaNote ?? "");
  };

  const openCollect = (c: Customer, anchor?: HTMLElement | null) => {
    triggerHaptic("light");
    setModalAnchor(anchor ?? null);
    setEditingCustomer(null);
    setActiveCustomer(c);
    setPayAmount(String(c.outstandingBalance));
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

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <div className="max-w-[1440px] mx-auto space-y-6">
        {/* Page Header */}
        <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="type-caption uppercase tracking-[0.08em] text-vermilion font-semibold">
              {ledgerTab === "customers" ? "Customer Credit Ledger" : "Wholesale Accounts Payable"}
            </p>
            <h1 className="type-large-title text-ink mt-1">
              {ledgerTab === "customers" ? "Khata & Receivables" : "Supplier Payables"}
            </h1>
            <p className="type-subheadline text-ink-secondary mt-1">
              {ledgerTab === "customers"
                ? "Track pending customer credit balances, history, and WhatsApp payment reminders."
                : "Track wholesale supplier credit and outgoing supplier settlements."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <AppleSegmentedControl
              ariaLabel="Ledger type"
              value={ledgerTab}
              onChange={(next) => {
                setLedgerTab(next);
                setActiveCustomer(null);
                setEditingCustomer(null);
              }}
              options={[
                { value: "customers", label: "Customers", badge: customers.length },
                { value: "suppliers", label: "Suppliers", badge: suppliers.length },
              ]}
            />
            {settledCount > 0 && (
              <AppleButton
                variant={showSettled ? "primary" : "secondary"}
                size="md"
                onClick={() => {
                  triggerHaptic("selection");
                  setShowSettled((v) => !v);
                }}
              >
                {showSettled ? `Showing All (${activeList.length})` : `Show Settled (${settledCount})`}
              </AppleButton>
            )}
          </div>
        </header>

        {/* Optical KPI Summary Strip */}
        <section
          aria-label="Ledger summary"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
        >
          <AppleCard variant="elevated" padding="md" className="flex flex-col justify-between min-h-[104px]">
            <div className="flex items-center justify-between gap-2">
              <p className="type-caption uppercase tracking-[0.06em] text-ink-muted">
                {ledgerTab === "customers" ? "Total Receivable" : "Total Payable"}
              </p>
              <AppleBadge tone={totalPendingAmt > 0 ? "ochre" : "sage"} dot>
                {pendingCustomers.length} due
              </AppleBadge>
            </div>
            <Amount
              value={totalPendingAmt}
              className="type-metric text-[1.5rem] sm:text-[1.75rem] font-bold text-ink mt-2 block"
            />
            <p className="type-footnote text-ink-secondary mt-1.5 truncate">
              Active pending {ledgerTab === "customers" ? "accounts" : "suppliers"}
            </p>
          </AppleCard>

          <AppleCard variant="elevated" padding="md" className="flex flex-col justify-between min-h-[104px]">
            <p className="type-caption uppercase tracking-[0.06em] text-ink-muted">Total Profiles</p>
            <p className="type-metric text-[1.5rem] sm:text-[1.75rem] font-bold text-ink mt-2">
              {activeList.length}
            </p>
            <p className="type-footnote text-ink-secondary mt-1.5 truncate">
              {customers.length} customers · {suppliers.length} suppliers
            </p>
          </AppleCard>

          <AppleCard variant="elevated" padding="md" className="flex flex-col justify-between min-h-[104px]">
            <p className="type-caption uppercase tracking-[0.06em] text-ink-muted">Payment Pending</p>
            <p
              className={`type-metric text-[1.5rem] sm:text-[1.75rem] font-bold mt-2 ${
                pendingCustomers.length > 0 ? "text-ochre" : "text-sage"
              }`}
            >
              {pendingCustomers.length}
            </p>
            <p className="type-footnote text-ink-secondary mt-1.5 truncate">
              1-tap WhatsApp reminders
            </p>
          </AppleCard>

          <AppleCard variant="elevated" padding="md" className="flex flex-col justify-between min-h-[104px]">
            <p className="type-caption uppercase tracking-[0.06em] text-ink-muted">Settled Accounts</p>
            <p className="type-metric text-[1.5rem] sm:text-[1.75rem] font-bold text-sage mt-2">
              {settledCount}
            </p>
            <p className="type-footnote text-ink-secondary mt-1.5 truncate">
              Zero balance remaining
            </p>
          </AppleCard>
        </section>

        {/* Search Filter */}
        {activeList.length > 0 && (
          <div className="max-w-sm">
            <AppleInput
              type="search"
              placeholder={`Search ${ledgerTab === "customers" ? "customers" : "suppliers"} by name, phone, area…`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              leftIcon={<Search className="w-4 h-4" />}
            />
          </div>
        )}

        {/* Empty State */}
        {visibleCustomers.length === 0 && (
          <AppleCard variant="elevated" padding="lg" className="text-center py-12">
            <p className="type-body text-ink-secondary">
              {activeList.length === 0
                ? ledgerTab === "customers"
                  ? "No customers in Credit Ledger yet. Record a credit sale via voice or type bar to start tracking."
                  : "No suppliers recorded yet. Log supplier credit purchases via voice or type bar to track payables."
                : searchQuery.trim()
                  ? `No ${ledgerTab} matching "${searchQuery.trim()}".`
                  : "All balances are settled! Tap Show Settled above to view settled accounts."}
            </p>
          </AppleCard>
        )}

        {/* Mobile & Tablet Cards (<1024px) */}
        {visibleCustomers.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 lg:hidden">
            {visibleCustomers.map((c) => {
              const customerCreditSales = getCustomerCreditSales(c.id);
              return (
                <AppleCard key={c.id} variant="elevated" padding="md" className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="type-title-3 text-ink truncate">{c.name}</h3>
                        {c.areaNote && (
                          <AppleBadge tone="neutral" size="sm">
                            {c.areaNote}
                          </AppleBadge>
                        )}
                      </div>
                      {c.phone && (
                        <p className="type-footnote font-mono text-ink-muted mt-1">{c.phone}</p>
                      )}
                      <div className="mt-2.5">
                        <StatusPill tone={c.outstandingBalance > 0 ? "ochre" : "sage"} dot>
                          {c.outstandingBalance > 0 ? "Payment Pending" : "Settled"}
                        </StatusPill>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="type-caption uppercase text-ink-muted">Balance</p>
                      <Amount
                        value={c.outstandingBalance}
                        className={`type-metric text-[1.25rem] font-semibold block mt-0.5 ${
                          c.outstandingBalance > 0 ? "text-ochre" : "text-sage"
                        }`}
                      />
                    </div>
                  </div>

                  {/* Mobile Actions with >=44px hit targets */}
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <AppleButton
                      variant="secondary"
                      size="sm"
                      hitPadding
                      className="min-h-[44px]"
                      onClick={(e) => openEdit(c, e.currentTarget)}
                      title={`Edit ${c.name}`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit
                    </AppleButton>
                    {c.outstandingBalance > 0 && (
                      <>
                        {ledgerTab === "customers" && (
                          <a
                            href={buildWhatsAppUrl(
                              c.phone,
                              buildKhataReminderMessage(c, store.name, language)
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => triggerHaptic("light")}
                            className="apple-pressable apple-hit-target apple-focus-ring inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-[0.625rem] text-[0.75rem] font-medium bg-sage-soft text-sage border border-sage/25"
                            title={`Send WhatsApp reminder to ${c.name}`}
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            Remind
                          </a>
                        )}
                        <AppleButton
                          variant="primary"
                          size="sm"
                          hitPadding
                          className="min-h-[44px]"
                          onClick={(e) => openCollect(c, e.currentTarget)}
                        >
                          <IndianRupee className="w-3.5 h-3.5" />
                          {ledgerTab === "suppliers" ? "Pay Supplier" : "Settle Udhaar"}
                        </AppleButton>
                      </>
                    )}
                  </div>

                  {customerCreditSales.length > 0 && (
                    <div className="pt-3 border-t border-rule space-y-2">
                      <p className="type-caption uppercase tracking-[0.06em] text-ink-muted">
                        Credit History ({customerCreditSales.length})
                      </p>
                      <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                        {customerCreditSales.map((u) => (
                          <div
                            key={u.id}
                            className="flex items-center justify-between gap-2 text-xs py-1.5 px-2.5 rounded-[0.625rem] bg-paper-subtle/60 border border-rule/70"
                          >
                            <div className="min-w-0">
                              <p className="text-ink truncate font-medium">
                                {u.items.length > 0
                                  ? u.items
                                      .map((it) => `${it.quantity} ${it.unit} ${it.productName}`)
                                      .join(", ")
                                  : "Direct Credit Entry"}
                              </p>
                              <p className="type-caption font-mono text-ink-muted">
                                {u.transactionDate} · {formatTimeIST(u.createdAt)}
                              </p>
                            </div>
                            <Amount
                              value={u.totalAmount - u.paidAmount}
                              className="font-medium text-ochre shrink-0"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </AppleCard>
              );
            })}
          </div>
        )}

        {/* Desktop Table (>=1024px) */}
        {visibleCustomers.length > 0 && (
          <AppleCard variant="elevated" padding="none" className="hidden lg:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-rule bg-paper-subtle/60 type-caption uppercase tracking-[0.06em] text-ink-muted">
                    <th className="py-3.5 px-5">Account</th>
                    <th className="py-3.5 px-4">Contact / Area</th>
                    <th className="py-3.5 px-4">Status</th>
                    {ledgerTab === "customers" && <th className="py-3.5 px-4">Credit History</th>}
                    <th className="py-3.5 px-4 text-right">Balance</th>
                    <th className="py-3.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {visibleCustomers.map((c) => {
                    const customerCreditSales = getCustomerCreditSales(c.id);
                    return (
                      <tr key={c.id} className="hover:bg-paper-subtle/35 transition-colors align-middle">
                        <td className="py-4 px-5">
                          <p className="type-headline text-ink">{c.name}</p>
                        </td>
                        <td className="py-4 px-4">
                          <div className="flex flex-col gap-1">
                            {c.phone ? (
                              <span className="type-subheadline font-mono text-ink-secondary">
                                {c.phone}
                              </span>
                            ) : (
                              <span className="type-footnote text-ink-faint">No phone</span>
                            )}
                            {c.areaNote && (
                              <div>
                                <AppleBadge tone="neutral" size="sm">
                                  {c.areaNote}
                                </AppleBadge>
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="py-4 px-4">
                          <StatusPill tone={c.outstandingBalance > 0 ? "ochre" : "sage"} dot>
                            {c.outstandingBalance > 0 ? "Pending" : "Settled"}
                          </StatusPill>
                        </td>
                        {ledgerTab === "customers" && (
                          <td className="py-4 px-4 max-w-[260px]">
                            {customerCreditSales.length === 0 ? (
                              <span className="type-footnote text-ink-faint">—</span>
                            ) : (
                              <div className="space-y-1 max-h-20 overflow-y-auto pr-1">
                                {customerCreditSales.slice(0, 3).map((u) => (
                                  <div
                                    key={u.id}
                                    className="flex items-center justify-between gap-2 type-footnote"
                                  >
                                    <span className="text-ink-secondary truncate">
                                      {u.items.length > 0
                                        ? u.items
                                            .map((it) => `${it.quantity} ${it.unit} ${it.productName}`)
                                            .join(", ")
                                        : "Direct Credit"}
                                    </span>
                                    <Amount
                                      value={u.totalAmount - u.paidAmount}
                                      className="text-ochre shrink-0 text-[0.75rem]"
                                    />
                                  </div>
                                ))}
                                {customerCreditSales.length > 3 && (
                                  <p className="type-caption text-ink-muted">
                                    +{customerCreditSales.length - 3} more entries
                                  </p>
                                )}
                              </div>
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
                            <AppleButton
                              variant="secondary"
                              size="sm"
                              hitPadding
                              className="min-h-[44px]"
                              onClick={(e) => openEdit(c, e.currentTarget)}
                              title={`Edit ${c.name}`}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              Edit
                            </AppleButton>
                            {c.outstandingBalance > 0 && (
                              <>
                                {ledgerTab === "customers" && (
                                  <a
                                    href={buildWhatsAppUrl(
                                      c.phone,
                                      buildKhataReminderMessage(c, store.name, language)
                                    )}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={() => triggerHaptic("light")}
                                    className="apple-pressable apple-hit-target apple-focus-ring inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 py-1.5 rounded-[0.625rem] text-[0.75rem] font-medium bg-sage-soft text-sage border border-sage/25 hover:opacity-90"
                                    title={`Send WhatsApp reminder to ${c.name}`}
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                    Remind
                                  </a>
                                )}
                                <AppleButton
                                  variant="primary"
                                  size="sm"
                                  hitPadding
                                  className="min-h-[44px]"
                                  onClick={(e) => openCollect(c, e.currentTarget)}
                                >
                                  <IndianRupee className="w-3.5 h-3.5" />
                                  {ledgerTab === "suppliers" ? "Pay" : "Settle"}
                                </AppleButton>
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

        {/* Edit Customer / Supplier Sheet Modal */}
        <AppleSheetModal
          open={Boolean(editingCustomer)}
          onClose={() => setEditingCustomer(null)}
          anchorEl={modalAnchor}
          variant="adaptive"
          maxWidthClass="max-w-lg"
          ariaLabel={ledgerTab === "suppliers" ? "Edit Supplier" : "Edit Customer"}
        >
          {editingCustomer && (
            <form onSubmit={handleSaveEdit} className="p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="type-caption uppercase tracking-[0.06em] text-vermilion font-semibold">
                    {ledgerTab === "suppliers" ? "Edit Supplier" : "Edit Customer"}
                  </p>
                  <h2 className="type-title-2 text-ink mt-0.5">{editingCustomer.name}</h2>
                </div>
                <AppleButton
                  variant="ghost"
                  size="icon"
                  hitPadding
                  onClick={() => setEditingCustomer(null)}
                  aria-label="Close edit dialog"
                >
                  <X className="w-4 h-4" />
                </AppleButton>
              </div>

              <div className="space-y-3.5">
                <AppleInput
                  label={ledgerTab === "suppliers" ? "Supplier Name" : "Customer Name"}
                  type="text"
                  required
                  autoFocus
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
                <AppleInput
                  label="Phone"
                  type="text"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="+91 ..."
                  className="font-mono"
                />
                <AppleInput
                  label="Area Note"
                  type="text"
                  value={editArea}
                  onChange={(e) => setEditArea(e.target.value)}
                  placeholder="Sector / Street"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <AppleButton
                  variant="secondary"
                  size="md"
                  onClick={() => setEditingCustomer(null)}
                >
                  Cancel
                </AppleButton>
                <AppleButton type="submit" variant="primary" size="md">
                  <Check className="w-4 h-4" />
                  Save Changes
                </AppleButton>
              </div>
            </form>
          )}
        </AppleSheetModal>

        {/* Record Payment / Settle Udhaar Sheet Modal */}
        <AppleSheetModal
          open={Boolean(activeCustomer)}
          onClose={() => setActiveCustomer(null)}
          anchorEl={modalAnchor}
          variant="adaptive"
          maxWidthClass="max-w-md"
          ariaLabel={ledgerTab === "suppliers" ? "Pay Supplier" : "Record Payment"}
        >
          {activeCustomer && (
            <form onSubmit={handleCollect} className="p-5 sm:p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="type-caption uppercase tracking-[0.06em] text-sage font-semibold">
                    {ledgerTab === "suppliers" ? "Pay Supplier" : "Settle Udhaar"}
                  </p>
                  <h2 className="type-title-2 text-ink mt-0.5">{activeCustomer.name}</h2>
                  <p className="type-footnote text-ink-secondary mt-1">
                    Current balance:{" "}
                    <Amount value={activeCustomer.outstandingBalance} className="font-semibold text-ink" />
                  </p>
                </div>
                <AppleButton
                  variant="ghost"
                  size="icon"
                  hitPadding
                  onClick={() => setActiveCustomer(null)}
                  aria-label="Close payment modal"
                >
                  <X className="w-4 h-4" />
                </AppleButton>
              </div>

              <div className="space-y-4">
                <AppleInput
                  label="Amount (₹)"
                  type="number"
                  required
                  autoFocus
                  min={1}
                  step="any"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="font-mono type-metric"
                  rightSlot={
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic("selection");
                        setPayAmount(String(activeCustomer.outstandingBalance));
                      }}
                      className="apple-pressable px-2 py-1 rounded-md text-[0.6875rem] font-medium bg-vermilion-soft text-vermilion"
                    >
                      Full
                    </button>
                  }
                />

                <div className="space-y-1.5">
                  <span className="block text-[0.75rem] font-medium tracking-[0.008em] text-ink-secondary">
                    Payment Method
                  </span>
                  <AppleSegmentedControl
                    ariaLabel="Payment method"
                    value={payMethod}
                    onChange={setPayMethod}
                    className="w-full justify-between"
                    options={[
                      { value: "cash", label: "Cash" },
                      { value: "upi", label: "Online" },
                      { value: "bank", label: "Bank" },
                    ]}
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <AppleButton
                  variant="secondary"
                  size="md"
                  onClick={() => setActiveCustomer(null)}
                >
                  Cancel
                </AppleButton>
                <AppleButton type="submit" variant="primary" size="md">
                  <Check className="w-4 h-4" />
                  Save Payment
                </AppleButton>
              </div>
            </form>
          )}
        </AppleSheetModal>
      </div>
    </div>
  );
}
