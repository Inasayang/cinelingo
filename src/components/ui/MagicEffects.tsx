import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { animateValue, easeOutExpo, EASE_OUT_EXPO_TUPLE } from "../../utils/motion";

/**
 * Mouse-reactive radial spotlight card inspired by DavidHDev/react-bits SpotlightCard.
 * Uses direct DOM style updates on mousemove so React never re-renders while hovering.
 */
interface SpotlightCardProps extends React.HTMLAttributes<HTMLDivElement> {
  spotlightColor?: string;
  children: React.ReactNode;
}

export const SpotlightCard: React.FC<SpotlightCardProps> = ({
  spotlightColor = "rgba(107, 107, 107, 0.1)",
  className = "",
  onMouseMove,
  onMouseLeave,
  children,
  ...rest
}) => {
  const glowRef = useRef<HTMLDivElement | null>(null);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (glowRef.current) {
        const rect = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        glowRef.current.style.opacity = "1";
        glowRef.current.style.background = `radial-gradient(280px circle at ${x}px ${y}px, ${spotlightColor}, transparent 70%)`;
      }
      onMouseMove?.(e);
    },
    [spotlightColor, onMouseMove]
  );

  const handleMouseLeave = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (glowRef.current) {
        glowRef.current.style.opacity = "0";
      }
      onMouseLeave?.(e);
    },
    [onMouseLeave]
  );

  return (
    <div
      {...rest}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`relative overflow-hidden ${className}`}
    >
      <div
        ref={glowRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-300"
      />
      <div className="relative z-10">{children}</div>
    </div>
  );
};

/**
 * Subtle neutral ambient backdrop for empty states (no color gradients or purple glow).
 */
export const AmbientStage: React.FC<{ className?: string }> = ({ className = "" }) => (
  <div
    aria-hidden="true"
    className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
  >
    <div className="animate-aurora-a absolute -top-24 -left-24 h-80 w-80 rounded-full bg-mint/10 blur-3xl dark:bg-mint/8" />
    <div className="animate-aurora-b absolute -right-24 -bottom-24 h-80 w-80 rounded-full bg-cream/25 blur-3xl dark:bg-charcoal/30" />
  </div>
);

/**
 * Blur-to-sharp entrance heading inspired by DavidHDev/react-bits BlurText.
 */
interface BlurTextProps {
  text: string;
  className?: string;
  as?: "h1" | "h2" | "h3" | "p" | "span";
}

export const BlurText: React.FC<BlurTextProps> = ({
  text,
  className = "",
  as = "h2",
}) => {
  const Component = motion[as];
  return (
    <Component
      initial={{ opacity: 0, filter: "blur(8px)", y: 6 }}
      animate={{ opacity: 1, filter: "blur(0px)", y: 0 }}
      transition={{ duration: 0.45, ease: EASE_OUT_EXPO_TUPLE }}
      className={className}
    >
      {text}
    </Component>
  );
};

/**
 * Monochrome rotating Border Beam inspired by magicuidesign/magicui BorderBeam.
 */
interface BorderBeamProps {
  durationSec?: number;
  color?: string;
  borderWidth?: number;
  className?: string;
}

export const BorderBeam: React.FC<BorderBeamProps> = ({
  durationSec = 5,
  color = "#5ADF9F",
  borderWidth = 1.5,
  className = "",
}) => (
  <div
    aria-hidden="true"
    style={
      {
        padding: `${borderWidth}px`,
        "--beam-duration": `${durationSec}s`,
        "--beam-color": color,
      } as React.CSSProperties
    }
    className={`magic-border-beam pointer-events-none absolute inset-0 rounded-[inherit] ${className}`}
  />
);

/**
 * Shimmer CTA button inspired by magicuidesign/magicui ShimmerButton (solid accent, no color gradient).
 */
interface ShimmerButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode;
}

export const ShimmerButton: React.FC<ShimmerButtonProps> = ({
  className = "",
  disabled,
  children,
  ...rest
}) => (
  <motion.button
    whileHover={disabled ? undefined : { y: -0.5 }}
    whileTap={disabled ? undefined : { scale: 0.97 }}
    disabled={disabled}
    {...(rest as React.ComponentProps<typeof motion.button>)}
    className={`group relative inline-flex items-center justify-center overflow-hidden bg-mint font-semibold text-black shadow-xs shadow-mint/25 transition-colors hover:bg-mint/85 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none ${className}`}
  >
    {!disabled && (
      <span
        aria-hidden="true"
        className="animate-shimmer-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-white/30 blur-xs"
      />
    )}
    <span className="relative z-10 inline-flex items-center gap-1.5">
      {children}
    </span>
  </motion.button>
);

/**
 * Smooth bezier-easing numeric ticker inspired by magicuidesign/magicui NumberTicker
 * + gre/bezier-easing.
 */
interface NumberTickerProps {
  value: number;
  suffix?: string;
  decimals?: number;
  durationMs?: number;
  className?: string;
}

export const NumberTicker: React.FC<NumberTickerProps> = ({
  value,
  suffix = "",
  decimals = 0,
  durationMs = 260,
  className = "",
}) => {
  const [display, setDisplay] = useState(value);
  const currentRef = useRef(value);

  useEffect(() => {
    const cancel = animateValue({
      from: currentRef.current,
      to: value,
      durationMs,
      easing: easeOutExpo,
      onUpdate: (v) => {
        currentRef.current = v;
        setDisplay(v);
      },
    });
    return cancel;
  }, [value, durationMs]);

  const formatted =
    decimals > 0 ? display.toFixed(decimals) : Math.round(display).toString();

  return (
    <span className={`tabular-nums ${className}`}>
      {formatted}
      {suffix}
    </span>
  );
};

/**
 * Animated progress bar with luminous shimmer sheen inspired by Magic UI.
 */
interface AnimatedProgressBarProps {
  /** 0 to 1 */
  progress: number;
  tone?: "mint" | "honey" | "coral";
  heightClass?: string;
  paused?: boolean;
  className?: string;
}

export const AnimatedProgressBar: React.FC<AnimatedProgressBarProps> = ({
  progress,
  tone = "mint",
  heightClass = "h-1.5",
  paused = false,
  className = "",
}) => {
  const pct = Math.max(3, Math.min(100, Math.round(progress * 100)));
  const fillClass =
    tone === "honey"
      ? "bg-honey"
      : tone === "coral"
        ? "bg-coral"
        : "bg-mint";

  return (
    <div
      className={`relative w-full overflow-hidden rounded-full bg-charcoal/12 dark:bg-charcoal/80 ${heightClass} ${className}`}
    >
      <div
        className={`relative h-full overflow-hidden rounded-full ${fillClass} transition-[width] duration-300 ease-out`}
        style={{ width: `${pct}%` }}
      >
        {!paused && pct < 100 && (
          <div
            aria-hidden="true"
            className="animate-progress-sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-white/35 blur-xs"
          />
        )}
      </div>
    </div>
  );
};
