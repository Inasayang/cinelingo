import React from "react";
import { Keyboard, X } from "lucide-react";
import { useAppStore } from "../../stores/appStore";

const SHORTCUTS = [
  { key: "Space", desc: "播放 / 暂停视频" },
  { key: "← / →", desc: "快退 / 快进 3 秒" },
  { key: "↑ / ↓", desc: "跳转到上一句 / 下一句字幕" },
  { key: "R", desc: "立即重播当前句" },
  { key: "L", desc: "开启 / 关闭单句循环（支持跟读停顿）" },
  { key: "双击字幕", desc: "行内编辑并保存错别字校对" },
];

export const ShortcutsModal: React.FC = () => {
  const show = useAppStore((s) => s.showShortcutsModal);
  const setShow = useAppStore((s) => s.setShowShortcutsModal);

  if (!show) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Keyboard className="h-4 w-4 text-indigo-400" />
            精听快捷键说明
          </div>
          <button
            onClick={() => setShow(false)}
            className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="divide-y divide-zinc-800/70 p-4">
          {SHORTCUTS.map((item) => (
            <div key={item.key} className="flex items-center justify-between py-2.5 text-xs">
              <span className="text-zinc-300">{item.desc}</span>
              <kbd className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-indigo-300">
                {item.key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
