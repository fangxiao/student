"use client";

import { useCallback, useEffect, useState } from "react";
import { MathMarkdown } from "@/components/MathMarkdown";
import {
  importPresetCardPack,
  listMemoryCards,
  reviewMemoryCard,
  type MemoryCardItem,
} from "@/lib/api";

interface ChemEquationsPanelProps {
  onChanged?: () => void;
}

export function ChemEquationsPanel({ onChanged }: ChemEquationsPanelProps) {
  const [cards, setCards] = useState<MemoryCardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [idx, setIdx] = useState(0);
  const [input, setInput] = useState("");
  const [checked, setChecked] = useState<{ passed: boolean; expected: string } | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);

  const loadCards = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listMemoryCards({ subject: "化学", card_type: "formula" });
      setCards(data);
      setIdx(0);
      setInput("");
      setChecked(null);
      setRevealed(false);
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
      await importPresetCardPack("chem-middle-equations-1");
      await loadCards();
      onChanged?.();
    } finally {
      setImporting(false);
    }
  }

  const current = cards[idx] || null;
  const finished = !loading && cards.length > 0 && idx >= cards.length;

  async function handleCheck() {
    if (!current || !input.trim() || busy) return;
    setBusy(true);
    try {
      const res = await reviewMemoryCard(current.id, { typed_answer: input.trim() });
      setChecked({
        passed: res.passed,
        expected:
          res.expected_answer ||
          (typeof current.payload?.equation_plain === "string"
            ? current.payload.equation_plain
            : current.back_md),
      });
      setRevealed(true);
      onChanged?.();
    } finally {
      setBusy(false);
    }
  }

  async function handleSelfRate(result: "remembered" | "fuzzy" | "forgot") {
    if (!current || busy) return;
    setBusy(true);
    try {
      await reviewMemoryCard(current.id, { result });
      onChanged?.();
      handleNext();
    } finally {
      setBusy(false);
    }
  }

  function handleNext() {
    if (idx + 1 < cards.length) {
      setIdx((i) => i + 1);
      setInput("");
      setChecked(null);
      setRevealed(false);
    } else {
      setIdx(cards.length);
    }
  }

  if (loading) {
    return <div className="py-12 text-center text-xs text-slate-400">正在加载化学方程式库...</div>;
  }

  if (cards.length === 0) {
    return (
      <div className="py-10 text-center space-y-3 rounded-xl bg-slate-50 border border-dashed border-slate-200">
        <div className="text-3xl">⚗️</div>
        <div className="text-sm font-bold text-slate-900">还没有化学方程式卡片</div>
        <p className="text-xs text-slate-500">
          一键导入中考必背化学方程式包，练习配平、反应条件与气体/沉淀符号。
        </p>
        <button
          type="button"
          disabled={importing}
          onClick={handleImport}
          className="px-5 py-2.5 rounded-xl bg-brand-600 text-white text-xs font-semibold"
        >
          {importing ? "导入中..." : "📦 一键导入初中必背化学方程式"}
        </button>
      </div>
    );
  }

  if (finished) {
    return (
      <div className="py-10 text-center space-y-3">
        <div className="text-3xl">🎉</div>
        <div className="text-base font-bold text-slate-900">本轮化学方程式默写完成！</div>
        <button
          type="button"
          onClick={loadCards}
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
          <span>
            {current.unit_tag || "化学方程式默写"} · 第 {current.review_stage}/5 阶
          </span>
          <span>
            {idx + 1} / {cards.length}
          </span>
        </div>

        <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
          <div className="text-xs font-semibold text-brand-600">请写出并配平下列化学方程式</div>
          <div className="text-lg font-bold text-slate-900">{current.front_md}</div>
          {typeof current.payload?.condition === "string" && (
            <div className="text-xs text-slate-500">
              反应条件提示：<strong>{current.payload.condition}</strong>
            </div>
          )}
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            disabled={Boolean(checked)}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleCheck();
            }}
            placeholder="输入配平后的方程式（如 2H2O2=2H2O+O2）"
            className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-mono"
          />
          <button
            type="button"
            disabled={busy || Boolean(checked) || !input.trim()}
            onClick={handleCheck}
            className="px-5 py-2.5 rounded-xl bg-brand-600 disabled:opacity-40 text-white text-xs font-semibold"
          >
            核对配平
          </button>
        </div>

        {checked && (
          <div
            className={`p-3.5 rounded-xl border text-xs font-semibold ${
              checked.passed
                ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                : "bg-red-50 border-red-200 text-red-700"
            }`}
          >
            {checked.passed
              ? "✅ 化学式与配平完全正确！"
              : `❌ 请核对配平与化学式（参考写法：${checked.expected}）`}
          </div>
        )}

        {revealed ? (
          <div className="space-y-3">
            <div className="p-4 rounded-xl bg-brand-50/50 border border-brand-200 space-y-1.5">
              <div className="text-xs font-bold text-brand-700">规范化学方程式</div>
              <MathMarkdown content={current.back_md} />
            </div>
            {typeof current.payload?.pitfall === "string" && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                <strong>⚠️ 易错提醒：</strong>
                {current.payload.pitfall}
              </div>
            )}
            {checked ? (
              <button
                type="button"
                onClick={handleNext}
                className="w-full py-2.5 rounded-xl bg-brand-600 text-white text-sm font-semibold"
              >
                {idx + 1 < cards.length ? "下一个方程式 →" : "完成本轮默写"}
              </button>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSelfRate("forgot")}
                  className="py-2.5 rounded-xl bg-red-50 text-red-700 text-xs font-semibold"
                >
                  忘了（明日重背）
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSelfRate("fuzzy")}
                  className="py-2.5 rounded-xl bg-amber-50 text-amber-800 text-xs font-semibold"
                >
                  系数/条件模糊
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSelfRate("remembered")}
                  className="py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                >
                  完全掌握 ✓
                </button>
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setRevealed(true)}
            className="text-xs text-slate-500 hover:text-brand-600 underline"
          >
            直接查看规范方程式与条件（自评记忆）
          </button>
        )}
      </div>
    )
  );
}
