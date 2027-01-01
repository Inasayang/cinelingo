import React from "react";
import {
  FolderSync,
  Gauge,
  Languages,
  Layers,
  Subtitles,
} from "lucide-react";
import type { SiteCopy } from "../data/i18n";

interface FeatureBentoProps {
  copy: SiteCopy["features"];
}

const FEATURE_ICONS = [Layers, Languages, Gauge, Subtitles, FolderSync];

export const FeatureBento: React.FC<FeatureBentoProps> = ({ copy }) => {
  return (
    <section id="features" className="py-16 sm:py-24">
      <div className="mx-auto max-w-[1060px] px-4 sm:px-6">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-[#85858d] dark:text-[#8b8b94]">
            {copy.kicker}
          </p>
          <h2 className="mt-2 font-serif text-[clamp(1.85rem,3.4vw,2.75rem)] font-normal leading-[1.15] tracking-[-0.02em] text-[#1c1c21] dark:text-[#ededf1]">
            <span>{copy.sectionTitlePrimary}</span>
            <span className="text-[#85858d] dark:text-[#8b8b94]">
              {" "}
              {copy.sectionTitleMuted}
            </span>
          </h2>
          <p className="mt-3 text-[15px] leading-relaxed text-[#4b4b53] dark:text-[#b4b4bd]">
            {copy.sectionDesc}
          </p>
        </div>

        {/* Alma-style clean white card grid: row 1 (2+1), row 2 (1+1+1) */}
        <div className="mt-9 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {copy.items.map((item, index) => {
            const Icon = FEATURE_ICONS[index % FEATURE_ICONS.length];
            const spanClass = index === 0 ? "lg:col-span-2" : "lg:col-span-1";

            return (
              <article
                key={item.num}
                className={`flex flex-col justify-between rounded-[14px] border border-[#e3e3e8] bg-white p-6 sm:p-7 dark:border-[#2e2e36] dark:bg-[#222227] ${spanClass}`}
              >
                <div>
                  <div className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-[#f1f1f4] text-[#4b4b53] dark:bg-[#2c2c34] dark:text-[#b4b4bd]">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <h3 className="mt-5 text-[16px] font-semibold tracking-tight text-[#1c1c21] dark:text-[#ededf1]">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#4b4b53] dark:text-[#a6a6b0]">
                    {item.summary}
                  </p>
                </div>

                <p className="mt-4 border-t border-[#ececf0] pt-4 text-[13px] leading-relaxed text-[#85858d] dark:border-[#2e2e36] dark:text-[#8b8b94]">
                  {item.detail}
                </p>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
};
