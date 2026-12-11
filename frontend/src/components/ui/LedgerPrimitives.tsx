"use client";

import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ShieldAlert, X, Check, Loader2 } from "lucide-react";
import { formatINR } from "@/lib/format";
import {
  APPLE_SPRINGS,
  computeAnchoredOrigin,
  createSpringStepper,
  prefersReducedMotion,
  triggerHaptic,
  useAppleSheetGesture,
  type SpringStepper,
} from "@/lib/applePhysics";
import type { PendingConfirmation } from "@/types/cue";

export type LedgerTone = "neutral" | "sage" | "ochre" | "crimson" | "vermilion";

const TONE_BADGE_STYLES: Record<LedgerTone, string> = {
  neutral: "bg-paper-subtle/90 text-ink-secondary border-rule",
  sage: "bg-sage-soft/90 text-sage border-sage/25",
  ochre: "bg-ochre-soft/90 text-ochre border-ochre/25",
  crimson: "bg-crimson-soft/90 text-crimson border-crimson/25",
  vermilion: "bg-vermilion-soft/90 text-vermilion border-vermilion/25",
};

const TONE_DOT_COLORS: Record<LedgerTone, string> = {
  neutral: "bg-ink-muted",
  sage: "bg-sage",
  ochre: "bg-ochre",
  crimson: "bg-crimson",
  vermilion: "bg-vermilion ring-2 ring-vermilion/25",
};

export function StatusPill({
  tone = "neutral",
  children,
  dot = false,
  className = "",
}: {
  tone?: LedgerTone;
  children: React.ReactNode;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-[0.1875rem] rounded-md text-[0.6875rem] leading-[1.2] font-medium tracking-[0.014em] border apple-vibrancy-text ${TONE_BADGE_STYLES[tone]} ${className}`}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${TONE_DOT_COLORS[tone]}`} />}
      {children}
    </span>
  );
}

export function AppleBadge({
  tone = "neutral",
  children,
  dot = false,
  size = "sm",
  className = "",
}: {
  tone?: LedgerTone;
  children: React.ReactNode;
  dot?: boolean;
  size?: "sm" | "md";
  className?: string;
}) {
  const sizeClasses =
    size === "md"
      ? "px-2.5 py-1 text-[0.75rem] tracking-[0.01em]"
      : "px-2 py-[0.1875rem] text-[0.6875rem] tracking-[0.014em]";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-medium leading-none border backdrop-blur-sm ${sizeClasses} ${TONE_BADGE_STYLES[tone]} ${className}`}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${TONE_DOT_COLORS[tone]}`} />}
      {children}
    </span>
  );
}

export function Amount({
  value,
  className = "",
}: {
  value: number;
  className?: string;
}) {
  return (
    <span
      className={`font-mono tabular-nums ${className}`}
      style={{ fontOpticalSizing: "auto" }}
    >
      {formatINR(value)}
    </span>
  );
}

/* ============================================================================
 * AppleButton — instant pointer-down feedback, ~10px hit padding, focus ring
 * ============================================================================ */
export interface AppleButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "tinted" | "destructive";
  size?: "sm" | "md" | "lg" | "icon";
  /** Adds ~10px invisible hit padding around compact controls without shifting layout */
  hitPadding?: boolean;
  /** Shows spinner and disables button while an async action is running */
  loading?: boolean;
}

const BUTTON_VARIANTS: Record<NonNullable<AppleButtonProps["variant"]>, string> = {
  primary:
    "bg-ink text-paper-elevated hover:bg-ink/90 border border-transparent shadow-sm",
  secondary:
    "apple-material-pill text-ink hover:bg-paper-elevated",
  ghost:
    "bg-transparent text-ink-secondary hover:text-ink hover:bg-paper-subtle/80 border border-transparent",
  tinted:
    "bg-vermilion-soft text-vermilion hover:bg-vermilion/15 border border-vermilion/25",
  destructive:
    "bg-crimson text-white hover:bg-crimson/90 border border-transparent shadow-sm",
};

const BUTTON_SIZES: Record<NonNullable<AppleButtonProps["size"]>, string> = {
  sm: "min-h-[2rem] px-3 py-1.5 text-[0.75rem] tracking-[0.006em] rounded-[0.625rem] gap-1.5",
  md: "min-h-[2.375rem] px-4 py-2 text-[0.8125rem] tracking-[0.002em] rounded-[0.75rem] gap-2",
  lg: "min-h-[2.75rem] px-5 py-2.5 text-[0.9375rem] tracking-[-0.008em] rounded-[0.875rem] gap-2",
  icon: "w-8 h-8 rounded-[0.625rem] p-0 justify-center",
};

export const AppleButton = React.forwardRef<HTMLButtonElement, AppleButtonProps>(
  function AppleButton(
    {
      variant = "secondary",
      size = "md",
      hitPadding = size === "icon" || size === "sm",
      loading = false,
      disabled = false,
      className = "",
      type = "button",
      children,
      ...props
    },
    ref
  ) {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        className={`inline-flex items-center justify-center font-medium leading-none select-none apple-pressable apple-focus-ring disabled:opacity-45 disabled:pointer-events-none ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${hitPadding ? "apple-hit-target" : ""} ${className}`}
        {...props}
      >
        {loading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
        {children}
      </button>
    );
  }
);

/* ============================================================================
 * AppleCard — translucent/elevated surface with catch-light top border
 * ============================================================================ */
export interface AppleCardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: "elevated" | "translucent" | "subtle" | "inset";
  padding?: "none" | "sm" | "md" | "lg";
  interactive?: boolean;
}

const CARD_VARIANTS: Record<NonNullable<AppleCardProps["variant"]>, string> = {
  elevated: "apple-material-card rounded-[1rem]",
  translucent: "apple-material-chrome border rounded-[1rem]",
  subtle: "bg-paper-subtle/80 border border-rule rounded-[0.875rem]",
  inset: "bg-paper/85 border border-rule rounded-[0.75rem]",
};

const CARD_PADDINGS: Record<NonNullable<AppleCardProps["padding"]>, string> = {
  none: "",
  sm: "p-3",
  md: "p-4 sm:p-5",
  lg: "p-5 sm:p-6",
};

export const AppleCard = React.forwardRef<HTMLDivElement, AppleCardProps>(
  function AppleCard(
    {
      variant = "elevated",
      padding = "md",
      interactive = false,
      className = "",
      children,
      ...props
    },
    ref
  ) {
    return (
      <div
        ref={ref}
        className={`${CARD_VARIANTS[variant]} ${CARD_PADDINGS[padding]} ${
          interactive ? "apple-pressable cursor-pointer" : ""
        } ${className}`}
        {...props}
      >
        {children}
      </div>
    );
  }
);

/* ============================================================================
 * AppleInput — accessible rem-scaled input with inline validation feedback
 * ============================================================================ */
export interface AppleInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  leftIcon?: React.ReactNode;
  rightSlot?: React.ReactNode;
  containerClassName?: string;
}

export const AppleInput = React.forwardRef<HTMLInputElement, AppleInputProps>(
  function AppleInput(
    {
      label,
      error,
      hint,
      leftIcon,
      rightSlot,
      containerClassName = "",
      className = "",
      id,
      ...props
    },
    ref
  ) {
    const autoId = useId();
    const inputId = id ?? autoId;
    const msgId = error || hint ? `${inputId}-msg` : undefined;

    return (
      <div className={`space-y-1.5 ${containerClassName}`}>
        {label && (
          <label
            htmlFor={inputId}
            className="block text-[0.75rem] font-medium tracking-[0.008em] text-ink-secondary"
          >
            {label}
          </label>
        )}
        <div
          className={`flex items-center gap-2 min-h-[2.5rem] px-3 rounded-[0.75rem] bg-paper-elevated/90 border transition-colors ${
            error
              ? "border-crimson focus-within:ring-2 focus-within:ring-crimson/20"
              : "border-rule-strong focus-within:border-vermilion focus-within:ring-2 focus-within:ring-vermilion-ring"
          }`}
        >
          {leftIcon && <span className="text-ink-muted shrink-0">{leftIcon}</span>}
          <input
            ref={ref}
            id={inputId}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={msgId}
            className={`w-full bg-transparent text-[0.9375rem] text-ink placeholder:text-ink-faint focus:outline-none leading-snug ${className}`}
            {...props}
          />
          {rightSlot && <span className="shrink-0">{rightSlot}</span>}
        </div>
        {error ? (
          <p id={msgId} role="alert" className="text-[0.75rem] text-crimson font-medium leading-tight">
            {error}
          </p>
        ) : hint ? (
          <p id={msgId} className="text-[0.75rem] text-ink-muted leading-tight">
            {hint}
          </p>
        ) : null}
      </div>
    );
  }
);

/* ============================================================================
 * AppleSegmentedControl — spring-driven sliding translucent thumb
 * ============================================================================ */
export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  badge?: string | number;
  icon?: React.ReactNode;
}

export function AppleSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  ariaLabel = "Options",
  className = "",
}: {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  size?: "sm" | "md";
  ariaLabel?: string;
  className?: string;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const xSpringRef = useRef<SpringStepper | null>(null);
  const wSpringRef = useRef<SpringStepper | null>(null);
  const hasInitialized = useRef(false);

  const applyThumb = useCallback((x: number, w: number) => {
    const thumb = thumbRef.current;
    if (!thumb) return;
    thumb.style.width = `${Math.max(0, w).toFixed(2)}px`;
    thumb.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0)`;
    thumb.style.opacity = w > 0 ? "1" : "0";
  }, []);

  if (!xSpringRef.current) {
    xSpringRef.current = createSpringStepper({
      ...APPLE_SPRINGS.snappy,
      onUpdate: (x) => {
        applyThumb(x, wSpringRef.current?.value ?? 0);
      },
    });
  }
  if (!wSpringRef.current) {
    wSpringRef.current = createSpringStepper({
      ...APPLE_SPRINGS.snappy,
      onUpdate: (w) => {
        applyThumb(xSpringRef.current?.value ?? 0, w);
      },
    });
  }

  useEffect(() => {
    return () => {
      xSpringRef.current?.destroy();
      wSpringRef.current?.destroy();
    };
  }, []);

  const syncThumbToActive = useCallback(
    (immediate: boolean) => {
      const track = trackRef.current;
      const activeBtn = btnRefs.current[value];
      if (!track || !activeBtn) return;

      const x = activeBtn.offsetLeft;
      const w = activeBtn.offsetWidth;

      if (immediate || !hasInitialized.current || prefersReducedMotion()) {
        hasInitialized.current = true;
        xSpringRef.current?.jump(x, 0);
        wSpringRef.current?.jump(w, 0);
        applyThumb(x, w);
      } else {
        xSpringRef.current?.setTarget(x, APPLE_SPRINGS.snappy);
        wSpringRef.current?.setTarget(w, APPLE_SPRINGS.snappy);
      }
    },
    [applyThumb, value]
  );

  useLayoutEffect(() => {
    syncThumbToActive(false);
  }, [syncThumbToActive, options.length]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => syncThumbToActive(true));
    ro.observe(track);
    return () => ro.disconnect();
  }, [syncThumbToActive]);

  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") {
      return;
    }
    e.preventDefault();
    let nextIdx = idx;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % options.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + options.length) % options.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = options.length - 1;
    const targetOpt = options[nextIdx];
    if (targetOpt) {
      triggerHaptic("selection");
      onChange(targetOpt.value);
      btnRefs.current[targetOpt.value]?.focus();
    }
  };

  const padClass = size === "sm" ? "p-[0.1875rem] rounded-[0.6875rem]" : "p-1 rounded-[0.8125rem]";
  const itemClass =
    size === "sm"
      ? "px-2.5 py-1 text-[0.75rem] rounded-[0.5rem]"
      : "px-3 py-1.5 text-[0.8125rem] rounded-[0.625rem]";

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`relative inline-flex items-center bg-paper-subtle/90 border border-rule select-none ${padClass} ${className}`}
    >
      <div
        ref={thumbRef}
        aria-hidden="true"
        className={`absolute left-0 top-1 bottom-1 apple-material-pill pointer-events-none opacity-0 ${
          size === "sm" ? "top-[0.1875rem] bottom-[0.1875rem] rounded-[0.5rem]" : "rounded-[0.625rem]"
        }`}
        style={{ willChange: "transform, width" }}
      />
      {options.map((opt, idx) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[opt.value] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            onClick={() => {
              if (!selected) triggerHaptic("selection");
              onChange(opt.value);
            }}
            className={`relative z-10 inline-flex items-center justify-center gap-1.5 font-medium leading-none apple-pressable apple-focus-ring transition-colors ${itemClass} ${
              selected ? "text-ink" : "text-ink-muted hover:text-ink"
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
            {opt.badge !== undefined && (
              <span
                className={`text-[0.6875rem] font-mono tabular-nums px-1.5 py-[0.0625rem] rounded-full ${
                  selected ? "bg-paper-subtle text-ink" : "bg-paper-wash/70 text-ink-muted"
                }`}
              >
                {opt.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ============================================================================
 * StockLevelMeter — 5-step pill bars (burnt orange for low levels, grey for empty)
 * ============================================================================ */
export function StockLevelMeter({
  stock,
  threshold = 5,
  maxStock,
  steps = 5,
  className = "",
}: {
  stock: number;
  threshold?: number;
  maxStock?: number;
  steps?: number;
  className?: string;
}) {
  const safeMax = Math.max(maxStock ?? Math.max(threshold * 3, 10), stock, 1);
  const ratio = Math.max(0, Math.min(1, stock / safeMax));
  const filledCount = stock <= 0 ? 0 : Math.max(1, Math.min(steps, Math.round(ratio * steps)));
  const isLow = stock <= threshold || filledCount <= 2;
  const activeColor = isLow ? "bg-[#EA580C]" : "bg-sage";

  return (
    <div
      className={`inline-flex items-center gap-1 ${className}`}
      role="img"
      aria-label={`Stock level ${filledCount} of ${steps}`}
    >
      {Array.from({ length: steps }).map((_, idx) => {
        const active = idx < filledCount;
        return (
          <span
            key={idx}
            className={`h-1.5 w-3 rounded-full transition-colors ${
              active ? activeColor : "bg-paper-wash"
            }`}
          />
        );
      })}
    </div>
  );
}

/* ============================================================================
 * AppleSheetModal — Interruptible spring sheet/modal with 1:1 pointer swipe
 * ============================================================================ */
export interface AppleSheetModalProps {
  open: boolean;
  onClose: () => void;
  anchorEl?: HTMLElement | null;
  anchorRect?: DOMRect | null;
  variant?: "adaptive" | "dialog" | "sheet";
  maxWidthClass?: string;
  ariaLabel?: string;
  showHandle?: boolean;
  showCloseButton?: boolean;
  children: React.ReactNode;
}

export function AppleSheetModal({
  open,
  onClose,
  anchorEl,
  anchorRect,
  variant = "adaptive",
  maxWidthClass = "max-w-md",
  ariaLabel,
  showHandle = true,
  showCloseButton = false,
  children,
}: AppleSheetModalProps) {
  const [mounted, setMounted] = useState(open);
  const scrimRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);

  const progressRef = useRef(open ? 1 : 0);
  const dragOffsetRef = useRef(0);
  const originOffsetRef = useRef({ dx: 0, dy: 24, origin: "50% 50%" });
  const closingRef = useRef(false);
  const swipeDismissingRef = useRef(false);

  const renderTransform = useCallback(() => {
    const panel = panelRef.current;
    const scrim = scrimRef.current;
    const p = progressRef.current;
    const dragY = dragOffsetRef.current;
    const reduced = prefersReducedMotion();

    if (panel) {
      if (reduced) {
        panel.style.transform = "none";
        panel.style.opacity = String(Math.max(0, Math.min(1, p)));
      } else if (swipeDismissingRef.current) {
        const dragRatio = Math.max(0, Math.min(1, dragY / 380));
        panel.style.transform = `translate3d(0px, ${dragY.toFixed(2)}px, 0)`;
        panel.style.opacity = String(Math.max(0, 1 - dragRatio * 0.85));
      } else {
        const inv = 1 - p;
        const { dx, dy, origin } = originOffsetRef.current;
        const tx = dx * inv * 0.18;
        const ty = dy * inv * 0.55 + dragY;
        const scale = 0.94 + 0.06 * p;
        panel.style.transformOrigin = origin;
        panel.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
        panel.style.opacity = String(Math.max(0, Math.min(1, p * 1.15)));
      }
    }

    if (scrim) {
      const dragFade = dragY > 0 ? Math.max(0, 1 - dragY / 380) : 1;
      scrim.style.opacity = String(Math.max(0, Math.min(1, p * dragFade)));
    }
  }, []);

  const springRef = useRef<SpringStepper | null>(null);
  if (!springRef.current) {
    springRef.current = createSpringStepper({
      ...APPLE_SPRINGS.default,
      initialValue: open ? 1 : 0,
      restDelta: 0.002,
      restSpeed: 0.01,
      onUpdate: (val) => {
        progressRef.current = val;
        renderTransform();
      },
      onComplete: () => {
        if (closingRef.current) {
          progressRef.current = 0;
          dragOffsetRef.current = 0;
          setMounted(false);
        }
      },
    });
  }

  useEffect(() => {
    const spring = springRef.current;
    return () => {
      closingRef.current = false;
      swipeDismissingRef.current = false;
      spring?.destroy();
    };
  }, []);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Dismiss via Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  const { bind: gestureBind, spring: dragSpring } = useAppleSheetGesture({
    enabled: open && variant !== "dialog",
    axis: "y",
    threshold: 10,
    minOffset: 0,
    maxOffset: 380,
    snapPoints: [0, 220],
    rubberbandDimension: 220,
    shouldStart: (e) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, button, a")) {
        return false;
      }
      const scrollEl = scrollBodyRef.current;
      if (scrollEl && scrollEl.contains(target) && scrollEl.scrollTop > 2) {
        return false;
      }
      return true;
    },
    onOffsetChange: (offset, _vel, isDragging) => {
      if (isDragging) {
        swipeDismissingRef.current = false;
      }
      if (closingRef.current && swipeDismissingRef.current && offset >= 360) {
        dragSpring.stop();
        swipeDismissingRef.current = false;
        dragOffsetRef.current = 0;
        progressRef.current = 0;
        springRef.current?.jump(0, 0);
        setMounted(false);
        return;
      }
      dragOffsetRef.current = offset;
      renderTransform();
    },
    onDismiss: () => {
      swipeDismissingRef.current = true;
      triggerHaptic("light");
      onClose();
    },
    onDismissComplete: () => {
      if (closingRef.current && swipeDismissingRef.current) {
        swipeDismissingRef.current = false;
        dragOffsetRef.current = 0;
        progressRef.current = 0;
        springRef.current?.jump(0, 0);
        setMounted(false);
      }
    },
  });

  useEffect(() => {
    if (open) {
      closingRef.current = false;
      swipeDismissingRef.current = false;
      setMounted(true);
    } else if (mounted) {
      closingRef.current = true;
      if (prefersReducedMotion()) {
        swipeDismissingRef.current = false;
        progressRef.current = 0;
        dragOffsetRef.current = 0;
        renderTransform();
        setMounted(false);
        return;
      }
      if (swipeDismissingRef.current) {
        // Swipe spring is already animating continuously off-screen with release velocity
        if (!dragSpring.isRunning && dragOffsetRef.current >= 379) {
          swipeDismissingRef.current = false;
          dragOffsetRef.current = 0;
          progressRef.current = 0;
          springRef.current?.jump(0, 0);
          setMounted(false);
        }
        return;
      }
      springRef.current?.setTarget(0, {
        ...APPLE_SPRINGS.default,
        restDelta: 0.003,
        restSpeed: 0.02,
      });
    }
  }, [dragSpring, mounted, open, renderTransform]);

  useLayoutEffect(() => {
    if (!mounted || !open) return;
    const panel = panelRef.current;
    const anchored = computeAnchoredOrigin(anchorEl ?? anchorRect, panel);
    originOffsetRef.current = {
      dx: anchored.deltaX,
      dy: anchorEl || anchorRect ? anchored.deltaY : 28,
      origin: anchorEl || anchorRect ? anchored.transformOrigin : "50% 60%",
    };

    if (prefersReducedMotion()) {
      dragOffsetRef.current = 0;
      dragSpring.jump(0, 0);
      progressRef.current = 1;
      springRef.current?.jump(1, 0);
      renderTransform();
      return;
    }

    if (dragOffsetRef.current !== 0 || dragSpring.isRunning) {
      dragSpring.setTarget(0, APPLE_SPRINGS.sheet);
    }
    renderTransform();

    // Interrupt seamlessly from live presentation progress
    springRef.current?.setTarget(1, {
      ...APPLE_SPRINGS.default,
      restDelta: 0.002,
      restSpeed: 0.01,
    });
  }, [anchorEl, anchorRect, dragSpring, mounted, open, renderTransform]);

  if (!mounted) return null;

  const containerAlign =
    variant === "sheet"
      ? "items-end"
      : variant === "dialog"
        ? "items-center"
        : "items-end sm:items-center";

  const radiusClasses =
    variant === "sheet"
      ? "rounded-t-[1.375rem] sm:rounded-[1.375rem]"
      : variant === "dialog"
        ? "rounded-[1.375rem]"
        : "rounded-t-[1.375rem] sm:rounded-[1.375rem]";

  const isDialogSurface = variant === "dialog" || variant === "adaptive";

  const modalNode = (
    <div
      className={`fixed inset-0 z-[100] flex ${containerAlign} justify-center p-0 sm:p-4 pb-safe`}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
    >
      {/* Soft frosted blurred scrim over ENTIRE viewport including sidebar & header (no-print) */}
      <div
        ref={scrimRef}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        className="fixed inset-0 no-print"
        style={{
          backgroundColor: isDialogSurface ? "rgba(215, 218, 224, 0.56)" : "var(--apple-scrim)",
          backdropFilter: isDialogSurface ? "blur(10px)" : undefined,
          WebkitBackdropFilter: isDialogSurface ? "blur(10px)" : undefined,
          transition: prefersReducedMotion() ? "opacity 160ms ease" : undefined,
        }}
      />

      {/* Opaque white card surface (zero background text bleed-through) */}
      <div
        ref={panelRef}
        {...gestureBind}
        className={`relative z-10 w-full ${maxWidthClass} bg-paper-elevated border border-black/[0.06] shadow-[0_24px_60px_rgba(29,29,31,0.16),0_4px_16px_rgba(29,29,31,0.06)] overflow-hidden ${radiusClasses}`}
        style={{
          willChange: "transform, opacity",
          touchAction: variant === "dialog" ? "auto" : "pan-x",
        }}
      >
        {showHandle && variant !== "dialog" && (
          <div className="sm:hidden flex justify-center pt-2 pb-1 no-print" aria-hidden="true">
            <span className="w-9 h-1 rounded-full bg-ink/20" />
          </div>
        )}
        {showCloseButton && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="absolute top-4 right-4 z-20 w-8 h-8 rounded-full bg-paper-subtle hover:bg-paper-wash text-ink-secondary hover:text-ink flex items-center justify-center apple-pressable apple-hit-target apple-focus-ring transition-colors no-print"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        <div ref={scrollBodyRef} className="max-h-[90dvh] overflow-y-auto">
          {children}
        </div>
      </div>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
}

/* ============================================================================
 * ConfirmDrawer — Preserves exact exported name & prop signature
 * ============================================================================ */
export function ConfirmDrawer({
  confirmation,
  onConfirm,
  onCancel,
}: {
  confirmation: PendingConfirmation | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [cachedConfirmation, setCachedConfirmation] = useState<PendingConfirmation | null>(
    confirmation
  );

  useEffect(() => {
    if (confirmation) {
      setCachedConfirmation(confirmation);
    }
  }, [confirmation]);

  const active = confirmation ?? cachedConfirmation;
  if (!active) return null;

  return (
    <AppleSheetModal
      open={Boolean(confirmation)}
      onClose={onCancel}
      variant="adaptive"
      maxWidthClass="max-w-md"
      ariaLabel={active.title}
    >
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-[0.6875rem] bg-ochre-soft text-ochre flex items-center justify-center border border-ochre/25 shrink-0">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[0.6875rem] font-mono uppercase tracking-[0.06em] text-ochre leading-tight">
                Approval Required · ≥ ₹5,000
              </p>
              <h3 className="type-title-3 text-ink mt-0.5">{active.title}</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation"
            className="w-8 h-8 rounded-full bg-paper-subtle hover:bg-paper-wash text-ink-secondary hover:text-ink flex items-center justify-center shrink-0 apple-pressable apple-hit-target apple-focus-ring transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-4 p-4 rounded-[0.875rem] bg-paper/85 border border-rule space-y-2.5">
          <div className="flex items-center justify-between text-[0.75rem] text-ink-secondary">
            <span>Operation Details</span>
            <span className="font-mono text-[0.6875rem] text-ink-muted">
              #{active.operationId.slice(0, 8).toUpperCase()}
            </span>
          </div>
          <p className="type-headline text-ink">{active.description}</p>
          {active.amountINR !== undefined && (
            <div className="pt-2.5 border-t border-rule flex items-baseline justify-between gap-2">
              <span className="text-[0.75rem] text-ink-secondary">Transaction Value</span>
              <span className="text-[1.25rem] font-mono font-semibold type-metric text-ink">
                {formatINR(active.amountINR)}
              </span>
            </div>
          )}
          <p className="text-[0.75rem] text-ink-secondary leading-relaxed pt-0.5">
            {active.impactSummary}
          </p>
        </div>

        <p className="mt-3 text-[0.75rem] text-ink-muted leading-snug">
          Confirm verbally by saying{" "}
          <span className="font-medium text-ink">&ldquo;Yes&rdquo;</span> or authorize below.
        </p>

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <AppleButton variant="secondary" size="md" onClick={onCancel}>
            Cancel
          </AppleButton>
          <AppleButton
            variant="primary"
            size="md"
            onClick={() => {
              triggerHaptic("success");
              onConfirm();
            }}
          >
            <Check className="w-3.5 h-3.5" />
            Authorize &amp; Commit
          </AppleButton>
        </div>
      </div>
    </AppleSheetModal>
  );
}
