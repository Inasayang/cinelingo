import React, { useCallback } from "react";
import { motion } from "motion/react";
import { Keyboard, X } from "lucide-react";
import { useI18n } from "../../i18n";
import { useAppStore } from "../../stores/appStore";
import { EASE_OUT_EXPO_TUPLE } from "../../utils/motion";
import { AnimatedModal } from "../ui/AnimatedPrimitives";

export const ShortcutsModal: React.FC = React.memo(() => {
  const show = useAppStore((s) => s.showShortcutsModal);
  const setShow = useAppStore((s) => s.setShowShortcutsModal);
  const handleClose = useCallback(() => setShow(false), [setShow]);

  return (
    <AnimatedModal
      open={show}
      onClose={handleClose}
      maxWidthClass="max-w-md"
    >
      <ShortcutsModalContent onClose={handleClose} />
    </AnimatedModal>
  );
});

const ShortcutsModalContent: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useI18n();

  const shortcuts = [
    { id: "space", key: "Space", desc: t("shortcuts.space") },
    { id: "seek", key: "← / →", desc: t("shortcuts.seek") },
    { id: "prevNext", key: "↑ / ↓", desc: t("shortcuts.prevNext") },
    { id: "replay", key: "R", desc: t("shortcuts.replay") },
    { id: "loop", key: "L", desc: t("shortcuts.loop") },
    {
      id: "doubleClick",
      key: t("shortcuts.doubleClickKey"),
      desc: t("shortcuts.doubleClick"),
    },
  ];

  return (
    <>
      <div className="flex items-center justify-between border-b border-charcoal/12 px-5 py-3.5 dark:border-muted/30">
        <div className="flex items-center gap-2 text-sm font-semibold text-black dark:text-white">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-mint/20 text-charcoal ring-1 ring-mint/40 dark:bg-mint/15 dark:text-mint dark:ring-mint/30">
            <Keyboard className="h-4 w-4" />
          </span>
          {t("shortcuts.title")}
        </div>
        <button
          onClick={onClose}
          className="rounded-lg p-1 text-muted transition hover:bg-charcoal/8 hover:text-black active:scale-95 dark:text-white/65 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="divide-y divide-charcoal/10 p-4 dark:divide-muted/25">
        {shortcuts.map((item, idx) => (
          <motion.div
            key={item.id}
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{
              duration: 0.22,
              delay: idx * 0.035,
              ease: EASE_OUT_EXPO_TUPLE,
            }}
            className="flex items-center justify-between py-2.5 text-xs"
          >
            <span className="text-muted dark:text-white/75">{item.desc}</span>
            <kbd className="rounded-md border border-charcoal/15 bg-charcoal/[0.04] px-2.5 py-1 font-mono text-[11px] font-medium text-charcoal shadow-[0_1px_0_rgba(56,56,56,0.12)] dark:border-muted/40 dark:bg-black/60 dark:text-mint dark:shadow-[0_1px_0_rgba(255,255,255,0.08)]">
              {item.key}
            </kbd>
          </motion.div>
        ))}
      </div>
    </>
  );
};
