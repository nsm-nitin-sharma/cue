import { formatINR } from "@/lib/format";
import type { Customer, LanguageMode, Sale } from "@/types/cue";

function normalizeIndianPhone(phone?: string): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return digits;
  return digits;
}

export function buildWhatsAppUrl(phone: string | undefined, message: string): string {
  const norm = normalizeIndianPhone(phone);
  const encoded = encodeURIComponent(message);
  return norm ? `https://wa.me/${norm}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildKhataReminderMessage(
  customer: Customer,
  storeName: string,
  language: LanguageMode = "hinglish"
): string {
  const due = formatINR(customer.outstandingBalance);
  if (language === "en") {
    return `Hello ${customer.name}, polite reminder from ${storeName}: your pending khata balance is ${due}. Please settle at your convenience. Thank you!`;
  }
  if (language === "hi") {
    return `नमस्ते ${customer.name} जी, ${storeName} की ओर से विनम्र निवेदन है कि आपका बकाया खाता राशि ${due} है। कृपया सुविधा अनुसार भुगतान करें। धन्यवाद!`;
  }
  return `Namaste ${customer.name} ji, ${storeName} ki taraf se reminder: aapka pending khata balance ${due} hai. Kripya suvidha anusar payment kar dein. Dhanyavaad!`;
}

export function buildSaleBillWhatsAppMessage(sale: Sale, storeName: string): string {
  const lines = sale.items.map(
    (it) => `• ${it.productName} (${it.quantity} ${it.unit}) — ${formatINR(it.lineTotal)}`
  );
  return [
    `*${storeName} — Digital Bill*`,
    `Date: ${sale.transactionDate}`,
    `Customer: ${sale.customerName}`,
    ...lines,
    `Total: ${formatINR(sale.totalAmount)} | Paid: ${formatINR(sale.paidAmount)} (${sale.paymentStatus.toUpperCase()})`,
    `Thank you for shopping with us!`,
  ].join("\n");
}

export function buildSupplierReorderWhatsAppMessage(
  storeName: string,
  items: { name: string; suggested_reorder_qty: number; unit: string }[]
): string {
  const lines = items.map((it) => `• ${it.name}: ${it.suggested_reorder_qty} ${it.unit}`);
  return [
    `Namaste, *${storeName}* se new stock order:`,
    ...lines,
    `Kripya availability aur rate confirm karein.`,
  ].join("\n");
}
