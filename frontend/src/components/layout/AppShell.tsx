"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  CalendarDays,
  Wifi,
  WifiOff,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  X,
  ShieldCheck,
  AlertTriangle,
  Crown,
  ChevronDown,
  ArrowLeft,
  ArrowRight,
  LogIn,
  LogOut,
  Mic,
  Store,
  Trash2,
  UserCheck,
  Package,
  ReceiptText,
  Users,
  Wallet,
  BarChart3,
  Sparkles,
  Camera,
  ScanLine,
  Settings,
} from "lucide-react";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { formatINR, getTodayIST } from "@/lib/format";
import { StatusPill, ConfirmDrawer } from "@/components/ui/LedgerPrimitives";
import { CueLogo } from "@/components/ui/CueLogo";
import { GlobalSearchBar } from "@/components/layout/GlobalSearchBar";
import { NewEntityPopup } from "@/features/voice/NewEntityPopup";

const ThermalBillModal = dynamic(
  () => import("@/components/ui/ThermalBillModal").then((m) => m.ThermalBillModal),
  { ssr: false }
);
const BillScannerModal = dynamic(
  () => import("@/features/enterprise/BillScannerModal").then((m) => m.BillScannerModal),
  { ssr: false }
);
const ShiftDrawerModal = dynamic(
  () => import("@/features/enterprise/ShiftDrawerModal").then((m) => m.ShiftDrawerModal),
  { ssr: false }
);
import { CueMascot, MASCOT_CATALOG } from "@/features/voice/CueMascot";
import type { LanguageMode, UIThemeMode } from "@/types/cue";

const NAV_TABS = [
  { href: "/", label: "Voice", icon: Mic },
  { href: "/inventory", label: "Inventory", icon: Package },
  { href: "/sales", label: "Sales", icon: ReceiptText },
  { href: "/customers", label: "Khata", icon: Users },
  { href: "/expenses", label: "Expenses", icon: Wallet },
  { href: "/reports", label: "Reports", icon: BarChart3 },
];

let pendingTabDirection: "next" | "prev" | "none" = "none";

function isTargetHorizontallyScrollable(target: EventTarget | null, deltaX: number): boolean {
  let el = target as HTMLElement | null;
  while (el && el !== document.body) {
    if (el.scrollWidth > el.clientWidth + 2) {
      const style = window.getComputedStyle(el);
      if (style.overflowX === "auto" || style.overflowX === "scroll") {
        if (deltaX > 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 2) return true;
        if (deltaX < 0 && el.scrollLeft > 2) return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

export function AppShell({
  children,
  activeTabPath,
  onNavigateTab,
  slideDirection,
}: {
  children: React.ReactNode;
  activeTabPath?: string;
  onNavigateTab?: (href: string, dir?: "next" | "prev" | "none") => void;
  slideDirection?: "next" | "prev" | "none";
}) {
  const routerPathname = usePathname();
  const pathname = activeTabPath ?? routerPathname;
  const router = useRouter();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteText, setDeleteText] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [swipeCue, setSwipeCue] = useState<{ dir: "next" | "prev"; label: string } | null>(null);
  const swipeCueTimerRef = useRef<number | null>(null);
  const [fallbackSlideAnim] = useState<"next" | "prev" | "none">(() => {
    const dir = pendingTabDirection;
    pendingTabDirection = "none";
    return dir;
  });
  const slideAnim = slideDirection ?? fallbackSlideAnim;

  const {
    store,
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
    conversations,
    activeDate,
    setActiveDate,
    activeConversation,
    offlineQueue,
    todayStats,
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
  } = useCueWorkspace();

  useEffect(() => {
    if (pendingRoutePath) {
      const target = pendingRoutePath;
      setPendingRoutePath(null);
      if (pathname !== target) {
        if (onNavigateTab) {
          onNavigateTab(target, "none");
        } else {
          router.push(target);
        }
      }
    }
  }, [onNavigateTab, pathname, pendingRoutePath, router, setPendingRoutePath]);

  useEffect(() => {
    if (!authReady) return;
    if (!authUser && !isDemoMode && !isLiveBackend) {
      router.replace("/login");
    }
  }, [authReady, authUser, isDemoMode, isLiveBackend, router]);

  const swipeCooldownUntilRef = useRef<number>(0);
  const wheelAccRef = useRef<{ x: number; y: number; timer: number | null }>({ x: 0, y: 0, timer: null });
  const touchSwipeRef = useRef<{ x0: number; y0: number; active: boolean; scrollable: boolean }>({
    x0: 0,
    y0: 0,
    active: false,
    scrollable: false,
  });

  const currentTabIdx = NAV_TABS.findIndex((t) => t.href === pathname);

  const prepareTabDirection = useCallback(
    (targetIdx: number) => {
      if (currentTabIdx === -1 || targetIdx === -1 || targetIdx === currentTabIdx) {
        pendingTabDirection = "none";
        return;
      }
      pendingTabDirection = targetIdx > currentTabIdx ? "next" : "prev";
    },
    [currentTabIdx]
  );

  const navigateBySwipe = useCallback(
    (dir: "next" | "prev") => {
      if (currentTabIdx === -1) return;
      const targetIdx = dir === "next" ? currentTabIdx + 1 : currentTabIdx - 1;
      if (targetIdx < 0 || targetIdx >= NAV_TABS.length) return;
      pendingTabDirection = dir;
      swipeCooldownUntilRef.current = Date.now() + 260;
      setSwipeCue({ dir, label: NAV_TABS[targetIdx].label });
      if (swipeCueTimerRef.current) window.clearTimeout(swipeCueTimerRef.current);
      swipeCueTimerRef.current = window.setTimeout(() => setSwipeCue(null), 700);
      if (onNavigateTab) {
        onNavigateTab(NAV_TABS[targetIdx].href, dir);
      } else {
        router.push(NAV_TABS[targetIdx].href);
      }
    },
    [currentTabIdx, onNavigateTab, router]
  );

  useEffect(() => {
    return () => {
      if (swipeCueTimerRef.current) window.clearTimeout(swipeCueTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const modalOrInputBusy = (target: EventTarget | null) => {
      if (
        historyOpen ||
        registerOpen ||
        accountMenuOpen ||
        confirmDeleteOpen ||
        scannerOpen ||
        shiftModalOpen ||
        printableSale ||
        newProductDraft ||
        pendingConfirmation
      ) {
        return true;
      }
      const el = target as HTMLElement | null;
      const tag = el?.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    };

    const onWheel = (e: WheelEvent) => {
      if (currentTabIdx === -1 || e.ctrlKey) return;
      const acc = wheelAccRef.current;
      if (Date.now() < swipeCooldownUntilRef.current) {
        acc.x = 0;
        acc.y = 0;
        return;
      }
      if (modalOrInputBusy(e.target)) return;
      if (Math.abs(e.deltaX) < 1 && Math.abs(e.deltaY) < 1) return;
      if (isTargetHorizontallyScrollable(e.target, e.deltaX)) return;

      acc.x += e.deltaX;
      acc.y += e.deltaY;
      if (acc.timer) window.clearTimeout(acc.timer);
      acc.timer = window.setTimeout(() => {
        acc.x = 0;
        acc.y = 0;
      }, 160);

      if (Math.abs(acc.x) >= 52 && Math.abs(acc.x) > Math.abs(acc.y) * 1.2) {
        const dir: "next" | "prev" = acc.x > 0 ? "next" : "prev";
        acc.x = 0;
        acc.y = 0;
        navigateBySwipe(dir);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (currentTabIdx === -1 || (e.touches.length !== 1 && e.touches.length !== 2)) {
        touchSwipeRef.current.active = false;
        return;
      }
      if (modalOrInputBusy(e.target)) {
        touchSwipeRef.current.active = false;
        return;
      }
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const cx = t1 ? (t0.clientX + t1.clientX) / 2 : t0.clientX;
      const cy = t1 ? (t0.clientY + t1.clientY) / 2 : t0.clientY;
      touchSwipeRef.current = {
        x0: cx,
        y0: cy,
        active: true,
        scrollable:
          isTargetHorizontallyScrollable(e.target, 1) ||
          isTargetHorizontallyScrollable(e.target, -1),
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!touchSwipeRef.current.active || touchSwipeRef.current.scrollable) return;
      if (e.touches.length !== 1 && e.touches.length !== 2) return;
      if (Date.now() < swipeCooldownUntilRef.current) return;
      const t0 = e.touches[0];
      const t1 = e.touches[1];
      const cx = t1 ? (t0.clientX + t1.clientX) / 2 : t0.clientX;
      const cy = t1 ? (t0.clientY + t1.clientY) / 2 : t0.clientY;
      const dx = cx - touchSwipeRef.current.x0;
      const dy = cy - touchSwipeRef.current.y0;
      if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        touchSwipeRef.current.active = false;
        navigateBySwipe(dx < 0 ? "next" : "prev");
      }
    };

    const onTouchEnd = () => {
      touchSwipeRef.current.active = false;
    };

    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      if (wheelAccRef.current.timer) window.clearTimeout(wheelAccRef.current.timer);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
    };
  }, [
    accountMenuOpen,
    confirmDeleteOpen,
    currentTabIdx,
    historyOpen,
    navigateBySwipe,
    newProductDraft,
    pendingConfirmation,
    printableSale,
    registerOpen,
    scannerOpen,
    shiftModalOpen,
  ]);

  const NAV_TABS_RESOLVED = NAV_TABS;
  void NAV_TABS_RESOLVED;

  useEffect(() => {
    const onOpenHistory = () => setHistoryOpen(true);
    window.addEventListener("cue:open-history", onOpenHistory);
    return () => window.removeEventListener("cue:open-history", onOpenHistory);
  }, []);

  const tierLabel =
    store.tier === "free" ? "Free" : store.tier === "growth" ? "Growth" : "Pro";
  const isConsole = uiTheme === "console";
  const isAtelier = uiTheme === "atelier";
  const isEvaluatorAi = isDemoMode && evaluatorAiReady === true;

  const todayYmd = getTodayIST();
  const yesterdayConv = conversations.find((c) => c.date < todayYmd);
  const todayShortLabel = (() => {
    try {
      return new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
      }).format(new Date());
    } catch {
      return "Today";
    }
  })();
  const lowStockBadgeCount = todayStats.lowStockProducts.length;

  if (!authReady || (!authUser && !isDemoMode && !isLiveBackend)) {
    return (
      <div className="h-screen flex items-center justify-center bg-paper text-ink-muted text-xs font-mono">
        Redirecting to sign in...
      </div>
    );
  }

  return (
    <div
      className={`h-screen overflow-hidden flex bg-paper text-ink relative ${
        isConsole ? "flex-col md:flex-row" : "flex-col"
      } ${isAtelier ? "atelier-canvas-bg" : ""}`}
    >
      {/* CONSOLE OS — Left Vertical Rail (Desktop) */}
      {isConsole && (
        <aside className="hidden md:flex w-[84px] shrink-0 flex-col items-center justify-between pt-3.5 pb-12 bg-paper-elevated border-r border-rule z-30">
          <div className="flex flex-col items-center gap-3 w-full px-2">
            <Link
              href="/"
              onClick={() => prepareTabDirection(0)}
              className="w-10 h-10 rounded-xl bg-vermilion-soft border border-[#F5D4C6] overflow-hidden flex items-center justify-center shadow-xs hover:scale-105 transition-transform"
              title="Cue Console"
            >
              <CueMascot variant={mascot} mood="idle" />
            </Link>

            <nav className="flex flex-col items-center gap-1 w-full mt-1" aria-label="Primary Navigation">
              {NAV_TABS.map((tab, idx) => {
                const active = pathname === tab.href;
                const Icon = tab.icon;
                const displayLabel = tab.href === "/customers" ? "Customers" : tab.label;
                return (
                  <Link
                    key={tab.href}
                    href={tab.href}
                    onClick={() => prepareTabDirection(idx)}
                    className={`relative w-full py-2 px-1 rounded-xl flex flex-col items-center justify-center gap-1 transition-all duration-150 ${
                      active
                        ? "bg-vermilion-soft border border-[#F5D4C6] text-vermilion font-semibold"
                        : "text-ink-muted hover:text-ink hover:bg-paper border border-transparent"
                    }`}
                  >
                    <div className="relative">
                      <Icon className="w-[17px] h-[17px]" />
                      {tab.href === "/inventory" && lowStockBadgeCount > 0 && (
                        <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-crimson text-white text-[9px] font-bold flex items-center justify-center leading-none">
                          {lowStockBadgeCount > 9 ? "9+" : lowStockBadgeCount}
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] leading-tight tracking-tight truncate max-w-full">
                      {displayLabel}
                    </span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <button
            type="button"
            onClick={() => setRegisterOpen(true)}
            className="w-[60px] py-2 px-1 rounded-xl flex flex-col items-center justify-center gap-1 text-ink-muted hover:text-ink hover:bg-paper transition-colors"
            title="Store Settings & UI Switcher"
            aria-label="Open settings"
          >
            <Settings className="w-[17px] h-[17px]" />
            <span className="text-[10px] leading-tight">Settings</span>
          </button>
        </aside>
      )}

      {/* ATELIER PAPER — Bespoke Floating Editorial Strip (Light, Airy, Numbered Index) */}
      {isAtelier && (
        <header className="sticky top-0 z-30 px-4 sm:px-8 pt-3 pb-2 flex items-center justify-between gap-3">
          {/* Left: Tactile Store Stamp & History Trigger */}
          <div className="flex items-center gap-2 min-w-0">
            <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-paper-elevated/95 border border-rule shadow-slip backdrop-blur-md">
              <Link href="/" className="inline-flex items-center gap-2 shrink-0 group">
                <CueLogo size="sm" />
              </Link>
              <span className="h-3 w-px bg-rule hidden sm:inline" />
              <span className="text-xs font-medium tracking-tight text-ink-secondary truncate max-w-[140px]">
                {store.name}
              </span>
              <span className="h-3 w-px bg-rule hidden sm:inline" />
              <span
                className="hidden sm:inline-flex items-center gap-1 text-[10px] font-mono text-sage"
                title={
                  isLiveBackend
                    ? "Live Cloud Store"
                    : isEvaluatorAi
                      ? "Evaluator Mode · Live Groq Whisper & Gemini AI"
                      : "Local Mode"
                }
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isLiveBackend || isEvaluatorAi ? "bg-sage animate-pulse" : "bg-ochre"
                  }`}
                />
                {isLiveBackend
                  ? "Live"
                  : isEvaluatorAi
                    ? "Live AI · Gemini + Groq"
                    : isDemoMode
                      ? "Demo · Fallback"
                      : "Local"}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs bg-paper-elevated/85 border border-rule hover:border-vermilion/40 text-ink-secondary hover:text-ink shadow-slip transition-all"
              title="Open 30-day ledger history"
            >
              <CalendarDays className="w-3.5 h-3.5 text-vermilion" />
              <span className="font-medium text-ink">{activeConversation.label}</span>
              <span className="font-mono text-[10px] text-ink-muted">{activeConversation.date.slice(5)}</span>
            </button>
          </div>

          {/* Center: Floating Numbered Editorial Index */}
          <nav className="hidden md:flex items-center gap-0.5 p-1 rounded-full bg-paper-subtle/85 border border-rule shadow-slip backdrop-blur-md">
            {NAV_TABS.map((tab, idx) => {
              const active = pathname === tab.href;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  onClick={() => prepareTabDirection(idx)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition-all duration-200 ${
                    active
                      ? "bg-paper-elevated text-ink shadow-sm border border-rule-strong"
                      : "text-ink-secondary hover:text-ink border border-transparent"
                  }`}
                >
                  <span className={`font-mono text-[9px] ${active ? "text-vermilion font-bold" : "text-ink-faint"}`}>
                    0{idx + 1}
                  </span>
                  <span>{tab.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Right: Live Today Ticker & Settings */}
          <div className="flex items-center gap-2">
            {(isOffline || offlineQueue.length > 0) && (
              <button
                type="button"
                onClick={() => setRegisterOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-medium bg-ochre-soft text-ochre border border-ochre/25"
              >
                <WifiOff className="w-3 h-3" />
                <span>{offlineQueue.length}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs bg-paper-elevated/95 border border-rule hover:border-vermilion/40 text-ink-secondary hover:text-ink shadow-slip transition-colors"
              title="Scan Barcode or Supplier Bill"
            >
              <Camera className="w-3.5 h-3.5 text-vermilion" />
              <span className="hidden lg:inline">Scan</span>
            </button>
            <button
              type="button"
              onClick={() => setShiftModalOpen(true)}
              className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs bg-paper-elevated/95 border border-rule hover:border-vermilion/40 text-ink-secondary hover:text-ink shadow-slip transition-colors"
              title="Cash Drawer & Shift Closing"
            >
              <Wallet className="w-3.5 h-3.5 text-sage" />
              <span className="hidden lg:inline">Galla</span>
            </button>
            <Link
              href="/sales"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs bg-paper-elevated/95 border border-rule hover:border-vermilion/40 shadow-slip transition-colors"
              title="View Sales Ledger"
            >
              <span className="hidden lg:inline text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                Today
              </span>
              <span className="font-mono tabular-nums font-semibold text-ink">
                {formatINR(todayStats.salesTotal)}
              </span>
            </Link>
            <button
              type="button"
              onClick={() => setRegisterOpen(true)}
              className="w-8 h-8 rounded-full flex items-center justify-center bg-paper-elevated/95 border border-rule hover:border-ink text-ink-secondary hover:text-ink shadow-slip transition-colors"
              title="Store Settings & UI Experience"
              aria-label="Open settings"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>
      )}

      {/* Main Column Wrapper */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 relative">
      {/* CONSOLE OS — Clean Top Utility Header */}
      {isConsole && (
        <header className="sticky top-0 z-30 h-[58px] px-4 sm:px-6 bg-paper-elevated border-b border-rule flex items-center justify-between gap-3 shrink-0">
          {/* Left Cluster: Store Name + Live Pill + Global Search */}
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <Link
              href="/"
              className="md:hidden w-8 h-8 rounded-lg bg-vermilion-soft border border-[#F5D4C6] overflow-hidden shrink-0"
              title="Cue Console"
            >
              <CueMascot variant={mascot} mood="idle" />
            </Link>

            {authUser || isDemoMode ? (
              <div className="relative min-w-0 shrink">
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-[15px] font-semibold tracking-tight text-ink hover:text-vermilion transition-colors max-w-[120px] lg:max-w-[185px]"
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                >
                  <span className="truncate">
                    {store.name && store.name !== "My Store" ? store.name : "My Store"}
                  </span>
                </button>
              </div>
            ) : (
              <span className="text-[15px] font-semibold tracking-tight text-ink truncate">
                {store.name || "Cue"}
              </span>
            )}

            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium shrink-0 ${
                isLiveBackend || isEvaluatorAi
                  ? "bg-sage-soft text-sage"
                  : "bg-ochre-soft text-ochre"
              }`}
              title={
                isLiveBackend
                  ? "Connected to Live Cloud Store"
                  : isEvaluatorAi
                    ? "Evaluator Mode · Live Gemini + Groq"
                    : "Local Preview Mode"
              }
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isLiveBackend || isEvaluatorAi ? "bg-sage" : "bg-ochre"
                }`}
              />
              {isLiveBackend ? "Live" : isEvaluatorAi ? "Live AI" : "Local"}
            </span>

            <GlobalSearchBar />
          </div>

          {/* Right Cluster: Archive/Yesterday/Today Date Pill + Sync + Scan + Cash Drawer */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:flex items-center p-0.5 rounded-xl bg-paper-subtle border border-rule">
              {activeDate !== todayYmd && activeDate !== yesterdayConv?.date && (
                <button
                  type="button"
                  onClick={() => setHistoryOpen(true)}
                  className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-paper-elevated text-ink shadow-xs whitespace-nowrap"
                  title="Selected archive session"
                >
                  {activeConversation.label}
                </button>
              )}
              {yesterdayConv && (
                <button
                  type="button"
                  onClick={() => setActiveDate(yesterdayConv.date)}
                  className={`hidden lg:inline-flex px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    activeDate === yesterdayConv.date
                      ? "bg-paper-elevated text-ink shadow-xs font-semibold"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {yesterdayConv.label}
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveDate(todayYmd)}
                className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                  activeDate === todayYmd
                    ? "bg-paper-elevated text-ink shadow-xs font-semibold"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Today · {todayShortLabel}
              </button>
              <button
                type="button"
                onClick={() => setHistoryOpen(true)}
                className="p-1.5 rounded-lg text-ink-muted hover:text-ink transition-colors"
                title="Open 30-day session history"
                aria-label="Open 30-day session history"
              >
                <CalendarDays className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setRegisterOpen(true)}
              className="hidden lg:inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-mono text-ink-secondary hover:text-ink transition-colors whitespace-nowrap"
              title="Sync & Network Controls"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isOffline || offlineQueue.length > 0 ? "bg-ochre" : "bg-sage"
                }`}
              />
              <span>
                {isOffline ? "Offline" : "Synced"} · {offlineQueue.length} queued
              </span>
            </button>

            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-white border border-rule-strong hover:border-ink text-ink transition-colors"
              title="POS Barcode & AI Bill Scanner"
            >
              <ScanLine className="w-3.5 h-3.5 text-ink-secondary" />
              <span className="hidden sm:inline">Scan</span>
            </button>

            <button
              type="button"
              onClick={() => setShiftModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-white border border-rule-strong hover:border-ink text-ink transition-colors"
              title="Cash Drawer & Shift Closing"
            >
              <Wallet className="w-3.5 h-3.5 text-ink-secondary" />
              <span className="hidden sm:inline">Cash Drawer</span>
            </button>

            <button
              type="button"
              onClick={() => setRegisterOpen(true)}
              className="md:hidden p-1.5 rounded-xl bg-white border border-rule-strong text-ink-secondary hover:text-ink"
              title="Settings"
              aria-label="Open settings"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          </div>
        </header>
      )}

      {/* Precision Institutional Top Bar (Classic Mode Only) */}
      <header
        className={`sticky top-0 z-30 h-14 px-4 sm:px-8 items-center justify-between gap-4 bg-paper-elevated/95 backdrop-blur-md border-b border-rule ${
          isAtelier || isConsole ? "hidden" : "flex"
        }`}
      >
        {/* Left: Monogram + Business + Active Day */}
        <div className="flex items-center gap-3 min-w-0">
          <Link href="/" className="flex items-center shrink-0">
            <CueLogo size="md" />
          </Link>

          <span className="text-rule-strong hidden sm:inline">/</span>

          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="hidden sm:inline-flex items-center gap-2 px-2.5 py-1 rounded-md text-xs text-ink-secondary hover:text-ink bg-paper border border-rule hover:border-rule-strong transition-colors"
            title="Open 30-day ledger history"
          >
            <CalendarDays className="w-3.5 h-3.5 text-ink-muted" />
            <span className="font-medium text-ink">{activeConversation.label}</span>
            <span className="font-mono text-[11px] text-ink-muted">{activeConversation.date}</span>
          </button>
        </div>

        {/* Center: Crisp Architectural Segmented Nav */}
        <nav className="hidden md:flex items-center p-0.5 rounded-lg bg-paper-subtle border border-rule">
          {NAV_TABS.map((tab, idx) => {
            const active = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                onClick={() => prepareTabDirection(idx)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-all duration-300 ease-out active:scale-[0.97] ${
                  active
                    ? "bg-paper-elevated text-ink shadow-sm border border-rule/80"
                    : "text-ink-secondary hover:text-ink border border-transparent"
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>

        {/* Right: Distinct Status, Sales Ticker, Store Menu & Settings */}
        <div className="flex items-center gap-2">
          {(isOffline || offlineQueue.length > 0) && (
            <button
              type="button"
              onClick={() => setRegisterOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium bg-ochre-soft text-ochre border border-ochre/25 transition-colors hover:border-ochre/50"
            >
              <WifiOff className="w-3 h-3" />
              <span>{offlineQueue.length} queued</span>
            </button>
          )}

          {/* 1. Separate Status Pill */}
          <span
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-mono bg-paper border border-rule text-ink-secondary"
            title={
              isLiveBackend
                ? "Connected to Live Cloud Store"
                : isEvaluatorAi
                  ? "Evaluator Mode · Live Groq Whisper & Gemini AI"
                  : "Local Mode — Sign in for Live AI"
            }
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isLiveBackend || isEvaluatorAi ? "bg-sage animate-pulse" : "bg-ochre"
              }`}
            />
            <span>
              {isLiveBackend
                ? "Live"
                : isEvaluatorAi
                  ? "Live AI · Gemini + Groq"
                  : isDemoMode
                    ? "Demo · Fallback"
                    : "Local"}
            </span>
          </span>

          {/* 2. Separate Today Sales Pill */}
          <Link
            href="/sales"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs bg-paper border border-rule hover:border-rule-strong transition-colors"
            title="View Sales Ledger"
          >
            <span className="hidden lg:inline text-[10px] font-mono uppercase tracking-wider text-ink-muted">
              Today
            </span>
            <span className="font-mono tabular-nums font-semibold text-ink">
              {formatINR(todayStats.salesTotal)}
            </span>
            {todayStats.lowStockProducts.length > 0 && (
              <span className="hidden md:inline text-[11px] text-ochre font-mono">
                · {todayStats.lowStockProducts.length} low
              </span>
            )}
          </Link>

          {/* 3. Store & Account Popover Pill */}
          {authUser || isDemoMode ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setAccountMenuOpen((v) => !v)}
                className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md text-xs bg-paper border border-rule hover:border-rule-strong transition-colors"
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
              >
                <span className="w-4 h-4 rounded bg-ink text-paper-elevated flex items-center justify-center shrink-0">
                  <Store className="w-2.5 h-2.5" />
                </span>
                <span className="hidden sm:inline max-w-[140px] truncate font-medium text-ink">
                  {store.name && store.name !== "My Store" ? store.name : "My Store"}
                </span>
                <ChevronDown className={`w-3.5 h-3.5 text-ink-muted transition-transform duration-200 ${accountMenuOpen ? "rotate-180" : ""}`} />
              </button>

              {accountMenuOpen && (
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setAccountMenuOpen(false)}
                />
              )}
              <div
                role="menu"
                aria-hidden={!accountMenuOpen}
                className={`absolute right-0 mt-2 w-64 rounded-xl bg-paper-elevated border border-rule-strong shadow-dock z-50 overflow-hidden transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] origin-top-right ${
                  accountMenuOpen
                    ? "opacity-100 scale-100 translate-y-0 pointer-events-auto"
                    : "opacity-0 scale-95 -translate-y-1 pointer-events-none"
                }`}
              >
                <div className="p-3.5 border-b border-rule bg-paper/60">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-ink truncate">
                      {store.name || "My Store"}
                    </p>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase bg-paper-subtle border border-rule text-ink-secondary shrink-0">
                      {tierLabel}
                    </span>
                  </div>
                  {store.city && (
                    <p className="text-[11px] text-ink-muted mt-0.5 truncate">{store.city}</p>
                  )}
                </div>

                <div className="p-3.5 border-b border-rule space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] text-ink-muted">
                    <UserCheck className="w-3 h-3 text-sage shrink-0" />
                    <span>Signed in as</span>
                  </div>
                  <p className="text-xs font-medium text-ink truncate">{authUser?.name ?? "Evaluator (Demo Store)"}</p>
                  {authUser?.email && authUser.email !== authUser.name && (
                    <p className="text-[11px] font-mono text-ink-muted truncate">{authUser.email}</p>
                  )}
                </div>

                <div className="p-1.5 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setRegisterOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-ink-secondary hover:text-ink hover:bg-paper transition-colors text-left"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    Store &amp; System Controls
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      signOut();
                    }}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-crimson hover:bg-paper transition-colors text-left"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium bg-ink text-paper-elevated hover:bg-vermilion transition-colors"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign In</span>
            </Link>
          )}

          {/* 4. Separate Settings Button */}
          <button
            type="button"
            onClick={() => setRegisterOpen(true)}
            className="p-1.5 rounded-md bg-paper border border-rule hover:border-rule-strong text-ink-secondary hover:text-ink transition-colors"
            title="Store Settings & Controls"
            aria-label="Open settings"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {authUser && needsOnboarding && pathname !== "/onboarding" && (
        <div className="px-4 sm:px-8 py-2 bg-ochre-soft border-b border-ochre/25 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-ink inline-flex items-center gap-1.5">
            <Store className="w-3.5 h-3.5 text-ochre" />
            Signed in as <strong>{authUser.email}</strong> — complete your store profile to enable live cloud sync.
          </span>
          <Link
            href="/onboarding"
            className="px-3 py-1 rounded-md bg-ink text-paper-elevated font-medium hover:bg-vermilion transition-colors"
          >
            Set Up Store
          </Link>
        </div>
      )}

      {/* Mobile Compact Route Strip */}
      <div className="md:hidden flex items-center gap-1 px-4 py-2 overflow-x-auto no-scrollbar border-b border-rule bg-paper-elevated">
        {NAV_TABS.map((tab, idx) => {
          const active = pathname === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              onClick={() => prepareTabDirection(idx)}
              className={`shrink-0 px-2.5 py-1 rounded-md text-xs font-medium ${
                active ? "bg-ink text-paper-elevated" : "text-ink-secondary"
              }`}
            >
              {isConsole && tab.href === "/customers" ? "Customers" : tab.label}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setHistoryOpen(true)}
          className="shrink-0 ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs text-vermilion bg-vermilion-soft"
        >
          <CalendarDays className="w-3 h-3" />
          {activeConversation.label}
        </button>
      </div>

      {/* Main Stage with minimal premium route & swipe transitions */}
      <main className="relative flex-1 flex flex-col min-h-0">
        {swipeCue && (
          <div className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-40 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-ink/90 text-paper-elevated text-xs font-medium shadow-dock animate-panel-expand">
            {swipeCue.dir === "prev" && <ArrowLeft className="w-3.5 h-3.5 text-vermilion" />}
            <span>{swipeCue.label}</span>
            {swipeCue.dir === "next" && <ArrowRight className="w-3.5 h-3.5 text-vermilion" />}
          </div>
        )}
        <div
          key={pathname}
          className={`flex-1 flex flex-col min-h-0 ${
            slideAnim === "next"
              ? "animate-tab-from-right"
              : slideAnim === "prev"
                ? "animate-tab-from-left"
                : "animate-page-enter"
          }`}
        >
          {children}
        </div>
      </main>

      {/* Account Menu Backdrop & Popover for Console Mode Store Click */}
      {isConsole && (authUser || isDemoMode) && accountMenuOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setAccountMenuOpen(false)} />
          <div
            role="menu"
            className="fixed top-14 left-4 md:left-24 w-64 rounded-xl bg-paper-elevated border border-rule-strong shadow-dock z-50 overflow-hidden animate-panel-expand"
          >
            <div className="p-3.5 border-b border-rule bg-paper/60">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-ink truncate">
                  {store.name || "My Store"}
                </p>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase bg-paper-subtle border border-rule text-ink-secondary shrink-0">
                  {tierLabel}
                </span>
              </div>
              {store.city && <p className="text-[11px] text-ink-muted mt-0.5 truncate">{store.city}</p>}
            </div>
            <div className="p-3.5 border-b border-rule space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] text-ink-muted">
                <UserCheck className="w-3 h-3 text-sage shrink-0" />
                <span>Signed in as</span>
              </div>
              <p className="text-xs font-medium text-ink truncate">
                {authUser?.name ?? "Evaluator (Demo Store)"}
              </p>
              {authUser?.email && authUser.email !== authUser.name && (
                <p className="text-[11px] font-mono text-ink-muted truncate">{authUser.email}</p>
              )}
            </div>
            <div className="p-1.5 space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  setRegisterOpen(true);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-ink-secondary hover:text-ink hover:bg-paper transition-colors text-left"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Store &amp; UI Controls
              </button>
              <button
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  signOut();
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-crimson hover:bg-paper transition-colors text-left"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </>
      )}

      {/* Persistent Mini Voice Trigger on Secondary Views */}
      {pathname !== "/" && (
        <Link
          href="/"
          onClick={() => prepareTabDirection(0)}
          className={`${
            isConsole ? "md:hidden" : ""
          } fixed bottom-6 right-6 z-30 inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-ink hover:bg-vermilion text-paper-elevated shadow-orb transition-colors`}
          title="Return to Voice Console"
        >
          <Mic className="w-4 h-4" />
          <span className="text-xs font-medium tracking-tight">Voice Console</span>
        </Link>
      )}
      </div>

      {/* Slide-Over Drawer 1: 30-Day Daily Ledger History (Smooth Open & Close) */}
      <div
        aria-hidden={!historyOpen}
        className={`fixed inset-0 z-50 flex justify-start transition-opacity duration-300 ease-out ${
          historyOpen
            ? "opacity-100 pointer-events-auto bg-ink/25 backdrop-blur-[2px]"
            : "opacity-0 pointer-events-none bg-ink/0"
        }`}
      >
        <div
          className={`w-full max-w-sm bg-paper-elevated h-full border-r border-rule shadow-dock flex flex-col transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            historyOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="px-5 py-4 border-b border-rule flex items-center justify-between">
            <div>
              <p className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                30-Day Rolling Context Window
              </p>
              <h2 className="text-sm font-semibold text-ink mt-0.5">Daily Ledger Sessions</h2>
            </div>
            <button
              onClick={() => setHistoryOpen(false)}
              className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-paper-subtle transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-1.5">
            {conversations.map((conv) => {
              const selected = conv.date === activeDate;
              return (
                <Link
                  key={conv.date}
                  href="/"
                  onClick={() => {
                    setActiveDate(conv.date);
                    setHistoryOpen(false);
                  }}
                  className={`block p-3 rounded-lg border transition-colors ${
                    selected
                      ? "bg-vermilion-soft/70 border-vermilion/30"
                      : "bg-paper border-rule hover:border-rule-strong"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-ink">{conv.label}</span>
                    <span className="text-[11px] font-mono text-ink-muted">{conv.date}</span>
                  </div>
                  <p className="text-xs text-ink-secondary mt-1 line-clamp-2">{conv.summary}</p>
                </Link>
              );
            })}
          </div>

          <div className="p-4 border-t border-rule bg-paper text-[11px] text-ink-muted leading-relaxed">
            One continuous session per business day. Records older than 30 days remain permanently in{" "}
            <Link href="/reports" onClick={() => setHistoryOpen(false)} className="text-ink underline">
              Reports
            </Link>
            .
          </div>
        </div>
        <div className="flex-1" onClick={() => setHistoryOpen(false)} />
      </div>

      {/* Slide-Over Drawer 2: Register Summary, Guardrails & Controls (Smooth Open & Close) */}
      <div
        aria-hidden={!registerOpen}
        className={`fixed inset-0 z-50 flex justify-end transition-opacity duration-300 ease-out ${
          registerOpen
            ? "opacity-100 pointer-events-auto bg-ink/25 backdrop-blur-[2px]"
            : "opacity-0 pointer-events-none bg-ink/0"
        }`}
      >
        <div className="flex-1" onClick={() => setRegisterOpen(false)} />
        <div
          className={`w-full max-w-sm bg-paper-elevated h-full border-l border-rule shadow-dock flex flex-col transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            registerOpen ? "translate-x-0" : "translate-x-full"
          }`}
        >
            <div className="px-5 py-4 border-b border-rule flex items-center justify-between">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                  {store.name} · {tierLabel}
                </p>
                <h2 className="text-sm font-semibold text-ink mt-0.5">Register &amp; System Controls</h2>
              </div>
              <button
                onClick={() => setRegisterOpen(false)}
                className="p-1.5 rounded-md text-ink-muted hover:text-ink hover:bg-paper-subtle"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Today Snapshot */}
              <div className="p-4 rounded-xl bg-paper border border-rule space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-ink-secondary">Today&apos;s Revenue</span>
                  <StatusPill tone="sage" dot>IST Active</StatusPill>
                </div>
                <p className="text-2xl font-mono font-semibold tabular-nums text-ink">
                  {formatINR(todayStats.salesTotal)}
                </p>
                <div className="grid grid-cols-3 gap-2 pt-3 border-t border-rule text-xs">
                  <div>
                    <p className="text-[10px] text-ink-muted">Cash</p>
                    <p className="font-mono font-medium text-sage">{formatINR(todayStats.cashTotal)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-ink-muted">{isConsole ? "Credit" : "Udhaar"}</p>
                    <p className="font-mono font-medium text-ochre">{formatINR(todayStats.udhaarTotal)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-ink-muted">{isConsole ? "Credit Due" : "Khata Due"}</p>
                    <p className="font-mono font-medium text-ink">{formatINR(todayStats.outstandingTotal)}</p>
                  </div>
                </div>
              </div>

              {/* Controls */}
              <div className="space-y-2.5">
                <p className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                  UI Experience
                </p>

                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      {
                        id: "console",
                        name: "Console OS",
                        subtitle: "New · Sidebar",
                        swatchBg: "bg-[#F4F1EA] border-[#E2DDD0]",
                        swatchBar: "bg-[#FCFAF6]",
                        swatchAccent: "bg-[#C84723]",
                      },
                      {
                        id: "atelier",
                        name: "Atelier Paper",
                        subtitle: "Previous · Split",
                        swatchBg: "bg-[#F4F1EA] border-[#DDD6C8]",
                        swatchBar: "bg-[#FCFBF7]",
                        swatchAccent: "bg-[#C2410C]",
                      },
                      {
                        id: "classic",
                        name: "Warm Ledger",
                        subtitle: "Classic · Top bar",
                        swatchBg: "bg-[#F7F8FA] border-[#D0D5DD]",
                        swatchBar: "bg-[#0F172A]",
                        swatchAccent: "bg-[#1D4ED8]",
                      },
                    ] as {
                      id: UIThemeMode;
                      name: string;
                      subtitle: string;
                      swatchBg: string;
                      swatchBar: string;
                      swatchAccent: string;
                    }[]
                  ).map((opt) => {
                    const active = uiTheme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setUiTheme(opt.id)}
                        aria-pressed={active}
                        className={`flex flex-col gap-2 p-2.5 rounded-xl border text-left transition-all ${
                          active
                            ? "bg-paper border-vermilion shadow-slip ring-1 ring-vermilion/30"
                            : "bg-paper-subtle/60 border-rule hover:border-rule-strong"
                        }`}
                      >
                        <div className={`w-full h-9 rounded-lg border overflow-hidden flex ${opt.swatchBg}`}>
                          {opt.id === "classic" ? (
                            <div className="w-full flex flex-col">
                              <div className={`h-2.5 w-full ${opt.swatchBar}`} />
                              <div className="flex-1 flex items-center justify-center">
                                <span className={`w-2.5 h-2.5 rounded-full ${opt.swatchAccent}`} />
                              </div>
                            </div>
                          ) : (
                            <div className="w-full flex">
                              <div className={`w-4 h-full border-r border-white/10 ${opt.swatchBar}`} />
                              <div className="flex-1 flex items-center justify-center">
                                <span className={`w-2.5 h-2.5 rounded-full ${opt.swatchAccent}`} />
                              </div>
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-ink truncate">{opt.name}</p>
                          <p className="text-[10px] text-ink-muted truncate">{opt.subtitle}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <p className="text-[10px] font-mono uppercase tracking-wider text-ink-muted pt-2">
                  Voice &amp; Network Policy
                </p>

                <div className="flex items-center justify-between p-3 rounded-lg bg-paper border border-rule">
                  <span className="text-xs font-medium text-ink">
                    {isConsole ? "Voice AI Language" : "Language"}
                  </span>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { code: "hinglish", label: "Hinglish" },
                        { code: "hi", label: "हिन्दी" },
                        { code: "en", label: "English" },
                      ] as { code: LanguageMode; label: string }[]
                    ).map((l) => (
                      <button
                        key={l.code}
                        type="button"
                        onClick={() => setLanguage(l.code)}
                        className={`px-2 py-1 rounded text-[11px] font-medium ${
                          language === l.code ? "bg-ink text-paper-elevated" : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Cue Voice Mascot Switcher */}
                <div className="p-3 rounded-lg bg-paper border border-rule space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-ink">Cue Mascot</span>
                    <span className="text-[10px] font-mono uppercase tracking-wider text-ink-muted">
                      {MASCOT_CATALOG.find((m) => m.id === mascot)?.name ?? "Kiko"}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {MASCOT_CATALOG.map((item) => {
                      const active = mascot === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setMascot(item.id)}
                          aria-pressed={active}
                          className={`flex items-center gap-2.5 p-2 rounded-lg border text-left transition-all ${
                            active
                              ? "bg-paper-elevated border-ink shadow-slip"
                              : "bg-paper-subtle/60 border-rule hover:border-rule-strong"
                          }`}
                        >
                          <div className="w-10 h-10 shrink-0 rounded-full overflow-hidden bg-[#0F172A] border border-[#1E293B]">
                            <CueMascot variant={item.id} mood={active ? "listening" : "idle"} />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-ink truncate">{item.name}</p>
                            <p className="text-[10px] text-ink-muted truncate">{item.tagline}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setTtsEnabled(!ttsEnabled)}
                  className="w-full flex items-center justify-between p-3 rounded-lg bg-paper border border-rule text-xs"
                >
                  <span className="font-medium text-ink">Spoken Confirmation (TTS)</span>
                  <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                    {ttsEnabled ? <Volume2 className="w-3.5 h-3.5 text-vermilion" /> : <VolumeX className="w-3.5 h-3.5" />}
                    {ttsEnabled ? "Enabled" : "Muted"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsOffline(!isOffline)}
                  className="w-full flex items-center justify-between p-3 rounded-lg bg-paper border border-rule text-xs"
                >
                  <span className="font-medium text-ink">Sync Mode</span>
                  <span className={`inline-flex items-center gap-1.5 font-medium ${isOffline ? "text-ochre" : "text-sage"}`}>
                    {isOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
                    {isOffline ? `Offline (${offlineQueue.length} queued)` : "Online"}
                  </span>
                </button>
              </div>

              {/* Low Stock Watch */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-ink-muted flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 text-ochre" />
                    Low Stock Thresholds
                  </span>
                  <Link
                    href="/inventory"
                    onClick={() => setRegisterOpen(false)}
                    className="text-xs text-vermilion hover:underline font-medium"
                  >
                    Open Stock
                  </Link>
                </div>
                <div className="space-y-1.5">
                  {todayStats.lowStockProducts.map((p) => (
                    <div
                      key={p.id}
                      className="px-3 py-2 rounded-lg bg-paper border border-rule flex items-center justify-between text-xs"
                    >
                      <span className="text-ink">{p.name}</span>
                      <span className="font-mono text-crimson font-medium">
                        {p.stock} {p.baseUnit}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Quota & Security Policy */}
              <div className="p-3.5 rounded-xl bg-paper border border-rule space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-ink-secondary">Monthly Voice Quota</span>
                  <span className="font-mono text-ink">
                    {store.monthlyVoiceUsed}/{store.monthlyVoiceLimit}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-paper-wash overflow-hidden">
                  <div
                    className="h-full bg-ink rounded-full"
                    style={{
                      width: `${Math.min(100, Math.round((store.monthlyVoiceUsed / store.monthlyVoiceLimit) * 100))}%`,
                    }}
                  />
                </div>
              </div>

              {authUser && (
                <div className="p-3.5 rounded-xl bg-paper border border-crimson/25 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-crimson">Delete Account &amp; Reset</span>
                    {!confirmDeleteOpen && (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteOpen(true);
                          setDeleteError(null);
                          setDeleteText("");
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium text-crimson border border-crimson/30 hover:bg-crimson hover:text-white transition-colors"
                      >
                        <Trash2 className="w-3 h-3" />
                        Delete
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-muted leading-relaxed">
                    Permanently deletes your account and store ledger so you can create a fresh account.
                  </p>
                  {confirmDeleteOpen && (
                    <div className="space-y-2 pt-1">
                      <input
                        type="text"
                        value={deleteText}
                        onChange={(e) => setDeleteText(e.target.value)}
                        placeholder='Type DELETE to confirm'
                        className="w-full px-3 py-1.5 text-xs rounded-lg bg-paper-elevated border border-rule font-mono focus:outline-none focus:border-crimson"
                      />
                      {deleteError && <p className="text-[11px] text-crimson">{deleteError}</p>}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={deletingAccount || deleteText.trim().toUpperCase() !== "DELETE"}
                          onClick={async () => {
                            setDeletingAccount(true);
                            setDeleteError(null);
                            try {
                              await deleteAccount();
                              setRegisterOpen(false);
                              window.location.href = "/login";
                            } catch (err) {
                              setDeleteError(err instanceof Error ? err.message : "Failed to delete account");
                            } finally {
                              setDeletingAccount(false);
                            }
                          }}
                          className="flex-1 py-1.5 rounded-lg text-xs font-medium bg-crimson text-white disabled:opacity-40 hover:opacity-90 transition-opacity"
                        >
                          {deletingAccount ? "Deleting..." : "Confirm Delete"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteOpen(false)}
                          className="px-3 py-1.5 rounded-lg text-xs text-ink-secondary border border-rule hover:border-rule-strong"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="p-4 border-t border-rule grid grid-cols-2 gap-2">
              <Link
                href="/onboarding"
                onClick={() => setRegisterOpen(false)}
                className="flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium bg-paper border border-rule hover:border-rule-strong"
              >
                <Crown className="w-3.5 h-3.5 text-ochre" />
                Plans ({tierLabel})
              </Link>
              {authUser || isDemoMode ? (
                <button
                  type="button"
                  onClick={() => {
                    setRegisterOpen(false);
                    signOut();
                  }}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium bg-ink text-paper-elevated hover:bg-crimson transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              ) : (
                <Link
                  href="/login"
                  onClick={() => setRegisterOpen(false)}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium bg-ink text-paper-elevated"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Sign In
                </Link>
              )}
            </div>
          </div>
        </div>

      {/* Interactive Modals */}
      <BillScannerModal open={scannerOpen} onClose={() => setScannerOpen(false)} />
      <ShiftDrawerModal open={shiftModalOpen} onClose={() => setShiftModalOpen(false)} />
      <ThermalBillModal sale={printableSale} store={store} onClose={() => setPrintableSale(null)} />
      <NewEntityPopup
        draft={newProductDraft}
        onChange={setNewProductDraft}
        onConfirm={confirmNewProductFromModal}
        onCancel={dismissNewProductModal}
      />

      <ConfirmDrawer
        confirmation={pendingConfirmation}
        onConfirm={confirmPendingHighValue}
        onCancel={cancelPendingHighValue}
      />
    </div>
  );
}
