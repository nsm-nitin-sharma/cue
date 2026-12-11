"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Apple WWDC 2018/2020/2026 Fluid Interface Physics & Gesture Toolkit
 *
 * Implements:
 * - Analytical spring solver parameterized by Apple's (dampingRatio, response) / (bounce, duration)
 * - Mid-flight interruptibility from live presentation value & velocity
 * - Independent X/Y 2D spring decomposition
 * - Momentum projection: project(v, decelerationRate = 0.998)
 * - Progressive boundary resistance: rubberband(overshoot, dimension, constant = 0.55)
 * - Relative velocity normalization: relativeVelocity(v, current, target)
 * - Pointer-capture 1:1 drag/swipe hook preserving grab offset + rolling velocity history
 * - Trigger-anchored transform-origin helper + live DOMMatrix presentation reader
 */

export interface AppleSpringConfig {
  /** Apple damping ratio: 1.0 = critically damped (no bounce), < 1.0 = underdamped momentum bounce */
  dampingRatio?: number;
  /** Apple response (seconds): lower = snappier */
  response?: number;
  /** Motion-style bounce alias (0 -> dampingRatio 1.0, 0.2 -> dampingRatio 0.8) */
  bounce?: number;
  /** Motion-style duration alias for response (seconds) */
  duration?: number;
  /** Positional settle threshold */
  restDelta?: number;
  /** Velocity settle threshold (units/sec) */
  restSpeed?: number;
}

export const APPLE_SPRINGS = {
  /** Critically damped default for UI transitions (no overshoot) */
  default: { dampingRatio: 1.0, response: 0.35, bounce: 0 } as const,
  /** Reposition / move (e.g. PiP / floating card) */
  reposition: { dampingRatio: 1.0, response: 0.4, bounce: 0 } as const,
  /** Drawer / sheet with subtle momentum bounce */
  sheet: { dampingRatio: 0.8, response: 0.3, bounce: 0.2 } as const,
  /** Flick / throw momentum spring */
  momentum: { dampingRatio: 0.8, response: 0.4, bounce: 0.2 } as const,
  /** Rotation spring */
  rotation: { dampingRatio: 0.8, response: 0.4, bounce: 0.2 } as const,
  /** Snappy critically-damped segmented thumb / press settle */
  snappy: { dampingRatio: 1.0, response: 0.24, bounce: 0 } as const,
} as const;

export function bounceToDampingRatio(bounce: number): number {
  const clamped = Math.max(-0.5, Math.min(0.9, bounce));
  return Math.max(0.1, 1 - clamped);
}

function resolveSpringParams(config?: AppleSpringConfig) {
  const response = Math.max(0.05, config?.response ?? config?.duration ?? 0.35);
  const dampingRatio =
    config?.dampingRatio ??
    (config?.bounce !== undefined ? bounceToDampingRatio(config.bounce) : 1.0);
  return {
    response,
    dampingRatio: Math.max(0.08, dampingRatio),
    restDelta: config?.restDelta ?? 0.05,
    restSpeed: config?.restSpeed ?? 0.5,
  };
}

/**
 * Apple WWDC 2018 exponential-decay momentum projection.
 * decelerationRate: 0.998 for normal scroll feel; 0.99 for snappier sheets.
 */
export function project(initialVelocityPxPerSec: number, decelerationRate = 0.998): number {
  if (!Number.isFinite(initialVelocityPxPerSec) || decelerationRate >= 1 || decelerationRate <= 0) {
    return 0;
  }
  return ((initialVelocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Choose the snap point closest to the projected endpoint.
 */
export function nearestSnapPoint(projectedEndpoint: number, snapPoints: number[]): number {
  if (snapPoints.length === 0) return projectedEndpoint;
  let best = snapPoints[0];
  let bestDist = Math.abs(projectedEndpoint - best);
  for (let i = 1; i < snapPoints.length; i++) {
    const dist = Math.abs(projectedEndpoint - snapPoints[i]);
    if (dist < bestDist) {
      best = snapPoints[i];
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Apple progressive boundary resistance (rubber-banding).
 */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  const safeDim = Math.max(1, Math.abs(dimension));
  return (overshoot * safeDim * constant) / (safeDim + constant * Math.abs(overshoot));
}

/**
 * Clamp a value to [min, max] with progressive rubber-banding outside the range.
 */
export function rubberbandClamp(
  value: number,
  min: number,
  max: number,
  dimension: number,
  constant = 0.55
): number {
  if (value < min) {
    return min + rubberband(value - min, dimension, constant);
  }
  if (value > max) {
    return max + rubberband(value - max, dimension, constant);
  }
  return value;
}

/**
 * Normalize gesture velocity by remaining distance to target for unit-spring APIs.
 */
export function relativeVelocity(
  gestureVelocity: number,
  currentValue: number,
  targetValue: number
): number {
  const remaining = targetValue - currentValue;
  if (Math.abs(remaining) < 1e-4) return 0;
  return gestureVelocity / remaining;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function prefersReducedTransparency(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-transparency: reduce)").matches;
}

export function prefersMoreContrast(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-contrast: more)").matches;
}

export type HapticStyle =
  | "light"
  | "medium"
  | "selection"
  | "success"
  | "warning"
  | "error";

const HAPTIC_PATTERNS: Record<HapticStyle, number | number[]> = {
  light: 8,
  medium: 14,
  selection: 6,
  success: [10, 28, 16],
  warning: [16, 32, 16],
  error: [20, 28, 20, 28, 24],
};

/**
 * Subtle causal tactile feedback on the same frame as meaningful commits/snaps
 * (WWDC Designing Audio-Haptic Experiences: Causality, Harmony, Utility).
 */
export function triggerHaptic(style: HapticStyle = "light"): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  try {
    navigator.vibrate(HAPTIC_PATTERNS[style]);
  } catch {
    // Ignore unsupported or permission-blocked vibration calls
  }
}

export interface PresentationTransform {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
}

/**
 * Reads the live on-screen presentation transform and opacity of an element
 * so interrupted transitions always begin from the current rendered value.
 */
export function getPresentationTransform(el: HTMLElement | null): PresentationTransform {
  if (!el || typeof window === "undefined") {
    return { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 };
  }
  const style = window.getComputedStyle(el);
  const opacity = Number.parseFloat(style.opacity || "1");
  const rawTransform = style.transform;
  if (!rawTransform || rawTransform === "none") {
    return { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: Number.isFinite(opacity) ? opacity : 1 };
  }
  try {
    const matrix = new DOMMatrixReadOnly(rawTransform);
    return {
      x: matrix.m41,
      y: matrix.m42,
      scaleX: Math.hypot(matrix.a, matrix.b) || 1,
      scaleY: Math.hypot(matrix.c, matrix.d) || 1,
      opacity: Number.isFinite(opacity) ? opacity : 1,
    };
  } catch {
    return { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: Number.isFinite(opacity) ? opacity : 1 };
  }
}

export interface AnchoredOriginResult {
  transformOrigin: string;
  deltaX: number;
  deltaY: number;
  scaleX: number;
  scaleY: number;
}

/**
 * Computes CSS transform-origin and initial offset relative to a trigger element,
 * keeping popovers, sheets, and menus spatially anchored to their source.
 */
export function computeAnchoredOrigin(
  trigger: HTMLElement | DOMRect | null | undefined,
  surface: HTMLElement | DOMRect | null | undefined
): AnchoredOriginResult {
  const fallback: AnchoredOriginResult = {
    transformOrigin: "50% 50%",
    deltaX: 0,
    deltaY: 16,
    scaleX: 0.96,
    scaleY: 0.96,
  };
  if (!trigger || !surface) return fallback;

  const tRect = trigger instanceof DOMRect ? trigger : trigger.getBoundingClientRect();
  const sRect = surface instanceof DOMRect ? surface : surface.getBoundingClientRect();
  if (sRect.width <= 0 || sRect.height <= 0) return fallback;

  const tCx = tRect.left + tRect.width / 2;
  const tCy = tRect.top + tRect.height / 2;
  const sCx = sRect.left + sRect.width / 2;
  const sCy = sRect.top + sRect.height / 2;

  const localX = Math.max(0, Math.min(sRect.width, tCx - sRect.left));
  const localY = Math.max(0, Math.min(sRect.height, tCy - sRect.top));

  return {
    transformOrigin: `${localX.toFixed(1)}px ${localY.toFixed(1)}px`,
    deltaX: tCx - sCx,
    deltaY: tCy - sCy,
    scaleX: Math.max(0.25, Math.min(1, tRect.width / sRect.width)),
    scaleY: Math.max(0.25, Math.min(1, tRect.height / sRect.height)),
  };
}

/**
 * Exact closed-form analytical step of a damped harmonic oscillator
 * over time step dt (seconds), returning [nextValue, nextVelocity].
 */
function stepAnalyticalSpring(
  current: number,
  target: number,
  velocity: number,
  dt: number,
  dampingRatio: number,
  response: number
): [number, number] {
  const omega0 = (2 * Math.PI) / response;
  const u0 = current - target;
  const v0 = velocity;

  if (Math.abs(dampingRatio - 1) < 1e-4) {
    // Critically damped
    const exp = Math.exp(-omega0 * dt);
    const c1 = u0;
    const c2 = v0 + omega0 * u0;
    const u = (c1 + c2 * dt) * exp;
    const v = (c2 - omega0 * (c1 + c2 * dt)) * exp;
    return [target + u, v];
  }

  if (dampingRatio < 1) {
    // Underdamped
    const omegaD = omega0 * Math.sqrt(1 - dampingRatio * dampingRatio);
    const exp = Math.exp(-dampingRatio * omega0 * dt);
    const A = u0;
    const B = (v0 + dampingRatio * omega0 * u0) / omegaD;
    const cos = Math.cos(omegaD * dt);
    const sin = Math.sin(omegaD * dt);
    const u = exp * (A * cos + B * sin);
    const v =
      exp *
      ((B * omegaD - A * dampingRatio * omega0) * cos -
        (A * omegaD + B * dampingRatio * omega0) * sin);
    return [target + u, v];
  }

  // Overdamped
  const gamma = omega0 * Math.sqrt(dampingRatio * dampingRatio - 1);
  const r1 = -dampingRatio * omega0 + gamma;
  const r2 = -dampingRatio * omega0 - gamma;
  const c1 = (v0 - r2 * u0) / (r1 - r2);
  const c2 = u0 - c1;
  const e1 = Math.exp(r1 * dt);
  const e2 = Math.exp(r2 * dt);
  return [target + c1 * e1 + c2 * e2, c1 * r1 * e1 + c2 * r2 * e2];
}

export interface SpringStepperOptions extends AppleSpringConfig {
  initialValue?: number;
  initialVelocity?: number;
  onUpdate?: (value: number, velocity: number) => void;
  onComplete?: (value: number) => void;
  /** Respect prefers-reduced-motion automatically (default true) */
  respectReducedMotion?: boolean;
}

export interface SpringStepper {
  readonly value: number;
  readonly velocity: number;
  readonly target: number;
  readonly isRunning: boolean;
  setTarget: (
    nextTarget: number,
    opts?: AppleSpringConfig & {
      velocity?: number;
      fromValue?: number;
      onComplete?: (value: number) => void;
    }
  ) => void;
  jump: (value: number, velocity?: number) => void;
  stop: () => void;
  destroy: () => void;
}

/**
 * Interruptible 1D spring stepper synchronized with requestAnimationFrame.
 */
export function createSpringStepper(options: SpringStepperOptions = {}): SpringStepper {
  let value = options.initialValue ?? 0;
  let velocity = options.initialVelocity ?? 0;
  let target = value;
  let springParams = resolveSpringParams(options);
  let rafId: number | null = null;
  let lastTs = 0;
  let destroyed = false;
  let onUpdate = options.onUpdate;
  let onComplete = options.onComplete;
  const respectReducedMotion = options.respectReducedMotion ?? true;

  const cancelFrame = () => {
    if (rafId !== null && typeof cancelAnimationFrame !== "undefined") {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastTs = 0;
  };

  const tick = (now: number) => {
    if (destroyed) return;
    const dt = lastTs === 0 ? 1 / 60 : Math.min(0.064, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;

    const [nextValue, nextVelocity] = stepAnalyticalSpring(
      value,
      target,
      velocity,
      dt,
      springParams.dampingRatio,
      springParams.response
    );
    value = nextValue;
    velocity = nextVelocity;

    const settled =
      Math.abs(value - target) <= springParams.restDelta &&
      Math.abs(velocity) <= springParams.restSpeed;

    if (settled) {
      value = target;
      velocity = 0;
      rafId = null;
      lastTs = 0;
      onUpdate?.(value, 0);
      onComplete?.(value);
      return;
    }

    onUpdate?.(value, velocity);
    rafId = requestAnimationFrame(tick);
  };

  return {
    get value() {
      return value;
    },
    get velocity() {
      return velocity;
    },
    get target() {
      return target;
    },
    get isRunning() {
      return rafId !== null;
    },
    setTarget(nextTarget, opts) {
      destroyed = false;
      if (opts?.fromValue !== undefined) {
        value = opts.fromValue;
      }
      if (opts?.velocity !== undefined) {
        velocity = opts.velocity;
      }
      if (
        opts &&
        (opts.dampingRatio !== undefined ||
          opts.response !== undefined ||
          opts.bounce !== undefined ||
          opts.duration !== undefined ||
          opts.restDelta !== undefined ||
          opts.restSpeed !== undefined)
      ) {
        springParams = resolveSpringParams(opts);
      }
      if (opts && "onComplete" in opts) {
        onComplete = opts.onComplete;
      }
      target = nextTarget;

      if (respectReducedMotion && prefersReducedMotion()) {
        cancelFrame();
        value = target;
        velocity = 0;
        onUpdate?.(value, 0);
        onComplete?.(value);
        return;
      }

      if (
        Math.abs(value - target) <= springParams.restDelta &&
        Math.abs(velocity) <= springParams.restSpeed
      ) {
        cancelFrame();
        value = target;
        velocity = 0;
        onUpdate?.(value, 0);
        onComplete?.(value);
        return;
      }

      if (rafId === null) {
        if (typeof requestAnimationFrame !== "undefined") {
          lastTs = 0;
          rafId = requestAnimationFrame(tick);
        } else {
          value = target;
          velocity = 0;
          onUpdate?.(value, 0);
          onComplete?.(value);
        }
      }
    },
    jump(nextValue, nextVelocity = 0) {
      destroyed = false;
      cancelFrame();
      value = nextValue;
      target = nextValue;
      velocity = nextVelocity;
      onUpdate?.(value, velocity);
    },
    stop() {
      cancelFrame();
    },
    destroy() {
      destroyed = true;
      cancelFrame();
    },
  };
}

export interface Spring2DOptions extends AppleSpringConfig {
  initialX?: number;
  initialY?: number;
  onUpdate?: (pos: { x: number; y: number; vx: number; vy: number }) => void;
  onComplete?: (pos: { x: number; y: number }) => void;
  respectReducedMotion?: boolean;
}

export interface SpringStepper2D {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  setTarget: (
    target: { x: number; y: number },
    opts?: AppleSpringConfig & { vx?: number; vy?: number; fromX?: number; fromY?: number }
  ) => void;
  jump: (x: number, y: number, vx?: number, vy?: number) => void;
  stop: () => void;
  destroy: () => void;
}

/**
 * Decomposed 2D spring using independent X and Y springs (WWDC 2018 §3)
 * so diagonal flicks never desync when X and Y have different velocities.
 */
export function createSpring2D(options: Spring2DOptions = {}): SpringStepper2D {
  let latestX = options.initialX ?? 0;
  let latestY = options.initialY ?? 0;
  let latestVx = 0;
  let latestVy = 0;

  const maybeNotifyComplete = () => {
    if (!sx.isRunning && !sy.isRunning) {
      options.onComplete?.({ x: latestX, y: latestY });
    }
  };

  const sx = createSpringStepper({
    ...options,
    initialValue: latestX,
    onUpdate: (v, vel) => {
      latestX = v;
      latestVx = vel;
      options.onUpdate?.({ x: latestX, y: latestY, vx: latestVx, vy: latestVy });
    },
    onComplete: maybeNotifyComplete,
  });

  const sy = createSpringStepper({
    ...options,
    initialValue: latestY,
    onUpdate: (v, vel) => {
      latestY = v;
      latestVy = vel;
      options.onUpdate?.({ x: latestX, y: latestY, vx: latestVx, vy: latestVy });
    },
    onComplete: maybeNotifyComplete,
  });

  return {
    get x() {
      return sx.value;
    },
    get y() {
      return sy.value;
    },
    get vx() {
      return sx.velocity;
    },
    get vy() {
      return sy.velocity;
    },
    setTarget(target, opts) {
      sx.setTarget(target.x, {
        ...opts,
        velocity: opts?.vx,
        fromValue: opts?.fromX,
      });
      sy.setTarget(target.y, {
        ...opts,
        velocity: opts?.vy,
        fromValue: opts?.fromY,
      });
    },
    jump(x, y, vx = 0, vy = 0) {
      latestX = x;
      latestY = y;
      latestVx = vx;
      latestVy = vy;
      sx.jump(x, vx);
      sy.jump(y, vy);
    },
    stop() {
      sx.stop();
      sy.stop();
    },
    destroy() {
      sx.destroy();
      sy.destroy();
    },
  };
}

export interface VelocitySample {
  x: number;
  y: number;
  t: number;
}

export interface VelocityTracker {
  reset: (x?: number, y?: number) => void;
  addSample: (x: number, y: number, timestamp?: number) => void;
  getVelocity: () => { vx: number; vy: number };
}

/**
 * Rolling-window velocity history tracker for 1:1 pointer drag handoff.
 */
export function createVelocityTracker(windowMs = 110, maxVelocity = 5500): VelocityTracker {
  let samples: VelocitySample[] = [];

  const prune = (now: number) => {
    const cutoff = now - windowMs;
    while (samples.length > 2 && samples[0].t < cutoff) {
      samples.shift();
    }
    if (samples.length > 10) {
      samples = samples.slice(-10);
    }
  };

  return {
    reset(x?: number, y?: number) {
      samples = [];
      if (x !== undefined && y !== undefined) {
        samples.push({ x, y, t: typeof performance !== "undefined" ? performance.now() : Date.now() });
      }
    },
    addSample(x: number, y: number, timestamp?: number) {
      const t = timestamp ?? (typeof performance !== "undefined" ? performance.now() : Date.now());
      samples.push({ x, y, t });
      prune(t);
    },
    getVelocity() {
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      prune(now);
      if (samples.length < 2) return { vx: 0, vy: 0 };

      const newest = samples[samples.length - 1];
      // If pointer paused for >90ms before release, user stopped intentionally
      if (now - newest.t > 90) return { vx: 0, vy: 0 };

      const oldest = samples[0];
      const dtSec = (newest.t - oldest.t) / 1000;
      if (dtSec < 0.008) return { vx: 0, vy: 0 };

      const clamp = (v: number) => Math.max(-maxVelocity, Math.min(maxVelocity, v));
      return {
        vx: clamp((newest.x - oldest.x) / dtSec),
        vy: clamp((newest.y - oldest.y) / dtSec),
      };
    },
  };
}

/**
 * React hook wrapping an interruptible 1D spring stepper.
 */
export function useAppleSpring(
  onUpdate: (value: number, velocity: number) => void,
  config: AppleSpringConfig = APPLE_SPRINGS.default,
  initialValue = 0
): SpringStepper {
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;

  const stepperRef = useRef<SpringStepper | null>(null);
  if (!stepperRef.current) {
    stepperRef.current = createSpringStepper({
      ...config,
      initialValue,
      onUpdate: (v, vel) => onUpdateRef.current(v, vel),
    });
  }

  useEffect(() => {
    const stepper = stepperRef.current;
    return () => {
      stepper?.destroy();
    };
  }, []);

  return stepperRef.current;
}

export interface UseAppleSheetGestureOptions {
  /** Whether drag gesture is currently enabled */
  enabled?: boolean;
  /** Drag direction: "y" for bottom sheets (drag down to dismiss), "x" for side drawers */
  axis?: "x" | "y";
  /** Minimum movement threshold (px) before committing to drag (default ~10px hysteresis) */
  threshold?: number;
  /** Snap points along the axis (e.g. [0, dismissDistance]) */
  snapPoints?: number[];
  /** Dimension for rubber-band resistance past min bound */
  rubberbandDimension?: number;
  /** Minimum allowed offset before rubber-banding kicks in (default 0) */
  minOffset?: number;
  /** Maximum allowed offset before rubber-banding kicks in */
  maxOffset?: number;
  /** Projection deceleration rate (0.998 normal scroll, 0.99 snappier sheet) */
  decelerationRate?: number;
  /** Called every frame (both during 1:1 drag and spring settle) with offset & velocity */
  onOffsetChange: (offset: number, velocity: number, isDragging: boolean) => void;
  /** Called when release projects to dismiss target (typically snapPoints[1] > 0) */
  onDismiss?: (releaseVelocity: number) => void;
  /** Called once the continuous swipe-dismiss spring finishes moving off-screen */
  onDismissComplete?: () => void;
  /** Optional predicate to ignore drags originating from interactive children or scrolled content */
  shouldStart?: (e: React.PointerEvent<HTMLElement>) => boolean;
}

/**
 * Pointer-capture 1:1 drag/swipe sheet hook preserving grab offset,
 * rolling velocity history, progressive rubber-banding, and momentum projection.
 */
export function useAppleSheetGesture(options: UseAppleSheetGestureOptions) {
  const {
    enabled = true,
    axis = "y",
    threshold = 10,
    minOffset = 0,
    maxOffset = 420,
    rubberbandDimension = 260,
    decelerationRate = 0.992,
  } = options;

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const springRef = useRef<SpringStepper | null>(null);
  if (!springRef.current) {
    springRef.current = createSpringStepper({
      ...APPLE_SPRINGS.sheet,
      initialValue: 0,
      onUpdate: (val, vel) => {
        optionsRef.current.onOffsetChange(val, vel, false);
      },
    });
  }

  useEffect(() => {
    const spring = springRef.current;
    return () => {
      dragState.current.active = false;
      dragState.current.committed = false;
      dragState.current.pointerId = null;
      spring?.destroy();
    };
  }, []);

  const dragState = useRef<{
    active: boolean;
    committed: boolean;
    pointerId: number | null;
    startClientX: number;
    startClientY: number;
    startOffset: number;
    grabOffset: number;
    tracker: VelocityTracker;
  }>({
    active: false,
    committed: false,
    pointerId: null,
    startClientX: 0,
    startClientY: 0,
    startOffset: 0,
    grabOffset: 0,
    tracker: createVelocityTracker(),
  });

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!enabled || e.button > 0) return;
      if (optionsRef.current.shouldStart && !optionsRef.current.shouldStart(e)) return;

      const el = e.currentTarget;
      // Interrupt any running settle animation at its live presentation value
      const live = getPresentationTransform(el);
      const liveOffset = axis === "y" ? live.y : live.x;
      const currentSpringVal = springRef.current?.isRunning
        ? springRef.current.value
        : liveOffset;

      springRef.current?.stop();

      const rect = el.getBoundingClientRect();
      const grabOffset = axis === "y" ? e.clientY - rect.top : e.clientX - rect.left;

      dragState.current.active = true;
      dragState.current.committed = false;
      dragState.current.pointerId = e.pointerId;
      dragState.current.startClientX = e.clientX;
      dragState.current.startClientY = e.clientY;
      dragState.current.startOffset = currentSpringVal;
      dragState.current.grabOffset = grabOffset;
      dragState.current.tracker.reset(e.clientX, e.clientY);
    },
    [axis, enabled]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const st = dragState.current;
      if (!st.active || st.pointerId !== e.pointerId) return;

      const dx = e.clientX - st.startClientX;
      const dy = e.clientY - st.startClientY;
      const primaryDelta = axis === "y" ? dy : dx;
      const crossDelta = axis === "y" ? dx : dy;

      if (!st.committed) {
        if (Math.abs(primaryDelta) < threshold && Math.abs(crossDelta) < threshold) {
          return;
        }
        // Cancel if user clearly intended orthogonal scroll/gesture
        if (Math.abs(crossDelta) > Math.abs(primaryDelta) * 1.25) {
          st.active = false;
          return;
        }
        st.committed = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore if capture unavailable
        }
      }

      st.tracker.addSample(e.clientX, e.clientY);
      const rawOffset = st.startOffset + primaryDelta;
      const clamped = rubberbandClamp(
        rawOffset,
        minOffset,
        maxOffset,
        rubberbandDimension
      );
      springRef.current?.jump(clamped, 0);
      optionsRef.current.onOffsetChange(clamped, 0, true);
    },
    [axis, maxOffset, minOffset, rubberbandDimension, threshold]
  );

  const finishDrag = useCallback(
    (e: React.PointerEvent<HTMLElement>, cancelled: boolean) => {
      const st = dragState.current;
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

      const { vx, vy } = cancelled ? { vx: 0, vy: 0 } : st.tracker.getVelocity();
      const releaseVel = axis === "y" ? vy : vx;
      const currentVal = springRef.current?.value ?? 0;
      const projected = currentVal + project(releaseVel, decelerationRate);
      const snaps = optionsRef.current.snapPoints ?? [0, maxOffset];
      const chosenTarget = nearestSnapPoint(projected, snaps);

      if (chosenTarget > 0 && optionsRef.current.onDismiss) {
        const dismissEndpoint = Math.max(chosenTarget, maxOffset);
        springRef.current?.setTarget(dismissEndpoint, {
          ...APPLE_SPRINGS.sheet,
          velocity: releaseVel,
          onComplete: () => {
            optionsRef.current.onDismissComplete?.();
          },
        });
        optionsRef.current.onDismiss(releaseVel);
        return;
      }

      springRef.current?.setTarget(chosenTarget, {
        ...APPLE_SPRINGS.sheet,
        velocity: releaseVel,
        onComplete: undefined,
      });
    },
    [axis, decelerationRate, maxOffset]
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent<HTMLElement>) => finishDrag(e, false),
    [finishDrag]
  );

  const onPointerCancel = useCallback(
    (e: React.PointerEvent<HTMLElement>) => finishDrag(e, true),
    [finishDrag]
  );

  return {
    spring: springRef.current,
    bind: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
    },
  };
}
