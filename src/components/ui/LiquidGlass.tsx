import React, { useCallback, useRef } from "react";

/**
 * Shared SVG filter definitions inspired by rdev/liquid-glass-react.
 * Mount once at the app root; provides subtle optical refraction for glass pills/overlays.
 */
export const LiquidGlassDefs: React.FC = () => (
  <svg
    aria-hidden="true"
    className="pointer-events-none fixed h-0 w-0 overflow-hidden"
    width="0"
    height="0"
  >
    <defs>
      <filter
        id="cinelingo-liquid-glass"
        x="-10%"
        y="-10%"
        width="120%"
        height="120%"
        colorInterpolationFilters="sRGB"
      >
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.015 0.015"
          numOctaves="2"
          seed="7"
          result="noise"
        />
        <feGaussianBlur in="noise" stdDeviation="1.5" result="softNoise" />
        <feDisplacementMap
          in="SourceGraphic"
          in2="softNoise"
          scale="3"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>
    </defs>
  </svg>
);

export type LiquidGlassVariant = "header" | "panel" | "modal" | "subtitle" | "pill";

interface LiquidGlassSurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: LiquidGlassVariant;
  /** Enables cursor-reactive specular sheen over the glass surface */
  interactive?: boolean;
  children: React.ReactNode;
}

const VARIANT_CLASS: Record<LiquidGlassVariant, string> = {
  header: "liquid-glass-header",
  panel: "liquid-glass-panel",
  modal: "liquid-glass-modal",
  subtitle: "liquid-glass-subtitle",
  pill: "liquid-glass-pill",
};

/**
 * Tactile Liquid Glass container combining frosted refraction, specular rim highlights,
 * and optional mouse-following optical sheen.
 */
export const LiquidGlassSurface: React.FC<LiquidGlassSurfaceProps> = ({
  variant = "panel",
  interactive = false,
  className = "",
  onMouseMove,
  onMouseLeave,
  children,
  ...rest
}) => {
  const sheenRef = useRef<HTMLDivElement | null>(null);

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (interactive && sheenRef.current) {
        const rect = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        sheenRef.current.style.opacity = "1";
        sheenRef.current.style.background = `radial-gradient(240px circle at ${x}px ${y}px, rgba(255, 255, 255, 0.16), transparent 65%)`;
      }
      onMouseMove?.(e);
    },
    [interactive, onMouseMove]
  );

  const handleMouseLeave = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (interactive && sheenRef.current) {
        sheenRef.current.style.opacity = "0";
      }
      onMouseLeave?.(e);
    },
    [interactive, onMouseLeave]
  );

  return (
    <div
      {...rest}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`relative ${VARIANT_CLASS[variant]} ${className}`}
    >
      {interactive && (
        <div
          ref={sheenRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-300"
        />
      )}
      {children}
    </div>
  );
};
