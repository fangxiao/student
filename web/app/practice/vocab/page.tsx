"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { EnglishAccentToggle } from "@/components/EnglishAccentToggle";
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
import {
  getSavedEnglishAccent,
  saveEnglishAccent,
  speakEnglish,
  type EnglishAccent,
} from "@/lib/speech";

type VocabMode = "recognize" | "spell" | "listen";

function getWord(c: MemoryCardItem): string {
  return typeof c.payload?.word === "string" && c.payload.word ? c.payload.word : c.front_md;
}

function getMeaning(c: MemoryCardItem): string {
  if (typeof c.payload?.meaning_zh === "string" && c.payload.meaning_zh) {
    const pos = typeof c.payload?.pos === "string" ? `${c.payload.pos} ` : "";
    return `${pos}${c.payload.meaning_zh}`;
  }
  return c.back_md.split("\n")[0] || c.back_md;
}

export default function VocabPracticePage() {
  const router = useRouter();
  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [cards, setCards] = useState<MemoryCardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<VocabMode>("recognize");
  const [accent, setAccent] = useState<EnglishAccent>("en-GB");
  const [dueOnly, setDueOnly] = useState(false);
  const [idx, setIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [spellInput, setSpellInput] = useState("");
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [stats, setStats] = useState({ done: 0, correct: 0 });
  const [importing, setImporting] = useState(false);

  const loadData = useCallback(async (onlyDue: boolean) => {
    setLoading(true);
    try {
      const data = await listMemoryCards({
        subject: "英语",
        card_type: "vocab",
        due_only: onlyDue,
      });
      setCards(data);
      setIdx(0);
      setRevealed(false);
      setSpellInput("");
      setFeedback(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setAccent(getSavedEnglishAccent());
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    getTodayDashboard()
      .then(setSummary)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
      });
    loadData(false);
  }, [router, loadData]);

  const current = cards[idx] || null;

  const listenOptions = useMemo(() => {
    if (!current) return [];
    const correctMeaning = getMeaning(current);
    const others = cards
      .filter((c) => c.id !== current.id)
      .map(getMeaning)
      .filter((m) => m && m !== correctMeaning);
    const fallbackDistractors = [
      "v. 决定；选择",
      "n. 习惯；风俗",
      "adj. 重要的；关键的",
      "v. 保护；保存",
    ];
    const pool = [...others, ...fallbackDistractors].slice(0, 3);
    const all = [correctMeaning, ...pool];
    // 确定性洗牌，避免 SSR/CSR 抖动
    return all.sort((a, b) => (a + current.id).localeCompare(b + current.id));
  }, [cards, current]);

  async function handleQuickImportPreset() {
    setImporting(true);
    try {
      const packId =
        summary?.profile.stage === "primary" ? "en-primary-core-1" : "en-middle-core-1";
      await importPresetCardPack(packId);
      await loadData(dueOnly);
      getTodayDashboard().then(setSummary).catch(() => {});
    } finally {
      setImporting(false);
    }
  }

  function nextCard() {
    if (idx + 1 < cards.length) {
      setIdx((i) => i + 1);
      setRevealed(false);
      setSpellInput("");
      setFeedback(null);
    } else {
      setIdx(cards.length);
    }
  }

  async function handleSelfRate(result: "remembered" | "fuzzy" | "forgot") {
    if (!current || busy) return;
    setBusy(true);
    try {
      await reviewMemoryCard(current.id, { result });
      setStats((s) => ({
        done: s.done + 1,
        correct: s.correct + (result === "remembered" ? 1 : 0),
      }));
      getTodayDashboard().then(setSummary).catch(() => {});
      nextCard();
    } finally {
      setBusy(false);
    }
  }

  async function handleSpellCheck() {
    if (!current || !spellInput.trim() || busy) return;
    setBusy(true);
    try {
      const res = await reviewMemoryCard(current.id, { typed_answer: spellInput.trim() });
      setRevealed(true);
      setFeedback({
        ok: res.passed,
        text: res.passed
          ? "拼写完全正确！已推进艾宾浩斯熟练度。"
          : `拼写有误，正确拼写：${res.expected_answer || getWord(current)}`,
      });
      setStats((s) => ({ done: s.done + 1, correct: s.correct + (res.passed ? 1 : 0) }));
      getTodayDashboard().then(setSummary).catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  async function handleListenChoice(choice: string) {
    if (!current || feedback || busy) return;
    const isRight = choice === getMeaning(current);
    setBusy(true);
    try {
      await reviewMemoryCard(current.id, { result: isRight ? "remembered" : "forgot" });
      setRevealed(true);
      setFeedback({
        ok: isRight,
        text: isRight
          ? `选对了！${getWord(current)} — ${getMeaning(current)}`
          : `正确答案：${getWord(current)} — ${getMeaning(current)}`,
      });
      setStats((s) => ({ done: s.done + 1, correct: s.correct + (isRight ? 1 : 0) }));
      getTodayDashboard().then(setSummary).catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  const finished = !loading && cards.length > 0 && idx >= cards.length;

  return (
    <AppShell
      title="英语背单词"
      profile={summary?.profile}
      quota={summary?.quota}
      dueCount={(summary?.due_mistakes_count || 0) + (summary?.due_cards_count || 0)}
    >
      <div className="space-y-4">
        {/* 顶部模式切换 */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            {(
              [
                ["recognize", "👀 认词记忆"],
                ["spell", "⌨️ 拼写默写"],
                ["listen", "🎧 听音选义"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setRevealed(false);
                  setFeedback(null);
                  setSpellInput("");
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
                  mode === m
                    ? "bg-brand-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <EnglishAccentToggle
              accent={accent}
              onChange={(next) => {
                setAccent(next);
                saveEnglishAccent(next);
              }}
            />
            <button
              type="button"
              onClick={() => {
                const next = !dueOnly;
                setDueOnly(next);
                loadData(next);
              }}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border ${
                dueOnly
                  ? "bg-amber-500 text-white border-amber-500"
                  : "bg-white text-slate-600 border-slate-200"
              }`}
            >
              ⏰ 仅练到期词
            </button>
            <Link
              href="/mistakes?tab=cards&subject=%E8%8B%B1%E8%AF%AD&card_type=vocab"
              className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
            >
              管理词库 →
            </Link>
          </div>
        </div>

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-xs text-slate-400">
            正在加载英语词卡...
          </div>
        ) : cards.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4">
            <div className="text-4xl">🔤</div>
            <h2 className="text-base font-bold text-slate-900">你的英语词库还是空的</h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              可以一键导入预置高频词包，或前往「错题与记忆」拍课本单元单词表由 AI 自动生成词卡。
            </p>
            <div className="flex justify-center gap-3 flex-wrap">
              <button
                type="button"
                disabled={importing}
                onClick={handleQuickImportPreset}
                className="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
              >
                {importing ? "导入中..." : "📦 一键导入高频核心词包"}
              </button>
              <Link
                href="/mistakes?tab=cards&subject=%E8%8B%B1%E8%AF%AD&card_type=vocab"
                className="px-5 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-sm font-semibold"
              >
                ✨ 拍课本词表 AI 制卡
              </Link>
            </div>
          </div>
        ) : finished ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4">
            <div className="text-4xl">🎉</div>
            <h2 className="text-lg font-bold text-slate-900">本轮背单词完成！</h2>
            <p className="text-sm text-slate-600">
              共练习 <strong>{stats.done}</strong> 词，掌握 <strong>{stats.correct}</strong>{" "}
              词（艾宾浩斯下次复习时间已自动更新）。
            </p>
            <div className="flex justify-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setStats({ done: 0, correct: 0 });
                  loadData(dueOnly);
                }}
                className="px-5 py-2.5 rounded-xl bg-brand-600 text-white text-sm font-semibold"
              >
                再练一轮
              </button>
              <Link
                href="/practice/shadowing"
                className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold"
              >
                🎙️ 趁热打铁去跟读例句 →
              </Link>
            </div>
          </div>
        ) : (
          current && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 md:p-8 max-w-2xl mx-auto space-y-5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>
                  {current.unit_tag || "英语生词本"} · 第 {current.review_stage}/5 阶
                </span>
                <span>
                  进度 {idx + 1} / {cards.length}
                </span>
              </div>
              <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-brand-600 transition-all"
                  style={{ width: `${Math.round(((idx + 1) / cards.length) * 100)}%` }}
                />
              </div>

              {/* 认词模式 */}
              {mode === "recognize" && (
                <div className="text-center py-6 space-y-3">
                  <div className="text-3xl md:text-4xl font-extrabold text-slate-900 tracking-tight">
                    {getWord(current)}
                  </div>
                  {typeof current.payload?.phonetic === "string" && (
                    <div className="text-sm text-slate-500">{current.payload.phonetic}</div>
                  )}
                  <div className="flex justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => speakEnglish(getWord(current), { accent, rate: 0.92 })}
                      className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                    >
                      🔊 正常朗读（{accent === "en-GB" ? "英式" : "美式"}）
                    </button>
                    <button
                      type="button"
                      onClick={() => speakEnglish(getWord(current), { accent, rate: 0.72 })}
                      className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                    >
                      🐢 慢速跟读
                    </button>
                  </div>
                </div>
              )}

              {/* 拼写模式 */}
              {mode === "spell" && (
                <div className="py-4 space-y-4">
                  <div className="text-center space-y-2">
                    <div className="text-xs text-slate-400">根据释义与发音拼写英文单词</div>
                    <div className="text-xl font-bold text-slate-900">{getMeaning(current)}</div>
                    <button
                      type="button"
                      onClick={() => speakEnglish(getWord(current), { accent, rate: 0.9 })}
                      className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                    >
                      🔊 听发音提示（{accent === "en-GB" ? "英式" : "美式"}）
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={spellInput}
                      disabled={Boolean(feedback)}
                      onChange={(e) => setSpellInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleSpellCheck();
                      }}
                      placeholder="请输入英文单词拼写..."
                      className="flex-1 px-4 py-3 rounded-xl border border-slate-200 text-base font-medium focus:outline-none focus:border-brand-500"
                    />
                    <button
                      type="button"
                      disabled={busy || Boolean(feedback) || !spellInput.trim()}
                      onClick={handleSpellCheck}
                      className="px-5 py-3 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white text-sm font-semibold"
                    >
                      核对
                    </button>
                  </div>
                </div>
              )}

              {/* 听音选义模式 */}
              {mode === "listen" && (
                <div className="py-4 space-y-4">
                  <div className="text-center space-y-3">
                    <div className="text-xs text-slate-400">点击播放发音，选出正确中文释义</div>
                    <button
                      type="button"
                      onClick={() => speakEnglish(getWord(current), { accent, rate: 0.9 })}
                      className="px-6 py-3 rounded-2xl bg-brand-50 hover:bg-brand-100 border border-brand-200 text-brand-700 font-bold text-sm"
                    >
                      🔊 播放单词发音（{accent === "en-GB" ? "英式" : "美式"}）
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {listenOptions.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        disabled={Boolean(feedback) || busy}
                        onClick={() => handleListenChoice(opt)}
                        className="p-3.5 rounded-xl border border-slate-200 hover:border-brand-500 hover:bg-brand-50/40 text-left text-sm font-medium text-slate-800 transition disabled:opacity-70"
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 反馈与释义展开 */}
              {feedback && (
                <div
                  className={`p-3.5 rounded-xl border text-xs font-semibold ${
                    feedback.ok
                      ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                      : "bg-red-50 border-red-200 text-red-700"
                  }`}
                >
                  {feedback.ok ? "✅ " : "❌ "}
                  {feedback.text}
                </div>
              )}

              {revealed && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-sm text-slate-700 whitespace-pre-line">
                  <div className="font-bold text-slate-900">
                    {getWord(current)}{" "}
                    {typeof current.payload?.phonetic === "string"
                      ? current.payload.phonetic
                      : ""}
                  </div>
                  <div>{current.back_md}</div>
                  {Array.isArray(current.payload?.collocations) &&
                    current.payload.collocations.length > 0 && (
                      <div className="text-xs text-brand-700 pt-1">
                        常见搭配：{(current.payload.collocations as string[]).join(" · ")}
                      </div>
                    )}
                </div>
              )}

              {/* 底部操作按钮 */}
              {mode === "recognize" ? (
                !revealed ? (
                  <button
                    type="button"
                    onClick={() => setRevealed(true)}
                    className="w-full py-3 rounded-xl bg-brand-50 hover:bg-brand-100 text-brand-700 text-sm font-semibold"
                  >
                    查看释义与例句
                  </button>
                ) : (
                  <div className="grid grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleSelfRate("forgot")}
                      className="py-3 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold"
                    >
                      忘了（次日重背）
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleSelfRate("fuzzy")}
                      className="py-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold"
                    >
                      有点模糊
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleSelfRate("remembered")}
                      className="py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      记住了 ✓
                    </button>
                  </div>
                )
              ) : (
                feedback && (
                  <button
                    type="button"
                    onClick={nextCard}
                    className="w-full py-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
                  >
                    {idx + 1 < cards.length ? "下一个单词 →" : "查看本轮结果"}
                  </button>
                )
              )}
            </div>
          )
        )}
      </div>
    </AppShell>
  );
}
