"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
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
  ScanLine,
  Settings,
} from "lucide-react";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { formatINR, getTodayIST } from "@/lib/format";
import {
  AppleBadge,
  AppleButton,
  AppleSheetModal,
  ConfirmDrawer,
  StatusPill,
} from "@/components/ui/LedgerPrimitives";
import { GlobalSearchBar } from "@/components/layout/GlobalSearchBar";
import { NewEntityPopup } from "@/features/voice/NewEntityPopup";
import { CueMascot, MASCOT_CATALOG } from "@/features/voice/CueMascot";
import {
  APPLE_SPRINGS,
  computeAnchoredOrigin,
  createSpringStepper,
  createVelocityTracker,
  getPresentationTransform,
  prefersReducedMotion,
  project,
  rubberband,
  triggerHaptic,
  type SpringStepper,
} from "@/lib/applePhysics";
import type { LanguageMode, UIThemeMode } from "@/types/cue";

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

function FoxBrandBadge({ className = "w-11 h-11 rounded-[0.875rem]" }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center justify-center bg-gradient-to-br from-[#FF6B2C] to-[#F97316] shadow-[0_2px_10px_rgba(249,115,22,0.3)] border border-white/25 overflow-hidden shrink-0 ${className}`}
    >
      <svg
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-[72%] h-[72%]"
        aria-hidden="true"
      >
        {/* Crisp white fox face silhouette */}
        <path
          d="M7.5 8.5L13.2 13.4C14.7 12.8 16.3 12.5 18 12.5C19.7 12.5 21.3 12.8 22.8 13.4L28.5 8.5C29.1 8 30 8.4 30 9.2V17.4C30 23.2 24.6 28 18 28C11.4 28 6 23.2 6 17.4V9.2C6 8.4 6.9 8 7.5 8.5Z"
          fill="white"
        />
        {/* Left & right eyes */}
        <circle cx="13.8" cy="18.2" r="1.45" fill="#1D1D1F" />
        <circle cx="22.2" cy="18.2" r="1.45" fill="#1D1D1F" />
        {/* Cute nose */}
        <path
          d="M16.4 21.8C16.4 21.2 17 20.8 18 20.8C19 20.8 19.6 21.2 19.6 21.8C19.6 22.4 18.6 23.3 18 23.3C17.4 23.3 16.4 22.4 16.4 21.8Z"
          fill="#1D1D1F"
        />
      </svg>
    </span>
  );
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
  const [accountMenuMounted, setAccountMenuMounted] = useState(false);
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

  const historyTriggerRef = useRef<HTMLButtonElement | null>(null);
  const registerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const accountTriggerRef = useRef<HTMLButtonElement | null>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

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

  // ============================================================================
  // Spring-tracked active pills (Desktop Left Rail + Mobile Floating Bottom Bar)
  // ============================================================================
  const railNavRef = useRef<HTMLElement | null>(null);
  const railPillRef = useRef<HTMLDivElement | null>(null);
  const railBtnRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const railYSpringRef = useRef<SpringStepper | null>(null);
  const railHSpringRef = useRef<SpringStepper | null>(null);
  const railInitRef = useRef(false);

  const applyRailPill = useCallback((y: number, h: number) => {
    const el = railPillRef.current;
    if (!el) return;
    el.style.height = `${Math.max(0, h).toFixed(2)}px`;
    el.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
    el.style.opacity = h > 0 ? "1" : "0";
  }, []);

  if (!railYSpringRef.current) {
    railYSpringRef.current = createSpringStepper({
      ...APPLE_SPRINGS.snappy,
      onUpdate: (y) => applyRailPill(y, railHSpringRef.current?.value ?? 0),
    });
  }
  if (!railHSpringRef.current) {
    railHSpringRef.current = createSpringStepper({
      ...APPLE_SPRINGS.snappy,
      onUpdate: (h) => applyRailPill(railYSpringRef.current?.value ?? 0, h),
    });
  }

  const syncRailPill = useCallback(
    (immediate: boolean) => {
      const btn = railBtnRefs.current[pathname];
      if (!btn) {
        applyRailPill(0, 0);
        return;
      }
      const y = btn.offsetTop;
      const h = btn.offsetHeight;
      if (immediate || !railInitRef.current || prefersReducedMotion()) {
        railInitRef.current = true;
        railYSpringRef.current?.jump(y, 0);
        railHSpringRef.current?.jump(h, 0);
        applyRailPill(y, h);
      } else {
        railYSpringRef.current?.setTarget(y, APPLE_SPRINGS.snappy);
        railHSpringRef.current?.setTarget(h, APPLE_SPRINGS.snappy);
      }
    },
    [applyRailPill, pathname]
  );

  useLayoutEffect(() => {
    syncRailPill(false);
  }, [syncRailPill]);

  useEffect(() => {
    const nav = railNavRef.current;
    if (!nav || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => syncRailPill(true));
    ro.observe(nav);
    return () => ro.disconnect();
  }, [syncRailPill]);

  // Mobile floating bottom tab bar spring pill
  const mobileNavRef = useRef<HTMLElement | null>(null);
  const mobilePillRef = useRef<HTMLDivElement | null>(null);
  const mobileBtnRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const mobileXSpringRef = useRef<SpringStepper | null>(null);
  const mobileWSpringRef = useRef<SpringStepper | null>(null);
  const mobileInitRef = useRef(false);

  const applyMobilePill = useCallback((x: number, w: number) => {
    const el = mobilePillRef.current;
    if (!el) return;
    el.style.width = `${Math.max(0, w).toFixed(2)}px`;
    el.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
    el.style.opacity = w > 0 ? "1" : "0";
  }, []);

  if (!mobileXSpringRef.current) {
    mobileXSpringRef.current = createSpringStepper({
      ...APPLE_SPRINGS.snappy,
      onUpdate: (x) => applyMobilePill(x, mobileWSpringRef.current?.value ?? 0),
    });
  }
  if (!mobileWSpringRef.current) {
    mobileWSpringRef.current = createSpringStepper({
      ...APPLE_SPRINGS.snappy,
      onUpdate: (w) => applyMobilePill(mobileXSpringRef.current?.value ?? 0, w),
    });
  }

  const syncMobilePill = useCallback(
    (immediate: boolean) => {
      const btn = mobileBtnRefs.current[pathname];
      if (!btn) {
        applyMobilePill(0, 0);
        return;
      }
      const x = btn.offsetLeft;
      const w = btn.offsetWidth;
      if (immediate || !mobileInitRef.current || prefersReducedMotion()) {
        mobileInitRef.current = true;
        mobileXSpringRef.current?.jump(x, 0);
        mobileWSpringRef.current?.jump(w, 0);
        applyMobilePill(x, w);
      } else {
        mobileXSpringRef.current?.setTarget(x, APPLE_SPRINGS.snappy);
        mobileWSpringRef.current?.setTarget(w, APPLE_SPRINGS.snappy);
      }
    },
    [applyMobilePill, pathname]
  );

  useLayoutEffect(() => {
    syncMobilePill(false);
  }, [syncMobilePill]);

  useEffect(() => {
    const nav = mobileNavRef.current;
    if (!nav || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => syncMobilePill(true));
    ro.observe(nav);
    return () => ro.disconnect();
  }, [syncMobilePill]);

  useEffect(() => {
    return () => {
      railYSpringRef.current?.destroy();
      railHSpringRef.current?.destroy();
      mobileXSpringRef.current?.destroy();
      mobileWSpringRef.current?.destroy();
    };
  }, []);

  // ============================================================================
  // Anchored Spring AccountMenu Popover
  // ============================================================================
  const accountProgressRef = useRef(0);
  const accountOriginRef = useRef("0% 0%");
  const accountClosingRef = useRef(false);

  const renderAccountTransform = useCallback(() => {
    const el = accountMenuRef.current;
    if (!el) return;
    const p = accountProgressRef.current;
    if (prefersReducedMotion()) {
      el.style.transform = "none";
      el.style.opacity = String(Math.max(0, Math.min(1, p)));
      return;
    }
    const inv = 1 - p;
    const scale = 0.94 + 0.06 * p;
    const ty = -6 * inv;
    el.style.transformOrigin = accountOriginRef.current;
    el.style.transform = `translate3d(0px, ${ty.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
    el.style.opacity = String(Math.max(0, Math.min(1, p * 1.15)));
  }, []);

  const accountSpringRef = useRef<SpringStepper | null>(null);
  if (!accountSpringRef.current) {
    accountSpringRef.current = createSpringStepper({
      ...APPLE_SPRINGS.snappy,
      initialValue: 0,
      restDelta: 0.002,
      restSpeed: 0.01,
      onUpdate: (val) => {
        accountProgressRef.current = val;
        renderAccountTransform();
      },
      onComplete: (val) => {
        if (val <= 0.005 && accountClosingRef.current) {
          setAccountMenuMounted(false);
        }
      },
    });
  }

  useEffect(() => {
    return () => accountSpringRef.current?.destroy();
  }, []);

  useEffect(() => {
    if (accountMenuOpen) {
      accountClosingRef.current = false;
      setAccountMenuMounted(true);
    } else if (accountMenuMounted) {
      accountClosingRef.current = true;
      if (prefersReducedMotion()) {
        accountProgressRef.current = 0;
        renderAccountTransform();
        setAccountMenuMounted(false);
        return;
      }
      accountSpringRef.current?.setTarget(0, {
        ...APPLE_SPRINGS.snappy,
        restDelta: 0.003,
        restSpeed: 0.02,
      });
    }
  }, [accountMenuMounted, accountMenuOpen, renderAccountTransform]);

  useLayoutEffect(() => {
    if (!accountMenuMounted || !accountMenuOpen) return;
    const anchored = computeAnchoredOrigin(accountTriggerRef.current, accountMenuRef.current);
    accountOriginRef.current = anchored.transformOrigin || "0% 0%";

    if (prefersReducedMotion()) {
      accountProgressRef.current = 1;
      accountSpringRef.current?.jump(1, 0);
      renderAccountTransform();
      return;
    }

    renderAccountTransform();
    accountSpringRef.current?.setTarget(1, {
      ...APPLE_SPRINGS.snappy,
      restDelta: 0.002,
      restSpeed: 0.01,
    });
  }, [accountMenuMounted, accountMenuOpen, renderAccountTransform]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [accountMenuOpen]);

  // ============================================================================
  // 1:1 Pointer Tracking + Rubber-Banding + Velocity Projection Tab Swipe
  // ============================================================================
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pendingEntryOffsetRef = useRef<{ offset: number; velocity: number } | null>(null);
  const wheelAccRef = useRef<{ x: number; y: number; timer: number | null }>({
    x: 0,
    y: 0,
    timer: null,
  });

  const stageSpringRef = useRef<SpringStepper | null>(null);
  if (!stageSpringRef.current) {
    stageSpringRef.current = createSpringStepper({
      ...APPLE_SPRINGS.default,
      initialValue: 0,
      onUpdate: (x) => {
        const el = stageRef.current;
        if (el) {
          el.style.transform = prefersReducedMotion() ? "none" : `translate3d(${x.toFixed(2)}px, 0, 0)`;
        }
      },
    });
  }

  useEffect(() => {
    return () => {
      stageSpringRef.current?.destroy();
      if (swipeCueTimerRef.current) window.clearTimeout(swipeCueTimerRef.current);
    };
  }, []);

  const navigateBySwipe = useCallback(
    (dir: "next" | "prev", releaseVelocity = 0) => {
      if (currentTabIdx === -1) return;
      const targetIdx = dir === "next" ? currentTabIdx + 1 : currentTabIdx - 1;
      if (targetIdx < 0 || targetIdx >= NAV_TABS.length) return;

      pendingTabDirection = dir;
      triggerHaptic("selection");
      setSwipeCue({ dir, label: NAV_TABS[targetIdx].label });
      if (swipeCueTimerRef.current) window.clearTimeout(swipeCueTimerRef.current);
      swipeCueTimerRef.current = window.setTimeout(() => setSwipeCue(null), 650);

      // Hand off momentum to the incoming tab from the opposite edge
      const entryOffset = dir === "next" ? 48 : -48;
      pendingEntryOffsetRef.current = { offset: entryOffset, velocity: releaseVelocity * 0.35 };

      if (onNavigateTab) {
        onNavigateTab(NAV_TABS[targetIdx].href, dir);
      } else {
        router.push(NAV_TABS[targetIdx].href);
      }
    },
    [currentTabIdx, onNavigateTab, router]
  );

  // Animate incoming tab smoothly using spring (interruptible mid-flight)
  useLayoutEffect(() => {
    const spring = stageSpringRef.current;
    if (!spring) return;
    if (prefersReducedMotion()) {
      pendingEntryOffsetRef.current = null;
      spring.jump(0, 0);
      return;
    }

    if (pendingEntryOffsetRef.current) {
      const { offset, velocity } = pendingEntryOffsetRef.current;
      pendingEntryOffsetRef.current = null;
      spring.setTarget(0, {
        ...(Math.abs(velocity) > 120 ? APPLE_SPRINGS.momentum : APPLE_SPRINGS.default),
        fromValue: offset,
        velocity,
      });
    } else if (slideAnim === "next" || slideAnim === "prev") {
      const fromVal = slideAnim === "next" ? 20 : -20;
      spring.setTarget(0, {
        ...APPLE_SPRINGS.default,
        fromValue: fromVal,
        velocity: 0,
      });
    } else {
      spring.jump(0, 0);
    }
  }, [pathname, slideAnim]);

  const modalOrInputBusy = useCallback(
    (target: EventTarget | null) => {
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
    },
    [
      accountMenuOpen,
      confirmDeleteOpen,
      historyOpen,
      newProductDraft,
      pendingConfirmation,
      printableSale,
      registerOpen,
      scannerOpen,
      shiftModalOpen,
    ]
  );

  const pointerSwipeRef = useRef<{
    active: boolean;
    committed: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    startOffset: number;
    tracker: ReturnType<typeof createVelocityTracker>;
  }>({
    active: false,
    committed: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    startOffset: 0,
    tracker: createVelocityTracker(),
  });

  const onStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (currentTabIdx === -1 || e.button > 0) return;
      if (e.pointerType === "mouse") return; // Keep mouse text selection natural; touch/pen track 1:1
      if (modalOrInputBusy(e.target)) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest("button, a, input, textarea, select")) return;

      const live = getPresentationTransform(stageRef.current);
      const startOffset = stageSpringRef.current?.isRunning ? stageSpringRef.current.value : live.x;
      stageSpringRef.current?.stop();

      const st = pointerSwipeRef.current;
      st.active = true;
      st.committed = false;
      st.pointerId = e.pointerId;
      st.startX = e.clientX;
      st.startY = e.clientY;
      st.startOffset = startOffset;
      st.tracker.reset(e.clientX, e.clientY);
    },
    [currentTabIdx, modalOrInputBusy]
  );

  const onStagePointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const st = pointerSwipeRef.current;
      if (!st.active || st.pointerId !== e.pointerId) return;

      const dx = e.clientX - st.startX;
      const dy = e.clientY - st.startY;

      if (!st.committed) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        if (Math.abs(dy) > Math.abs(dx) * 1.2) {
          st.active = false;
          return;
        }
        if (isTargetHorizontallyScrollable(e.target, -dx)) {
          st.active = false;
          return;
        }
        st.committed = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }

      st.tracker.addSample(e.clientX, e.clientY);
      const raw = st.startOffset + dx;
      const atStartEdge = currentTabIdx === 0 && raw > 0;
      const atEndEdge = currentTabIdx === NAV_TABS.length - 1 && raw < 0;
      const dim = stageRef.current?.clientWidth || 360;

      const nextX =
        atStartEdge || atEndEdge ? rubberband(raw, dim * 0.45, 0.55) : raw * 0.65;
      stageSpringRef.current?.jump(nextX, 0);
    },
    [currentTabIdx]
  );

  const finishStageSwipe = useCallback(
    (e: React.PointerEvent<HTMLElement>, cancelled: boolean) => {
      const st = pointerSwipeRef.current;
      if (!st.active || st.pointerId !== e.pointerId) return;
      const wasCommitted = st.committed;
      st.active = false;
      st.committed = false;
      st.pointerId = null;

      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }

      if (!wasCommitted) return;

      const { vx } = cancelled ? { vx: 0 } : st.tracker.getVelocity();
      const currentX = stageSpringRef.current?.value ?? 0;
      const projected = currentX + project(vx, 0.998);
      const commitThreshold = 72;

      if (projected < -commitThreshold && currentTabIdx < NAV_TABS.length - 1) {
        navigateBySwipe("next", vx);
        return;
      }
      if (projected > commitThreshold && currentTabIdx > 0) {
        navigateBySwipe("prev", vx);
        return;
      }

      stageSpringRef.current?.setTarget(0, {
        ...APPLE_SPRINGS.default,
        velocity: vx,
      });
    },
    [currentTabIdx, navigateBySwipe]
  );

  // Trackpad two-finger horizontal wheel swipe (no input lockout)
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (currentTabIdx === -1 || e.ctrlKey) return;
      if (modalOrInputBusy(e.target)) return;
      if (Math.abs(e.deltaX) < 1 && Math.abs(e.deltaY) < 1) return;
      if (isTargetHorizontallyScrollable(e.target, e.deltaX)) return;

      const acc = wheelAccRef.current;
      acc.x += e.deltaX;
      acc.y += e.deltaY;
      if (acc.timer) window.clearTimeout(acc.timer);
      acc.timer = window.setTimeout(() => {
        acc.x = 0;
        acc.y = 0;
      }, 150);

      if (Math.abs(acc.x) >= 64 && Math.abs(acc.x) > Math.abs(acc.y) * 1.35) {
        const dir: "next" | "prev" = acc.x > 0 ? "next" : "prev";
        acc.x = 0;
        acc.y = 0;
        navigateBySwipe(dir, dir === "next" ? -320 : 320);
      }
    };

    window.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      if (wheelAccRef.current.timer) window.clearTimeout(wheelAccRef.current.timer);
      window.removeEventListener("wheel", onWheel);
    };
  }, [currentTabIdx, modalOrInputBusy, navigateBySwipe]);

  useEffect(() => {
    const onOpenHistory = () => setHistoryOpen(true);
    window.addEventListener("cue:open-history", onOpenHistory);
    return () => window.removeEventListener("cue:open-history", onOpenHistory);
  }, []);

  const tierLabel =
    store.tier === "free" ? "Free" : store.tier === "growth" ? "Growth" : "Pro";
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
      <div className="h-screen flex items-center justify-center bg-paper text-ink-muted type-footnote font-mono">
        Redirecting to sign in...
      </div>
    );
  }

  return (
    <div className="h-screen overflow-hidden flex flex-col md:flex-row bg-paper text-ink relative">
      {/* Desktop & Tablet Left Translucent Rail (Unified Apple Silver/White Glass) */}
      <aside className="hidden md:flex w-[80px] shrink-0 flex-col items-center justify-between pt-3.5 pb-4 apple-material-sidebar border-r z-30">
        <div className="flex flex-col items-center gap-3 w-full px-2">
          <Link
            href="/"
            onClick={() => {
              triggerHaptic("selection");
              prepareTabDirection(0);
            }}
            className="apple-pressable apple-focus-ring rounded-[0.875rem]"
            title="Cue Console"
          >
            <FoxBrandBadge className="w-11 h-11 rounded-[0.875rem]" />
          </Link>

          <nav
            ref={railNavRef}
            className="relative flex flex-col items-center gap-1 w-full mt-1"
            aria-label="Primary Navigation"
          >
            {/* Spring-tracked active pill */}
            <div
              ref={railPillRef}
              aria-hidden="true"
              className="absolute left-0 right-0 top-0 rounded-[0.875rem] bg-vermilion-soft border border-vermilion/25 pointer-events-none opacity-0"
              style={{ willChange: "transform, height" }}
            />

            {NAV_TABS.map((tab, idx) => {
              const active = pathname === tab.href;
              const Icon = tab.icon;
              return (
                <Link
                  key={tab.href}
                  ref={(el) => {
                    railBtnRefs.current[tab.href] = el;
                  }}
                  href={tab.href}
                  onClick={() => {
                    if (!active) triggerHaptic("selection");
                    prepareTabDirection(idx);
                  }}
                  className={`relative z-10 w-full min-h-[3.25rem] py-2 px-1 rounded-[0.875rem] flex flex-col items-center justify-center gap-1 apple-pressable apple-focus-ring transition-colors ${
                    active
                      ? "text-vermilion font-semibold"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <div className="relative">
                    <Icon className="w-[18px] h-[18px]" />
                    {tab.href === "/inventory" && lowStockBadgeCount > 0 && (
                      <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-crimson text-white text-[9px] font-bold flex items-center justify-center leading-none shadow-xs">
                        {lowStockBadgeCount > 9 ? "9+" : lowStockBadgeCount}
                      </span>
                    )}
                  </div>
                  <span className="type-caption leading-tight truncate max-w-full">
                    {tab.label}
                  </span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="w-full px-2">
          <button
            ref={registerTriggerRef}
            type="button"
            onClick={() => {
              triggerHaptic("light");
              setRegisterOpen(true);
            }}
            className="w-full min-h-[3.25rem] py-2 px-1 rounded-[0.875rem] flex flex-col items-center justify-center gap-1 text-ink-muted hover:text-ink hover:bg-paper-elevated/70 apple-pressable apple-focus-ring transition-colors"
            title="Register & System Controls"
            aria-label="Open settings"
          >
            <Settings className="w-[18px] h-[18px]" />
            <span className="type-caption leading-tight">Settings</span>
          </button>
        </div>
      </aside>

      {/* Main Column Wrapper */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 relative">
        {/* Top Translucent Floating Chrome Header */}
        <header className="sticky top-0 z-30 min-h-[56px] sm:h-[56px] px-3 py-2 sm:py-0 sm:px-6 apple-material-chrome border-b flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-2 gap-y-2 sm:gap-3 shrink-0">
          {/* Left Cluster: Mobile Fox Badge + Store Account Trigger + Live Badge */}
          <div className="order-1 flex items-center gap-2 sm:gap-3 min-w-0 shrink">
            <Link
              href="/"
              onClick={() => prepareTabDirection(0)}
              className="md:hidden shrink-0 apple-pressable rounded-[0.6875rem]"
              title="Cue Console"
            >
              <FoxBrandBadge className="w-9 h-9 rounded-[0.6875rem]" />
            </Link>

            {authUser || isDemoMode ? (
              <div className="relative min-w-0 shrink">
                <button
                  ref={accountTriggerRef}
                  type="button"
                  onClick={() => {
                    triggerHaptic("light");
                    setAccountMenuOpen((v) => !v);
                  }}
                  className="apple-pressable apple-hit-target apple-focus-ring inline-flex items-center gap-1.5 min-h-[2.25rem] px-2 -mx-2 rounded-[0.625rem] type-headline text-ink hover:text-vermilion transition-colors max-w-[140px] sm:max-w-[180px]"
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                >
                  <span className="truncate">
                    {store.name && store.name !== "My Store" ? store.name : "My Store"}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-ink-muted shrink-0 transition-transform duration-200 ${
                      accountMenuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
              </div>
            ) : (
              <span className="type-headline text-ink truncate">
                {store.name || "Cue"}
              </span>
            )}

            <AppleBadge
              tone={isLiveBackend || isEvaluatorAi ? "sage" : "ochre"}
              dot
              size="sm"
              className="hidden sm:inline-flex shrink-0"
            >
              {isLiveBackend ? "Live" : isEvaluatorAi ? "Live AI" : "Local"}
            </AppleBadge>
          </div>

          <GlobalSearchBar />

          {/* Right Cluster: Date Switcher + Sync + Scan + Cash Drawer + Mobile History/Settings */}
          <div className="order-2 sm:order-3 flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto sm:ml-0">
            <div className="hidden md:flex items-center p-0.5 rounded-[0.75rem] bg-paper-subtle/90 border border-rule">
              {activeDate !== todayYmd && activeDate !== yesterdayConv?.date && (
                <button
                  type="button"
                  onClick={() => setHistoryOpen(true)}
                  className="apple-pressable px-2.5 py-1 rounded-[0.5625rem] type-caption font-semibold apple-material-pill text-ink whitespace-nowrap"
                  title="Selected archive session"
                >
                  {activeConversation.label}
                </button>
              )}
              {yesterdayConv && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("selection");
                    setActiveDate(yesterdayConv.date);
                  }}
                  className={`hidden lg:inline-flex apple-pressable px-2.5 py-1 rounded-[0.5625rem] type-caption transition-colors whitespace-nowrap ${
                    activeDate === yesterdayConv.date
                      ? "apple-material-pill text-ink font-semibold"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {yesterdayConv.label}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  triggerHaptic("selection");
                  setActiveDate(todayYmd);
                }}
                className={`apple-pressable px-2.5 py-1 rounded-[0.5625rem] type-caption transition-colors whitespace-nowrap ${
                  activeDate === todayYmd
                    ? "apple-material-pill text-ink font-semibold"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                Today · {todayShortLabel}
              </button>
              <button
                ref={historyTriggerRef}
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  setHistoryOpen(true);
                }}
                className="apple-pressable apple-hit-target apple-focus-ring p-1.5 rounded-[0.5625rem] text-ink-muted hover:text-ink transition-colors"
                title="Open 30-day session history"
                aria-label="Open 30-day session history"
              >
                <CalendarDays className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setRegisterOpen(true)}
              className="hidden lg:inline-flex apple-pressable apple-focus-ring items-center gap-1.5 px-2.5 py-1.5 rounded-full type-caption font-mono text-ink-secondary hover:text-ink hover:bg-paper-subtle/80 transition-colors whitespace-nowrap"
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

            <AppleButton
              variant="secondary"
              size="sm"
              hitPadding
              onClick={() => {
                triggerHaptic("light");
                setScannerOpen(true);
              }}
              title="POS Barcode & AI Bill Scanner"
              className="min-h-[2.25rem] rounded-full"
            >
              <ScanLine className="w-3.5 h-3.5 text-vermilion" />
              <span className="hidden sm:inline">Scan</span>
            </AppleButton>

            <AppleButton
              variant="secondary"
              size="sm"
              hitPadding
              onClick={() => {
                triggerHaptic("light");
                setShiftModalOpen(true);
              }}
              title="Cash Drawer & Shift Closing"
              className="min-h-[2.25rem] rounded-full"
            >
              <Wallet className="w-3.5 h-3.5 text-sage" />
              <span className="hidden sm:inline">Cash Drawer</span>
            </AppleButton>

            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                setHistoryOpen(true);
              }}
              className="md:hidden apple-pressable apple-hit-target apple-focus-ring w-9 h-9 rounded-[0.6875rem] apple-material-pill flex items-center justify-center text-ink-secondary hover:text-ink"
              title="30-Day Ledger History"
              aria-label="Open 30-day ledger history"
            >
              <CalendarDays className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                setRegisterOpen(true);
              }}
              className="md:hidden apple-pressable apple-hit-target apple-focus-ring w-9 h-9 rounded-[0.6875rem] apple-material-pill flex items-center justify-center text-ink-secondary hover:text-ink"
              title="Settings"
              aria-label="Open settings"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          </div>
        </header>

        {authUser && needsOnboarding && pathname !== "/onboarding" && (
          <div className="px-4 sm:px-6 py-2 bg-ochre-soft/90 border-b border-ochre/25 flex flex-wrap items-center justify-between gap-2 type-footnote">
            <span className="text-ink inline-flex items-center gap-1.5">
              <Store className="w-3.5 h-3.5 text-ochre" />
              Signed in as <strong>{authUser.email}</strong> — complete your store profile to enable live cloud sync.
            </span>
            <Link
              href="/onboarding"
              className="apple-pressable px-3 py-1 rounded-[0.5rem] bg-ink text-paper-elevated font-medium hover:bg-vermilion transition-colors"
            >
              Set Up Store
            </Link>
          </div>
        )}

        {/* Main Stage with 1:1 pointer swipe tracking & spring transitions */}
        <main
          onPointerDown={onStagePointerDown}
          onPointerMove={onStagePointerMove}
          onPointerUp={(e) => finishStageSwipe(e, false)}
          onPointerCancel={(e) => finishStageSwipe(e, true)}
          className="relative flex-1 flex flex-col min-h-0 overflow-hidden"
          style={{ touchAction: "pan-y" }}
        >
          {swipeCue && (
            <div className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-40 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full apple-material-sheet type-footnote font-medium text-ink animate-panel-expand">
              {swipeCue.dir === "prev" && <ArrowLeft className="w-3.5 h-3.5 text-vermilion" />}
              <span>{swipeCue.label}</span>
              {swipeCue.dir === "next" && <ArrowRight className="w-3.5 h-3.5 text-vermilion" />}
            </div>
          )}

          <div
            ref={stageRef}
            key={pathname}
            className="flex-1 flex flex-col min-h-0 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] md:pb-0"
            style={{ willChange: "transform" }}
          >
            {children}
          </div>
        </main>

        {/* Mobile (<768px) Floating Translucent iOS-Style Bottom Tab Bar */}
        <div className="md:hidden fixed inset-x-2.5 bottom-2 z-30 pb-safe pointer-events-none">
          <nav
            ref={mobileNavRef}
            aria-label="Primary Mobile Navigation"
            className="pointer-events-auto relative flex items-center justify-between p-1.5 rounded-[1.375rem] apple-material-chrome border shadow-[var(--apple-shadow-sheet)]"
          >
            {/* Spring-tracked floating active pill */}
            <div
              ref={mobilePillRef}
              aria-hidden="true"
              className="absolute left-0 top-1.5 bottom-1.5 rounded-[1rem] apple-material-pill pointer-events-none opacity-0"
              style={{ willChange: "transform, width" }}
            />

            {NAV_TABS.map((tab, idx) => {
              const active = pathname === tab.href;
              const Icon = tab.icon;
              return (
                <Link
                  key={tab.href}
                  ref={(el) => {
                    mobileBtnRefs.current[tab.href] = el;
                  }}
                  href={tab.href}
                  onClick={() => {
                    if (!active) triggerHaptic("selection");
                    prepareTabDirection(idx);
                  }}
                  className={`relative z-10 flex-1 min-w-0 min-h-[44px] py-1 px-0.5 rounded-[1rem] flex flex-col items-center justify-center gap-0.5 apple-pressable apple-focus-ring transition-colors ${
                    active ? "text-vermilion font-semibold" : "text-ink-muted hover:text-ink"
                  }`}
                >
                  <div className="relative">
                    <Icon className="w-[18px] h-[18px]" />
                    {tab.href === "/inventory" && lowStockBadgeCount > 0 && (
                      <span className="absolute -top-1.5 -right-2 min-w-[15px] h-[15px] px-1 rounded-full bg-crimson text-white text-[9px] font-bold flex items-center justify-center leading-none">
                        {lowStockBadgeCount > 9 ? "9+" : lowStockBadgeCount}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] leading-tight tracking-tight truncate max-w-full">
                    {tab.label}
                  </span>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Anchored Spring AccountMenu Popover */}
        {(authUser || isDemoMode) && accountMenuMounted && (
          <>
            <div
              className="fixed inset-0 z-40"
              onClick={() => setAccountMenuOpen(false)}
            />
            <div
              ref={accountMenuRef}
              role="menu"
              aria-label="Store Account Menu"
              className="fixed top-[3.75rem] left-3 sm:left-6 md:left-[5.5rem] w-[min(17.5rem,calc(100vw-1.5rem))] rounded-[1.125rem] apple-material-sheet z-50 overflow-hidden"
              style={{ willChange: "transform, opacity" }}
            >
              <div className="p-3.5 border-b border-rule bg-paper/50">
                <div className="flex items-center justify-between gap-2">
                  <p className="type-subheadline font-semibold text-ink truncate">
                    {store.name || "My Store"}
                  </p>
                  <AppleBadge tone="neutral" size="sm">
                    {tierLabel}
                  </AppleBadge>
                </div>
                {store.city && (
                  <p className="type-caption text-ink-muted mt-0.5 truncate">{store.city}</p>
                )}
              </div>

              <div className="p-3.5 border-b border-rule space-y-1">
                <div className="flex items-center gap-1.5 type-caption text-ink-muted">
                  <UserCheck className="w-3.5 h-3.5 text-sage shrink-0" />
                  <span>Signed in as</span>
                </div>
                <p className="type-footnote font-medium text-ink truncate">
                  {authUser?.name ?? "Evaluator (Demo Store)"}
                </p>
                {authUser?.email && authUser.email !== authUser.name && (
                  <p className="type-caption font-mono text-ink-muted truncate">{authUser.email}</p>
                )}
              </div>

              <div className="p-1.5 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    setRegisterOpen(true);
                  }}
                  className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 rounded-[0.75rem] type-footnote text-ink-secondary hover:text-ink hover:bg-paper-subtle/70 apple-pressable apple-focus-ring text-left"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  Store &amp; System Controls
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    signOut();
                  }}
                  className="w-full min-h-[44px] flex items-center gap-2.5 px-3 py-2 rounded-[0.75rem] type-footnote font-medium text-crimson hover:bg-crimson-soft/60 apple-pressable apple-focus-ring text-left"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* History Drawer — Upgraded to AppleSheetModal */}
      <AppleSheetModal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        anchorEl={historyTriggerRef.current}
        variant="adaptive"
        maxWidthClass="max-w-md"
        ariaLabel="Daily Ledger Sessions"
      >
        <div className="flex flex-col max-h-[85dvh]">
          <div className="px-5 py-4 border-b border-rule flex items-center justify-between gap-3 shrink-0">
            <div>
              <p className="type-caption font-mono uppercase tracking-[0.06em] text-ink-muted">
                30-Day Rolling Context Window
              </p>
              <h2 className="type-title-3 text-ink mt-0.5">Daily Ledger Sessions</h2>
            </div>
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              aria-label="Close ledger history"
              className="w-8 h-8 rounded-full bg-paper-subtle hover:bg-paper-wash text-ink-secondary hover:text-ink flex items-center justify-center shrink-0 apple-pressable apple-hit-target apple-focus-ring transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-2 apple-scroll-fade-y">
            {conversations.map((conv) => {
              const selected = conv.date === activeDate;
              return (
                <Link
                  key={conv.date}
                  href="/"
                  onClick={() => {
                    triggerHaptic("selection");
                    setActiveDate(conv.date);
                    setHistoryOpen(false);
                  }}
                  className={`block min-h-[44px] p-3.5 rounded-[0.875rem] border apple-pressable apple-focus-ring transition-colors ${
                    selected
                      ? "bg-vermilion-soft/75 border-vermilion/35"
                      : "bg-paper/80 border-rule hover:border-rule-strong"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="type-footnote font-semibold text-ink">{conv.label}</span>
                    <span className="type-caption font-mono text-ink-muted">{conv.date}</span>
                  </div>
                  <p className="type-footnote text-ink-secondary mt-1 line-clamp-2">{conv.summary}</p>
                </Link>
              );
            })}
          </div>

          <div className="p-4 border-t border-rule bg-paper/60 type-caption text-ink-muted leading-relaxed shrink-0">
            One continuous session per business day. Records older than 30 days remain permanently in{" "}
            <Link
              href="/reports"
              onClick={() => setHistoryOpen(false)}
              className="text-vermilion font-medium hover:underline"
            >
              Reports
            </Link>
            .
          </div>
        </div>
      </AppleSheetModal>

      {/* Register & System Controls Drawer — Upgraded to AppleSheetModal */}
      <AppleSheetModal
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        anchorEl={registerTriggerRef.current}
        variant="adaptive"
        maxWidthClass="max-w-md"
        ariaLabel="Register & System Controls"
      >
        <div className="flex flex-col max-h-[88dvh]">
          <div className="px-5 py-4 border-b border-rule flex items-center justify-between gap-3 shrink-0">
            <div>
              <p className="type-caption font-mono uppercase tracking-[0.06em] text-ink-muted">
                {store.name} · {tierLabel}
              </p>
              <h2 className="type-title-3 text-ink mt-0.5">Register &amp; System Controls</h2>
            </div>
            <button
              type="button"
              onClick={() => setRegisterOpen(false)}
              aria-label="Close settings"
              className="w-8 h-8 rounded-full bg-paper-subtle hover:bg-paper-wash text-ink-secondary hover:text-ink flex items-center justify-center shrink-0 apple-pressable apple-hit-target apple-focus-ring transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-5 apple-scroll-fade-y">
            {/* Account & Store Profile Summary */}
            {(authUser || isDemoMode) && (
              <div className="p-3.5 rounded-[1rem] bg-paper-subtle/70 border border-rule flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-full bg-sage-soft text-sage border border-sage/25 flex items-center justify-center shrink-0">
                    <UserCheck className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="type-footnote font-semibold text-ink truncate">
                      {authUser?.name ?? "Evaluator (Demo Store)"}
                    </p>
                    <p className="type-caption font-mono text-ink-muted truncate">
                      {authUser?.email && authUser.email !== authUser.name
                        ? authUser.email
                        : store.city || "Active Register"}
                    </p>
                  </div>
                </div>
                <AppleBadge tone="neutral" size="sm" className="shrink-0">
                  {tierLabel}
                </AppleBadge>
              </div>
            )}

            {/* Today Snapshot */}
            <div className="p-4 rounded-[1rem] bg-paper/85 border border-rule space-y-3">
              <div className="flex items-center justify-between">
                <span className="type-footnote font-medium text-ink-secondary">
                  Today&apos;s Revenue
                </span>
                <StatusPill tone="sage" dot>
                  IST Active
                </StatusPill>
              </div>
              <p className="text-[1.625rem] font-mono font-semibold type-metric text-ink">
                {formatINR(todayStats.salesTotal)}
              </p>
              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-rule">
                <div>
                  <p className="type-caption text-ink-muted">Cash</p>
                  <p className="type-footnote font-mono font-medium text-sage tabular-nums">
                    {formatINR(todayStats.cashTotal)}
                  </p>
                </div>
                <div>
                  <p className="type-caption text-ink-muted">Credit</p>
                  <p className="type-footnote font-mono font-medium text-ochre tabular-nums">
                    {formatINR(todayStats.udhaarTotal)}
                  </p>
                </div>
                <div>
                  <p className="type-caption text-ink-muted">Credit Due</p>
                  <p className="type-footnote font-mono font-medium text-ink tabular-nums">
                    {formatINR(todayStats.outstandingTotal)}
                  </p>
                </div>
              </div>
            </div>

            {/* Unified Apple Silver/White Glass UI Experience */}
            <div className="space-y-2.5">
              <p className="type-caption font-mono uppercase tracking-[0.06em] text-ink-muted">
                UI Experience (Apple Silver Glass)
              </p>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "console", name: "Console OS", subtitle: "Sidebar + Glass" },
                    { id: "atelier", name: "Atelier", subtitle: "Unified Glass" },
                    { id: "classic", name: "Ledger", subtitle: "Unified Glass" },
                  ] as { id: UIThemeMode; name: string; subtitle: string }[]
                ).map((opt) => {
                  const active = uiTheme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic("selection");
                        setUiTheme(opt.id);
                      }}
                      aria-pressed={active}
                      className={`min-h-[44px] flex flex-col gap-2 p-2.5 rounded-[0.875rem] border text-left apple-pressable apple-focus-ring transition-all ${
                        active
                          ? "bg-paper-elevated border-vermilion ring-1 ring-vermilion/30 shadow-sm"
                          : "bg-paper-subtle/60 border-rule hover:border-rule-strong"
                      }`}
                    >
                      <div className="w-full h-8 rounded-[0.5rem] border border-rule bg-paper overflow-hidden flex">
                        <div className="w-3.5 h-full border-r border-rule bg-paper-elevated" />
                        <div className="flex-1 flex items-center justify-center">
                          <span className="w-2.5 h-2.5 rounded-full bg-vermilion" />
                        </div>
                      </div>
                      <div className="min-w-0">
                        <p className="type-footnote font-semibold text-ink truncate">{opt.name}</p>
                        <p className="type-caption text-ink-muted truncate">{opt.subtitle}</p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <p className="type-caption font-mono uppercase tracking-[0.06em] text-ink-muted pt-2">
                Voice &amp; Network Policy
              </p>

              <div className="flex items-center justify-between gap-2 p-3 rounded-[0.875rem] bg-paper/85 border border-rule">
                <span className="type-footnote font-medium text-ink">Voice AI Language</span>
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
                      onClick={() => {
                        triggerHaptic("selection");
                        setLanguage(l.code);
                      }}
                      className={`min-h-[36px] px-2.5 py-1 rounded-[0.5rem] type-caption font-medium apple-pressable apple-focus-ring ${
                        language === l.code
                          ? "bg-ink text-paper-elevated"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Cue Voice Mascot Switcher */}
              <div className="p-3 rounded-[0.875rem] bg-paper/85 border border-rule space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="type-footnote font-medium text-ink">Cue Mascot</span>
                  <span className="type-caption font-mono uppercase tracking-[0.06em] text-ink-muted">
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
                        onClick={() => {
                          triggerHaptic("selection");
                          setMascot(item.id);
                        }}
                        aria-pressed={active}
                        className={`min-h-[44px] flex items-center gap-2.5 p-2 rounded-[0.75rem] border text-left apple-pressable apple-focus-ring transition-all ${
                          active
                            ? "bg-paper-elevated border-vermilion shadow-sm"
                            : "bg-paper-subtle/60 border-rule hover:border-rule-strong"
                        }`}
                      >
                        <div className="w-9 h-9 shrink-0 rounded-full overflow-hidden bg-vermilion-soft border border-vermilion/20">
                          <CueMascot variant={item.id} mood={active ? "listening" : "idle"} />
                        </div>
                        <div className="min-w-0">
                          <p className="type-footnote font-semibold text-ink truncate">{item.name}</p>
                          <p className="type-caption text-ink-muted truncate">{item.tagline}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  setTtsEnabled(!ttsEnabled);
                }}
                className="w-full min-h-[44px] flex items-center justify-between p-3 rounded-[0.875rem] bg-paper/85 border border-rule type-footnote apple-pressable apple-focus-ring"
              >
                <span className="font-medium text-ink">Spoken Confirmation (TTS)</span>
                <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                  {ttsEnabled ? (
                    <Volume2 className="w-4 h-4 text-vermilion" />
                  ) : (
                    <VolumeX className="w-4 h-4" />
                  )}
                  {ttsEnabled ? "Enabled" : "Muted"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  setIsOffline(!isOffline);
                }}
                className="w-full min-h-[44px] flex items-center justify-between p-3 rounded-[0.875rem] bg-paper/85 border border-rule type-footnote apple-pressable apple-focus-ring"
              >
                <span className="font-medium text-ink">Sync Mode</span>
                <span
                  className={`inline-flex items-center gap-1.5 font-medium ${
                    isOffline ? "text-ochre" : "text-sage"
                  }`}
                >
                  {isOffline ? (
                    <WifiOff className="w-4 h-4" />
                  ) : (
                    <Wifi className="w-4 h-4" />
                  )}
                  {isOffline ? `Offline (${offlineQueue.length} queued)` : "Online"}
                </span>
              </button>
            </div>

            {/* Low Stock Watch */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="type-caption font-mono uppercase tracking-[0.06em] text-ink-muted flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 text-ochre" />
                  Low Stock Thresholds
                </span>
                <Link
                  href="/inventory"
                  onClick={() => setRegisterOpen(false)}
                  className="type-footnote text-vermilion hover:underline font-medium"
                >
                  Open Stock
                </Link>
              </div>
              <div className="space-y-1.5">
                {todayStats.lowStockProducts.map((p) => (
                  <div
                    key={p.id}
                    className="px-3 py-2 rounded-[0.75rem] bg-paper/85 border border-rule flex items-center justify-between type-footnote"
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
            <div className="p-3.5 rounded-[0.875rem] bg-paper/85 border border-rule space-y-2">
              <div className="flex items-center justify-between type-footnote">
                <span className="text-ink-secondary">Monthly Voice Quota</span>
                <span className="font-mono text-ink">
                  {store.monthlyVoiceUsed}/{store.monthlyVoiceLimit}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-paper-wash overflow-hidden">
                <div
                  className="h-full bg-vermilion rounded-full"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((store.monthlyVoiceUsed / store.monthlyVoiceLimit) * 100)
                    )}%`,
                  }}
                />
              </div>
            </div>

            {authUser && (
              <div className="p-3.5 rounded-[0.875rem] bg-paper/85 border border-crimson/25 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="type-footnote font-semibold text-crimson">
                    Delete Account &amp; Reset
                  </span>
                  {!confirmDeleteOpen && (
                    <AppleButton
                      variant="destructive"
                      size="sm"
                      onClick={() => {
                        setConfirmDeleteOpen(true);
                        setDeleteError(null);
                        setDeleteText("");
                      }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </AppleButton>
                  )}
                </div>
                <p className="type-caption text-ink-muted leading-relaxed">
                  Permanently deletes your account and store ledger so you can create a fresh account.
                </p>
                {confirmDeleteOpen && (
                  <div className="space-y-2 pt-1">
                    <input
                      type="text"
                      value={deleteText}
                      onChange={(e) => setDeleteText(e.target.value)}
                      placeholder="Type DELETE to confirm"
                      className="w-full min-h-[40px] px-3 py-1.5 type-footnote rounded-[0.625rem] bg-paper-elevated border border-rule-strong font-mono focus:outline-none focus:border-crimson"
                    />
                    {deleteError && <p className="type-caption text-crimson">{deleteError}</p>}
                    <div className="flex items-center gap-2">
                      <AppleButton
                        variant="destructive"
                        size="md"
                        className="flex-1"
                        disabled={deletingAccount || deleteText.trim().toUpperCase() !== "DELETE"}
                        onClick={async () => {
                          setDeletingAccount(true);
                          setDeleteError(null);
                          try {
                            await deleteAccount();
                            setRegisterOpen(false);
                            window.location.href = "/login";
                          } catch (err) {
                            setDeleteError(
                              err instanceof Error ? err.message : "Failed to delete account"
                            );
                          } finally {
                            setDeletingAccount(false);
                          }
                        }}
                      >
                        {deletingAccount ? "Deleting..." : "Confirm Delete"}
                      </AppleButton>
                      <AppleButton
                        variant="secondary"
                        size="md"
                        onClick={() => setConfirmDeleteOpen(false)}
                      >
                        Cancel
                      </AppleButton>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="p-4 border-t border-rule grid grid-cols-2 gap-2.5 shrink-0">
            <Link
              href="/onboarding"
              onClick={() => setRegisterOpen(false)}
              className="apple-pressable apple-focus-ring min-h-[44px] flex items-center justify-center gap-1.5 py-2 rounded-[0.75rem] type-footnote font-medium apple-material-pill text-ink"
            >
              <Crown className="w-4 h-4 text-ochre" />
              Plans ({tierLabel})
            </Link>
            {authUser || isDemoMode ? (
              <AppleButton
                variant="primary"
                size="lg"
                onClick={() => {
                  setRegisterOpen(false);
                  signOut();
                }}
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </AppleButton>
            ) : (
              <Link
                href="/login"
                onClick={() => setRegisterOpen(false)}
                className="apple-pressable apple-focus-ring min-h-[44px] flex items-center justify-center gap-1.5 py-2 rounded-[0.75rem] type-footnote font-medium bg-ink text-paper-elevated"
              >
                <LogIn className="w-4 h-4" />
                Sign In
              </Link>
            )}
          </div>
        </div>
      </AppleSheetModal>

      {/* Interactive Modals */}
      <BillScannerModal open={scannerOpen} onClose={() => setScannerOpen(false)} />
      <ShiftDrawerModal open={shiftModalOpen} onClose={() => setShiftModalOpen(false)} />
      <ThermalBillModal
        sale={printableSale}
        store={store}
        onClose={() => setPrintableSale(null)}
      />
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
