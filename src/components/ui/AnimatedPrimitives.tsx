import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronDown } from "lucide-react";
import {
  SPRING_SNAPPY,
  TRANSITION_DROPDOWN,
  TRANSITION_MODAL,
  TRANSITION_PANEL,
} from "../../utils/motion";

/**
 * Animated modal shell inspired by imskyleen/animate-ui + Liquid Glass backdrop.
 * Handles Escape key, click-outside dismissal, and smooth spring enter/exit.
 */
interface AnimatedModalProps {
  open: boolean;
  onClose: () => void;
  maxWidthClass?: string;
  className?: string;
  children: React.ReactNode;
}

export const AnimatedModal: React.FC<AnimatedModalProps> = ({
  open,
  onClose,
  maxWidthClass = "max-w-2xl",
  className = "",
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="animated-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-md dark:bg-black/72"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              onClose();
            }
          }}
        >
          <motion.div
            key="animated-modal-panel"
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={TRANSITION_MODAL}
            className={`liquid-glass-modal flex w-full ${maxWidthClass} flex-col overflow-hidden rounded-2xl border border-charcoal/15 dark:border-muted/35 ${className}`}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

/**
 * Shared-element spring-sliding segmented control / tab bar inspired by imskyleen/animate-ui.
 */
export interface SlidingTabOption<T extends string | number> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  title?: string;
}

interface SlidingTabsProps<T extends string | number> {
  layoutId: string;
  options: SlidingTabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  buttonClassName?: string;
  activePillClassName?: string;
  gridColsClass?: string;
}

export function SlidingTabs<T extends string | number>({
  layoutId,
  options,
  value,
  onChange,
  className = "",
  buttonClassName = "",
  activePillClassName = "bg-mint shadow-xs shadow-mint/30",
  gridColsClass,
}: SlidingTabsProps<T>) {
  return (
    <div
      className={`relative ${
        gridColsClass ? `grid ${gridColsClass}` : "inline-flex flex-wrap items-center"
      } gap-1 rounded-xl border border-charcoal/15 bg-charcoal/[0.04] p-1 dark:border-muted/30 dark:bg-black/60 ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            title={opt.title}
            onClick={() => onChange(opt.value)}
            className={`relative z-10 inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 ${
              active
                ? "text-black font-semibold"
                : "text-muted hover:text-charcoal dark:text-white/65 dark:hover:text-white"
            } ${buttonClassName}`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={SPRING_SNAPPY}
                className={`absolute inset-0 -z-10 rounded-lg ${activePillClassName}`}
              />
            )}
            {opt.icon}
            <span className="truncate">{opt.label}</span>
            {opt.badge !== undefined && (
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] transition-colors ${
                  active
                    ? "bg-black/15 text-black"
                    : "bg-charcoal/10 text-muted dark:bg-charcoal dark:text-white/70"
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

/**
 * Smooth height + opacity collapsible wrapper (for panels, confirmation banners, notices).
 */
interface AnimatedCollapseProps {
  open: boolean;
  className?: string;
  children: React.ReactNode;
}

export const AnimatedCollapse: React.FC<AnimatedCollapseProps> = ({
  open,
  className = "",
  children,
}) => (
  <AnimatePresence initial={false}>
    {open && (
      <motion.div
        initial={{ height: 0, opacity: 0 }}
        animate={{ height: "auto", opacity: 1 }}
        exit={{ height: 0, opacity: 0 }}
        transition={TRANSITION_PANEL}
        className={`overflow-hidden ${className}`}
      >
        {children}
      </motion.div>
    )}
  </AnimatePresence>
);

/**
 * Spring-animated dropdown popover with automatic click-outside & Escape close.
 */
interface AnimatedDropdownProps {
  open: boolean;
  onClose: () => void;
  align?: "left" | "right";
  className?: string;
  children: React.ReactNode;
}

export const AnimatedDropdown: React.FC<AnimatedDropdownProps> = ({
  open,
  onClose,
  align = "right",
  className = "",
  children,
}) => {
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    maxHeight: number;
    openUp: boolean;
  } | null>(null);

  const updatePosition = useCallback(() => {
    const parent = anchorRef.current?.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const margin = 8;
    const gap = 6;

    const measuredWidth = menuRef.current?.offsetWidth || 300;
    const measuredHeight = menuRef.current?.offsetHeight || 220;

    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUp = spaceBelow < Math.min(measuredHeight, 220) && spaceAbove > spaceBelow;

    let left = align === "right" ? rect.right - measuredWidth : rect.left;
    if (left + measuredWidth > window.innerWidth - margin) {
      left = window.innerWidth - margin - measuredWidth;
    }
    if (left < margin) {
      left = margin;
    }

    const maxHeight = Math.max(120, Math.min(window.innerHeight - margin * 2, (openUp ? spaceAbove : spaceBelow) - gap));
    const top = openUp ? rect.top - gap : rect.bottom + gap;
    setCoords({ top, left, maxHeight, openUp });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = window.requestAnimationFrame(updatePosition);
    return () => window.cancelAnimationFrame(raf);
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onResizeOrScroll = () => updatePosition();
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (anchorRef.current?.parentElement?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      if (target instanceof Element && target.closest("[role=listbox]")) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("resize", onResizeOrScroll);
    window.addEventListener("scroll", onResizeOrScroll, true);
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("resize", onResizeOrScroll);
      window.removeEventListener("scroll", onResizeOrScroll, true);
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose, updatePosition]);

  return (
    <>
      <span ref={anchorRef} aria-hidden="true" className="hidden" />
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && coords && (
              <motion.div
                ref={menuRef}
                initial={{ opacity: 0, scale: 0.96, y: coords.openUp ? 4 : -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, y: coords.openUp ? 4 : -4 }}
                transition={TRANSITION_DROPDOWN}
                style={{
                  position: "fixed",
                  top: coords.openUp ? undefined : coords.top,
                  bottom: coords.openUp ? window.innerHeight - coords.top : undefined,
                  left: coords.left,
                  maxWidth: "calc(100vw - 16px)",
                  maxHeight: coords.maxHeight,
                  transformOrigin: coords.openUp
                    ? align === "right" ? "bottom right" : "bottom left"
                    : align === "right" ? "top right" : "top left",
                }}
                className={`liquid-glass-modal z-[70] overflow-y-auto rounded-xl border border-charcoal/15 p-1.5 dark:border-muted/35 ${className}`}
              >
                {children}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
};

/**
 * Portal-rendered Liquid Glass + spring-animated Select component replacing native <select>.
 * Supports flat options or categorized groups, automatic viewport flip/clamping,
 * and full keyboard navigation (ArrowUp/Down, Enter, Escape, Home/End).
 */
export interface AnimatedSelectOption<T extends string | number> {
  value: T;
  label: string;
  /** Optional secondary badge or metadata shown on the right of the menu row */
  meta?: React.ReactNode;
  /** Optional status indicator icon/node shown on the left of the menu row */
  leading?: React.ReactNode;
  /** Optional compact display label for the trigger button (defaults to label) */
  triggerLabel?: string;
  disabled?: boolean;
}

export interface AnimatedSelectGroup<T extends string | number> {
  key: string;
  label: string;
  options: AnimatedSelectOption<T>[];
}

interface AnimatedSelectProps<T extends string | number> {
  value: T;
  onChange: (value: T) => void;
  options?: AnimatedSelectOption<T>[];
  groups?: AnimatedSelectGroup<T>[];
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
  leadingIcon?: React.ReactNode;
  placement?: "auto" | "top" | "bottom";
  align?: "left" | "right";
  className?: string;
  triggerClassName?: string;
  menuClassName?: string;
  menuMinWidth?: number;
}

export function AnimatedSelect<T extends string | number>({
  value,
  onChange,
  options,
  groups,
  disabled = false,
  title,
  ariaLabel,
  leadingIcon,
  placement = "auto",
  align = "left",
  className = "",
  triggerClassName = "",
  menuClassName = "",
  menuMinWidth,
}: AnimatedSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    minWidth: number;
    maxHeight: number;
    openUp: boolean;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const flatOptions = useMemo<AnimatedSelectOption<T>[]>(() => {
    if (groups && groups.length > 0) {
      return groups.flatMap((g) => g.options);
    }
    return options ?? [];
  }, [groups, options]);

  const selectedOption = useMemo(
    () => flatOptions.find((o) => o.value === value) ?? flatOptions[0],
    [flatOptions, value]
  );

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const margin = 8;
    const gap = 6;
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const estimatedHeight = Math.min(320, Math.max(140, flatOptions.length * 36 + (groups?.length ?? 0) * 28));

    const openUp =
      placement === "top"
        ? true
        : placement === "bottom"
          ? false
          : spaceBelow < Math.min(estimatedHeight, 220) && spaceAbove > spaceBelow;

    const minWidth = Math.max(rect.width, menuMinWidth ?? 0);
    const maxWidth = window.innerWidth - margin * 2;
    const effectiveWidth = Math.min(minWidth, maxWidth);

    let left = align === "right" ? rect.right - effectiveWidth : rect.left;
    if (left + effectiveWidth > window.innerWidth - margin) {
      left = window.innerWidth - margin - effectiveWidth;
    }
    if (left < margin) {
      left = margin;
    }

    const maxHeight = Math.max(
      120,
      Math.min(340, (openUp ? spaceAbove : spaceBelow) - gap)
    );
    const top = openUp ? rect.top - gap : rect.bottom + gap;

    setCoords({
      top,
      left,
      minWidth: effectiveWidth,
      maxHeight,
      openUp,
    });
  }, [align, flatOptions.length, groups?.length, menuMinWidth, placement]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const idx = flatOptions.findIndex((o) => o.value === value);
    setHighlightedIndex(idx >= 0 ? idx : 0);
  }, [open, updatePosition, flatOptions, value]);

  useEffect(() => {
    if (!open) return;
    const onResizeOrScroll = () => updatePosition();
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlightedIndex((prev) => {
          if (flatOptions.length === 0) return -1;
          return (prev + 1 + flatOptions.length) % flatOptions.length;
        });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlightedIndex((prev) => {
          if (flatOptions.length === 0) return -1;
          return (prev - 1 + flatOptions.length) % flatOptions.length;
        });
      } else if (e.key === "Home") {
        e.preventDefault();
        if (flatOptions.length > 0) setHighlightedIndex(0);
      } else if (e.key === "End") {
        e.preventDefault();
        if (flatOptions.length > 0) setHighlightedIndex(flatOptions.length - 1);
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const opt = flatOptions[highlightedIndex];
        if (opt && !opt.disabled) {
          onChange(opt.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };

    window.addEventListener("resize", onResizeOrScroll);
    window.addEventListener("scroll", onResizeOrScroll, true);
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("resize", onResizeOrScroll);
      window.removeEventListener("scroll", onResizeOrScroll, true);
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, flatOptions, highlightedIndex, onChange, updatePosition]);

  // Close if disabled becomes true while open
  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  const selectOption = (opt: AnimatedSelectOption<T>) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  let runningFlatIndex = -1;

  const renderOptionRow = (opt: AnimatedSelectOption<T>) => {
    runningFlatIndex += 1;
    const idx = runningFlatIndex;
    const isSelected = opt.value === value;
    const isHighlighted = idx === highlightedIndex;

    return (
      <button
        key={String(opt.value)}
        type="button"
        role="option"
        aria-selected={isSelected}
        disabled={opt.disabled}
        onMouseEnter={() => setHighlightedIndex(idx)}
        onClick={() => selectOption(opt)}
        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors duration-100 disabled:cursor-not-allowed disabled:opacity-40 ${
          isSelected
            ? "bg-mint/20 font-medium text-black dark:bg-mint/20 dark:text-mint"
            : isHighlighted
              ? "bg-charcoal/[0.06] text-black dark:bg-white/10 dark:text-white"
              : "text-charcoal dark:text-white/85"
        }`}
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          {opt.leading && <span className="shrink-0">{opt.leading}</span>}
          <span className="truncate">{opt.label}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {opt.meta && (
            <span className="text-[10px] text-muted dark:text-white/55">
              {opt.meta}
            </span>
          )}
          <Check
            className={`h-3.5 w-3.5 shrink-0 text-charcoal transition-opacity duration-150 dark:text-mint ${
              isSelected ? "opacity-100" : "opacity-0"
            }`}
          />
        </span>
      </button>
    );
  };

  return (
    <div className={`relative inline-flex ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={`inline-flex w-full items-center justify-between gap-1.5 rounded-lg border border-charcoal/20 bg-white px-2.5 py-1.5 text-xs font-medium text-charcoal shadow-2xs outline-none transition duration-150 hover:border-charcoal/40 hover:bg-white focus-visible:border-mint focus-visible:ring-2 focus-visible:ring-mint/35 disabled:cursor-not-allowed disabled:opacity-50 dark:border-muted/40 dark:bg-charcoal/60 dark:text-white dark:hover:border-muted/70 dark:hover:bg-charcoal/80 ${
          open
            ? "border-mint ring-2 ring-mint/30 dark:border-mint dark:ring-mint/30"
            : ""
        } ${triggerClassName}`}
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          {leadingIcon && <span className="shrink-0">{leadingIcon}</span>}
          {selectedOption?.leading && (
            <span className="shrink-0">{selectedOption.leading}</span>
          )}
          <span className="truncate">
            {selectedOption?.triggerLabel ?? selectedOption?.label ?? ""}
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-muted transition-transform duration-200 dark:text-white/55 ${
            open ? "rotate-180 text-charcoal dark:text-mint" : ""
          }`}
        />
      </button>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && coords && (
              <motion.div
                ref={menuRef}
                role="listbox"
                initial={{
                  opacity: 0,
                  scale: 0.96,
                  y: coords.openUp ? 6 : -6,
                }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{
                  opacity: 0,
                  scale: 0.97,
                  y: coords.openUp ? 4 : -4,
                }}
                transition={TRANSITION_DROPDOWN}
                style={{
                  position: "fixed",
                  top: coords.openUp ? undefined : coords.top,
                  bottom: coords.openUp ? window.innerHeight - coords.top : undefined,
                  left: coords.left,
                  minWidth: coords.minWidth,
                  maxWidth: "calc(100vw - 16px)",
                  maxHeight: coords.maxHeight,
                  transformOrigin: coords.openUp ? "bottom center" : "top center",
                }}
                className={`liquid-glass-modal z-[80] overflow-y-auto rounded-xl border border-charcoal/15 p-1.5 dark:border-muted/35 ${menuClassName}`}
              >
                {groups && groups.length > 0 ? (
                  <div className="space-y-1.5">
                    {groups.map((group, gi) => (
                      <div key={group.key}>
                        {gi > 0 && (
                          <div className="mx-1.5 my-1 h-px bg-charcoal/10 dark:bg-muted/30" />
                        )}
                        <div className="px-2.5 py-1 text-[10px] font-semibold tracking-wider text-muted uppercase dark:text-white/50">
                          {group.label}
                        </div>
                        <div className="space-y-0.5">
                          {group.options.map(renderOptionRow)}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    {flatOptions.map(renderOptionRow)}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
