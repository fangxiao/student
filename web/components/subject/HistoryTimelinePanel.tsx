"use client";

import { useCallback, useEffect, useState } from "react";
import { MathMarkdown } from "@/components/MathMarkdown";
import {
  importPresetCardPack,
  listMemoryCards,
  reviewMemoryCard,
  type MemoryCardItem,
} from "@/lib/api";

interface HistoryTimelinePanelProps {
  onChanged?: () => void;
}

export function HistoryTimelinePanel({ onChanged }: HistoryTimelinePanelProps) {
  const [cards, setCards] = useState<MemoryCardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [blindMode, setBlindMode] = useState(true);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [importing, setImporting] = useState(false);

  const loadCards = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listMemoryCards({ subject: "历史", card_type: "flashcard" });
      setCards(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCards();
  }, [loadCards]);

  async function handleImport() {
    setImporting(true);
    try {
      await importPresetCardPack("hist-middle-flashcards-1");
      await loadCards();
      onChanged?.();
    } finally {
      setImporting(false);
    }
  }

  async function handleQuickReview(cardId: string, result: "remembered" | "forgot") {
    await reviewMemoryCard(cardId, { result });
    await loadCards();
    onChanged?.();
  }

  if (loading) {
    return <div className="py-12 text-center text-xs text-slate-400">正在加载历史时间轴...</div>;
  }

  if (cards.length === 0) {
    return (
      <div className="py-10 text-center space-y-3 rounded-xl bg-slate-50 border border-dashed border-slate-200">
        <div className="text-3xl">⏳</div>
        <div className="text-sm font-bold text-slate-900">历史时间轴还没有事件节点</div>
        <button
          type="button"
          disabled={importing}
          onClick={handleImport}
          className="px-5 py-2.5 rounded-xl bg-brand-600 text-white text-xs font-semibold"
        >
          {importing ? "导入中..." : "📦 一键导入中国古代与近代高频时间轴"}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap pb-2 border-b border-slate-100">
        <div className="text-xs text-slate-500">
          按时间脉络梳理重大历史事件，开启「遮盖自测」可逐个回忆背景、内容与历史意义。
        </div>
        <button
          type="button"
          onClick={() => {
            setBlindMode((v) => !v);
            setRevealedIds({});
          }}
          className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
            blindMode
              ? "bg-brand-600 text-white border-brand-600"
              : "bg-white text-slate-600 border-slate-200"
          }`}
        >
          {blindMode ? "🙈 遮盖自测模式：开" : "👀 全文浏览模式"}
        </button>
      </div>

      <div className="relative pl-6 space-y-4 before:content-[''] before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-brand-200">
        {cards.map((c, index) => {
          const isRevealed = !blindMode || Boolean(revealedIds[c.id]);
          return (
            <div key={c.id} className="relative">
              <span className="absolute -left-6 top-4 w-5 h-5 rounded-full bg-brand-600 text-white text-[10px] font-bold grid place-items-center shadow-sm">
                {index + 1}
              </span>
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/40 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-sm font-bold text-slate-900">{c.front_md}</div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                      c.is_due ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-700"
                    }`}
                  >
                    {c.is_due ? "待复习" : `第 ${c.review_stage}/5 阶`}
                  </span>
                </div>

                {isRevealed ? (
                  <div className="space-y-2.5 pt-1">
                    <div className="p-3 rounded-lg bg-white border border-slate-200 text-xs">
                      <MathMarkdown content={c.back_md} />
                    </div>
                    {Array.isArray(c.payload?.keywords) && c.payload.keywords.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {(c.payload.keywords as string[]).map((kw) => (
                          <span
                            key={kw}
                            className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold"
                          >
                            ✓ {kw}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleQuickReview(c.id, "remembered")}
                        className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold"
                      >
                        记住了 ✓
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickReview(c.id, "forgot")}
                        className="px-3 py-1 rounded-lg bg-red-50 text-red-700 text-[11px] font-semibold"
                      >
                        再强化
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setRevealedIds((prev) => ({ ...prev, [c.id]: true }))}
                    className="px-3 py-1.5 rounded-lg bg-brand-50 text-brand-700 text-xs font-semibold hover:bg-brand-100"
                  >
                    点击展开核心内容与采分点
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
