"use client";

import { useCallback, useEffect, useState } from "react";
import { MathMarkdown } from "@/components/MathMarkdown";
import {
  importPresetCardPack,
  listMemoryCards,
  listPresetCardPacks,
  reviewMemoryCard,
  type MemoryCardItem,
  type PresetCardPack,
} from "@/lib/api";

interface SubjectFlashcardsPanelProps {
  subject: string;
  cardType: "formula" | "flashcard";
  onChanged?: () => void;
}

export function SubjectFlashcardsPanel({
  subject,
  cardType,
  onChanged,
}: SubjectFlashcardsPanelProps) {
  const [cards, setCards] = useState<MemoryCardItem[]>([]);
  const [presets, setPresets] = useState<PresetCardPack[]>([]);
  const [loading, setLoading] = useState(true);
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [stats, setStats] = useState({ done: 0, remembered: 0 });

  const loadCards = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listMemoryCards({ subject, card_type: cardType });
      setCards(data);
      setIdx(0);
      setFlipped(false);
    } finally {
      setLoading(false);
    }
  }, [subject, cardType]);

  useEffect(() => {
    loadCards();
    listPresetCardPacks({ subject })
      .then((all) => setPresets(all.filter((p) => p.card_type === cardType)))
      .catch(() => {});
  }, [subject, cardType, loadCards]);

  async function handleImport(packId: string) {
    setImportingId(packId);
    try {
      await importPresetCardPack(packId);
      await loadCards();
      onChanged?.();
    } finally {
      setImportingId(null);
    }
  }

  const current = cards[idx] || null;
  const finished = !loading && cards.length > 0 && idx >= cards.length;
  const label = cardType === "formula" ? "公式卡" : "知识点闪卡";

  async function handleRate(result: "remembered" | "fuzzy" | "forgot") {
    if (!current || busy) return;
    setBusy(true);
    try {
      await reviewMemoryCard(current.id, { result });
      setStats((s) => ({
        done: s.done + 1,
        remembered: s.remembered + (result === "remembered" ? 1 : 0),
      }));
      onChanged?.();
      if (idx + 1 < cards.length) {
        setIdx((i) => i + 1);
        setFlipped(false);
      } else {
        setIdx(cards.length);
      }
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <div className="py-12 text-center text-xs text-slate-400">正在加载{subject}{label}...</div>;
  }

  if (cards.length === 0) {
    return (
      <div className="py-10 text-center space-y-4 rounded-xl bg-slate-50/60 border border-dashed border-slate-200 px-4">
        <div className="text-3xl">{cardType === "formula" ? "📐" : "🃏"}</div>
        <h3 className="text-sm font-bold text-slate-900">还没有{subject}{label}</h3>
        {presets.length > 0 ? (
          <div className="max-w-md mx-auto space-y-2">
            {presets.map((p) => (
              <div
                key={p.pack_id}
                className="p-3.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-3 text-left"
              >
                <div>
                  <div className="text-xs font-bold text-slate-900">{p.title}</div>
                  <div className="text-[11px] text-slate-500">共 {p.card_count} 张</div>
                </div>
                <button
                  type="button"
                  disabled={importingId === p.pack_id}
                  onClick={() => handleImport(p.pack_id)}
                  className="px-3.5 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold shrink-0"
                >
                  {importingId === p.pack_id ? "导入中..." : "一键导入"}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            可在「错题本/记忆卡」中用 AI 拍课本笔记一键生成{subject}{label}。
          </p>
        )}
      </div>
    );
  }

  if (finished) {
    return (
      <div className="py-10 text-center space-y-3">
        <div className="text-3xl">🎉</div>
        <div className="text-base font-bold text-slate-900">本轮{subject}{label}复习完成！</div>
        <p className="text-xs text-slate-600">
          共复习 {stats.done} 张，记住 {stats.remembered} 张。
        </p>
        <button
          type="button"
          onClick={() => {
            setStats({ done: 0, remembered: 0 });
            loadCards();
          }}
          className="px-5 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold"
        >
          再来一轮
        </button>
      </div>
    );
  }

  return (
    current && (
      <div className="max-w-2xl mx-auto space-y-4 py-2">
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>{current.unit_tag || `${subject}${label}`}</span>
          <span>
            {idx + 1} / {cards.length}
          </span>
        </div>

        <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 min-h-[130px] flex flex-col justify-center">
          <div className="text-lg font-bold text-slate-900">
            <MathMarkdown content={current.front_md} />
          </div>
        </div>

        {flipped ? (
          <div className="space-y-3">
            <div className="p-4 rounded-2xl bg-brand-50/50 border border-brand-200 space-y-1.5">
              <div className="text-xs font-bold text-brand-700">标准结论 / 采分要点</div>
              <MathMarkdown content={current.back_md} />
            </div>
            {typeof current.payload?.pitfall === "string" && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                <strong>⚠️ 易错条件：</strong>
                {current.payload.pitfall}
              </div>
            )}
            {Array.isArray(current.payload?.keywords) && current.payload.keywords.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-500">核心采分词：</span>
                {(current.payload.keywords as string[]).map((kw) => (
                  <span
                    key={kw}
                    className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold"
                  >
                    ✓ {kw}
                  </span>
                ))}
              </div>
            )}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleRate("forgot")}
                className="py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold"
              >
                没记住（明日重背）
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleRate("fuzzy")}
                className="py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold"
              >
                有点模糊
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleRate("remembered")}
                className="py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                全记住 ✓
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setFlipped(true)}
            className="w-full py-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
          >
            先复述一遍，再翻卡核对
          </button>
        )}
      </div>
    )
  );
}
