import { supabase } from "@/lib/supabase";
import type { BaseUnit, LanguageMode, SubscriptionTierCode, VoiceTurnResult } from "@/types/cue";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000/api/v1";

async function getAuthHeaders(): Promise<Record<string, string>> {
  if (!supabase) return {};
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const authHeaders = await getAuthHeaders();
  const headers: Record<string, string> = {
    ...authHeaders,
    ...((init.headers as Record<string, string>) ?? {}),
  };

  if (!(init.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  let resp: Response | null = null;
  let lastNetworkErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      resp = await fetch(`${API_BASE}${path}`, {
        ...init,
        headers,
      });
      lastNetworkErr = null;
      break;
    } catch (err) {
      lastNetworkErr = err;
      // Retry once after transient keep-alive/socket reset on local server
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
    }
  }
  if (!resp) {
    throw lastNetworkErr instanceof Error ? lastNetworkErr : new Error("Failed to fetch");
  }

  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({}));
    throw new Error(errBody.detail || `API request failed (${resp.status})`);
  }
  return (await resp.json()) as T;
}

export async function checkBackendHealth(): Promise<{
  status: string;
  stt_provider: string;
  llm_provider: string;
  database_schema_ready: boolean;
  llm_configured?: boolean;
  stt_configured?: boolean;
}> {
  return apiFetch("/health");
}

export async function onboardStoreRemote(payload: {
  name: string;
  city: string;
  plan_code: SubscriptionTierCode;
  seed_sample_catalog: boolean;
}) {
  return apiFetch<{ business_id: string; plan_code?: string }>("/onboarding/store", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchWorkspaceBootstrap() {
  return apiFetch<Record<string, unknown>>("/workspace/bootstrap");
}

export async function sendVoiceAudioTurn(
  audioBlob: Blob,
  operationId: string,
  language: LanguageMode
): Promise<VoiceTurnResult> {
  const form = new FormData();
  const ext = audioBlob.type.includes("mp4") ? "m4a" : audioBlob.type.includes("ogg") ? "ogg" : "webm";
  form.append("audio", audioBlob, `recording.${ext}`);
  form.append("operation_id", operationId);
  form.append("language", language);

  return apiFetch<VoiceTurnResult>("/voice/turn", {
    method: "POST",
    body: form,
  });
}

export async function sendTextCommandRemote(
  text: string,
  operationId: string,
  language: LanguageMode
): Promise<VoiceTurnResult> {
  return apiFetch<VoiceTurnResult>("/voice/text", {
    method: "POST",
    body: JSON.stringify({ text, operation_id: operationId, language }),
  });
}

export async function confirmTier3Remote(
  operationId: string,
  confirmationToken: string,
  accept = true
): Promise<VoiceTurnResult> {
  return apiFetch<VoiceTurnResult>("/voice/confirm", {
    method: "POST",
    body: JSON.stringify({
      operation_id: operationId,
      confirmation_token: confirmationToken,
      accept,
    }),
  });
}

export async function createProductFromPopupRemote(payload: {
  operation_id: string;
  name: string;
  category: string;
  base_unit: BaseUnit;
  quantity: number;
  cost_price: number;
  selling_price: number;
  low_stock_threshold: number;
  action_kind: "receive" | "sale";
}): Promise<VoiceTurnResult> {
  return apiFetch<VoiceTurnResult>("/voice/create-entity", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function syncOfflineBatchRemote(
  items: { operation_id: string; text: string; language: LanguageMode; conversation_date?: string }[]
) {
  return apiFetch<{ synced_count: number; results: VoiceTurnResult[] }>("/voice/sync-batch", {
    method: "POST",
    body: JSON.stringify({ items }),
  });
}

export async function archiveProductRemote(productId: string) {
  return apiFetch<{ status: string; product_id: string }>(
    `/inventory/products/${encodeURIComponent(productId)}/archive`,
    { method: "POST" }
  );
}

export async function clearUnusedCatalogRemote() {
  return apiFetch<{ status: string; archived_count: number }>("/inventory/clear-unused", {
    method: "POST",
  });
}

export async function addManualProductRemote(payload: {
  name: string;
  category: string;
  base_unit: BaseUnit;
  cost_price: number;
  selling_price: number;
  stock: number;
  low_stock_threshold: number;
  aliases: string[];
  barcode?: string;
  size_label?: string;
}) {
  return apiFetch<{ product: Record<string, unknown> }>("/inventory/products", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteAccountRemote() {
  return apiFetch<{ status: string; user_id: string }>("/account", {
    method: "DELETE",
  });
}

export async function addManualExpenseRemote(payload: {
  category: string;
  description: string;
  amount: number;
  payment_method: "cash" | "upi" | "bank" | "credit";
  transaction_date?: string;
}) {
  return apiFetch<Record<string, unknown>>("/expenses", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function recordCustomerPaymentRemote(payload: {
  customer_id: string;
  amount: number;
  payment_method: "cash" | "upi" | "bank";
}) {
  return apiFetch<Record<string, unknown>>("/customers/payments", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function recordSupplierPaymentRemote(payload: {
  customer_id: string;
  amount: number;
  payment_method: "cash" | "upi" | "bank";
}) {
  return apiFetch<Record<string, unknown>>("/suppliers/payments", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function reverseOperationRemote(operationId: string) {
  return apiFetch<{ status: string; reversed: boolean; summary: string }>(
    `/operations/${encodeURIComponent(operationId)}/reverse`,
    { method: "POST" }
  );
}

export async function updateProductRemote(
  productId: string,
  payload: {
    name?: string;
    category?: string;
    base_unit?: BaseUnit;
    cost_price?: number;
    selling_price?: number;
    stock?: number;
    low_stock_threshold?: number;
    aliases?: string[];
    barcode?: string;
    size_label?: string;
  }
) {
  return apiFetch<{ product: Record<string, unknown> }>(
    `/inventory/products/${encodeURIComponent(productId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    }
  );
}

export async function updateCustomerRemote(
  customerId: string,
  payload: { name?: string; phone?: string; area_note?: string }
) {
  return apiFetch<Record<string, unknown>>(`/customers/${encodeURIComponent(customerId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function updateExpenseRemote(
  expenseId: string,
  payload: {
    category?: string;
    description?: string;
    amount?: number;
    payment_method?: "cash" | "upi" | "bank" | "credit";
    transaction_date?: string;
  }
) {
  return apiFetch<Record<string, unknown>>(`/expenses/${encodeURIComponent(expenseId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export interface EvaluatorOperationItem {
  intent: string;
  product_query?: string | null;
  new_name?: string | null;
  customer_query?: string | null;
  quantity?: number | null;
  unit?: string | null;
  price_hint?: number | null;
  unit_price?: number | null;
  cost_price?: number | null;
  selling_price?: number | null;
  total_amount?: number | null;
  paid_amount?: number | null;
  payment_method?: "cash" | "upi" | "bank" | "credit" | null;
  payment_status?: "paid" | "credit" | "partial" | null;
  expense_category?: string | null;
  description?: string | null;
  query_topic?: string | null;
  relative_date?: string | null;
  is_affirmative?: boolean | null;
  is_negative?: boolean | null;
  notes?: string | null;
}

export interface EvaluatorParseResponse {
  blocked: boolean;
  reason: string | null;
  llm_provider: string;
  llm_configured: boolean;
  proposal: {
    detected_language: LanguageMode;
    confidence: number;
    has_ambiguity_or_noise_conflict: boolean;
    clarification_question: string | null;
    operations: EvaluatorOperationItem[];
  } | null;
}

export async function transcribeEvaluatorAudio(
  audioBlob: Blob,
  language: LanguageMode,
  vocabHints: string[] = []
): Promise<{
  text: string;
  detected_language: string;
  confidence: number;
  provider: string;
  is_unclear: boolean;
}> {
  const form = new FormData();
  const ext = audioBlob.type.includes("mp4") ? "m4a" : audioBlob.type.includes("ogg") ? "ogg" : "webm";
  form.append("audio", audioBlob, `recording.${ext}`);
  form.append("language", language);
  form.append("vocab_hints", JSON.stringify(vocabHints.slice(0, 20)));

  return apiFetch("/evaluator/transcribe", {
    method: "POST",
    body: form,
  });
}

export async function parseEvaluatorCommand(payload: {
  text: string;
  language: LanguageMode;
  context_summary?: Record<string, unknown>;
  catalog_hints?: Record<string, unknown>[];
  customer_hints?: Record<string, unknown>[];
}): Promise<EvaluatorParseResponse> {
  return apiFetch<EvaluatorParseResponse>("/evaluator/parse", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function loginAsEvaluatorRemote(): Promise<{
  access_token: string;
  refresh_token: string;
  email: string;
  business_id: string;
}> {
  return apiFetch("/evaluator/login", {
    method: "POST",
  });
}

export interface EnterpriseInsights {
  date: string;
  today_sales_count: number;
  today_revenue: number;
  today_collected: number;
  today_credit: number;
  today_expenses: number;
  today_estimated_profit: number;
  inventory_value: number;
  low_stock_items: {
    id: string;
    name: string;
    stock: number;
    threshold: number;
    unit: string;
    cost_price: number;
    suggested_reorder_qty: number;
    estimated_cost: number;
  }[];
  dead_stock_items: {
    id: string;
    name: string;
    stock: number;
    unit: string;
    tied_up_value: number;
  }[];
  expiring_soon: {
    id: string;
    name: string;
    stock: number;
    expiry_date: string;
  }[];
  total_receivable: number;
  total_payable: number;
  top_due_customers: { id: string; name: string; phone: string; balance: number }[];
  briefing_text: string;
}

export interface ScannedBillItem {
  spoken_name: string;
  matched_product_id: string | null;
  matched_product_name: string | null;
  quantity: number;
  unit: BaseUnit;
  unit_cost: number;
  line_total: number;
}

export interface ShiftRecord {
  id: string;
  opening_cash: number;
  expected_cash?: number | null;
  live_expected_cash?: number | null;
  counted_cash?: number | null;
  variance?: number | null;
  status: "open" | "closed";
  notes?: string | null;
  opened_at: string;
  closed_at?: string | null;
}

export async function fetchEnterpriseInsights(): Promise<EnterpriseInsights> {
  return apiFetch<EnterpriseInsights>("/enterprise/insights");
}

export async function scanSupplierBillRemote(imageFile: File): Promise<{
  gemini_configured: boolean;
  supplier_name: string | null;
  items: ScannedBillItem[];
  note: string | null;
}> {
  const form = new FormData();
  form.append("image", imageFile);
  return apiFetch("/enterprise/scan-bill", {
    method: "POST",
    body: form,
  });
}

export async function fetchShiftsRemote(): Promise<{
  migration_required: boolean;
  active_shift: ShiftRecord | null;
  shifts: ShiftRecord[];
}> {
  return apiFetch("/enterprise/shifts");
}

export async function openShiftRemote(opening_cash: number, notes?: string) {
  return apiFetch<{ shift: ShiftRecord }>("/enterprise/shifts/open", {
    method: "POST",
    body: JSON.stringify({ opening_cash, notes }),
  });
}

export async function closeShiftRemote(counted_cash: number, notes?: string) {
  return apiFetch<{ shift: ShiftRecord }>("/enterprise/shifts/close", {
    method: "POST",
    body: JSON.stringify({ counted_cash, notes }),
  });
}

export async function fetchAuditLogRemote(): Promise<{
  events: {
    id: string;
    kind: string;
    title: string;
    detail: string;
    status: string;
    created_at: string;
  }[];
}> {
  return apiFetch("/enterprise/audit-log");
}

export interface BarcodeLookupResponse {
  found_in_store: boolean;
  barcode: string;
  product: {
    id: string;
    sku_code: string;
    barcode: string;
    size_label?: string;
    name: string;
    category: string;
    base_unit: BaseUnit;
    cost_price: number;
    selling_price: number;
    stock: number;
  } | null;
  suggestion: {
    name: string;
    brand: string;
    category: string;
    base_unit: BaseUnit;
    size_label?: string;
    pack_label: string;
    image_url?: string | null;
    source: string;
  } | null;
}

export async function lookupBarcodeRemote(barcode: string): Promise<BarcodeLookupResponse> {
  return apiFetch<BarcodeLookupResponse>(`/enterprise/barcode/${encodeURIComponent(barcode.trim())}`);
}

export async function posCheckoutRemote(payload: {
  items: { product_id: string; quantity: number; unit_price: number }[];
  payment_status: "paid" | "partial" | "credit";
  payment_method: "cash" | "upi" | "bank" | "credit";
  paid_amount?: number;
  customer_id?: string;
  notes?: string;
}) {
  return apiFetch<{
    status: string;
    items_count: number;
    total_amount: number;
    sale_ids: string[];
  }>("/enterprise/pos-checkout", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function posReceiveRemote(payload: {
  items: { product_id: string; quantity: number; unit_cost: number }[];
  notes?: string;
}) {
  return apiFetch<{ status: string; items_count: number }>("/enterprise/pos-receive", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
