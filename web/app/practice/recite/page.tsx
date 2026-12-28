"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import {
  ApiError,
  getTodayDashboard,
  getToken,
  importPresetCardPack,
  listMemoryCards,
  reviewMemoryCard,
  type MemoryCardItem,
  type TodaySummary,
} from "@/lib/api";
import { speakChinese } from "@/lib/speech";

type ReciteMode = "poem" | "dictation";

interface PoemBlank {
  prompt: string;
  answer: string;
  hard_chars?: string[];
}

function getPoemBlank(card: MemoryCardItem): PoemBlank {
  const blanks = card.payload?.key_blanks;
  if (Array.isArray(blanks) && blanks.length > 0 && typeof blanks[0] === "object" && blanks[0]) {
    const first = blanks[0] as Record<string, unknown>;
    return {
      prompt: String(first.prompt || card.front_md),
      answer: String(first.answer || card.back_md),
      hard_chars: Array.isArray(first.hard_chars) ? (first.hard_chars as string[]) : [],
    };
  }
  const firstLine = card.back_md.split("\n")[0] || card.back_md;
  return { prompt: card.front_md, answer: firstLine, hard_chars: [] };
}

function getDictationTarget(card: MemoryCardItem) {
  const word =
    typeof card.payload?.word === "string" && card.payload.word
      ? card.payload.word
      : card.back_md.split("\n")[0] || card.back_md;
  const pinyin = typeof card.payload?.pinyin === "string" ? card.payload.pinyin : "";
  const hint = typeof card.payload?.hint === "string" ? card.payload.hint : card.front_md;
  const hardChars = Array.isArray(card.payload?.hard_chars)
    ? (card.payload.hard_chars as string[])
    : [];
  return { word, pinyin, hint, hardChars };
}

function renderCharDiff(given: string, expected: string) {
  const expChars = Array.from(expected.trim());
  const givChars = Array.from(given.trim());
  return (
    <div className="flex flex-wrap gap-1 items-center">
      {expChars.map((ch, idx) => {
        const matched = givChars[idx] === ch;
        return (
          <span
            key={`${ch}-${idx}`}
            className={`px-2 py-1 rounded-lg text-base font-bold border ${
              matched
                ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                : "bg-red-50 border-red-200 text-red-700"
            }`}
          >
            {ch}
            {!matched && givChars[idx] ? (
              <span className="text-[11px] font-normal text-red-400 ml-0.5">
                (写作:{givChars[idx]})
              </span>
            ) : null}
          </span>
        );
      })}
    </div>
  );
}

export default function RecitePracticePage() {
  const router = useRouter();
  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [mode, setMode] = useState<ReciteMode>("poem");
  const [cards, setCards] = useState<MemoryCardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [idx, setIdx] = useState(0);
  const [answerInput, setAnswerInput] = useState("");
  const [checked, setChecked] = useState<{
    passed: boolean;
    expected: string;
    given: string;
  } | null>(null);
  const [showFullText, setShowFullText] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);

  const loadCards = useCallback(async (targetMode: ReciteMode) => {
    setLoading(true);
    try {
      const data = await listMemoryCards({ subject: "语文", card_type: targetMode });
      setCards(data);
      setIdx(0);
      setAnswerInput("");
      setChecked(null);
      setShowFullText(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    let initMode: ReciteMode = "poem";
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get("mode") === "dictation") initMode = "dictation";
    }
    setMode(initMode);
    getTodayDashboard()
      .then(setSummary)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
      });
    loadCards(initMode);
  }, [router, loadCards]);

  async function handleSwitchMode(next: ReciteMode) {
    setMode(next);
    await loadCards(next);
  }

  async function handleImportPreset() {
    setImporting(true);
    try {
      const packId = mode === "poem" ? "zh-middle-poems-1" : "zh-middle-dictation-1";
      await importPresetCardPack(packId);
      await loadCards(mode);
      getTodayDashboard().then(setSummary).catch(() => {});
    } finally {
      setImporting(false);
    }
  }

  const current = cards[idx] || null;

  async function handleCheck() {
    if (!current || !answerInput.trim() || busy) return;
    setBusy(true);
    try {
      const expected =
        mode === "poem" ? getPoemBlank(current).answer : getDictationTarget(current).word;
      const res = await reviewMemoryCard(current.id, { typed_answer: answerInput.trim() });
      setChecked({
        passed: res.passed,
        expected: res.expected_answer || expected,
        given: answerInput.trim(),
      });
      setShowFullText(true);
      getTodayDashboard().then(setSummary).catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  function handleNext() {
    if (idx + 1 < cards.length) {
      setIdx((i) => i + 1);
      setAnswerInput("");
      setChecked(null);
      setShowFullText(false);
    } else {
      setIdx(cards.length);
    }
  }

  const finished = !loading && cards.length > 0 && idx >= cards.length;

  return (
    <AppShell
      title="语文古诗文默写与字词听写"
      profile={summary?.profile}
      quota={summary?.quota}
      dueCount={(summary?.due_mistakes_count || 0) + (summary?.due_cards_count || 0)}
    >
      <div className="space-y-4">
        {/* 顶部模式切换 */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => handleSwitchMode("poem")}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition ${
                mode === "poem"
                  ? "bg-brand-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              📜 古诗文智能挖空默写
            </button>
            <button
              type="button"
              onClick={() => handleSwitchMode("dictation")}
              className={`px-4 py-2 rounded-xl text-xs font-semibold transition ${
                mode === "dictation"
                  ? "bg-brand-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              ✍️ 易错字词语音听写
            </button>
          </div>
          <Link
            href="/mistakes?tab=cards&subject=%E8%AF%AD%E6%96%87"
            className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
          >
            管理语文记忆卡 →
          </Link>
        </div>

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-xs text-slate-400">
            正在加载语文背诵卡片...
          </div>
        ) : cards.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4">
            <div className="text-4xl">{mode === "poem" ? "📜" : "✍️"}</div>
            <h2 className="text-base font-bold text-slate-900">
              {mode === "poem" ? "还没有古诗文卡片" : "还没有字词听写卡片"}
            </h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              可以一键导入精选必背古诗/高频易错字词包，或拍照上传课本篇目由 AI 自动生成默写卡。
            </p>
            <button
              type="button"
              disabled={importing}
              onClick={handleImportPreset}
              className="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
            >
              {importing
                ? "导入中..."
                : mode === "poem"
                  ? "📦 一键导入必背古诗精选包"
                  : "📦 一键导入高频易错字词包"}
            </button>
          </div>
        ) : finished ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4">
            <div className="text-4xl">🎉</div>
            <h2 className="text-lg font-bold text-slate-900">本轮语文默写完成！</h2>
            <p className="text-xs text-slate-500">所有卡片已按默写结果更新艾宾浩斯复习时间。</p>
            <div className="flex justify-center gap-3">
              <button
                type="button"
                onClick={() => loadCards(mode)}
                className="px-5 py-2.5 rounded-xl bg-brand-600 text-white text-sm font-semibold"
              >
                再来一轮
              </button>
              <Link
                href="/practice/essay"
                className="px-5 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-sm font-semibold"
              >
                📝 去练语文作文批改 →
              </Link>
            </div>
          </div>
        ) : (
          current && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 md:p-8 max-w-2xl mx-auto space-y-5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>
                  {current.unit_tag || "语文积累本"} · 第 {current.review_stage}/5 阶
                </span>
                <span>
                  进度 {idx + 1} / {cards.length}
                </span>
              </div>

              {mode === "poem" ? (
                (() => {
                  const blank = getPoemBlank(current);
                  return (
                    <div className="space-y-4">
                      <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                        <div className="text-xs font-semibold text-brand-600">
                          {typeof current.payload?.title === "string"
                            ? `《${current.payload.title}》 · ${current.payload.author || ""}`
                            : current.front_md}
                        </div>
                        <div className="text-xl font-bold text-slate-900 leading-relaxed">
                          {blank.prompt}
                        </div>
                        {blank.hard_chars && blank.hard_chars.length > 0 && (
                          <div className="text-xs text-amber-800">
                            ⚠️ 易错字提醒：{blank.hard_chars.join("、")}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()
              ) : (
                (() => {
                  const dt = getDictationTarget(current);
                  return (
                    <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-3">
                      <div className="text-xs text-slate-400">点击播报听写词语，写出正确汉字</div>
                      <button
                        type="button"
                        onClick={() => speakChinese(`${dt.word}。${dt.hint}`)}
                        className="px-6 py-3 rounded-2xl bg-brand-50 hover:bg-brand-100 border border-brand-200 text-brand-700 font-bold text-sm"
                      >
                        🔊 语音播报听写词
                      </button>
                      {dt.pinyin && <div className="text-base font-semibold text-slate-700">{dt.pinyin}</div>}
                      <div className="text-xs text-slate-500">释义提示：{dt.hint}</div>
                    </div>
                  );
                })()
              )}

              {/* 默写输入框 */}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={answerInput}
                  disabled={Boolean(checked)}
                  onChange={(e) => setAnswerInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleCheck();
                  }}
                  placeholder={
                    mode === "poem" ? "输入挖空处的完整诗句..." : "输入听写词语..."
                  }
                  className="flex-1 px-4 py-3 rounded-xl border border-slate-200 text-base font-medium focus:outline-none focus:border-brand-500"
                />
                <button
                  type="button"
                  disabled={busy || Boolean(checked) || !answerInput.trim()}
                  onClick={handleCheck}
                  className="px-5 py-3 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white text-sm font-semibold"
                >
                  逐字核对
                </button>
              </div>

              {/* 逐字标红/标绿结果 */}
              {checked && (
                <div
                  className={`p-4 rounded-xl border space-y-2.5 ${
                    checked.passed
                      ? "bg-emerald-50/70 border-emerald-200"
                      : "bg-red-50/60 border-red-200"
                  }`}
                >
                  <div
                    className={`text-xs font-bold ${
                      checked.passed ? "text-emerald-800" : "text-red-700"
                    }`}
                  >
                    {checked.passed
                      ? "✅ 一字不差，完全正确！已推进艾宾浩斯熟练度。"
                      : "❌ 有错别字或漏字，请重点订正标红汉字："}
                  </div>
                  {renderCharDiff(checked.given, checked.expected)}
                </div>
              )}

              {showFullText ? (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">
                      {mode === "poem" ? "全文与赏析" : "标准字形与易错解析"}
                    </span>
                    <button
                      type="button"
                      onClick={() => speakChinese(current.back_md)}
                      className="text-xs text-brand-600 font-semibold"
                    >
                      🔊 朗读全文
                    </button>
                  </div>
                  <div className="text-sm text-slate-800 whitespace-pre-line leading-relaxed">
                    {current.back_md}
                  </div>
                  {typeof current.payload?.appreciation === "string" && (
                    <div className="text-xs text-slate-500 pt-1 border-t border-slate-200">
                      💡 赏析：{current.payload.appreciation}
                    </div>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowFullText(true)}
                  className="text-xs text-slate-500 hover:text-brand-600 underline"
                >
                  背不出来？查看原文提示
                </button>
              )}

              {checked && (
                <button
                  type="button"
                  onClick={handleNext}
                  className="w-full py-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
                >
                  {idx + 1 < cards.length ? "下一题 →" : "完成本轮默写"}
                </button>
              )}
            </div>
          )
        )}
      </div>
    </AppShell>
  );
}
