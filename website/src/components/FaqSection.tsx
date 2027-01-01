import React, { useState } from "react";
import { ChevronDown } from "lucide-react";
import type { SiteCopy } from "../data/i18n";

interface FaqSectionProps {
  copy: SiteCopy["faq"];
}

export const FaqSection: React.FC<FaqSectionProps> = ({ copy }) => {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section id="faq" className="py-16 sm:py-24">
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
        </div>

        {/* Alma-style clean divided white accordion card */}
        <div className="mt-8 overflow-hidden rounded-[14px] border border-[#e3e3e8] bg-white divide-y divide-[#ececf0] dark:border-[#2e2e36] dark:bg-[#222227] dark:divide-[#2e2e36]">
          {copy.items.map((item, idx) => {
            const expanded = openIndex === idx;
            return (
              <div key={item.q} className="px-6">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpenIndex(expanded ? null : idx)}
                  className="flex min-h-14 w-full items-center justify-between gap-4 py-4 text-left text-[15px] font-medium text-[#1c1c21] transition-colors hover:text-[#45474e] dark:text-[#ededf1] dark:hover:text-white"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[#85858d] transition-transform duration-150 ${
                      expanded ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {expanded && (
                  <p className="pb-5 text-sm leading-relaxed text-[#4b4b53] dark:text-[#a6a6b0]">
                    {item.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
