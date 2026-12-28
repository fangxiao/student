"use client";

import type { EnglishAccent } from "@/lib/speech";

interface EnglishAccentToggleProps {
  accent: EnglishAccent;
  onChange: (next: EnglishAccent) => void;
}

export function EnglishAccentToggle({ accent, onChange }: EnglishAccentToggleProps) {
  return (
    <div
      className="inline-flex items-center rounded-xl bg-slate-100 p-0.5 text-xs font-semibold"
      role="group"
      aria-label="英语口音切换"
    >
      <button
        type="button"
        onClick={() => onChange("en-GB")}
        className={`px-2.5 py-1 rounded-lg transition ${
          accent === "en-GB"
            ? "bg-white text-brand-700 shadow-sm"
            : "text-slate-500 hover:text-slate-800"
        }`}
      >
        🇬🇧 英式
      </button>
      <button
        type="button"
        onClick={() => onChange("en-US")}
        className={`px-2.5 py-1 rounded-lg transition ${
          accent === "en-US"
            ? "bg-white text-brand-700 shadow-sm"
            : "text-slate-500 hover:text-slate-800"
        }`}
      >
        🇺🇸 美式
      </button>
    </div>
  );
}
