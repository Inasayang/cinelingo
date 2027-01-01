import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useAppStore, type ToastItem } from "../../stores/appStore";
import { TRANSITION_MODAL } from "../../utils/motion";

const DEFAULT_DURATION_MS = 4200;

const ToastCard: React.FC<{ item: ToastItem; onDismiss: (id: number) => void }> = ({
  item,
  onDismiss,
}) => {
  const durationMs = item.durationMs ?? DEFAULT_DURATION_MS;
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(1);
  const remainingRef = useRef(durationMs);
  const lastTickRef = useRef<number>(Date.now());

  useEffect(() => {
    if (paused) return;
    lastTickRef.current = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const dt = now - lastTickRef.current;
      lastTickRef.current = now;
      remainingRef.current = Math.max(0, remainingRef.current - dt);
      setProgress(remainingRef.current / durationMs);
      if (remainingRef.current <= 0) {
        window.clearInterval(timer);
        onDismiss(item.id);
      }
    }, 40);
    return () => window.clearInterval(timer);
  }, [paused, durationMs, item.id, onDismiss]);

  const variant = item.variant ?? "success";
  const badgeClass =
    variant === "error"
      ? "bg-crimson/15 text-crimson dark:bg-crimson/20 dark:text-softred"
      : variant === "info"
        ? "bg-charcoal/10 text-charcoal dark:bg-white/12 dark:text-white"
        : "bg-mint text-black";
  const barClass =
    variant === "error"
      ? "bg-crimson dark:bg-softred"
      : variant === "info"
        ? "bg-muted dark:bg-white/45"
        : "bg-muted/55 dark:bg-mint/75";

  const Icon =
    variant === "error"
      ? AlertCircle
      : variant === "info"
        ? Info
        : CheckCircle2;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 18, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 10, scale: 0.96 }}
      transition={TRANSITION_MODAL}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onClick={() => onDismiss(item.id)}
      role="status"
      aria-live="polite"
      className="group liquid-glass-modal pointer-events-auto relative flex w-80 max-w-[calc(100vw-2rem)] cursor-pointer items-center gap-3 overflow-hidden rounded-[22px] border border-charcoal/15 px-3.5 py-2.5 shadow-lg transition-shadow hover:shadow-xl dark:border-muted/35"
    >
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${badgeClass}`}
      >
        <Icon className="h-4.5 w-4.5" />
      </div>

      <div className="min-w-0 flex-1 pr-3">
        <div className="truncate text-xs font-semibold tracking-tight text-black dark:text-white">
          {item.title}
        </div>
        {item.message && (
          <div className="mt-0.5 truncate text-[11px] text-muted dark:text-white/65">
            {item.message}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onDismiss(item.id);
        }}
        aria-label="Dismiss"
        className="absolute top-2 right-2 rounded-full p-0.5 text-muted/60 opacity-0 transition hover:bg-charcoal/10 hover:text-black focus:opacity-100 group-hover:opacity-100 dark:text-white/40 dark:hover:bg-white/10 dark:hover:text-white"
      >
        <X className="h-3 w-3" />
      </button>

      {/* Subtle bottom countdown progress bar */}
      <div className="pointer-events-none absolute right-0 bottom-0 left-0 h-[3px] bg-charcoal/[0.06] dark:bg-white/[0.06]">
        <div
          className={`h-full origin-left transition-[transform] duration-75 linear ${barClass}`}
          style={{ transform: `scaleX(${progress})` }}
        />
      </div>
    </motion.div>
  );
};

export const ToastHost: React.FC = () => {
  const toasts = useAppStore((s) => s.toasts);
  const dismissToast = useAppStore((s) => s.dismissToast);

  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-[90] flex flex-col items-end gap-2">
      <AnimatePresence mode="popLayout">
        {toasts.map((item) => (
          <ToastCard key={item.id} item={item} onDismiss={dismissToast} />
        ))}
      </AnimatePresence>
    </div>
  );
};
