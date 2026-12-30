import BezierEasing from "bezier-easing";
import type { Transition } from "motion/react";

/**
 * Precision cubic-bezier tuples inspired by gre/bezier-easing & Apple HIG motion.
 */
export const EASE_OUT_EXPO_TUPLE = [0.16, 1, 0.3, 1] as const;
export const EASE_OUT_QUINT_TUPLE = [0.22, 1, 0.36, 1] as const;
export const EASE_IN_OUT_CUBIC_TUPLE = [0.65, 0, 0.35, 1] as const;
export const EASE_SWIFT_OUT_TUPLE = [0.19, 1, 0.22, 1] as const;

/**
 * JS-callable bezier easing functions powered by gre/bezier-easing.
 */
export const easeOutExpo = BezierEasing(...EASE_OUT_EXPO_TUPLE);
export const easeOutQuint = BezierEasing(...EASE_OUT_QUINT_TUPLE);
export const easeInOutCubic = BezierEasing(...EASE_IN_OUT_CUBIC_TUPLE);
export const easeSwiftOut = BezierEasing(...EASE_SWIFT_OUT_TUPLE);

export function createBezierEase(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): (t: number) => number {
  return BezierEasing(x1, y1, x2, y2);
}

/**
 * Motion (Framer Motion) transition presets for Animate UI / Magic UI components.
 */
export const SPRING_SNAPPY: Transition = {
  type: "spring",
  stiffness: 460,
  damping: 34,
  mass: 0.75,
};

export const SPRING_GENTLE: Transition = {
  type: "spring",
  stiffness: 300,
  damping: 28,
  mass: 0.85,
};

export const TRANSITION_MODAL: Transition = {
  duration: 0.26,
  ease: EASE_OUT_EXPO_TUPLE,
};

export const TRANSITION_DROPDOWN: Transition = {
  duration: 0.18,
  ease: EASE_OUT_EXPO_TUPLE,
};

export const TRANSITION_PANEL: Transition = {
  duration: 0.24,
  ease: EASE_OUT_QUINT_TUPLE,
};

export const TRANSITION_FAST: Transition = {
  duration: 0.16,
  ease: EASE_OUT_QUINT_TUPLE,
};

/**
 * Smooth requestAnimationFrame numeric interpolator using gre/bezier-easing.
 * Returns a cancel function.
 */
export function animateValue(options: {
  from: number;
  to: number;
  durationMs?: number;
  easing?: (t: number) => number;
  onUpdate: (value: number) => void;
  onComplete?: () => void;
}): () => void {
  const {
    from,
    to,
    durationMs = 360,
    easing = easeOutExpo,
    onUpdate,
    onComplete,
  } = options;

  if (durationMs <= 0 || Math.abs(to - from) < 1e-6) {
    onUpdate(to);
    onComplete?.();
    return () => {};
  }

  let rafId = 0;
  let cancelled = false;
  const start = performance.now();

  const tick = (now: number) => {
    if (cancelled) return;
    const raw = Math.min(1, Math.max(0, (now - start) / durationMs));
    const eased = easing(raw);
    onUpdate(from + (to - from) * eased);
    if (raw < 1) {
      rafId = window.requestAnimationFrame(tick);
    } else {
      onUpdate(to);
      onComplete?.();
    }
  };

  rafId = window.requestAnimationFrame(tick);

  return () => {
    cancelled = true;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
    }
  };
}
