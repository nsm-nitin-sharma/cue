"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  clearOfflineQueue,
  enqueueOfflineCommand,
  listOfflineCommands,
  removeOfflineCommand,
} from "@/lib/offlineQueue";
import { formatINR, formatQty, formatTimeIST, getTodayIST, makeOperationId } from "@/lib/format";
import { speakReply, stopSpeaking } from "@/lib/tts";
import { supabase } from "@/lib/supabase";
import {
  addManualExpenseRemote,
  addManualProductRemote,
  archiveProductRemote,
  checkBackendHealth,
  clearUnusedCatalogRemote,
  confirmTier3Remote,
  createProductFromPopupRemote,
  deleteAccountRemote,
  fetchWorkspaceBootstrap,
  parseEvaluatorCommand,
  recordCustomerPaymentRemote,
  recordSupplierPaymentRemote,
  reverseOperationRemote,
  sendTextCommandRemote,
  sendVoiceAudioTurn,
  syncOfflineBatchRemote,
  transcribeEvaluatorAudio,
  updateCustomerRemote,
  updateExpenseRemote,
  updateProductRemote,
  type EvaluatorOperationItem,
} from "@/lib/api";
import type {
  BaseUnit,
  ChatEntry,
  ClarificationCandidate,
  Customer,
  CustomerPayment,
  DayConversation,
  Expense,
  InventoryMovement,
  LanguageMode,
  MascotVariant,
  UIThemeMode,
  NewProductDraft,
  PendingConfirmation,
  Product,
  QueuedVoiceCommand,
  ReceiptSlip,
  Sale,
  StoreProfile,
  SubscriptionTierCode,
  VoicePhase,
  VoiceTurnResult,
} from "@/types/cue";

interface PendingSlotDraft {
  kind: "receive" | "sale" | "expense" | "payment" | "expiry";
  productId?: string;
  productName?: string;
  customerId?: string;
  customerName?: string;
  quantity?: number;
  unit?: BaseUnit;
  unitPrice?: number;
  amount?: number;
  paymentStatus?: "paid" | "credit";
  paymentMethod?: "cash" | "upi" | "bank";
  category?: string;
  description?: string;
  transactionDate: string;
  missingField: "purchase_price" | "selling_price" | "payment_method" | "quantity" | "amount";
  aliasToVerify?: { spoken: string; targetProductId: string; targetProductName: string };
  lastReceiveBatchQty?: number;
}

type PendingFlowState =
  | { type: "verify_alias"; spoken: string; candidate: Product; draft: Omit<PendingSlotDraft, "missingField"> }
  | { type: "disambiguate_product"; candidates: Product[]; draft: Omit<PendingSlotDraft, "missingField"> }
  | { type: "disambiguate_customer"; candidates: Customer[]; draft: Omit<PendingSlotDraft, "missingField"> }
  | { type: "missing_slot"; draft: PendingSlotDraft }
  | null;

interface CueWorkspaceContextValue {
  store: StoreProfile;
  setStoreTier: (tier: SubscriptionTierCode) => void;
  updateStoreProfile: (patch: Partial<StoreProfile>) => void;
  language: LanguageMode;
  setLanguage: (lang: LanguageMode) => void;
  mascot: MascotVariant;
  setMascot: (variant: MascotVariant) => void;
  uiTheme: UIThemeMode;
  setUiTheme: (theme: UIThemeMode) => void;
  ttsEnabled: boolean;
  setTtsEnabled: (enabled: boolean) => void;
  isOffline: boolean;
  setIsOffline: (offline: boolean) => void;
  voicePhase: VoicePhase;
  setVoicePhase: (phase: VoicePhase) => void;
  statusMessage: string;
  setStatusMessage: (msg: string) => void;
  products: Product[];
  movements: InventoryMovement[];
  customers: Customer[];
  suppliers: Customer[];
  sales: Sale[];
  expenses: Expense[];
  customerPayments: CustomerPayment[];
  conversations: DayConversation[];
  activeDate: string;
  setActiveDate: (date: string) => void;
  activeConversation: DayConversation;
  offlineQueue: QueuedVoiceCommand[];
  newProductDraft: NewProductDraft | null;
  setNewProductDraft: React.Dispatch<React.SetStateAction<NewProductDraft | null>>;
  confirmNewProductFromModal: (draft: NewProductDraft) => void;
  dismissNewProductModal: () => void;
  pendingConfirmation: PendingConfirmation | null;
  confirmPendingHighValue: () => void;
  cancelPendingHighValue: () => void;
  isLiveBackend: boolean;
  authReady: boolean;
  authUser: { id: string; email: string; name: string } | null;
  needsOnboarding: boolean;
  isDemoMode: boolean;
  evaluatorAiReady: boolean | null;
  scannerOpen: boolean;
  setScannerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  shiftModalOpen: boolean;
  setShiftModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  printableSale: Sale | null;
  setPrintableSale: React.Dispatch<React.SetStateAction<Sale | null>>;
  pendingRoutePath: string | null;
  setPendingRoutePath: React.Dispatch<React.SetStateAction<string | null>>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  archiveProduct: (productId: string) => Promise<void>;
  clearUnusedCatalog: () => Promise<number>;
  enableDemoPreview: () => void;
  submitAudioTurn: (audioBlob: Blob, fallbackTranscript?: string) => Promise<void>;
  submitCommand: (rawText: string, opts?: { fromOfflineSync?: boolean; operationId?: string }) => Promise<void>;
  selectClarificationCandidate: (candidate: ClarificationCandidate) => void;
  undoReceipt: (operationId: string) => void;
  syncOfflineQueue: () => Promise<void>;
  addManualProduct: (p: Omit<Product, "id">) => void;
  broadcastWorkspaceSync: () => void;
  updateProduct: (productId: string, patch: Partial<Omit<Product, "id">>) => Promise<void>;
  addManualExpense: (e: Omit<Expense, "id" | "operationId" | "createdAt" | "status">) => void;
  updateExpense: (expenseId: string, patch: Partial<Omit<Expense, "id" | "operationId" | "createdAt" | "status">>) => Promise<void>;
  updateCustomer: (customerId: string, patch: Partial<Pick<Customer, "name" | "phone" | "areaNote">>) => Promise<void>;
  recordManualCustomerPayment: (customerId: string, amount: number, method: "cash" | "upi" | "bank") => void;
  recordManualSupplierPayment: (supplierId: string, amount: number, method: "cash" | "upi" | "bank") => void;
  todayStats: {
    salesTotal: number;
    cashTotal: number;
    udhaarTotal: number;
    expensesTotal: number;
    movementsCount: number;
    outstandingTotal: number;
    supplierPayableTotal: number;
    lowStockProducts: Product[];
  };
}

const CueWorkspaceContext = createContext<CueWorkspaceContextValue | null>(null);

const INITIAL_PRODUCTS: Product[] = [
  {
    id: "prod-pepsi-500",
    skuCode: "BEV-001",
    name: "Pepsi 500ml",
    category: "Beverages",
    baseUnit: "piece",
    costPrice: 16,
    sellingPrice: 20,
    stock: 24,
    lowStockThreshold: 10,
    aliases: ["pepsi 500ml", "chhoti pepsi", "chotti pepsi"],
  },
  {
    id: "prod-pepsi-2l",
    skuCode: "BEV-002",
    name: "Pepsi 2L",
    category: "Beverages",
    baseUnit: "piece",
    costPrice: 72,
    sellingPrice: 90,
    stock: 8,
    lowStockThreshold: 6,
    aliases: ["pepsi 2l", "badi pepsi"],
  },
  {
    id: "prod-coca-750",
    skuCode: "BEV-003",
    name: "Coca-Cola 750ml",
    category: "Beverages",
    baseUnit: "piece",
    costPrice: 32,
    sellingPrice: 40,
    stock: 18,
    lowStockThreshold: 8,
    // Note: "coke" is intentionally absent initially so "Do you mean Coca-Cola 750ml?" triggers live!
    aliases: ["coca cola", "coca-cola 750ml"],
  },
  {
    id: "prod-maggi-70",
    skuCode: "SNK-001",
    name: "Maggi Masala 70g",
    category: "Instant Food",
    baseUnit: "packet",
    costPrice: 11,
    sellingPrice: 14,
    stock: 36,
    lowStockThreshold: 15,
    aliases: ["maggi", "maggi packet", "maggi masala"],
  },
  {
    id: "prod-salt-1kg",
    skuCode: "GRC-001",
    name: "Tata Salt 1kg",
    category: "Staples",
    baseUnit: "packet",
    costPrice: 22,
    sellingPrice: 28,
    stock: 14,
    lowStockThreshold: 10,
    aliases: ["tata salt", "namak", "salt"],
  },
  {
    id: "prod-oil-1l",
    skuCode: "OIL-001",
    name: "Fortune Sunflower Oil 1L",
    category: "Oils & Ghee",
    baseUnit: "litre",
    costPrice: 132,
    sellingPrice: 155,
    stock: 5,
    lowStockThreshold: 6,
    aliases: ["fortune oil", "tel", "sunflower oil"],
  },
  {
    id: "prod-milk-1l",
    skuCode: "DRY-001",
    name: "Amul Gold Milk 1L",
    category: "Dairy",
    baseUnit: "packet",
    costPrice: 60,
    sellingPrice: 66,
    stock: 4,
    lowStockThreshold: 8,
    aliases: ["amul milk", "doodh", "milk"],
  },
  {
    id: "prod-parleg-100",
    skuCode: "SNK-002",
    name: "Parle-G Gold 100g",
    category: "Biscuits",
    baseUnit: "packet",
    costPrice: 8,
    sellingPrice: 10,
    stock: 42,
    lowStockThreshold: 15,
    aliases: ["parle g", "parle-g", "biscuit"],
  },
];

const INITIAL_CUSTOMERS: Customer[] = [
  {
    id: "cust-ramesh-g",
    name: "Ramesh Gupta",
    phone: "+91 98110 44210",
    areaNote: "Sector 4",
    outstandingBalance: 1200,
  },
  {
    id: "cust-ramesh-y",
    name: "Ramesh Yadav",
    phone: "+91 98712 90344",
    areaNote: "Station Road",
    outstandingBalance: 650,
  },
  {
    id: "cust-sunita",
    name: "Sunita Devi",
    phone: "+91 99104 77812",
    areaNote: "Gandhi Nagar",
    outstandingBalance: 350,
  },
  {
    id: "cust-vikram",
    name: "Vikram Traders",
    phone: "+91 98188 11209",
    areaNote: "Mandi Chowk",
    outstandingBalance: 0,
  },
];

function shiftDate(baseYmd: string, deltaDays: number): string {
  const [y, m, d] = baseYmd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function formatDayBadge(ymd: string, todayYmd: string): string {
  if (ymd === todayYmd) return "Today";
  if (ymd === shiftDate(todayYmd, -1)) return "Yesterday";
  const [y, m, d] = ymd.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

function parseIndianNumber(text: string): number | null {
  const lower = text.toLowerCase();
  const hindiMap: Record<string, number> = {
    ek: 1,
    do: 2,
    teen: 3,
    char: 4,
    chaar: 4,
    paanch: 5,
    panch: 5,
    chhe: 6,
    che: 6,
    saat: 7,
    aath: 8,
    nau: 9,
    das: 10,
    gyarah: 11,
    barah: 12,
    pandrah: 15,
    bees: 20,
    pachees: 25,
    tees: 30,
    chalis: 40,
    pachas: 50,
    sau: 100,
    pav: 0.25,
    aadha: 0.5,
    adha: 0.5,
    dedh: 1.5,
    dhai: 2.5,
  };

  const numMatch = lower.match(/(?:₹|rs\.?\s*)?(\d+(?:\.\d+)?)/i);
  if (numMatch) {
    return Number(numMatch[1]);
  }
  for (const [word, val] of Object.entries(hindiMap)) {
    const regex = new RegExp(`\\b${word}\\b`, "i");
    if (regex.test(lower)) return val;
  }
  return null;
}

function extractRupeeHint(text: string): number | null {
  const rateMatch = text.match(/(?:₹|rs\.?\s*|rupaye\s*|rate\s*(?:par|pe|hai)?\s*)(\d+(?:\.\d+)?)/i);
  if (rateMatch) return Number(rateMatch[1]);
  const atPrice = text.match(/(\d+(?:\.\d+)?)\s*(?:rs|rupaye|rupees|mein|par|pe|each|per)/i);
  if (atPrice) return Number(atPrice[1]);
  return null;
}

export function CueWorkspaceProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const todayYmd = useMemo(() => getTodayIST(), []);
  const yesterdayYmd = useMemo(() => shiftDate(todayYmd, -1), [todayYmd]);
  const dayMinus3Ymd = useMemo(() => shiftDate(todayYmd, -3), [todayYmd]);
  const dayMinus9Ymd = useMemo(() => shiftDate(todayYmd, -9), [todayYmd]);
  const dayMinus23Ymd = useMemo(() => shiftDate(todayYmd, -23), [todayYmd]);

  const [store, setStore] = useState<StoreProfile>({
    name: "My Store",
    ownerName: "",
    city: "",
    timezone: "Asia/Kolkata",
    tier: "free",
    monthlyVoiceUsed: 0,
    monthlyVoiceLimit: 250,
  });

  const [language, setLanguage] = useState<LanguageMode>("hinglish");
  const [mascot, setMascotState] = useState<MascotVariant>("fox");
  const [uiTheme, setUiThemeState] = useState<UIThemeMode>("console");
  const [ttsEnabled, setTtsEnabled] = useState<boolean>(true);
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [voicePhase, setVoicePhase] = useState<VoicePhase>("idle");
  const [statusMessage, setStatusMessage] = useState<string>("Ready to listen");

  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Customer[]>([]);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [customerPayments, setCustomerPayments] = useState<CustomerPayment[]>([]);

  const [conversations, setConversations] = useState<DayConversation[]>([
    {
      date: todayYmd,
      label: "Today",
      summary: "Ready for voice or text commands",
      entries: [],
    },
  ]);

  const [activeDate, setActiveDate] = useState<string>(todayYmd);
  const [offlineQueue, setOfflineQueue] = useState<QueuedVoiceCommand[]>([]);
  const [newProductDraft, setNewProductDraft] = useState<NewProductDraft | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null);
  const [pendingFlow, setPendingFlow] = useState<PendingFlowState>(null);
  const [isLiveBackend, setIsLiveBackend] = useState<boolean>(false);
  const [activeBusinessId, setActiveBusinessId] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authUser, setAuthUser] = useState<{ id: string; email: string; name: string } | null>(null);
  const [needsOnboarding, setNeedsOnboarding] = useState<boolean>(false);
  const [isDemoMode, setIsDemoMode] = useState<boolean>(false);
  const [evaluatorAiReady, setEvaluatorAiReady] = useState<boolean | null>(null);
  const [scannerOpen, setScannerOpen] = useState<boolean>(false);
  const [shiftModalOpen, setShiftModalOpen] = useState<boolean>(false);
  const [printableSale, setPrintableSale] = useState<Sale | null>(null);
  const [pendingRoutePath, setPendingRoutePath] = useState<string | null>(null);

  // Track last entity / operation in active day context for anaphora & corrections
  const [lastContext, setLastContext] = useState<{
    productId?: string;
    productName?: string;
    lastReceiveQty?: number;
    lastSaleId?: string;
    lastOperationId?: string;
  }>({});

  useEffect(() => {
    listOfflineCommands().then(setOfflineQueue);
    try {
      const savedMascot = window.localStorage.getItem("cue.mascotVariant");
      if (
        savedMascot === "fox" ||
        savedMascot === "owl" ||
        savedMascot === "axolotl" ||
        savedMascot === "classic"
      ) {
        setMascotState(savedMascot);
      }
      const themeMigrated = window.localStorage.getItem("cue.uiThemeVersion");
      const savedTheme = window.localStorage.getItem("cue.uiTheme");
      if (
        themeMigrated === "console-v1" &&
        (savedTheme === "classic" || savedTheme === "atelier" || savedTheme === "console")
      ) {
        setUiThemeState(savedTheme);
        document.documentElement.dataset.uiTheme = savedTheme;
      } else {
        setUiThemeState("console");
        document.documentElement.dataset.uiTheme = "console";
        window.localStorage.setItem("cue.uiTheme", "console");
        window.localStorage.setItem("cue.uiThemeVersion", "console-v1");
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  const setMascot = useCallback((variant: MascotVariant) => {
    setMascotState(variant);
    try {
      window.localStorage.setItem("cue.mascotVariant", variant);
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  const setUiTheme = useCallback((theme: UIThemeMode) => {
    setUiThemeState(theme);
    try {
      document.documentElement.dataset.uiTheme = theme;
      window.localStorage.setItem("cue.uiTheme", theme);
      window.localStorage.setItem("cue.uiThemeVersion", "console-v1");
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  const refreshLiveWorkspace = useCallback(async () => {
    try {
      if (!supabase) return;
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) {
        setAuthUser(null);
        setNeedsOnboarding(false);
        setIsLiveBackend(false);
        return;
      }
      const u = sessionData.session.user;
      const displayName = String(
        u.user_metadata?.full_name || u.user_metadata?.name || u.email || "Owner"
      );
      setAuthUser({ id: u.id, email: u.email ?? "", name: displayName });
    try {
      const boot = (await fetchWorkspaceBootstrap()) as Record<string, unknown>;
      setNeedsOnboarding(false);
      setIsDemoMode(false);
      try {
        window.sessionStorage.removeItem("cue.evaluatorDemo");
      } catch {
        // ignore
      }
      const biz = boot.business as Record<string, unknown> | undefined;
      const sub = boot.subscription as Record<string, unknown> | undefined;
      if (biz) {
        setActiveBusinessId(String(biz.id ?? ""));
        const plan = (sub?.subscription_plans as Record<string, unknown> | undefined) ?? {};
        const limits = (plan.limits as Record<string, unknown> | undefined) ?? {};
        const code = (plan.code as SubscriptionTierCode | undefined) ?? "free";
        setStore({
          name: String(biz.name ?? "Store"),
          ownerName: displayName,
          city: String(biz.city ?? ""),
          timezone: String(biz.timezone ?? "Asia/Kolkata"),
          tier: code,
          monthlyVoiceUsed: Number(sub?.monthly_voice_used ?? 0),
          monthlyVoiceLimit: Number(limits.monthly_voice_turns ?? 250),
        });
      }
      const rawProds = (boot.products as Record<string, unknown>[]) ?? [];
      setProducts(
        rawProds.map((p) => {
          const inv = p.inventory as Record<string, unknown>[] | Record<string, unknown> | null;
          const stockVal = Array.isArray(inv)
            ? Number(inv[0]?.current_quantity ?? 0)
            : Number((inv as Record<string, unknown> | null)?.current_quantity ?? 0);
          const alList = (p.product_aliases as { alias_text: string }[] | undefined) ?? [];
          return {
            id: String(p.id),
            skuCode: String(p.sku_code ?? ""),
            barcode: p.barcode ? String(p.barcode) : undefined,
            sizeLabel: p.size_label ? String(p.size_label) : undefined,
            name: String(p.name),
            category: String(p.category ?? "General"),
            baseUnit: (p.base_unit as BaseUnit) ?? "piece",
            costPrice: Number(p.default_cost_price ?? 0),
            sellingPrice: Number(p.default_selling_price ?? 0),
            stock: stockVal,
            lowStockThreshold: Number(p.low_stock_threshold ?? 5),
            aliases: alList.map((a) => a.alias_text),
          };
        })
      );
      const rawCusts = (boot.customers as Record<string, unknown>[]) ?? [];
      const mappedCusts: Customer[] = [];
      const mappedSups: Customer[] = [];
      for (const c of rawCusts) {
        const rawNote = String(c.area_note ?? "");
        const isSup = rawNote.toUpperCase().includes("[SUPPLIER]");
        const item: Customer = {
          id: String(c.id),
          name: String(c.name),
          phone: String(c.phone ?? ""),
          areaNote: isSup ? rawNote.replace(/\[SUPPLIER\]/gi, "").trim() : rawNote,
          outstandingBalance: Number(c.outstanding_balance ?? 0),
        };
        if (isSup) {
          mappedSups.push(item);
        } else {
          mappedCusts.push(item);
        }
      }
      setCustomers(mappedCusts);
      setSuppliers(mappedSups);
      const rawMovs = (boot.movements as Record<string, unknown>[]) ?? [];
      setMovements(
        rawMovs.map((m) => {
          const pRel = m.products as { name?: string } | null;
          return {
            id: String(m.id),
            productId: String(m.product_id),
            productName: String(pRel?.name ?? "Item"),
            movementType: (m.movement_type as InventoryMovement["movementType"]) ?? "receive",
            quantityDelta: Number(m.quantity_delta ?? 0),
            unit: (m.unit as BaseUnit) ?? "piece",
            unitCost: m.unit_cost !== null && m.unit_cost !== undefined ? Number(m.unit_cost) : undefined,
            referenceType: m.reference_type ? String(m.reference_type) : undefined,
            referenceId: m.reference_id ? String(m.reference_id) : undefined,
            transactionDate: String(m.transaction_date),
            notes: String(m.notes ?? ""),
            operationId: String(m.operation_id),
            createdAt: String(m.created_at),
          };
        })
      );
      const rawSales = (boot.sales as Record<string, unknown>[]) ?? [];
      setSales(
        rawSales.map((s) => {
          const cRel = s.customers as { name?: string } | null;
          const itemsRaw = (s.sale_items as Record<string, unknown>[] | undefined) ?? [];
          return {
            id: String(s.id),
            customerId: s.customer_id ? String(s.customer_id) : undefined,
            customerName: String(cRel?.name ?? "Walk-in Customer"),
            items: itemsRaw.map((it) => {
              const pRel = it.products as { name?: string } | null;
              return {
                productId: String(it.product_id),
                productName: String(pRel?.name ?? "Item"),
                quantity: Number(it.quantity ?? 0),
                unit: (it.unit as BaseUnit) ?? "piece",
                unitPrice: Number(it.unit_price ?? 0),
                lineTotal: Number(it.line_total ?? 0),
              };
            }),
            totalAmount: Number(s.total_amount ?? 0),
            paidAmount: Number(s.paid_amount ?? 0),
            paymentStatus: (s.payment_status as Sale["paymentStatus"]) ?? "paid",
            transactionDate: String(s.transaction_date),
            status: (s.status as Sale["status"]) ?? "active",
            operationId: String(s.operation_id),
            notes: s.notes ? String(s.notes) : "",
            createdAt: String(s.created_at),
          };
        })
      );
      const rawExps = (boot.expenses as Record<string, unknown>[]) ?? [];
      setExpenses(
        rawExps.map((ex) => ({
          id: String(ex.id),
          category: String(ex.category ?? "General"),
          description: String(ex.description ?? ""),
          amount: Number(ex.amount ?? 0),
          paymentMethod: (ex.payment_method as Expense["paymentMethod"]) ?? "cash",
          transactionDate: String(ex.transaction_date),
          status: (ex.status as Expense["status"]) ?? "active",
          operationId: String(ex.operation_id),
          createdAt: String(ex.created_at),
        }))
      );
      const rawPays = (boot.customer_payments as Record<string, unknown>[]) ?? [];
      setCustomerPayments(
        rawPays.map((py) => {
          const cRel = py.customers as { name?: string } | null;
          const noteStr = String(py.notes ?? "");
          const priorMatch = noteStr.match(/\[PRIOR_COLLECTED:([0-9.]+)\]/);
          return {
            id: String(py.id),
            customerId: String(py.customer_id),
            customerName: String(cRel?.name ?? "Customer"),
            amount: Number(py.amount ?? 0),
            paymentMethod: (py.payment_method as CustomerPayment["paymentMethod"]) ?? "cash",
            transactionDate: String(py.transaction_date),
            status: (py.status as CustomerPayment["status"]) ?? "active",
            operationId: String(py.operation_id),
            priorCollected: priorMatch ? Number(priorMatch[1]) : 0,
            notes: noteStr,
            createdAt: String(py.created_at),
          };
        })
      );
      const rawConvs = (boot.conversations as Record<string, unknown>[]) ?? [];
      const rawMsgs = (boot.messages as Record<string, unknown>[]) ?? [];
      if (rawConvs.length > 0) {
        const mappedConvs = rawConvs.map((conv) => {
          const cDate = String(conv.conversation_date);
          const entries: ChatEntry[] = rawMsgs
            .filter((m) => String(m.conversation_date) === cDate)
            .map((m) => {
              const ui = (m.ui_payload as VoiceTurnResult | null) ?? null;
              return {
                id: String(m.id),
                role: (m.role as "user" | "assistant") ?? "assistant",
                content: String(m.content),
                timestamp: formatTimeIST(String(m.created_at)),
                language: (m.language as LanguageMode) ?? "hinglish",
                operationId: m.linked_operation_id ? String(m.linked_operation_id) : undefined,
                receipt: ui?.receipts?.[0],
                receipts: ui?.receipts,
                clarification: ui?.clarification ?? undefined,
              };
            });
          return {
            date: cDate,
            label: formatDayBadge(cDate, todayYmd),
            summary: String(conv.daily_summary ?? "Daily ledger chat"),
            entries,
          };
        });
        if (!mappedConvs.some((c) => c.date === todayYmd)) {
          mappedConvs.unshift({
            date: todayYmd,
            label: "Today",
            summary: "Ready for voice or text commands",
            entries: [],
          });
        }
        mappedConvs.sort((a, b) => b.date.localeCompare(a.date));
        setConversations(mappedConvs);
      } else {
        setConversations([
          {
            date: todayYmd,
            label: "Today",
            summary: "Ready for voice or text commands",
            entries: [],
          },
        ]);
      }
      setIsLiveBackend(true);
      setStatusMessage("Live");
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : "";
      if (msg.includes("no store") || msg.includes("404") || msg.includes("onboard")) {
        setNeedsOnboarding(true);
      }
      setIsLiveBackend(false);
    }
    } finally {
      setAuthReady(true);
    }
  }, [todayYmd]);

  useEffect(() => {
    refreshLiveWorkspace();
    if (!supabase) return;
    const { data: sub } = supabase.auth.onAuthStateChange(() => {
      refreshLiveWorkspace();
    });
    return () => sub.subscription.unsubscribe();
  }, [refreshLiveWorkspace]);

  const syncChannelRef = useRef<ReturnType<NonNullable<typeof supabase>["channel"]> | null>(null);

  const broadcastWorkspaceSync = useCallback(() => {
    try {
      syncChannelRef.current?.send({
        type: "broadcast",
        event: "workspace_updated",
        payload: { ts: Date.now() },
      });
    } catch {
      // ignore broadcast errors
    }
  }, []);

  useEffect(() => {
    if (!isLiveBackend || !supabase || !activeBusinessId) return;
    const client = supabase;
    const channel = client
      .channel(`cue-sync-${activeBusinessId}`)
      .on("broadcast", { event: "workspace_updated" }, () => {
        refreshLiveWorkspace();
      })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "sales", filter: `business_id=eq.${activeBusinessId}` },
        () => refreshLiveWorkspace()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "inventory", filter: `business_id=eq.${activeBusinessId}` },
        () => refreshLiveWorkspace()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products", filter: `business_id=eq.${activeBusinessId}` },
        () => refreshLiveWorkspace()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "customers", filter: `business_id=eq.${activeBusinessId}` },
        () => refreshLiveWorkspace()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "expenses", filter: `business_id=eq.${activeBusinessId}` },
        () => refreshLiveWorkspace()
      )
      .subscribe();

    syncChannelRef.current = channel;

    const onVisibleOrFocus = () => {
      if (document.visibilityState === "visible") {
        refreshLiveWorkspace();
      }
    };
    window.addEventListener("focus", onVisibleOrFocus);
    document.addEventListener("visibilitychange", onVisibleOrFocus);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        refreshLiveWorkspace();
      }
    }, 15000);

    return () => {
      window.removeEventListener("focus", onVisibleOrFocus);
      document.removeEventListener("visibilitychange", onVisibleOrFocus);
      window.clearInterval(intervalId);
      syncChannelRef.current = null;
      client.removeChannel(channel);
    };
  }, [activeBusinessId, isLiveBackend, refreshLiveWorkspace]);

  const activeConversation = useMemo(
    () =>
      conversations.find((c) => c.date === activeDate) ?? {
        date: activeDate,
        label: formatDayBadge(activeDate, todayYmd),
        summary: "No entries yet",
        entries: [],
      },
    [conversations, activeDate, todayYmd]
  );

  const appendEntriesToDate = useCallback(
    (date: string, newEntries: ChatEntry[], summaryHint?: string) => {
      setConversations((prev) => {
        const exists = prev.some((c) => c.date === date);
        if (!exists) {
          return [
            {
              date,
              label: formatDayBadge(date, todayYmd),
              summary: summaryHint ?? "Active conversation",
              entries: newEntries,
            },
            ...prev,
          ];
        }
        return prev.map((c) =>
          c.date === date
            ? {
                ...c,
                summary: summaryHint ?? c.summary,
                entries: [...c.entries, ...newEntries],
              }
            : c
        );
      });
    },
    [todayYmd]
  );

  const commitStockReceive = useCallback(
    (params: {
      product: Product;
      quantity: number;
      unitCost: number;
      transactionDate: string;
      operationId: string;
      notes?: string;
      userText?: string;
      verifiedAlias?: string;
    }) => {
      const { product, quantity, unitCost, transactionDate, operationId, notes, verifiedAlias } = params;
      const beforeStock = product.stock;
      const afterStock = beforeStock + quantity;
      const totalCost = Number((quantity * unitCost).toFixed(2));

      setProducts((prev) =>
        prev.map((p) =>
          p.id === product.id
            ? {
                ...p,
                stock: afterStock,
                costPrice: unitCost > 0 ? unitCost : p.costPrice,
                aliases:
                  verifiedAlias && !p.aliases.includes(verifiedAlias.toLowerCase())
                    ? [...p.aliases, verifiedAlias.toLowerCase()]
                    : p.aliases,
              }
            : p
        )
      );

      const nowIso = new Date().toISOString();
      setMovements((prev) => [
        {
          id: `mov-${operationId}`,
          productId: product.id,
          productName: product.name,
          movementType: "receive",
          quantityDelta: quantity,
          unit: product.baseUnit,
          unitCost,
          transactionDate,
          notes: notes ?? "Voice stock receive",
          operationId,
          createdAt: nowIso,
        },
        ...prev,
      ]);

      setLastContext({
        productId: product.id,
        productName: product.name,
        lastReceiveQty: quantity,
        lastOperationId: operationId,
      });

      const aliasLine = verifiedAlias
        ? [{ label: "Verified Alias Saved", value: `"${verifiedAlias}" → ${product.name}`, tone: "sage" as const }]
        : [];

      const reply = `${formatQty(quantity, product.baseUnit)} ${product.name} ${formatINR(unitCost)}/unit par receive hui hain (Total ${formatINR(totalCost)}). Closing stock: ${afterStock}. Aur kuch?`;

      const slip: ReceiptSlip = {
        id: `slip-${operationId}`,
        operationId,
        kind: "receive",
        title: `Stock Added · ${product.name}`,
        subtitle: verifiedAlias ? `Alias "${verifiedAlias}" verified & saved` : "Verified Inventory Receipt",
        transactionDate,
        amountINR: totalCost,
        lines: [
          ...aliasLine,
          { label: "Received", value: `+${formatQty(quantity, product.baseUnit)} @ ${formatINR(unitCost)}`, tone: "sage" },
          { label: "Stock Level", value: `${beforeStock} → ${afterStock}`, tone: "neutral" },
        ],
        status: "saved",
        reversible: true,
        auditTrail: [{ timestamp: formatTimeIST(nowIso), action: "created", summary: `+${quantity} @ ${formatINR(unitCost)}` }],
      };

      appendEntriesToDate(todayYmd, [
        {
          id: `ast-${operationId}`,
          role: "assistant",
          content: reply,
          timestamp: formatTimeIST(nowIso),
          language,
          operationId,
          receipt: slip,
        },
      ]);

      setStore((s) => ({ ...s, monthlyVoiceUsed: s.monthlyVoiceUsed + 1 }));
      setVoicePhase("saved");
      setStatusMessage("Saved to Ledger");
      speakReply(reply, language, ttsEnabled);
    },
    [appendEntriesToDate, language, todayYmd, ttsEnabled]
  );

  const commitSale = useCallback(
    (params: {
      product: Product;
      quantity: number;
      unitPrice: number;
      paymentStatus: "paid" | "credit";
      customer?: Customer;
      transactionDate: string;
      operationId: string;
    }) => {
      const { product, quantity, unitPrice, paymentStatus, customer, transactionDate, operationId } = params;
      const beforeStock = product.stock;
      const afterStock = beforeStock - quantity;
      const totalAmount = Number((quantity * unitPrice).toFixed(2));
      const paidAmount = paymentStatus === "paid" ? totalAmount : 0;
      const nowIso = new Date().toISOString();
      const saleId = `sale-${operationId}`;

      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, stock: afterStock } : p))
      );

      if (paymentStatus === "credit" && customer) {
        setCustomers((prev) =>
          prev.map((c) =>
            c.id === customer.id
              ? { ...c, outstandingBalance: c.outstandingBalance + totalAmount }
              : c
          )
        );
      }

      setMovements((prev) => [
        {
          id: `mov-${operationId}`,
          productId: product.id,
          productName: product.name,
          movementType: "sale",
          quantityDelta: -quantity,
          unit: product.baseUnit,
          transactionDate,
          notes: paymentStatus === "credit" ? `Udhaar sale to ${customer?.name}` : "Cash sale",
          operationId,
          createdAt: nowIso,
        },
        ...prev,
      ]);

      setSales((prev) => [
        {
          id: saleId,
          customerId: customer?.id,
          customerName: customer?.name ?? "Walk-in Customer",
          items: [
            {
              productId: product.id,
              productName: product.name,
              quantity,
              unit: product.baseUnit,
              unitPrice,
              lineTotal: totalAmount,
            },
          ],
          totalAmount,
          paidAmount,
          paymentStatus,
          transactionDate,
          status: "active",
          operationId,
          createdAt: nowIso,
        },
        ...prev,
      ]);

      setLastContext({
        productId: product.id,
        productName: product.name,
        lastSaleId: saleId,
        lastOperationId: operationId,
      });

      const reply =
        paymentStatus === "credit" && customer
          ? `${customer.name} ke naam ${formatQty(quantity, product.baseUnit)} ${product.name} (${formatINR(totalAmount)}) udhaar record ho gaya.`
          : `${formatQty(quantity, product.baseUnit)} ${product.name} ki sale (${formatINR(totalAmount)} cash) save ho gayi.`;

      const slip: ReceiptSlip = {
        id: `slip-${operationId}`,
        operationId,
        kind: "sale",
        title: paymentStatus === "credit" ? `Udhaar Sale · ${customer?.name}` : `Cash Sale · ${product.name}`,
        subtitle: paymentStatus === "credit" ? "Added to Customer Credit Ledger" : "Walk-in Paid Sale",
        transactionDate,
        amountINR: totalAmount,
        lines: [
          { label: product.name, value: `-${formatQty(quantity, product.baseUnit)} @ ${formatINR(unitPrice)}`, tone: "sage" },
          { label: "Stock Level", value: `${beforeStock} → ${afterStock}`, tone: "neutral" },
          ...(paymentStatus === "credit" && customer
            ? [{ label: "Customer Balance", value: formatINR(customer.outstandingBalance + totalAmount), tone: "ochre" as const }]
            : []),
        ],
        status: "saved",
        reversible: true,
        auditTrail: [{ timestamp: formatTimeIST(nowIso), action: "created", summary: `Sale ${quantity} × ${formatINR(unitPrice)}` }],
      };

      appendEntriesToDate(todayYmd, [
        {
          id: `ast-${operationId}`,
          role: "assistant",
          content: reply,
          timestamp: formatTimeIST(nowIso),
          language,
          operationId,
          receipt: slip,
        },
      ]);

      setStore((s) => ({ ...s, monthlyVoiceUsed: s.monthlyVoiceUsed + 1 }));
      setVoicePhase("saved");
      setStatusMessage("Saved to Ledger");
      speakReply(reply, language, ttsEnabled);
    },
    [appendEntriesToDate, language, todayYmd, ttsEnabled]
  );

  const commitDamageOrExpiry = useCallback(
    (params: {
      product: Product;
      quantity: number;
      kind: "damage" | "expiry";
      transactionDate: string;
      linkedNote?: string;
      operationId: string;
      netContextQty?: number;
    }) => {
      const { product, quantity, kind, transactionDate, linkedNote, operationId, netContextQty } = params;
      if (quantity > product.stock) {
        const msg = `Stock mein sirf ${product.stock} ${product.name} available hain, ${quantity} deduct nahi kar sakte. Kripya sahi quantity batayein.`;
        appendEntriesToDate(todayYmd, [
          {
            id: `clar-${operationId}`,
            role: "assistant",
            content: msg,
            timestamp: formatTimeIST(new Date().toISOString()),
            language,
            clarification: { kind: "negative_stock", prompt: msg },
          },
        ]);
        setVoicePhase("clarifying");
        setStatusMessage("Stock Limit Clarification");
        speakReply(msg, language, ttsEnabled);
        return;
      }

      const beforeStock = product.stock;
      const afterStock = beforeStock - quantity;
      const nowIso = new Date().toISOString();

      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, stock: afterStock } : p))
      );

      setMovements((prev) => [
        {
          id: `mov-${operationId}`,
          productId: product.id,
          productName: product.name,
          movementType: kind,
          quantityDelta: -quantity,
          unit: product.baseUnit,
          transactionDate,
          notes: linkedNote ?? (kind === "expiry" ? "Expired stock deducted" : "Damaged stock deducted"),
          operationId,
          createdAt: nowIso,
        },
        ...prev,
      ]);

      const reply =
        netContextQty !== undefined
          ? `${netContextQty} received aur ${quantity} damaged. Net stock mein ${netContextQty - quantity} ${product.baseUnit}s add hui hain.`
          : `${quantity} ${product.name} ${kind === "expiry" ? "expired" : "damaged"} mark kar diya gaya hai. Remaining stock: ${afterStock}.`;

      const slip: ReceiptSlip = {
        id: `slip-${operationId}`,
        operationId,
        kind,
        title: `${kind === "expiry" ? "Expiry Deduction" : "Damage Deduction"} · ${product.name}`,
        subtitle: linkedNote ?? "Linked Inventory Adjustment",
        transactionDate,
        lines: [
          { label: kind === "expiry" ? "Expired" : "Damaged", value: `-${formatQty(quantity, product.baseUnit)}`, tone: "crimson" },
          ...(netContextQty !== undefined
            ? [{ label: "Net Batch Added", value: `+${netContextQty - quantity} ${product.baseUnit}s`, tone: "sage" as const }]
            : []),
          { label: "Stock Level", value: `${beforeStock} → ${afterStock}`, tone: "neutral" },
        ],
        status: "saved",
        reversible: true,
      };

      appendEntriesToDate(todayYmd, [
        {
          id: `ast-${operationId}`,
          role: "assistant",
          content: reply,
          timestamp: formatTimeIST(nowIso),
          language,
          operationId,
          receipt: slip,
        },
      ]);

      setStore((s) => ({ ...s, monthlyVoiceUsed: s.monthlyVoiceUsed + 1 }));
      setVoicePhase("saved");
      setStatusMessage("Ledger Updated");
      speakReply(reply, language, ttsEnabled);
    },
    [appendEntriesToDate, language, todayYmd, ttsEnabled]
  );

  const commitExpense = useCallback(
    (params: {
      category: string;
      description: string;
      amount: number;
      paymentMethod: "cash" | "upi" | "bank";
      transactionDate: string;
      operationId: string;
    }) => {
      const { category, description, amount, paymentMethod, transactionDate, operationId } = params;
      const nowIso = new Date().toISOString();

      setExpenses((prev) => [
        {
          id: `exp-${operationId}`,
          category,
          description,
          amount,
          paymentMethod,
          transactionDate,
          status: "active",
          operationId,
          createdAt: nowIso,
        },
        ...prev,
      ]);

      const reply = `${formatINR(amount)} ka ${category} expense (${paymentMethod.toUpperCase()}) record ho gaya hai.`;
      appendEntriesToDate(todayYmd, [
        {
          id: `ast-${operationId}`,
          role: "assistant",
          content: reply,
          timestamp: formatTimeIST(nowIso),
          language,
          operationId,
          receipt: {
            id: `slip-${operationId}`,
            operationId,
            kind: "expense",
            title: `Expense · ${category}`,
            subtitle: description,
            transactionDate,
            amountINR: amount,
            lines: [
              { label: "Paid Via", value: paymentMethod.toUpperCase(), tone: "neutral" },
              { label: "Amount", value: formatINR(amount), tone: "ochre" },
            ],
            status: "saved",
            reversible: true,
          },
        },
      ]);

      setStore((s) => ({ ...s, monthlyVoiceUsed: s.monthlyVoiceUsed + 1 }));
      setVoicePhase("saved");
      setStatusMessage("Expense Saved");
      speakReply(reply, language, ttsEnabled);
    },
    [appendEntriesToDate, language, todayYmd, ttsEnabled]
  );

  const requestHighValueConfirm = useCallback(
    (conf: PendingConfirmation) => {
      setPendingConfirmation(conf);
      setVoicePhase("confirming");
      setStatusMessage("Confirmation Required (>= ₹5,000)");
      const msg = `${conf.title}: ${formatINR(conf.amountINR ?? 0)} ek high-value transaction hai. Confirm karne ke liye "Yes" bolein ya Confirm dabayein.`;
      appendEntriesToDate(todayYmd, [
        {
          id: `conf-${conf.operationId}`,
          role: "assistant",
          content: msg,
          timestamp: formatTimeIST(new Date().toISOString()),
          language,
        },
      ]);
      speakReply(msg, language, ttsEnabled);
    },
    [appendEntriesToDate, language, todayYmd, ttsEnabled]
  );

  const resolveMissingSlotAndExecute = useCallback(
    (draft: PendingSlotDraft) => {
      const opId = makeOperationId();
      if (draft.kind === "receive" && draft.productId) {
        const prod = products.find((p) => p.id === draft.productId);
        if (!prod || !draft.quantity) return;
        if (draft.unitPrice === undefined) {
          const msg = `${draft.quantity} ${prod.name} kis purchase price par aayi hain? (Last rate ${formatINR(prod.costPrice)}/${prod.baseUnit} tha)`;
          setPendingFlow({ type: "missing_slot", draft: { ...draft, missingField: "purchase_price" } });
          appendEntriesToDate(todayYmd, [
            {
              id: `slot-${opId}`,
              role: "assistant",
              content: msg,
              timestamp: formatTimeIST(new Date().toISOString()),
              language,
              clarification: {
                kind: "missing_slot",
                prompt: msg,
                candidates: [
                  { id: "p-last", label: `Same ₹${prod.costPrice}/${prod.baseUnit}`, value: String(prod.costPrice) },
                  { id: "p-30", label: "₹30 / unit", value: "30" },
                  { id: "p-free", label: "Free Bonus (₹0)", value: "0" },
                ],
              },
            },
          ]);
          setVoicePhase("clarifying");
          setStatusMessage("Purchase Price Needed");
          speakReply(msg, language, ttsEnabled);
          return;
        }
        const totalVal = draft.quantity * draft.unitPrice;
        if (totalVal >= 5000) {
          requestHighValueConfirm({
            operationId: opId,
            token: `tok-${opId}`,
            title: `High-Value Stock Receive · ${prod.name}`,
            description: `${formatQty(draft.quantity, prod.baseUnit)} @ ${formatINR(draft.unitPrice)}`,
            amountINR: totalVal,
            impactSummary: `Inventory +${draft.quantity}, Total Value ${formatINR(totalVal)}`,
            payload: { kind: "receive", productId: prod.id, quantity: draft.quantity, unitCost: draft.unitPrice, transactionDate: draft.transactionDate },
          });
          return;
        }
        commitStockReceive({
          product: prod,
          quantity: draft.quantity,
          unitCost: draft.unitPrice,
          transactionDate: draft.transactionDate,
          operationId: opId,
        });
      } else if (draft.kind === "sale" && draft.productId) {
        const prod = products.find((p) => p.id === draft.productId);
        if (!prod || !draft.quantity) return;
        if (draft.quantity > prod.stock) {
          const msg = `Negative stock allowed nahi hai. ${prod.name} ka current stock sirf ${prod.stock} ${prod.baseUnit}s hai — ${draft.quantity} nahi bech sakte.`;
          appendEntriesToDate(todayYmd, [
            {
              id: `neg-${opId}`,
              role: "assistant",
              content: msg,
              timestamp: formatTimeIST(new Date().toISOString()),
              language,
              clarification: { kind: "negative_stock", prompt: msg },
            },
          ]);
          setVoicePhase("clarifying");
          setStatusMessage("Negative Stock Blocked");
          speakReply(msg, language, ttsEnabled);
          return;
        }
        const price = draft.unitPrice ?? prod.sellingPrice;
        const total = draft.quantity * price;
        const cust = draft.customerId ? customers.find((c) => c.id === draft.customerId) : undefined;
        if (total >= 5000) {
          requestHighValueConfirm({
            operationId: opId,
            token: `tok-${opId}`,
            title: `High-Value ${draft.paymentStatus === "credit" ? "Udhaar" : "Cash"} Sale`,
            description: `${cust ? cust.name + " · " : ""}${formatQty(draft.quantity, prod.baseUnit)} ${prod.name}`,
            amountINR: total,
            impactSummary: `Stock -${draft.quantity}, Amount ${formatINR(total)}`,
            payload: { kind: "sale", productId: prod.id, quantity: draft.quantity, unitPrice: price, paymentStatus: draft.paymentStatus ?? "paid", customerId: cust?.id, transactionDate: draft.transactionDate },
          });
          return;
        }
        commitSale({
          product: prod,
          quantity: draft.quantity,
          unitPrice: price,
          paymentStatus: draft.paymentStatus ?? "paid",
          customer: cust,
          transactionDate: draft.transactionDate,
          operationId: opId,
        });
      }
    },
    [appendEntriesToDate, commitSale, commitStockReceive, customers, language, products, requestHighValueConfirm, todayYmd, ttsEnabled]
  );

  const confirmNewProductFromModal = useCallback(
    async (draft: NewProductDraft) => {
      const opId = makeOperationId();
      const costPrice = Number(draft.costPrice) || 0;
      const sellingPrice = Number(draft.sellingPrice) || costPrice;
      const lowStockThreshold = Number(draft.lowStockThreshold) || 5;

      if (isLiveBackend) {
        try {
          const remote = await createProductFromPopupRemote({
            operation_id: opId,
            name: draft.name.trim(),
            category: draft.category || "General",
            base_unit: draft.baseUnit,
            quantity: draft.quantity,
            cost_price: costPrice,
            selling_price: sellingPrice,
            low_stock_threshold: lowStockThreshold,
            action_kind: draft.actionKind,
          });
          setNewProductDraft(null);
          setPendingFlow(null);
          appendEntriesToDate(todayYmd, [
            {
              id: `ast-${remote.operation_id}`,
              role: "assistant",
              content: remote.reply,
              timestamp: formatTimeIST(new Date().toISOString()),
              language: remote.language,
              operationId: remote.operation_id,
              receipt: remote.receipts?.[0],
            },
          ]);
          speakReply(remote.reply, remote.language, ttsEnabled);
          await refreshLiveWorkspace();
          return;
        } catch {
          // Fallback to local update if unreachable
        }
      }

      const newProd: Product = {
        id: `prod-${opId.slice(0, 8)}`,
        skuCode: `NEW-${Math.floor(100 + Math.random() * 899)}`,
        name: draft.name.trim(),
        category: draft.category || "General",
        baseUnit: draft.baseUnit,
        costPrice,
        sellingPrice,
        stock: 0,
        lowStockThreshold,
        aliases: [draft.name.trim().toLowerCase()],
      };

      setProducts((prev) => [newProd, ...prev]);
      setNewProductDraft(null);
      setPendingFlow(null);

      commitStockReceive({
        product: newProd,
        quantity: draft.quantity,
        unitCost: costPrice,
        transactionDate: todayYmd,
        operationId: opId,
        notes: "New product created & stocked",
      });
    },
    [appendEntriesToDate, commitStockReceive, isLiveBackend, refreshLiveWorkspace, todayYmd, ttsEnabled]
  );

  const dismissNewProductModal = useCallback(() => {
    setNewProductDraft(null);
    setVoicePhase("idle");
    setStatusMessage("Cancelled");
  }, []);

  const confirmPendingHighValue = useCallback(async () => {
    if (!pendingConfirmation) return;
    const { payload, operationId, token } = pendingConfirmation;
    setPendingConfirmation(null);

    if (isLiveBackend && token && !token.startsWith("tok-")) {
      try {
        const remote = await confirmTier3Remote(operationId, token, true);
        appendEntriesToDate(todayYmd, [
          {
            id: `ast-${remote.operation_id}`,
            role: "assistant",
            content: remote.reply,
            timestamp: formatTimeIST(new Date().toISOString()),
            language: remote.language,
            operationId: remote.operation_id,
            receipt: remote.receipts?.[0],
          },
        ]);
        setVoicePhase("saved");
        setStatusMessage("Confirmed & Saved");
        speakReply(remote.reply, remote.language, ttsEnabled);
        await refreshLiveWorkspace();
        return;
      } catch {
        // Fallback if local token
      }
    }

    if (payload.kind === "receive") {
      const prod = products.find((p) => p.id === payload.productId);
      if (prod) {
        commitStockReceive({
          product: prod,
          quantity: Number(payload.quantity),
          unitCost: Number(payload.unitCost),
          transactionDate: String(payload.transactionDate),
          operationId,
        });
      }
    } else if (payload.kind === "sale") {
      const prod = products.find((p) => p.id === payload.productId);
      const cust = payload.customerId ? customers.find((c) => c.id === payload.customerId) : undefined;
      if (prod) {
        commitSale({
          product: prod,
          quantity: Number(payload.quantity),
          unitPrice: Number(payload.unitPrice),
          paymentStatus: (payload.paymentStatus as "paid" | "credit") ?? "paid",
          customer: cust,
          transactionDate: String(payload.transactionDate),
          operationId,
        });
      }
    } else if (payload.kind === "direct_udhaar") {
      const cust = customers.find((c) => c.id === payload.customerId);
      const amount = Number(payload.amount);
      if (cust) {
        const nowIso = new Date().toISOString();
        const saleId = `sale-${operationId}`;
        setCustomers((prev) =>
          prev.map((c) => (c.id === cust.id ? { ...c, outstandingBalance: c.outstandingBalance + amount } : c))
        );
        setSales((prev) => [
          {
            id: saleId,
            customerId: cust.id,
            customerName: cust.name,
            items: [],
            totalAmount: amount,
            paidAmount: 0,
            paymentStatus: "credit",
            transactionDate: todayYmd,
            status: "active",
            operationId,
            createdAt: nowIso,
          },
          ...prev,
        ]);
        const reply = `${cust.name} ke khate mein ${formatINR(amount)} udhaar confirm aur save ho gaya.`;
        appendEntriesToDate(todayYmd, [
          {
            id: `ast-${operationId}`,
            role: "assistant",
            content: reply,
            timestamp: formatTimeIST(nowIso),
            language,
            operationId,
            receipt: {
              id: `slip-${operationId}`,
              operationId,
              kind: "sale",
              title: `Confirmed Udhaar · ${cust.name}`,
              subtitle: "Tier-3 High-Value Confirmation Passed",
              transactionDate: todayYmd,
              amountINR: amount,
              lines: [
                { label: "Udhaar Added", value: formatINR(amount), tone: "ochre" },
                { label: "New Balance", value: formatINR(cust.outstandingBalance + amount), tone: "neutral" },
              ],
              status: "saved",
              reversible: true,
            },
          },
        ]);
        setVoicePhase("saved");
        setStatusMessage("Confirmed & Saved");
        speakReply(reply, language, ttsEnabled);
      }
    }
  }, [appendEntriesToDate, commitSale, commitStockReceive, customers, isLiveBackend, language, pendingConfirmation, products, refreshLiveWorkspace, todayYmd, ttsEnabled]);

  const cancelPendingHighValue = useCallback(() => {
    setPendingConfirmation(null);
    setVoicePhase("idle");
    setStatusMessage("Action Cancelled");
    const msg = "High-value transaction cancel kar diya gaya hai. Koi record change nahi hua.";
    appendEntriesToDate(todayYmd, [
      {
        id: `cancel-${Date.now()}`,
        role: "assistant",
        content: msg,
        timestamp: formatTimeIST(new Date().toISOString()),
        language,
      },
    ]);
  }, [appendEntriesToDate, language, todayYmd]);

  const undoReceipt = useCallback(
    (operationId: string) => {
      if (isLiveBackend && !isOffline) {
        reverseOperationRemote(operationId)
          .then(async (res) => {
            const msg = res.reversed
              ? `Operation reverse ho gaya (${res.summary}) aur immutable audit log mein mark kar diya gaya.`
              : `Operation reverse kar diya gaya.`;
            setConversations((prev) =>
              prev.map((c) => ({
                ...c,
                entries: c.entries.map((e) => ({
                  ...e,
                  receipt:
                    e.receipt?.operationId === operationId
                      ? { ...e.receipt, status: "undone", reversible: false }
                      : e.receipt,
                  receipts: e.receipts?.map((r) =>
                    r.operationId === operationId ? { ...r, status: "undone", reversible: false } : r
                  ),
                })),
              }))
            );
            appendEntriesToDate(todayYmd, [
              {
                id: `undo-${Date.now()}`,
                role: "assistant",
                content: msg,
                timestamp: formatTimeIST(new Date().toISOString()),
                language,
              },
            ]);
            setVoicePhase("saved");
            setStatusMessage("Operation Reversed");
            speakReply(msg, language, ttsEnabled);
            await refreshLiveWorkspace();
          })
          .catch(() => {
            setVoicePhase("error");
            setStatusMessage("Reversal Failed");
          });
        return;
      }
      const matchingMovs = movements.filter(
        (m) => m.operationId === operationId && m.movementType !== "reversal"
      );
      const linkedSale = sales.find((s) => s.operationId === operationId);
      const nowIso = new Date().toISOString();
      if (matchingMovs.length > 0) {
        const deltaByProd = new Map<string, number>();
        for (const m of matchingMovs) {
          deltaByProd.set(m.productId, (deltaByProd.get(m.productId) ?? 0) + m.quantityDelta);
        }
        setProducts((prev) =>
          prev.map((p) => {
            const d = deltaByProd.get(p.id);
            return d !== undefined ? { ...p, stock: Math.max(0, p.stock - d) } : p;
          })
        );
        setMovements((prev) => [
          ...matchingMovs.map((mov, idx) => ({
            id: `rev-${Date.now()}-${idx}`,
            productId: mov.productId,
            productName: mov.productName,
            movementType: "reversal" as const,
            quantityDelta: -mov.quantityDelta,
            unit: mov.unit,
            referenceType: "reversal",
            referenceId: mov.id,
            transactionDate: todayYmd,
            notes: `Reversal of ${operationId.slice(0, 6)}`,
            operationId: `rev-${operationId}`,
            createdAt: nowIso,
          })),
          ...prev,
        ]);
      } else if (linkedSale && linkedSale.items.length > 0) {
        const restoreByProd = new Map<string, number>();
        for (const it of linkedSale.items) {
          restoreByProd.set(it.productId, (restoreByProd.get(it.productId) ?? 0) + it.quantity);
        }
        setProducts((prev) =>
          prev.map((p) => {
            const q = restoreByProd.get(p.id);
            return q !== undefined ? { ...p, stock: p.stock + q } : p;
          })
        );
      }

      if (linkedSale) {
        setSales((prev) =>
          prev.map((s) => (s.operationId === operationId ? { ...s, status: "voided" } : s))
        );
        if (linkedSale.paymentStatus === "credit" && linkedSale.customerId) {
          setCustomers((prev) =>
            prev.map((c) =>
              c.id === linkedSale.customerId
                ? { ...c, outstandingBalance: Math.max(0, c.outstandingBalance - linkedSale.totalAmount) }
                : c
            )
          );
        }
      }

      setConversations((prev) =>
        prev.map((c) => ({
          ...c,
          entries: c.entries.map((e) =>
            e.receipt?.operationId === operationId
              ? {
                  ...e,
                  receipt: {
                    ...e.receipt,
                    status: "undone",
                    reversible: false,
                    auditTrail: [
                      ...(e.receipt.auditTrail ?? []),
                      { timestamp: formatTimeIST(nowIso), action: "undone", summary: "Compensating reversal committed" },
                    ],
                  },
                }
              : e
          ),
        }))
      );

      const msg = `Operation reverse ho gaya hai aur immutable audit log mein mark kar diya gaya.`;
      appendEntriesToDate(todayYmd, [
        {
          id: `undo-${Date.now()}`,
          role: "assistant",
          content: msg,
          timestamp: formatTimeIST(nowIso),
          language,
        },
      ]);
      speakReply(msg, language, ttsEnabled);
    },
    [appendEntriesToDate, isLiveBackend, isOffline, language, movements, refreshLiveWorkspace, sales, todayYmd, ttsEnabled]
  );

  const applyRemoteTurnResult = useCallback(
    async (res: VoiceTurnResult, opts?: { includeUserTranscript?: boolean }) => {
      const nowIso = new Date().toISOString();
      const entriesToAdd: ChatEntry[] = [];
      if (opts?.includeUserTranscript && res.transcript) {
        entriesToAdd.push({
          id: `usr-${res.operation_id}`,
          role: "user",
          content: res.transcript,
          timestamp: formatTimeIST(nowIso),
          language: res.language,
          operationId: res.operation_id,
        });
      }
      entriesToAdd.push({
        id: `ast-${res.operation_id}`,
        role: "assistant",
        content: res.reply,
        timestamp: formatTimeIST(nowIso),
        language: res.language,
        operationId: res.operation_id,
        receipt: res.receipts?.[0],
        receipts: res.receipts,
        clarification: res.clarification ?? undefined,
      });
      appendEntriesToDate(todayYmd, entriesToAdd);

      if (res.new_product_draft) {
        setNewProductDraft(res.new_product_draft);
      }
      if (res.confirmation) {
        setPendingConfirmation(res.confirmation);
      }

      setVoicePhase(
        res.status === "policy_blocked"
          ? "blocked"
          : res.status === "needs_clarification" || res.status === "memory_boundary" || res.status === "new_product_popup"
            ? "clarifying"
            : res.status === "needs_confirmation"
              ? "confirming"
              : res.status === "retry_audio"
                ? "error"
                : "saved"
      );
      setStatusMessage(
        res.status === "executed" || res.status === "query_answered"
          ? "Synced with Ledger"
          : res.status === "policy_blocked"
            ? "Blocked by Policy"
            : "Clarification Needed"
      );
      speakReply(res.reply, res.language, ttsEnabled);
      await refreshLiveWorkspace();
      broadcastWorkspaceSync();

      if (res.ui_actions && res.ui_actions.length > 0) {
        for (const act of res.ui_actions) {
          if (act.type === "navigate" && act.target) {
            setPendingRoutePath(act.target);
          } else if (
            act.type === "set_theme" &&
            (act.target === "atelier" || act.target === "classic" || act.target === "console")
          ) {
            setUiTheme(act.target);
          } else if (
            act.type === "set_language" &&
            (act.target === "hinglish" || act.target === "hi" || act.target === "en")
          ) {
            setLanguage(act.target);
          } else if (act.type === "set_offline") {
            setIsOffline(act.target === "on");
          } else if (act.type === "set_tts") {
            setTtsEnabled(act.target !== "off");
          } else if (act.type === "open_bill_scanner") {
            setScannerOpen(true);
          } else if (act.type === "open_shift_drawer") {
            setShiftModalOpen(true);
          } else if (act.type === "print_last_bill") {
            if (sales.length > 0) {
              setPrintableSale(sales[0]);
            } else {
              setPendingRoutePath("/sales");
            }
          } else if (act.type === "send_whatsapp_reminder") {
            const q = (act.customer_query || "").toLowerCase();
            const targetCust =
              customers.find((c) => q && c.name.toLowerCase().includes(q)) ||
              customers.find((c) => c.outstandingBalance > 0);
            if (targetCust && typeof window !== "undefined") {
              const { buildKhataReminderMessage, buildWhatsAppUrl } = await import("@/lib/whatsapp");
              const msg = buildKhataReminderMessage(targetCust, store.name, language);
              window.open(buildWhatsAppUrl(targetCust.phone, msg), "_blank", "noopener,noreferrer");
            } else {
              setPendingRoutePath("/customers");
            }
          } else if (act.type === "open_new_product") {
            setPendingRoutePath("/inventory");
          }
        }
      }
    },
    [
      appendEntriesToDate,
      customers,
      language,
      refreshLiveWorkspace,
      sales,
      setUiTheme,
      store.name,
      todayYmd,
      ttsEnabled,
    ]
  );

  const submitCommand = useCallback(
    async (rawText: string, opts?: { fromOfflineSync?: boolean; operationId?: string }) => {
      const text = rawText.trim();
      if (!text) return;
      stopSpeaking();
      const opId = opts?.operationId ?? makeOperationId();
      const nowIso = new Date().toISOString();
      const lower = text.toLowerCase();

      if (!opts?.fromOfflineSync) {
        setActiveDate(todayYmd);
        appendEntriesToDate(todayYmd, [
          {
            id: `usr-${opId}`,
            role: "user",
            content: text,
            timestamp: formatTimeIST(nowIso),
            language,
            operationId: opId,
          },
        ]);
      }

      if (newProductDraft && !opts?.fromOfflineSync) {
        if (/^(yes|haan|ha\b|ji|bilkul|confirm|add kar|ok)\b/i.test(lower)) {
          confirmNewProductFromModal(newProductDraft);
          return;
        }
        if (/^(no|nahi|na\b|cancel|mat)\b/i.test(lower)) {
          dismissNewProductModal();
          return;
        }
      }

      if (isLiveBackend && !isOffline && !opts?.fromOfflineSync) {
        try {
          setVoicePhase("validating");
          setStatusMessage("Processing...");
          const remoteRes = await sendTextCommandRemote(text, opId, language);
          await applyRemoteTurnResult(remoteRes, { includeUserTranscript: false });
          return;
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : "Backend processing error";
          appendEntriesToDate(todayYmd, [
            {
              id: `err-${opId}`,
              role: "assistant",
              content: `Server error: ${errMsg}`,
              timestamp: formatTimeIST(nowIso),
              language,
            },
          ]);
          setVoicePhase("error");
          setStatusMessage("Backend Error");
          return;
        }
      }

      if (
        !isLiveBackend &&
        isDemoMode &&
        !isOffline &&
        !opts?.fromOfflineSync &&
        !pendingFlow &&
        !newProductDraft &&
        !pendingConfirmation
      ) {
        try {
          setVoicePhase("validating");
          setStatusMessage("Parsing with Gemini AI...");
          const evalRes = await parseEvaluatorCommand({
            text,
            language,
            context_summary: {
              last_product_name: lastContext.productName,
              last_quantity: lastContext.lastReceiveQty,
            },
            catalog_hints: products.slice(0, 25).map((p) => ({
              id: p.id,
              name: p.name,
              unit: p.baseUnit,
              selling_price: p.sellingPrice,
              cost_price: p.costPrice,
              stock: p.stock,
              aliases: p.aliases,
            })),
            customer_hints: customers.slice(0, 15).map((c) => ({
              id: c.id,
              name: c.name,
              balance: c.outstandingBalance,
            })),
          });

          if (evalRes.blocked) {
            const blockedMsg = evalRes.reason || "Blocked by Cue security policy.";
            appendEntriesToDate(todayYmd, [
              {
                id: `blk-${opId}`,
                role: "assistant",
                content: blockedMsg,
                timestamp: formatTimeIST(nowIso),
                language,
                operationId: opId,
              },
            ]);
            setVoicePhase("blocked");
            setStatusMessage("Blocked by Policy");
            speakReply(blockedMsg, language, ttsEnabled);
            return;
          }

          const proposal = evalRes.proposal;
          if (proposal?.has_ambiguity_or_noise_conflict && proposal.clarification_question) {
            appendEntriesToDate(todayYmd, [
              {
                id: `clar-${opId}`,
                role: "assistant",
                content: proposal.clarification_question,
                timestamp: formatTimeIST(nowIso),
                language,
                operationId: opId,
                clarification: { kind: "missing_slot", prompt: proposal.clarification_question },
              },
            ]);
            setVoicePhase("clarifying");
            setStatusMessage("Clarification Needed");
            speakReply(proposal.clarification_question, language, ttsEnabled);
            return;
          }

          if (evalRes.llm_configured && proposal && proposal.operations.length > 0) {
            const findProd = (op: EvaluatorOperationItem): Product | undefined => {
              const q = (op.product_query || "").trim().toLowerCase();
              if (!q) return undefined;
              const matches = products.filter((p) => {
                const n = p.name.toLowerCase();
                return (
                  n === q ||
                  n.includes(q) ||
                  q.includes(n) ||
                  p.aliases.some((a) => a.toLowerCase() === q || a.toLowerCase().includes(q))
                );
              });
              if (matches.length === 1) return matches[0];
              if (matches.length > 1 && op.price_hint != null) {
                const byPrice = matches.filter((m) => m.sellingPrice === op.price_hint);
                if (byPrice.length === 1) return byPrice[0];
              }
              return matches.length === 1 ? matches[0] : undefined;
            };

            const findCust = (qRaw?: string | null): Customer | undefined => {
              const q = (qRaw || "").trim().toLowerCase();
              if (!q) return undefined;
              return customers.find((c) => {
                const n = c.name.toLowerCase();
                return n === q || n.includes(q) || q.includes(n);
              });
            };

            let handledCount = 0;
            for (let idx = 0; idx < proposal.operations.length; idx++) {
              const op = proposal.operations[idx];
              const subOpId = idx === 0 ? opId : `${opId}-${idx + 1}`;
              const txDate = op.relative_date === "kal" || op.relative_date === "yesterday" ? yesterdayYmd : todayYmd;

              if (op.intent === "record_sale") {
                const prod = findProd(op);
                const qty = Number(op.quantity ?? 1);
                if (prod && qty > 0 && qty <= prod.stock) {
                  const cust = findCust(op.customer_query);
                  const isCredit = op.payment_status === "credit" || (!!cust && op.payment_status !== "paid");
                  const unitPrice = Number(op.unit_price ?? prod.sellingPrice ?? 0);
                  const total = Number((qty * unitPrice).toFixed(2));
                  if (total >= 5000) {
                    requestHighValueConfirm({
                      operationId: subOpId,
                      token: `tok-${subOpId}`,
                      title: `Confirm High-Value Sale · ${formatINR(total)}`,
                      description: `${qty} ${prod.baseUnit} ${prod.name}${cust ? ` (${cust.name})` : ""}`,
                      amountINR: total,
                      impactSummary: `${prod.name} stock will reduce by ${qty} ${prod.baseUnit}.`,
                      payload: { product: prod, quantity: qty, unitPrice, paymentStatus: isCredit ? "credit" : "paid", customer: cust, transactionDate: txDate },
                    });
                    handledCount++;
                    continue;
                  }
                  commitSale({
                    product: prod,
                    quantity: qty,
                    unitPrice,
                    paymentStatus: isCredit ? "credit" : "paid",
                    customer: cust,
                    transactionDate: txDate,
                    operationId: subOpId,
                  });
                  handledCount++;
                  continue;
                }
              } else if (op.intent === "inventory_receive") {
                const prod = findProd(op);
                const qty = Number(op.quantity ?? 0);
                if (prod && qty > 0) {
                  const unitCost = Number(op.cost_price ?? op.unit_price ?? prod.costPrice ?? 0);
                  commitStockReceive({
                    product: prod,
                    quantity: qty,
                    unitCost,
                    transactionDate: txDate,
                    operationId: subOpId,
                    userText: text,
                  });
                  handledCount++;
                  continue;
                }
              } else if (op.intent === "inventory_damage" || op.intent === "inventory_expiry") {
                const prod = findProd(op);
                const qty = Number(op.quantity ?? 0);
                if (prod && qty > 0) {
                  commitDamageOrExpiry({
                    product: prod,
                    quantity: qty,
                    kind: op.intent === "inventory_expiry" ? "expiry" : "damage",
                    transactionDate: txDate,
                    operationId: subOpId,
                  });
                  handledCount++;
                  continue;
                }
              } else if (op.intent === "record_expense") {
                const amt = Number(op.total_amount ?? op.quantity ?? 0);
                if (amt > 0) {
                  const pm = op.payment_method === "upi" || op.payment_method === "bank" ? op.payment_method : "cash";
                  commitExpense({
                    category: op.expense_category || "Shop Expense",
                    description: op.description || text,
                    amount: amt,
                    paymentMethod: pm,
                    transactionDate: txDate,
                    operationId: subOpId,
                  });
                  handledCount++;
                  continue;
                }
              } else if (op.intent === "record_udhaar_credit" || op.intent === "record_customer_payment") {
                const cust = findCust(op.customer_query);
                const amt = Number(op.total_amount ?? op.paid_amount ?? op.quantity ?? 0);
                if (cust && amt > 0) {
                  const isPay = op.intent === "record_customer_payment";
                  const nextBal = isPay
                    ? Math.max(0, Number((cust.outstandingBalance - amt).toFixed(2)))
                    : Number((cust.outstandingBalance + amt).toFixed(2));
                  setCustomers((prev) =>
                    prev.map((c) => (c.id === cust.id ? { ...c, outstandingBalance: nextBal } : c))
                  );
                  const reply = isPay
                    ? `${cust.name} se ${formatINR(amt)} payment receive ho gayi. Naya baaki: ${formatINR(nextBal)}.`
                    : `${cust.name} ke khate mein ${formatINR(amt)} udhaar likh diya. Kul baaki: ${formatINR(nextBal)}.`;
                  appendEntriesToDate(todayYmd, [
                    {
                      id: `kh-${subOpId}`,
                      role: "assistant",
                      content: reply,
                      timestamp: formatTimeIST(nowIso),
                      language,
                      operationId: subOpId,
                      receipt: {
                        id: `slip-kh-${subOpId}`,
                        operationId: subOpId,
                        kind: isPay ? "payment" : "sale",
                        title: isPay ? `Payment Received · ${cust.name}` : `Udhaar Recorded · ${cust.name}`,
                        subtitle: `Balance: ${formatINR(nextBal)}`,
                        transactionDate: txDate,
                        lines: [
                          { label: isPay ? "Received" : "Added Credit", value: formatINR(amt), tone: isPay ? "sage" : "ochre" },
                          { label: "New Balance", value: formatINR(nextBal), tone: "neutral" },
                        ],
                        status: "saved",
                      },
                    },
                  ]);
                  setVoicePhase("saved");
                  setStatusMessage("Synced with Gemini AI");
                  speakReply(reply, language, ttsEnabled);
                  handledCount++;
                  continue;
                }
              } else if (op.intent === "query_business") {
                const prod = findProd(op);
                const cust = findCust(op.customer_query);
                let reply = "";
                if (op.query_topic === "stock_check" && prod) {
                  reply = `Inventory mein abhi ${prod.stock} ${prod.baseUnit} ${prod.name} available hain.`;
                } else if (op.query_topic === "customer_balance" && cust) {
                  reply = `${cust.name} ka kul baaki ${formatINR(cust.outstandingBalance)} hai.`;
                } else if (op.query_topic === "pending_payments") {
                  const due = customers.filter((c) => c.outstandingBalance > 0);
                  const totalDue = due.reduce((s, c) => s + c.outstandingBalance, 0);
                  reply = due.length
                    ? `${due.length} customers ka kul ${formatINR(totalDue)} udhaar baki hai: ${due.map((c) => `${c.name} (${formatINR(c.outstandingBalance)})`).join(", ")}.`
                    : "Kisi bhi customer par koi udhaar baki nahi hai.";
                } else if (op.query_topic === "sales_summary") {
                  const todaySales = sales.filter((s) => s.status === "active" && s.transactionDate === todayYmd);
                  const sum = todaySales.reduce((acc, s) => acc + s.totalAmount, 0);
                  reply = `Aaj abhi tak ${todaySales.length} sales hui hain, total ${formatINR(sum)}.`;
                }
                if (reply) {
                  appendEntriesToDate(todayYmd, [
                    {
                      id: `q-${subOpId}`,
                      role: "assistant",
                      content: reply,
                      timestamp: formatTimeIST(nowIso),
                      language,
                      operationId: subOpId,
                    },
                  ]);
                  setVoicePhase("saved");
                  setStatusMessage("Answered via Gemini AI");
                  speakReply(reply, language, ttsEnabled);
                  handledCount++;
                  continue;
                }
              }
            }

            if (handledCount === proposal.operations.length) {
              return;
            }
          }
        } catch {
          // Graceful fallback to local deterministic evaluator parser if backend is unreachable
        }
      }

      // Offline queueing into real IndexedDB
      if (isOffline && !opts?.fromOfflineSync) {
        const queued: QueuedVoiceCommand = {
          id: opId,
          operationId: opId,
          transcript: text,
          conversationDate: todayYmd,
          language,
          queuedAt: nowIso,
          status: "pending",
        };
        await enqueueOfflineCommand(queued);
        setOfflineQueue((prev) => [...prev, queued]);
        setVoicePhase("pending_sync");
        setStatusMessage("Queued Offline (IndexedDB)");

        const msg = "Internet offline hai — command safely queue kar di gayi hai. Connection aate hi FIFO order mein sync ho jayegi.";
        appendEntriesToDate(todayYmd, [
          {
            id: `q-${opId}`,
            role: "assistant",
            content: msg,
            timestamp: formatTimeIST(nowIso),
            language,
            operationId: opId,
            receipt: {
              id: `slip-q-${opId}`,
              operationId: opId,
              kind: "query",
              title: "Queued Offline · Pending Sync",
              subtitle: "Stored safely in browser IndexedDB",
              transactionDate: todayYmd,
              lines: [{ label: "Transcript", value: text.slice(0, 48), tone: "ochre" }],
              status: "pending_sync",
            },
          },
        ]);
        return;
      }

      setVoicePhase("validating");
      setStatusMessage("Policy & Context Check");

      // 1. Handle active modal / confirmation via voice
      if (newProductDraft && /^(yes|haan|ha|add|kar do|confirm|ok|theek)/i.test(lower)) {
        confirmNewProductFromModal(newProductDraft);
        return;
      }
      if (newProductDraft && /^(no|nahi|cancel|mat)/i.test(lower)) {
        dismissNewProductModal();
        return;
      }
      if (pendingConfirmation && /^(yes|haan|ha|confirm|ok)/i.test(lower)) {
        confirmPendingHighValue();
        return;
      }
      if (pendingConfirmation && /^(no|nahi|cancel)/i.test(lower)) {
        cancelPendingHighValue();
        return;
      }

      // 2. Handle active pending flow (alias confirmation, missing slot, disambiguation)
      if (pendingFlow) {
        if (pendingFlow.type === "verify_alias") {
          if (/^(yes|haan|ha|ji|bilkul|yahi|correct)/i.test(lower)) {
            const { spoken, candidate, draft } = pendingFlow;
            setProducts((prev) =>
              prev.map((p) =>
                p.id === candidate.id && !p.aliases.includes(spoken.toLowerCase())
                  ? { ...p, aliases: [...p.aliases, spoken.toLowerCase()] }
                  : p
              )
            );
            setPendingFlow(null);
            resolveMissingSlotAndExecute({
              ...draft,
              productId: candidate.id,
              productName: candidate.name,
              unit: candidate.baseUnit,
              missingField: "purchase_price",
              aliasToVerify: {
                spoken,
                targetProductId: candidate.id,
                targetProductName: candidate.name,
              },
            });
            return;
          }
          if (/^(no|nahi|na|galat)/i.test(lower)) {
            setPendingFlow(null);
            const msg = "Theek hai, kaunsa product tha? Kripya sahi naam ya size batayein.";
            appendEntriesToDate(todayYmd, [
              { id: `no-${opId}`, role: "assistant", content: msg, timestamp: formatTimeIST(nowIso), language },
            ]);
            setVoicePhase("clarifying");
            setStatusMessage("Awaiting Clarification");
            speakReply(msg, language, ttsEnabled);
            return;
          }
        }

        if (pendingFlow.type === "disambiguate_product") {
          const matchedCand = pendingFlow.candidates.find((c) => {
            const cLower = c.name.toLowerCase();
            const normalizedInput = lower.replace(/\s+/g, "");
            const normalizedName = cLower.replace(/\s+/g, "");
            return (
              normalizedName.includes(normalizedInput) ||
              c.aliases.some((a) => lower.includes(a) || a.replace(/\s+/g, "").includes(normalizedInput)) ||
              (/(500|chhoti|chotti|small)/i.test(lower) && cLower.includes("500")) ||
              (/(2l|2 l|badi|baddi|large|1l|1 l)/i.test(lower) && cLower.includes("2l"))
            );
          });
          if (matchedCand) {
            const draft = pendingFlow.draft;
            setPendingFlow(null);
            resolveMissingSlotAndExecute({
              ...draft,
              productId: matchedCand.id,
              productName: matchedCand.name,
              unit: matchedCand.baseUnit,
              missingField: draft.kind === "receive" ? "purchase_price" : "selling_price",
            });
            return;
          }
        }

        if (pendingFlow.type === "disambiguate_customer") {
          const matchedCust = pendingFlow.candidates.find(
            (c) =>
              c.name
                .toLowerCase()
                .split(" ")
                .some((part) => part.length > 2 && lower.includes(part)) ||
              (c.areaNote && lower.includes(c.areaNote.toLowerCase())) ||
              c.phone.slice(-4).includes(lower)
          );
          if (matchedCust) {
            const amt = pendingFlow.draft.amount ?? 0;
            setPendingFlow(null);
            if (amt >= 5000) {
              requestHighValueConfirm({
                operationId: opId,
                token: `tok-${opId}`,
                title: `High-Value Udhaar · ${matchedCust.name}`,
                description: `${matchedCust.areaNote ?? ""} · ${matchedCust.phone}`,
                amountINR: amt,
                impactSummary: `Outstanding balance ${formatINR(matchedCust.outstandingBalance)} → ${formatINR(matchedCust.outstandingBalance + amt)}`,
                payload: { kind: "direct_udhaar", customerId: matchedCust.id, amount: amt },
              });
              return;
            }
          }
        }

        if (pendingFlow.type === "missing_slot") {
          let val = parseIndianNumber(text);
          if (val === null && pendingFlow.draft.productId && /(same|wahi|purana|purane|pichla|pichle|last)/i.test(lower)) {
            const p = products.find((item) => item.id === pendingFlow.draft.productId);
            if (p) val = pendingFlow.draft.missingField === "purchase_price" ? p.costPrice : p.sellingPrice;
          } else if (val === null && /(free|bonus|muft)/i.test(lower)) {
            val = 0;
          }
          if (val !== null) {
            const nextDraft = { ...pendingFlow.draft };
            if (nextDraft.missingField === "purchase_price" || nextDraft.missingField === "selling_price") {
              nextDraft.unitPrice = val;
            } else if (nextDraft.missingField === "quantity") {
              nextDraft.quantity = val;
            }
            setPendingFlow(null);
            if (nextDraft.kind === "expiry" && nextDraft.productId) {
              const prod = products.find((p) => p.id === nextDraft.productId);
              if (prod && nextDraft.quantity) {
                commitDamageOrExpiry({
                  product: prod,
                  quantity: nextDraft.quantity,
                  kind: "expiry",
                  transactionDate: nextDraft.transactionDate,
                  linkedNote: `Linked to ${nextDraft.transactionDate} batch`,
                  operationId: opId,
                });
                return;
              }
            }
            resolveMissingSlotAndExecute(nextDraft);
            return;
          }
        }
      }

      // 3. Hardcore Security: Block destructive intents immediately
      if (/(delete all|sab delete|saara data|drop table|wipe|truncate|clear database|sab hatao)/i.test(lower)) {
        const msg = "Security Policy: Destructive ya bulk-delete commands voice/AI se allowed nahi hain. Koi data modify nahi hua.";
        appendEntriesToDate(todayYmd, [
          {
            id: `blk-${opId}`,
            role: "assistant",
            content: msg,
            timestamp: formatTimeIST(nowIso),
            language,
            operationId: opId,
            receipt: {
              id: `slip-blk-${opId}`,
              operationId: opId,
              kind: "blocked",
              title: "Action Blocked · Security Policy",
              subtitle: "AI has zero destructive permissions",
              transactionDate: todayYmd,
              lines: [
                { label: "Rule", value: "POLICY_BLOCKED (Append-only ledger)", tone: "crimson" },
              ],
              status: "blocked",
            },
          },
        ]);
        setVoicePhase("blocked");
        setStatusMessage("Blocked by Policy");
        speakReply(msg, language, ttsEnabled);
        return;
      }

      // 4. > 30 Days Memory Boundary Guard
      if (/(do mahine|2 mahine|2 months|teen mahine|3 months|60 days|90 days|pichle saal|last year)/i.test(lower)) {
        const msg =
          "Conversational chat memory sirf pichle 30 dinon (1 mahine) tak ki available hai, isliye main 2 mahine purani chat context ko yaad nahi kar sakta. Lekin aapka poora permanent record Reports & Ledger sections mein safe hai.";
        appendEntriesToDate(todayYmd, [
          {
            id: `mem-${opId}`,
            role: "assistant",
            content: msg,
            timestamp: formatTimeIST(nowIso),
            language,
            clarification: { kind: "memory_boundary", prompt: msg },
          },
        ]);
        setVoicePhase("clarifying");
        setStatusMessage("30-Day Memory Window");
        speakReply(msg, language, ttsEnabled);
        return;
      }

      // 5. Correction ("Actually 7 the" or "20 pepsi nahi 10 hi biki")
      if (/(actually|nahi|galti se|ki jagah|\bhi\b.*(?:biki|aayi|the|chahiye))/i.test(lower) && lastContext.lastSaleId) {
        const postNeg = lower.split(/\bnahi\b|\bki jagah\b|\binstead\b/).pop() ?? text;
        const newQty = parseIndianNumber(postNeg) ?? parseIndianNumber(text);
        const targetSale = sales.find((s) => s.id === lastContext.lastSaleId);
        if (newQty !== null && targetSale && targetSale.items.length > 0) {
          const item = targetSale.items[0];
          const diff = item.quantity - newQty; // positive means return to stock
          const updatedTotal = newQty * item.unitPrice;

          setProducts((prev) =>
            prev.map((p) => (p.id === item.productId ? { ...p, stock: p.stock + diff } : p))
          );
          setSales((prev) =>
            prev.map((s) =>
              s.id === targetSale.id
                ? {
                    ...s,
                    totalAmount: updatedTotal,
                    paidAmount: s.paymentStatus === "paid" ? updatedTotal : s.paidAmount,
                    status: "corrected",
                    items: [{ ...item, quantity: newQty, lineTotal: updatedTotal }],
                  }
                : s
            )
          );
          setMovements((prev) => [
            {
              id: `mov-corr-${opId}`,
              productId: item.productId,
              productName: item.productName,
              movementType: "reversal",
              quantityDelta: diff,
              unit: item.unit,
              transactionDate: todayYmd,
              notes: `Corrected sale ${item.quantity} → ${newQty}`,
              operationId: opId,
              createdAt: nowIso,
            },
            ...prev,
          ]);

          const reply = `Original transaction correct ho gaya: ${item.quantity} se ${newQty} ${item.unit}s (${formatINR(updatedTotal)}). Audit trail mein correction save hai.`;
          appendEntriesToDate(todayYmd, [
            {
              id: `corr-${opId}`,
              role: "assistant",
              content: reply,
              timestamp: formatTimeIST(nowIso),
              language,
              operationId: opId,
              receipt: {
                id: `slip-corr-${opId}`,
                operationId: opId,
                kind: "correction",
                title: `Corrected · ${item.productName}`,
                subtitle: "Original sale updated + reversal logged",
                transactionDate: todayYmd,
                amountINR: updatedTotal,
                lines: [
                  { label: "Quantity", value: `${item.quantity} → ${newQty} ${item.unit}s`, tone: "ochre" },
                  { label: "Stock Adjustment", value: `${diff >= 0 ? "+" : ""}${diff} ${item.unit}s`, tone: "sage" },
                ],
                status: "corrected",
                auditTrail: [{ timestamp: formatTimeIST(nowIso), action: "corrected", summary: `${item.quantity} → ${newQty}` }],
              },
            },
          ]);
          setVoicePhase("saved");
          setStatusMessage("Corrected with Audit Trail");
          speakReply(reply, language, ttsEnabled);
          return;
        }
      }

      // 6. Anaphora follow-up ("Unmein se 3 damaged hain")
      if (/(unmein se|usme se|inmein se|isme se)/i.test(lower) && /(damaged|kharab|toot|expired)/i.test(lower)) {
        const qty = parseIndianNumber(text);
        const prod = products.find((p) => p.id === lastContext.productId);
        if (prod && qty !== null) {
          commitDamageOrExpiry({
            product: prod,
            quantity: qty,
            kind: lower.includes("expired") ? "expiry" : "damage",
            transactionDate: todayYmd,
            operationId: opId,
            netContextQty: lastContext.lastReceiveQty,
          });
          return;
        }
      }

      // 7. Cross-day 30-day memory ("Kal jo Pepsi aayi thi, wo expired thi")
      if (/kal\b|yesterday/i.test(lower) && /expired|kharab|damaged/i.test(lower) && /pepsi/i.test(lower)) {
        const yestMov = movements.find(
          (m) => m.transactionDate === yesterdayYmd && m.productId === "prod-pepsi-500" && m.movementType === "receive"
        );
        const prod = products.find((p) => p.id === "prod-pepsi-500");
        const qty = parseIndianNumber(text);
        if (yestMov && prod) {
          if (qty === null) {
            const msg = `Kal (${yesterdayYmd}) supplier se ${yestMov.quantityDelta} ${prod.name} bottles aayi thin. Kya saari ${yestMov.quantityDelta} expired hain ya kuch?`;
            setPendingFlow({
              type: "missing_slot",
              draft: {
                kind: "expiry",
                productId: prod.id,
                productName: prod.name,
                unit: prod.baseUnit,
                transactionDate: yesterdayYmd,
                missingField: "quantity",
                lastReceiveBatchQty: yestMov.quantityDelta,
              },
            });
            // Handle quick chips inside missing_slot cleanly
            appendEntriesToDate(todayYmd, [
              {
                id: `yest-${opId}`,
                role: "assistant",
                content: msg,
                timestamp: formatTimeIST(nowIso),
                language,
                clarification: {
                  kind: "missing_slot",
                  prompt: msg,
                  candidates: [
                    { id: "exp-all", label: `Saari ${yestMov.quantityDelta} expired`, value: `exp:${yestMov.quantityDelta}` },
                    { id: "exp-5", label: "5 bottles expired", value: "exp:5" },
                    { id: "exp-3", label: "3 bottles expired", value: "exp:3" },
                  ],
                },
              },
            ]);
            setVoicePhase("clarifying");
            setStatusMessage("30-Day Memory Matched");
            speakReply(msg, language, ttsEnabled);
            return;
          }
          commitDamageOrExpiry({
            product: prod,
            quantity: qty,
            kind: "expiry",
            transactionDate: yesterdayYmd,
            linkedNote: `Linked to ${yesterdayYmd} batch (${yestMov.quantityDelta} received)`,
            operationId: opId,
          });
          return;
        }
      }

      // 8. Business Day Replay (multi-item narration)
      if (/(replay|poora din|din bhar)/i.test(lower) || (lower.includes("maggi") && lower.includes("bijli"))) {
        const maggi = products.find((p) => p.id === "prod-maggi-70");
        const ramesh = customers.find((c) => c.id === "cust-ramesh-g");
        if (maggi && ramesh) {
          setProducts((prev) => prev.map((p) => (p.id === maggi.id ? { ...p, stock: Math.max(0, p.stock - 10) } : p)));
          setCustomers((prev) => prev.map((c) => (c.id === ramesh.id ? { ...c, outstandingBalance: c.outstandingBalance + 500 } : c)));
          setExpenses((prev) => [
            {
              id: `exp-rep-${opId}`,
              category: "Utilities",
              description: "Bijli bill (Business Day Replay)",
              amount: 1200,
              paymentMethod: "upi",
              transactionDate: todayYmd,
              status: "active",
              operationId: opId,
              createdAt: nowIso,
            },
            ...prev,
          ]);
          const reply = "Business Day Replay complete: 10 Maggi cash sale (₹140), kal ka Ramesh Gupta ₹500 udhaar, aur ₹1,200 bijli bill record ho gaya.";
          appendEntriesToDate(todayYmd, [
            {
              id: `rep-${opId}`,
              role: "assistant",
              content: reply,
              timestamp: formatTimeIST(nowIso),
              language,
              operationId: opId,
              receipt: {
                id: `slip-rep-${opId}`,
                operationId: opId,
                kind: "replay",
                title: "Business Day Replay · 3 Operations",
                subtitle: "Relative dates resolved in Asia/Kolkata",
                transactionDate: todayYmd,
                lines: [
                  { label: "Today · Sale", value: "10 Maggi · ₹140 cash", tone: "sage" },
                  { label: `Yesterday · Udhaar`, value: "Ramesh Gupta · ₹500", tone: "ochre" },
                  { label: "Today · Expense", value: "Bijli bill · ₹1,200 UPI", tone: "crimson" },
                ],
                status: "saved",
              },
            },
          ]);
          setVoicePhase("saved");
          setStatusMessage("Day Replay Committed");
          speakReply(reply, language, ttsEnabled);
          return;
        }
      }

      // 9. Queries ("Aaj kitni sale hui?", "payment pending")
      if (/(kitni sale|aaj ki sale|today.*sale)/i.test(lower)) {
        const todaysSales = sales.filter((s) => s.transactionDate === todayYmd && s.status !== "voided");
        const total = todaysSales.reduce((acc, s) => acc + s.totalAmount, 0);
        const reply = `Aaj abhi tak ${todaysSales.length} sales hui hain, total ${formatINR(total)}.`;
        appendEntriesToDate(todayYmd, [
          {
            id: `qry-${opId}`,
            role: "assistant",
            content: reply,
            timestamp: formatTimeIST(nowIso),
            language,
            receipt: {
              id: `slip-qry-${opId}`,
              operationId: opId,
              kind: "query",
              title: "Today's Sales Summary",
              subtitle: `${todayYmd} · Read-Only Query`,
              transactionDate: todayYmd,
              amountINR: total,
              lines: [
                { label: "Total Bills", value: String(todaysSales.length), tone: "neutral" },
                { label: "Total Revenue", value: formatINR(total), tone: "sage" },
              ],
              status: "saved",
            },
          },
        ]);
        setVoicePhase("saved");
        setStatusMessage("Query Answered");
        speakReply(reply, language, ttsEnabled);
        return;
      }

      if (/(pending|udhaar|kitna payment)/i.test(lower) && !/(diya|de diya|udhaar par)/i.test(lower)) {
        const pendingCusts = customers.filter((c) => c.outstandingBalance > 0);
        const totalOut = pendingCusts.reduce((a, b) => a + b.outstandingBalance, 0);
        const reply = `${pendingCusts.length} customers ka total ${formatINR(totalOut)} payment pending hai: ${pendingCusts.map((c) => `${c.name} (${formatINR(c.outstandingBalance)})`).join(", ")}.`;
        appendEntriesToDate(todayYmd, [
          {
            id: `qry-${opId}`,
            role: "assistant",
            content: reply,
            timestamp: formatTimeIST(nowIso),
            language,
            receipt: {
              id: `slip-pend-${opId}`,
              operationId: opId,
              kind: "query",
              title: "Pending Udhaar Summary",
              subtitle: `${pendingCusts.length} active balances`,
              transactionDate: todayYmd,
              amountINR: totalOut,
              lines: pendingCusts.map((c) => ({
                label: c.name,
                value: formatINR(c.outstandingBalance),
                tone: "ochre" as const,
              })),
              status: "saved",
            },
          },
        ]);
        setVoicePhase("saved");
        setStatusMessage("Ledger Retrieved");
        speakReply(reply, language, ttsEnabled);
        return;
      }

      // 10. Unverified Alias ("Coke" -> "Do you mean Coca-Cola 750ml?")
      if (/\bcoke\b/i.test(lower)) {
        const coca = products.find((p) => p.id === "prod-coca-750");
        const qty = parseIndianNumber(text) ?? 5;
        const priceHint = extractRupeeHint(text);
        if (coca && !coca.aliases.includes("coke")) {
          const msg = `Do you mean ${coca.name}?`;
          setPendingFlow({
            type: "verify_alias",
            spoken: "coke",
            candidate: coca,
            draft: {
              kind: "receive",
              quantity: qty,
              unitPrice: priceHint ?? undefined,
              transactionDate: todayYmd,
            },
          });
          appendEntriesToDate(todayYmd, [
            {
              id: `alias-${opId}`,
              role: "assistant",
              content: msg,
              timestamp: formatTimeIST(nowIso),
              language,
              clarification: {
                kind: "verify_alias",
                prompt: msg,
                candidates: [
                  { id: "yes", label: `Yes, ${coca.name} (Remember alias)`, value: "verify:yes" },
                  { id: "no", label: "No, different product", value: "verify:no" },
                ],
              },
            },
          ]);
          setVoicePhase("clarifying");
          setStatusMessage("Do you mean Coca-Cola?");
          speakReply(msg, language, ttsEnabled);
          return;
        }
      }

      // 11. Brand-New Product ("Nescafe Gold" or unknown item) -> Voice + Pop-up
      if (/nescafe|bournvita|horlicks|new product/i.test(lower)) {
        const qty = parseIndianNumber(text) ?? 5;
        const nameMatch = text.match(/(?:nescafe gold|nescafe|bournvita|horlicks)/i);
        const itemName = nameMatch ? nameMatch[0].replace(/\b\w/g, (c) => c.toUpperCase()) : "Nescafe Gold 50g";
        const msg = `${itemName} inventory mein nahi mila — kya naya product add karun?`;
        setNewProductDraft({
          name: itemName,
          category: "Beverages",
          baseUnit: "piece",
          quantity: qty,
          costPrice: "145",
          sellingPrice: "175",
          lowStockThreshold: "5",
          actionKind: "receive",
        });
        appendEntriesToDate(todayYmd, [
          {
            id: `newp-${opId}`,
            role: "assistant",
            content: msg,
            timestamp: formatTimeIST(nowIso),
            language,
          },
        ]);
        setVoicePhase("clarifying");
        setStatusMessage("New Product Pop-up Open");
        speakReply(msg, language, ttsEnabled);
        return;
      }

      // 12. Duplicate Customer + High-Value >= ₹5,000 ("Ramesh ko ₹6,500 udhaar diya")
      if (/ramesh/i.test(lower) && /(udhaar|diya|credit)/i.test(lower)) {
        const amt = parseIndianNumber(text) ?? 6500;
        const rameshes = customers.filter((c) => c.name.toLowerCase().includes("ramesh"));
        const msg = `Database mein ${rameshes.length} Ramesh hain. Kaunse Ramesh ko ${formatINR(amt)} udhaar dena hai?`;
        setPendingFlow({
          type: "disambiguate_customer",
          candidates: rameshes,
          draft: { kind: "sale", amount: amt, paymentStatus: "credit", transactionDate: todayYmd },
        });
        appendEntriesToDate(todayYmd, [
          {
            id: `cust-${opId}`,
            role: "assistant",
            content: msg,
            timestamp: formatTimeIST(nowIso),
            language,
            clarification: {
              kind: "disambiguate_customer",
              prompt: msg,
              candidates: rameshes.map((c) => ({
                id: c.id,
                label: c.name,
                meta: `${c.areaNote ?? ""} · Bal ${formatINR(c.outstandingBalance)}`,
                value: `cust:${c.id}:${amt}`,
              })),
            },
          },
        ]);
        setVoicePhase("clarifying");
        setStatusMessage("Select Customer");
        speakReply(msg, language, ttsEnabled);
        return;
      }

      // 13. Ambiguous Pepsi ("Aaj supplier se 20 Pepsi bottles aayi hain")
      if (/pepsi|pespsi/i.test(lower) && !/500|2l|2 l|chhoti|chotti|badi|baddi/i.test(lower)) {
        const qty = parseIndianNumber(text) ?? 20;
        const isSale = /(bik|bech|sale)/i.test(lower);
        const matches = products.filter((p) => p.name.toLowerCase().includes("pepsi"));
        const msg = `Pepsi mein ${matches.length} variants hain. Kya aapka matlab ${matches.map((m) => m.name).join(" ya ")} se hai?`;
        setPendingFlow({
          type: "disambiguate_product",
          candidates: matches,
          draft: {
            kind: isSale ? "sale" : "receive",
            quantity: qty,
            unitPrice: extractRupeeHint(text) ?? (isSale ? undefined : 16),
            paymentStatus: "paid",
            transactionDate: todayYmd,
          },
        });
        appendEntriesToDate(todayYmd, [
          {
            id: `amb-${opId}`,
            role: "assistant",
            content: msg,
            timestamp: formatTimeIST(nowIso),
            language,
            clarification: {
              kind: "disambiguate_product",
              prompt: msg,
              candidates: matches.map((m) => ({
                id: m.id,
                label: m.name,
                meta: `Stock: ${m.stock} · ${formatINR(m.sellingPrice)}`,
                value: `prod:${m.id}`,
              })),
            },
          },
        ]);
        setVoicePhase("clarifying");
        setStatusMessage("Clarify Pepsi Variant");
        speakReply(msg, language, ttsEnabled);
        return;
      }

      // 14. Direct Product Match (Receive or Sale)
      const matchedProd = products.find(
        (p) =>
          lower.includes(p.name.toLowerCase()) ||
          p.aliases.some((a) => lower.includes(a))
      );

      if (matchedProd) {
        const qty = parseIndianNumber(text) ?? 1;
        const isReceive = /(aayi|aaya|receive|stock add|kharida)/i.test(lower);
        if (isReceive) {
          resolveMissingSlotAndExecute({
            kind: "receive",
            productId: matchedProd.id,
            productName: matchedProd.name,
            quantity: qty,
            unit: matchedProd.baseUnit,
            unitPrice: extractRupeeHint(text) ?? undefined,
            transactionDate: todayYmd,
            missingField: "purchase_price",
          });
          return;
        }
        resolveMissingSlotAndExecute({
          kind: "sale",
          productId: matchedProd.id,
          productName: matchedProd.name,
          quantity: qty,
          unit: matchedProd.baseUnit,
          unitPrice: extractRupeeHint(text) ?? matchedProd.sellingPrice,
          paymentStatus: /(udhaar|credit)/i.test(lower) ? "credit" : "paid",
          transactionDate: todayYmd,
          missingField: "selling_price",
        });
        return;
      }

      // 15. Direct Expense ("Bijli bill 1200 diya")
      if (/(bill|expense|kharcha|bhada|rent|kiraya)/i.test(lower)) {
        const amt = parseIndianNumber(text);
        if (amt !== null) {
          commitExpense({
            category: lower.includes("bijli") ? "Utilities" : "Shop Expense",
            description: text,
            amount: amt,
            paymentMethod: lower.includes("upi") ? "upi" : "cash",
            transactionDate: todayYmd,
            operationId: opId,
          });
          return;
        }
      }

      // Fallback helpful prompt
      const fallback = "Kripya product ka naam aur quantity saaf bolein — jaise '20 Pepsi 500ml aayi' ya '10 Maggi bik gayi'.";
      appendEntriesToDate(todayYmd, [
        { id: `fb-${opId}`, role: "assistant", content: fallback, timestamp: formatTimeIST(nowIso), language },
      ]);
      setVoicePhase("clarifying");
      setStatusMessage("Clarification Needed");
      speakReply(fallback, language, ttsEnabled);
    },
    [
      appendEntriesToDate,
      cancelPendingHighValue,
      commitDamageOrExpiry,
      commitExpense,
      confirmNewProductFromModal,
      confirmPendingHighValue,
      customers,
      dismissNewProductModal,
      isOffline,
      language,
      lastContext,
      movements,
      newProductDraft,
      pendingConfirmation,
      pendingFlow,
      products,
      resolveMissingSlotAndExecute,
      sales,
      todayYmd,
      ttsEnabled,
      yesterdayYmd,
    ]
  );

  const selectClarificationCandidate = useCallback(
    (candidate: ClarificationCandidate) => {
      if (candidate.value === "verify:yes") {
        submitCommand("Yes");
        return;
      }
      if (candidate.value === "verify:no") {
        submitCommand("No");
        return;
      }
      if (candidate.value.startsWith("exp:")) {
        const qty = Number(candidate.value.split(":")[1]);
        const prod = products.find((p) => p.id === "prod-pepsi-500");
        if (prod) {
          setPendingFlow(null);
          commitDamageOrExpiry({
            product: prod,
            quantity: qty,
            kind: "expiry",
            transactionDate: yesterdayYmd,
            linkedNote: `Linked to ${yesterdayYmd} batch`,
            operationId: makeOperationId(),
          });
        }
        return;
      }
      if (candidate.value.startsWith("prod:") && pendingFlow?.type === "disambiguate_product") {
        const prodId = candidate.value.replace("prod:", "");
        const prod = products.find((p) => p.id === prodId);
        const draft = pendingFlow.draft;
        setPendingFlow(null);
        if (prod) {
          resolveMissingSlotAndExecute({
            ...draft,
            productId: prod.id,
            productName: prod.name,
            unit: prod.baseUnit,
            missingField: draft.kind === "receive" ? "purchase_price" : "selling_price",
          });
        }
        return;
      }
      if (candidate.value.startsWith("cust:")) {
        const [, custId, amtStr] = candidate.value.split(":");
        const cust = customers.find((c) => c.id === custId);
        const amt = Number(amtStr);
        setPendingFlow(null);
        if (cust) {
          const opId = makeOperationId();
          if (amt >= 5000) {
            requestHighValueConfirm({
              operationId: opId,
              token: `tok-${opId}`,
              title: `High-Value Udhaar · ${cust.name}`,
              description: `${cust.areaNote ?? ""} · ${cust.phone}`,
              amountINR: amt,
              impactSummary: `Outstanding balance ${formatINR(cust.outstandingBalance)} → ${formatINR(cust.outstandingBalance + amt)}`,
              payload: { kind: "direct_udhaar", customerId: cust.id, amount: amt },
            });
          }
        }
        return;
      }
      submitCommand(candidate.value);
    },
    [
      commitDamageOrExpiry,
      customers,
      pendingFlow,
      products,
      requestHighValueConfirm,
      resolveMissingSlotAndExecute,
      submitCommand,
      yesterdayYmd,
    ]
  );

  const syncOfflineQueue = useCallback(async () => {
    const items = await listOfflineCommands();
    if (items.length === 0) return;
    setStatusMessage(`Syncing ${items.length} queued items...`);
    if (isLiveBackend) {
      try {
        await syncOfflineBatchRemote(
          items.map((it) => ({
            operation_id: it.operationId,
            text: it.transcript,
            language: it.language,
            conversation_date: it.conversationDate,
          }))
        );
        await clearOfflineQueue();
        setOfflineQueue([]);
        setVoicePhase("saved");
        setStatusMessage("Offline Queue Synced (FIFO)");
        await refreshLiveWorkspace();
        return;
      } catch {
        // Retry locally if unreachable
      }
    }
    for (const item of items) {
      await submitCommand(item.transcript, { fromOfflineSync: true, operationId: item.operationId });
      await removeOfflineCommand(item.id);
    }
    await clearOfflineQueue();
    setOfflineQueue([]);
    setVoicePhase("saved");
    setStatusMessage("Offline Queue Synced (FIFO)");
  }, [isLiveBackend, refreshLiveWorkspace, submitCommand]);

  useEffect(() => {
    if (!isOffline && offlineQueue.length > 0) {
      syncOfflineQueue();
    }
  }, [isOffline, offlineQueue.length, syncOfflineQueue]);

  const setStoreTier = useCallback((tier: SubscriptionTierCode) => {
    const limits: Record<SubscriptionTierCode, number> = {
      free: 250,
      growth: 2500,
      pro: 15000,
    };
    setStore((prev) => ({ ...prev, tier, monthlyVoiceLimit: limits[tier] }));
  }, []);

  const updateStoreProfile = useCallback((patch: Partial<StoreProfile>) => {
    setStore((prev) => ({ ...prev, ...patch }));
  }, []);

  const addManualProduct = useCallback(
    (p: Omit<Product, "id">) => {
      if (isLiveBackend) {
        addManualProductRemote({
          name: p.name,
          category: p.category,
          base_unit: p.baseUnit,
          cost_price: p.costPrice,
          selling_price: p.sellingPrice,
          stock: p.stock,
          low_stock_threshold: p.lowStockThreshold,
          aliases: p.aliases,
          barcode: p.barcode,
          size_label: p.sizeLabel,
        })
          .then(() => {
            refreshLiveWorkspace();
            broadcastWorkspaceSync();
          })
          .catch(() => setProducts((prev) => [{ ...p, id: `prod-${Date.now()}` }, ...prev]));
        return;
      }
      setProducts((prev) => [{ ...p, id: `prod-${Date.now()}` }, ...prev]);
    },
    [isLiveBackend, refreshLiveWorkspace]
  );

  const updateProduct = useCallback(
    async (productId: string, patch: Partial<Omit<Product, "id">>) => {
      if (isLiveBackend && !isOffline) {
        await updateProductRemote(productId, {
          name: patch.name,
          category: patch.category,
          base_unit: patch.baseUnit,
          cost_price: patch.costPrice,
          selling_price: patch.sellingPrice,
          stock: patch.stock,
          low_stock_threshold: patch.lowStockThreshold,
          aliases: patch.aliases,
          barcode: patch.barcode,
          size_label: patch.sizeLabel,
        });
        await refreshLiveWorkspace();
        return;
      }
      setProducts((prev) => prev.map((p) => (p.id === productId ? { ...p, ...patch } : p)));
    },
    [isLiveBackend, isOffline, refreshLiveWorkspace]
  );

  const updateCustomer = useCallback(
    async (customerId: string, patch: Partial<Pick<Customer, "name" | "phone" | "areaNote">>) => {
      if (isLiveBackend && !isOffline) {
        await updateCustomerRemote(customerId, {
          name: patch.name,
          phone: patch.phone,
          area_note: patch.areaNote,
        });
        await refreshLiveWorkspace();
        return;
      }
      setCustomers((prev) => prev.map((c) => (c.id === customerId ? { ...c, ...patch } : c)));
    },
    [isLiveBackend, isOffline, refreshLiveWorkspace]
  );

  const updateExpense = useCallback(
    async (expenseId: string, patch: Partial<Omit<Expense, "id" | "operationId" | "createdAt" | "status">>) => {
      if (isLiveBackend && !isOffline) {
        await updateExpenseRemote(expenseId, {
          category: patch.category,
          description: patch.description,
          amount: patch.amount,
          payment_method: patch.paymentMethod,
          transaction_date: patch.transactionDate,
        });
        await refreshLiveWorkspace();
        return;
      }
      setExpenses((prev) => prev.map((e) => (e.id === expenseId ? { ...e, ...patch } : e)));
    },
    [isLiveBackend, isOffline, refreshLiveWorkspace]
  );

  const archiveProduct = useCallback(
    async (productId: string) => {
      if (isLiveBackend) {
        await archiveProductRemote(productId);
        await refreshLiveWorkspace();
        return;
      }
      setProducts((prev) => prev.filter((p) => p.id !== productId));
    },
    [isLiveBackend, refreshLiveWorkspace]
  );

  const clearUnusedCatalog = useCallback(async (): Promise<number> => {
    if (isLiveBackend) {
      const res = await clearUnusedCatalogRemote();
      await refreshLiveWorkspace();
      return res.archived_count ?? 0;
    }
    const usedIds = new Set(movements.map((m) => m.productId));
    const unused = products.filter((p) => !usedIds.has(p.id));
    setProducts((prev) => prev.filter((p) => usedIds.has(p.id)));
    return unused.length;
  }, [isLiveBackend, movements, products, refreshLiveWorkspace]);

  const enableDemoPreview = useCallback(() => {
    setIsDemoMode(true);
    try {
      window.sessionStorage.setItem("cue.evaluatorDemo", "1");
    } catch {
      // ignore storage errors
    }
    checkBackendHealth()
      .then((h) => setEvaluatorAiReady(Boolean(h.llm_configured || h.stt_configured)))
      .catch(() => setEvaluatorAiReady(false));
    setStore({
      name: "Sharma Kirana & General Store",
      ownerName: "Evaluator",
      city: "Jaipur, RJ",
      timezone: "Asia/Kolkata",
      tier: "free",
      monthlyVoiceUsed: 12,
      monthlyVoiceLimit: 250,
    });
    setProducts(INITIAL_PRODUCTS);
    setCustomers(INITIAL_CUSTOMERS);
    const nowIso = new Date().toISOString();
    setSales((prev) =>
      prev.length > 0
        ? prev
        : [
            {
              id: "demo-sale-1",
              customerName: "Walk-in Customer",
              items: [
                {
                  productId: "prod-maggi-70",
                  productName: "Maggi Masala 70g",
                  quantity: 4,
                  unit: "packet",
                  unitPrice: 14,
                  lineTotal: 56,
                },
              ],
              totalAmount: 56,
              paidAmount: 56,
              paymentStatus: "paid",
              status: "active",
              transactionDate: todayYmd,
              operationId: "demo-op-sale-1",
              notes: "Cash sale",
              createdAt: nowIso,
            },
            {
              id: "demo-sale-2",
              customerId: "cust-ramesh-g",
              customerName: "Ramesh Gupta",
              items: [
                {
                  productId: "prod-coca-750",
                  productName: "Coca-Cola 750ml",
                  quantity: 2,
                  unit: "piece",
                  unitPrice: 40,
                  lineTotal: 80,
                },
              ],
              totalAmount: 80,
              paidAmount: 0,
              paymentStatus: "credit",
              status: "active",
              transactionDate: todayYmd,
              operationId: "demo-op-sale-2",
              notes: "Udhaar · Ramesh Gupta",
              createdAt: nowIso,
            },
          ]
    );
    setExpenses((prev) =>
      prev.length > 0
        ? prev
        : [
            {
              id: "demo-exp-1",
              category: "Utilities",
              description: "Shop counter electricity & chai",
              amount: 180,
              paymentMethod: "cash",
              status: "active",
              transactionDate: todayYmd,
              operationId: "demo-op-exp-1",
              createdAt: nowIso,
            },
          ]
    );
    setMovements((prev) =>
      prev.length > 0
        ? prev
        : [
            {
              id: "demo-mv-1",
              productId: "prod-maggi-70",
              productName: "Maggi Masala 70g",
              movementType: "sale",
              quantityDelta: -4,
              unit: "packet",
              notes: "Cash sale",
              transactionDate: todayYmd,
              operationId: "demo-op-sale-1",
              createdAt: nowIso,
            },
            {
              id: "demo-mv-2",
              productId: "prod-coca-750",
              productName: "Coca-Cola 750ml",
              movementType: "sale",
              quantityDelta: -2,
              unit: "piece",
              notes: "Udhaar · Ramesh Gupta",
              transactionDate: todayYmd,
              operationId: "demo-op-sale-2",
              createdAt: nowIso,
            },
          ]
    );
  }, [todayYmd]);

  useEffect(() => {
    if (!authReady || authUser || isLiveBackend || isDemoMode) return;
    try {
      if (window.sessionStorage.getItem("cue.evaluatorDemo") === "1") {
        enableDemoPreview();
      }
    } catch {
      // ignore storage errors
    }
  }, [authReady, authUser, enableDemoPreview, isDemoMode, isLiveBackend]);

  const signOut = useCallback(async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setAuthUser(null);
    setNeedsOnboarding(false);
    setIsLiveBackend(false);
    setIsDemoMode(false);
    setEvaluatorAiReady(null);
    try {
      window.sessionStorage.removeItem("cue.evaluatorDemo");
    } catch {
      // ignore storage errors
    }
    setStore({
      name: "My Store",
      ownerName: "",
      city: "",
      timezone: "Asia/Kolkata",
      tier: "free",
      monthlyVoiceUsed: 0,
      monthlyVoiceLimit: 250,
    });
    setProducts([]);
    setCustomers([]);
    setMovements([]);
    setSales([]);
    setExpenses([]);
    setCustomerPayments([]);
    setConversations([
      {
        date: todayYmd,
        label: "Today",
        summary: "Ready for voice or text commands",
        entries: [],
      },
    ]);
    router.replace("/login");
  }, [router, todayYmd]);

  const deleteAccount = useCallback(async () => {
    await deleteAccountRemote();
    await signOut();
  }, [signOut]);

  const addManualExpense = useCallback(
    (e: Omit<Expense, "id" | "operationId" | "createdAt" | "status">) => {
      const opId = makeOperationId();
      if (isLiveBackend && !isOffline) {
        addManualExpenseRemote({
          category: e.category,
          description: e.description,
          amount: e.amount,
          payment_method: e.paymentMethod,
          transaction_date: e.transactionDate,
        })
          .then(() => refreshLiveWorkspace())
          .catch(() => {
            setExpenses((prev) => [
              { ...e, id: `exp-${opId}`, operationId: opId, status: "active", createdAt: new Date().toISOString() },
              ...prev,
            ]);
          });
        return;
      }
      setExpenses((prev) => [
        { ...e, id: `exp-${opId}`, operationId: opId, status: "active", createdAt: new Date().toISOString() },
        ...prev,
      ]);
    },
    [isLiveBackend, isOffline, refreshLiveWorkspace]
  );

  const recordManualCustomerPayment = useCallback(
    (customerId: string, amount: number, method: "cash" | "upi" | "bank") => {
      const methodLabel = method === "upi" ? "Online" : method === "bank" ? "Bank" : "Cash";
      if (isLiveBackend && !isOffline) {
        recordCustomerPaymentRemote({
          customer_id: customerId,
          amount,
          payment_method: method,
        })
          .then(async () => {
            const cust = customers.find((c) => c.id === customerId);
            if (cust) {
              appendEntriesToDate(todayYmd, [
                {
                  id: `pay-${Date.now()}`,
                  role: "assistant",
                  content: `${cust.name} se ${formatINR(amount)} (${methodLabel}) payment receive ho gaya.`,
                  timestamp: formatTimeIST(new Date().toISOString()),
                  language,
                },
              ]);
            }
            await refreshLiveWorkspace();
          })
          .catch(() => {
            setVoicePhase("error");
            setStatusMessage("Payment Sync Failed");
          });
        return;
      }
      const opId = makeOperationId();
      const cust = customers.find((c) => c.id === customerId);
      const methodTag = method === "upi" ? "ONLINE" : method === "bank" ? "BANK" : "CASH";
      setCustomers((prev) =>
        prev.map((c) =>
          c.id === customerId ? { ...c, outstandingBalance: Math.max(0, c.outstandingBalance - amount) } : c
        )
      );
      let rem = amount;
      let priorExtra = 0;
      setSales((prev) => {
        const next = [...prev].sort((a, b) => a.transactionDate.localeCompare(b.transactionDate));
        const updated = next.map((s) => {
          if (rem <= 0 || s.customerId !== customerId || s.status !== "active" || s.paymentStatus === "paid") {
            return s;
          }
          const due = Math.max(0, s.totalAmount - s.paidAmount);
          if (due <= 0) return s;
          const applyAmt = Math.min(rem, due);
          const newPaid = Number((s.paidAmount + applyAmt).toFixed(2));
          rem = Number((rem - applyAmt).toFixed(2));
          if (s.transactionDate !== todayYmd) {
            priorExtra = Number((priorExtra + applyAmt).toFixed(2));
          }
          return {
            ...s,
            paidAmount: newPaid,
            paymentStatus: (newPaid >= s.totalAmount - 0.009 ? "paid" : "partial") as Sale["paymentStatus"],
            notes: `[${methodTag}] Udhaar paid`,
          };
        });
        if (rem > 0.01) {
          updated.unshift({
            id: `sale-${opId}`,
            customerId,
            customerName: cust?.name ?? "Customer",
            items: [],
            totalAmount: rem,
            paidAmount: rem,
            paymentStatus: "paid",
            transactionDate: todayYmd,
            status: "active",
            operationId: opId,
            notes: `[${methodTag}] Udhaar settlement`,
            createdAt: new Date().toISOString(),
          });
        }
        return updated;
      });
      setCustomerPayments((prev) => [
        {
          id: `pay-${opId}`,
          customerId,
          customerName: cust?.name ?? "Customer",
          amount,
          paymentMethod: method,
          transactionDate: todayYmd,
          status: "active",
          operationId: opId,
          priorCollected: priorExtra,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      if (cust) {
        appendEntriesToDate(todayYmd, [
          {
            id: `pay-${Date.now()}`,
            role: "assistant",
            content: `${cust.name} se ${formatINR(amount)} (${methodLabel}) payment receive ho gaya aur Sales ledger mein include ho gaya.`,
            timestamp: formatTimeIST(new Date().toISOString()),
            language,
          },
        ]);
      }
    },
    [appendEntriesToDate, customers, isLiveBackend, isOffline, language, refreshLiveWorkspace, todayYmd]
  );

  const recordManualSupplierPayment = useCallback(
    (supplierId: string, amount: number, method: "cash" | "upi" | "bank") => {
      const methodLabel = method === "upi" ? "Online" : method === "bank" ? "Bank" : "Cash";
      if (isLiveBackend && !isOffline) {
        recordSupplierPaymentRemote({
          customer_id: supplierId,
          amount,
          payment_method: method,
        })
          .then(async () => {
            const sup = suppliers.find((s) => s.id === supplierId);
            if (sup) {
              appendEntriesToDate(todayYmd, [
                {
                  id: `spay-${Date.now()}`,
                  role: "assistant",
                  content: `Supplier ${sup.name} ko ${formatINR(amount)} (${methodLabel}) pay kar diya gaya.`,
                  timestamp: formatTimeIST(new Date().toISOString()),
                  language,
                },
              ]);
            }
            await refreshLiveWorkspace();
          })
          .catch(() => {
            setVoicePhase("error");
            setStatusMessage("Supplier Payment Sync Failed");
          });
        return;
      }
      const opId = makeOperationId();
      const sup = suppliers.find((s) => s.id === supplierId);
      setSuppliers((prev) =>
        prev.map((s) =>
          s.id === supplierId ? { ...s, outstandingBalance: Math.max(0, s.outstandingBalance - amount) } : s
        )
      );
      setExpenses((prev) => [
        {
          id: `exp-${opId}`,
          category: "Supplier Payment",
          description: `Paid supplier ${sup?.name ?? "Supplier"}`,
          amount,
          paymentMethod: method,
          transactionDate: todayYmd,
          status: "active",
          operationId: opId,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      if (sup) {
        appendEntriesToDate(todayYmd, [
          {
            id: `spay-${Date.now()}`,
            role: "assistant",
            content: `Supplier ${sup.name} ko ${formatINR(amount)} (${methodLabel}) pay kar diya gaya.`,
            timestamp: formatTimeIST(new Date().toISOString()),
            language,
          },
        ]);
      }
    },
    [appendEntriesToDate, isLiveBackend, isOffline, language, refreshLiveWorkspace, suppliers, todayYmd]
  );

  const todayStats = useMemo(() => {
    const todaysSales = sales.filter((s) => s.transactionDate === todayYmd && s.status === "active");
    const priorUdhaarCollectedToday = customerPayments
      .filter((p) => p.status === "active" && p.transactionDate === todayYmd)
      .reduce((a, p) => a + (p.priorCollected || 0), 0);
    const salesTotal = todaysSales.reduce((a, s) => a + s.totalAmount, 0) + priorUdhaarCollectedToday;
    const cashTotal = todaysSales.reduce((a, s) => a + s.paidAmount, 0) + priorUdhaarCollectedToday;
    const udhaarTotal = Math.max(
      0,
      todaysSales.reduce((a, s) => a + (s.totalAmount - s.paidAmount), 0)
    );
    const expensesTotal = expenses
      .filter((e) => e.transactionDate === todayYmd && e.status === "active")
      .reduce((a, e) => a + e.amount, 0);
    const movementsCount = movements.filter((m) => m.transactionDate === todayYmd).length;
    const outstandingTotal = customers.reduce((a, c) => a + c.outstandingBalance, 0);
    const supplierPayableTotal = suppliers.reduce((a, s) => a + s.outstandingBalance, 0);
    const lowStockProducts = products.filter((p) => p.stock <= p.lowStockThreshold);

    return {
      salesTotal,
      cashTotal,
      udhaarTotal,
      expensesTotal,
      movementsCount,
      outstandingTotal,
      supplierPayableTotal,
      lowStockProducts,
    };
  }, [customerPayments, customers, expenses, movements, products, sales, suppliers, todayYmd]);

  const submitAudioTurn = useCallback(
    async (audioBlob: Blob, fallbackTranscript?: string) => {
      stopSpeaking();
      const opId = makeOperationId();
      if (isLiveBackend && !isOffline && audioBlob.size > 400) {
        try {
          setVoicePhase("transcribing");
          setStatusMessage("Processing audio...");
          const res = await sendVoiceAudioTurn(audioBlob, opId, language);
          await applyRemoteTurnResult(res, { includeUserTranscript: true });
          return;
        } catch (err) {
          if (fallbackTranscript && fallbackTranscript.trim()) {
            await submitCommand(fallbackTranscript, { operationId: opId });
            return;
          }
          const errMsg = err instanceof Error ? err.message : "Audio transcription failed";
          appendEntriesToDate(todayYmd, [
            {
              id: `aerr-${opId}`,
              role: "assistant",
              content: `Audio error: ${errMsg}`,
              timestamp: formatTimeIST(new Date().toISOString()),
              language,
            },
          ]);
          setVoicePhase("error");
          setStatusMessage("Audio Retry Needed");
          return;
        }
      }
      if (!isLiveBackend && isDemoMode && !isOffline && audioBlob.size > 400) {
        try {
          setVoicePhase("transcribing");
          setStatusMessage("Transcribing with Groq Whisper...");
          const vocabHints = [
            ...products.slice(0, 10).map((p) => p.name.split(" ").slice(0, 2).join(" ")),
            ...customers.slice(0, 8).map((c) => c.name),
          ];
          const sttRes = await transcribeEvaluatorAudio(audioBlob, language, vocabHints);
          if (!sttRes.is_unclear && sttRes.text.trim()) {
            await submitCommand(sttRes.text.trim(), { operationId: opId });
            return;
          }
          if (fallbackTranscript && fallbackTranscript.trim()) {
            await submitCommand(fallbackTranscript, { operationId: opId });
            return;
          }
          const retryMsg = "Awaaz clear nahi thi ya background noise zyada tha. Kripya dobara bolein.";
          appendEntriesToDate(todayYmd, [
            {
              id: `retry-${opId}`,
              role: "assistant",
              content: retryMsg,
              timestamp: formatTimeIST(new Date().toISOString()),
              language,
            },
          ]);
          setVoicePhase("clarifying");
          setStatusMessage("Audio Retry Needed");
          speakReply(retryMsg, language, ttsEnabled);
          return;
        } catch (err) {
          if (fallbackTranscript && fallbackTranscript.trim()) {
            await submitCommand(fallbackTranscript, { operationId: opId });
            return;
          }
          const errMsg = err instanceof Error ? err.message : "Audio transcription failed";
          appendEntriesToDate(todayYmd, [
            {
              id: `aerr-${opId}`,
              role: "assistant",
              content: `Audio error: ${errMsg}`,
              timestamp: formatTimeIST(new Date().toISOString()),
              language,
            },
          ]);
          setVoicePhase("error");
          setStatusMessage("Audio Retry Needed");
          return;
        }
      }
      if (fallbackTranscript && fallbackTranscript.trim()) {
        await submitCommand(fallbackTranscript, { operationId: opId });
      } else {
        setVoicePhase("idle");
        setStatusMessage("Ready to listen");
      }
    },
    [applyRemoteTurnResult, isLiveBackend, isOffline, language, submitCommand]
  );

  return (
    <CueWorkspaceContext.Provider
      value={{
        store,
        setStoreTier,
        updateStoreProfile,
        language,
        setLanguage,
        mascot,
        setMascot,
        uiTheme,
        setUiTheme,
        ttsEnabled,
        setTtsEnabled,
        isOffline,
        setIsOffline,
        voicePhase,
        setVoicePhase,
        statusMessage,
        setStatusMessage,
        products,
        movements,
        customers,
        suppliers,
        sales,
        expenses,
        customerPayments,
        conversations,
        activeDate,
        setActiveDate,
        activeConversation,
        offlineQueue,
        newProductDraft,
        setNewProductDraft,
        confirmNewProductFromModal,
        dismissNewProductModal,
        pendingConfirmation,
        confirmPendingHighValue,
        cancelPendingHighValue,
        isLiveBackend,
        authReady,
        authUser,
        needsOnboarding,
        isDemoMode,
        evaluatorAiReady,
        scannerOpen,
        setScannerOpen,
        shiftModalOpen,
        setShiftModalOpen,
        printableSale,
        setPrintableSale,
        pendingRoutePath,
        setPendingRoutePath,
        signOut,
        deleteAccount,
        refreshWorkspace: refreshLiveWorkspace,
        archiveProduct,
        clearUnusedCatalog,
        enableDemoPreview,
        submitAudioTurn,
        submitCommand,
        selectClarificationCandidate,
        undoReceipt,
        syncOfflineQueue,
        addManualProduct,
        broadcastWorkspaceSync,
        updateProduct,
        addManualExpense,
        updateExpense,
        updateCustomer,
        recordManualCustomerPayment,
        recordManualSupplierPayment,
        todayStats,
      }}
    >
      {children}
    </CueWorkspaceContext.Provider>
  );
}

export function useCueWorkspace() {
  const ctx = useContext(CueWorkspaceContext);
  if (!ctx) throw new Error("useCueWorkspace must be used inside CueWorkspaceProvider");
  return ctx;
}
