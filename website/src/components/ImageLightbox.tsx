import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import {
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { SiteCopy } from "../data/i18n";

export interface LightboxImageItem {
  src: string;
  label: string;
  caption: string;
}

interface ImageLightboxProps {
  items: LightboxImageItem[];
  activeIndex: number | null;
  copy: SiteCopy["lightbox"];
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
}

const ZOOM_LEVELS = [1, 1.5, 2] as const;
const EASE_OUT_EXPO = [0.22, 1, 0.36, 1] as const;

function computeFittedWidth(
  viewportW: number,
  viewportH: number,
  aspectRatio: number
): number {
  const maxW = Math.max(320, viewportW - 64);
  const maxH = Math.max(240, viewportH - 160);
  return Math.round(Math.min(maxW, maxH * aspectRatio));
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  items,
  activeIndex,
  copy,
  onChangeIndex,
  onClose,
}) => {
  const [zoomStep, setZoomStep] = useState<number>(0);
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const [aspectRatio, setAspectRatio] = useState<number>(16 / 9);
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 1440,
    h: typeof window !== "undefined" ? window.innerHeight : 900,
  }));

  const isOpen = activeIndex !== null && items[activeIndex] !== undefined;
  const activeItem = isOpen ? items[activeIndex] : null;

  useEffect(() => {
    setZoomStep(0);
  }, [activeIndex]);

  useEffect(() => {
    if (!isOpen) return;
    const handleResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [isOpen]);

  const goPrev = useCallback(() => {
    if (activeIndex === null) return;
    setSlideDir(-1);
    onChangeIndex((activeIndex - 1 + items.length) % items.length);
  }, [activeIndex, items.length, onChangeIndex]);

  const goNext = useCallback(() => {
    if (activeIndex === null) return;
    setSlideDir(1);
    onChangeIndex((activeIndex + 1) % items.length);
  }, [activeIndex, items.length, onChangeIndex]);

  useEffect(() => {
    if (!isOpen || activeIndex === null) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        goPrev();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        goNext();
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setZoomStep((s) => Math.min(ZOOM_LEVELS.length - 1, s + 1));
      } else if (event.key === "-") {
        event.preventDefault();
        setZoomStep((s) => Math.max(0, s - 1));
      } else if (event.key === "0") {
        event.preventDefault();
        setZoomStep(0);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, activeIndex, goPrev, goNext, onClose]);

  const zoomMultiplier = ZOOM_LEVELS[zoomStep];
  const zoomPercent = Math.round(zoomMultiplier * 100);
  const fittedWidth = computeFittedWidth(viewport.w, viewport.h, aspectRatio);
  const targetWidth = Math.round(fittedWidth * zoomMultiplier);

  const cycleZoom = () =>
    setZoomStep((s) => (s + 1 >= ZOOM_LEVELS.length ? 0 : s + 1));

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {isOpen && activeIndex !== null && activeItem && (
          <motion.div
            key="lightbox-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={activeItem.caption}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
            className="fixed inset-0 z-50 flex flex-col bg-black/85 backdrop-blur-md"
          >
            {/* Top Control Bar */}
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
              className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#141418]/90 px-4 py-3 text-white sm:px-6"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="shrink-0 font-mono text-xs text-[#9c9ca6] tabular-nums">
                  {activeIndex + 1} / {items.length}
                </span>
                <span className="truncate text-xs font-medium text-[#ededf1] sm:text-sm">
                  {activeItem.caption}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {items.length > 1 && (
                  <div className="mr-1 inline-flex items-center rounded-[8px] border border-white/15 bg-white/5 p-0.5">
                    <button
                      type="button"
                      onClick={goPrev}
                      aria-label={copy.prev}
                      title={copy.prev}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-[#d4d4dc] transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={goNext}
                      aria-label={copy.next}
                      title={copy.next}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-[#d4d4dc] transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                )}

                <div className="inline-flex items-center rounded-[8px] border border-white/15 bg-white/5 p-0.5">
                  <button
                    type="button"
                    onClick={() => setZoomStep((s) => Math.max(0, s - 1))}
                    disabled={zoomStep === 0}
                    aria-label={copy.zoomOut}
                    title={copy.zoomOut}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-[#d4d4dc] transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ZoomOut className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span className="min-w-12 text-center font-mono text-xs text-[#ededf1] tabular-nums">
                    {zoomPercent}%
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setZoomStep((s) =>
                        Math.min(ZOOM_LEVELS.length - 1, s + 1)
                      )
                    }
                    disabled={zoomStep === ZOOM_LEVELS.length - 1}
                    aria-label={copy.zoomIn}
                    title={copy.zoomIn}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-[#d4d4dc] transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ZoomIn className="h-4 w-4" aria-hidden="true" />
                  </button>
                  {zoomStep > 0 && (
                    <button
                      type="button"
                      onClick={() => setZoomStep(0)}
                      aria-label={copy.resetZoom}
                      title={copy.resetZoom}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-[#d4d4dc] transition-colors hover:bg-white/10 hover:text-white"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label={copy.close}
                  title={copy.close}
                  className="ml-1 inline-flex h-9 w-9 items-center justify-center rounded-[8px] border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </motion.div>

            {/* Scrollable Animated Image Stage */}
            <div
              className="flex flex-1 overflow-auto p-4 sm:p-6"
              onClick={(e) => {
                if (e.target === e.currentTarget) {
                  onClose();
                }
              }}
            >
              <div
                className="m-auto flex items-center justify-center"
                onClick={(e) => {
                  if (e.target === e.currentTarget) {
                    onClose();
                  }
                }}
              >
                <AnimatePresence mode="wait" initial={true}>
                  <motion.img
                    key={activeItem.src}
                    src={activeItem.src}
                    alt={activeItem.caption}
                    referrerPolicy="no-referrer"
                    onLoad={(e) => {
                      const el = e.currentTarget;
                      if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                        setAspectRatio(el.naturalWidth / el.naturalHeight);
                      }
                    }}
                    onClick={cycleZoom}
                    initial={{
                      opacity: 0,
                      scale: 0.92,
                      x: slideDir * 14,
                      width: fittedWidth,
                    }}
                    animate={{
                      opacity: 1,
                      scale: 1,
                      x: 0,
                      width: targetWidth,
                    }}
                    exit={{
                      opacity: 0,
                      scale: 0.95,
                      x: -slideDir * 14,
                      transition: { duration: 0.14, ease: EASE_OUT_EXPO },
                    }}
                    transition={{
                      opacity: { duration: 0.2, ease: EASE_OUT_EXPO },
                      scale: { duration: 0.26, ease: EASE_OUT_EXPO },
                      x: { duration: 0.22, ease: EASE_OUT_EXPO },
                      width: { duration: 0.28, ease: EASE_OUT_EXPO },
                    }}
                    className={`block h-auto max-w-none select-none rounded-[10px] shadow-2xl ${
                      zoomStep === ZOOM_LEVELS.length - 1
                        ? "cursor-zoom-out"
                        : "cursor-zoom-in"
                    }`}
                  />
                </AnimatePresence>
              </div>
            </div>

            {/* Quiet Bottom Hint Bar */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
              className="flex items-center justify-center border-t border-white/10 bg-[#141418]/90 px-4 py-2 text-xs text-[#9c9ca6]"
            >
              <span>{copy.hint}</span>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
};
