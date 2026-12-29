import React from "react";
import { Keyboard, X } from "lucide-react";
import { useI18n } from "../../i18n";
import { useAppStore } from "../../stores/appStore";

export const ShortcutsModal: React.FC = () => {
  const { t } = useI18n();
  const show = useAppStore((s) => s.showShortcutsModal);
  const setShow = useAppStore((s) => s.setShowShortcutsModal);

  if (!show) return null;

  const shortcuts = [
    { id: "space", key: "Space", desc: t("shortcuts.space") },
    { id: "seek", key: "← / →", desc: t("shortcuts.seek") },
    { id: "prevNext", key: "↑ / ↓", desc: t("shortcuts.prevNext") },
    { id: "replay", key: "R", desc: t("shortcuts.replay") },
    { id: "loop", key: "L", desc: t("shortcuts.loop") },
    { id: "doubleClick", key: t("shortcuts.doubleClickKey"), desc: t("shortcuts.doubleClick") },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm dark:bg-black/70">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white text-zinc-900 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3.5 dark:border-zinc-800">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            <Keyboard className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            {t("shortcuts.title")}
          </div>
          <button
            onClick={() => setShow(false)}
            className="rounded-lg p-1 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="divide-y divide-zinc-200/80 p-4 dark:divide-zinc-800/70">
          {shortcuts.map((item) => (
            <div key={item.id} className="flex items-center justify-between py-2.5 text-xs">
              <span className="text-zinc-600 dark:text-zinc-300">{item.desc}</span>
              <kbd className="rounded-md border border-zinc-200 bg-zinc-100 px-2 py-1 font-mono text-[11px] text-indigo-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-indigo-300">
                {item.key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
