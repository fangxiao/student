"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EnglishAccentToggle } from "@/components/EnglishAccentToggle";
import { ScratchpadCanvas, type ScratchpadCanvasHandle } from "@/components/ScratchpadCanvas";
import { VoiceInputButton } from "@/components/VoiceInputButton";
import {
  apiFetch,
  importPresetCardPack,
  listMemoryCards,
  reviewMemoryCard,
  type MemoryCardItem,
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

interface VocabPanelProps {
  stage?: string;
  onGoShadowing?: () => void;
  onChanged?: () => void;
}

export function VocabPanel({ stage, onGoShadowing, onChanged }: VocabPanelProps) {
  const scratchpadRef = useRef<ScratchpadCanvasHandle | null>(null);
  const [cards, setCards] = useState<MemoryCardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<VocabMode>("recognize");
  const [spellInputMode, setSpellInputMode] = useState<"handwrite" | "keyboard">("keyboard");
  const [hasStrokes, setHasStrokes] = useState(false);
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
    loadData(false);
  }, [loadData]);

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
    return [correctMeaning, ...pool].sort((a, b) => (a + current.id).localeCompare(b + current.id));
  }, [cards, current]);

  async function handleQuickImportPreset() {
    setImporting(true);
    try {
      const packId = stage === "primary" ? "en-primary-core-1" : "en-middle-core-1";
      await importPresetCardPack(packId);
      await loadData(dueOnly);
      onChanged?.();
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
      setStats((s) => ({ done: s.done + 1, correct: s.correct + (result === "remembered" ? 1 : 0) }));
      onChanged?.();
      nextCard();
    } finally {
      setBusy(false);
    }
  }

  async function handleSpellCheck() {
    if (!current || busy) return;
    if (spellInputMode === "handwrite") {
      if (!scratchpadRef.current?.hasStrokes()) {
        setFeedback({ ok: false, text: "请先在手写板上写出英文单词" });
        return;
      }
      setBusy(true);
      try {
        const blob = await scratchpadRef.current.exportPngBlob();
        if (!blob) return;
        const form = new FormData();
        form.append("file", blob, "vocab-handwrite.png");
        const up = await apiFetch<{ url: string }>("/api/files/upload", {
          method: "POST",
          body: form,
        });
        const res = await reviewMemoryCard(current.id, { handwriting_image_url: up.url });
        const rec = res.recognized_text?.trim() || "（未识别出清晰字母）";
        setRevealed(true);
        setFeedback({
          ok: res.passed,
          text: res.passed
            ? `手写识别「${rec}」完全正确！已推进艾宾浩斯熟练度。`
            : `手写识别为「${rec}」，正确拼写：${res.expected_answer || getWord(current)}`,
        });
        setStats((s) => ({ done: s.done + 1, correct: s.correct + (res.passed ? 1 : 0) }));
        onChanged?.();
      } catch {
        setFeedback({ ok: false, text: "手写识别上传失败，请重试" });
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!spellInput.trim()) return;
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
      onChanged?.();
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
      onChanged?.();
    } finally {
      setBusy(false);
    }
  }

  const finished = !loading && cards.length > 0 && idx >= cards.length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              ["recognize", "👀 认词记忆"],
              ["spell", "✍️ 手写/拼写默写"],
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
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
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
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-xs text-slate-400">正在加载英语词卡...</div>
      ) : cards.length === 0 ? (
        <div className="py-10 text-center space-y-3 rounded-xl bg-slate-50 border border-dashed border-slate-200">
          <div className="text-3xl">🔤</div>
          <div className="text-sm font-bold text-slate-900">你的英语词库还是空的</div>
          <p className="text-xs text-slate-500">
            一键导入高频核心词包，或在「错题与词库」中拍课本单元表 AI 生成词卡。
          </p>
          <button
            type="button"
            disabled={importing}
            onClick={handleQuickImportPreset}
            className="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold"
          >
            {importing ? "导入中..." : "📦 一键导入英语高频核心词包"}
          </button>
        </div>
      ) : finished ? (
        <div className="py-10 text-center space-y-3">
          <div className="text-3xl">🎉</div>
          <div className="text-base font-bold text-slate-900">本轮背单词完成！</div>
          <p className="text-xs text-slate-600">
            共练习 {stats.done} 词，掌握 {stats.correct} 词。
          </p>
          <div className="flex justify-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setStats({ done: 0, correct: 0 });
                loadData(dueOnly);
              }}
              className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold"
            >
              再练一轮
            </button>
            {onGoShadowing && (
              <button
                type="button"
                onClick={onGoShadowing}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
              >
                🎙️ 切到跟读评测 →
              </button>
            )}
          </div>
        </div>
      ) : (
        current && (
          <div className="max-w-2xl mx-auto space-y-4 py-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>
                {current.unit_tag || "英语生词本"} · 第 {current.review_stage}/5 阶
              </span>
              <span>
                {idx + 1} / {cards.length}
              </span>
            </div>
            <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-brand-600 transition-all"
                style={{ width: `${Math.round(((idx + 1) / cards.length) * 100)}%` }}
              />
            </div>

            {mode === "recognize" && (
              <div className="text-center py-5 space-y-2.5">
                <div className="text-3xl font-extrabold text-slate-900">{getWord(current)}</div>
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

            {mode === "spell" && (
              <div className="py-3 space-y-3">
                <div className="text-center space-y-2">
                  <div className="text-xs text-slate-400">根据释义与发音写出英文单词</div>
                  <div className="text-lg font-bold text-slate-900">{getMeaning(current)}</div>
                  <div className="flex items-center justify-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => speakEnglish(getWord(current), { accent, rate: 0.9 })}
                      className="px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                    >
                      🔊 听发音提示（{accent === "en-GB" ? "英式" : "美式"}）
                    </button>
                    <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setSpellInputMode("keyboard")}
                        className={`px-2.5 py-1 rounded-lg font-medium transition ${
                          spellInputMode === "keyboard"
                            ? "bg-white text-brand-600 shadow-xs"
                            : "text-slate-600"
                        }`}
                      >
                        ⌨️ 键盘/语音
                      </button>
                      <button
                        type="button"
                        onClick={() => setSpellInputMode("handwrite")}
                        className={`px-2.5 py-1 rounded-lg font-medium transition ${
                          spellInputMode === "handwrite"
                            ? "bg-white text-brand-600 shadow-xs"
                            : "text-slate-600"
                        }`}
                      >
                        ✍️ 手写板
                      </button>
                    </div>
                  </div>
                </div>

                {spellInputMode === "handwrite" ? (
                  <div className="space-y-2.5">
                    <ScratchpadCanvas
                      ref={scratchpadRef}
                      storageKey={`vocab-${current.id}`}
                      disabled={Boolean(feedback)}
                      defaultPaper="lined"
                      placeholderHint="在此亲手写出英文单词，练拼写肌肉记忆，提交后 AI 自动识字核对"
                      onChange={setHasStrokes}
                    />
                    {!feedback && (
                      <button
                        type="button"
                        disabled={busy || !hasStrokes}
                        onClick={handleSpellCheck}
                        className="w-full py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white text-xs font-semibold"
                      >
                        {busy ? "AI 正在识别手写拼写..." : "提交手写核对"}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex gap-2 items-center">
                    <VoiceInputButton
                      compact
                      lang={accent}
                      disabled={Boolean(feedback) || busy}
                      onTranscript={(txt) => setSpellInput(txt.replace(/[.,!?]+$/g, "").trim())}
                      onError={(msg) => setFeedback({ ok: false, text: msg })}
                    />
                    <input
                      type="text"
                      value={spellInput}
                      disabled={Boolean(feedback)}
                      onChange={(e) => setSpellInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleSpellCheck();
                      }}
                      placeholder="输入或语音说出英文单词..."
                      className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-medium"
                    />
                    <button
                      type="button"
                      disabled={busy || Boolean(feedback) || !spellInput.trim()}
                      onClick={handleSpellCheck}
                      className="px-5 py-2.5 rounded-xl bg-brand-600 disabled:opacity-40 text-white text-xs font-semibold"
                    >
                      核对
                    </button>
                  </div>
                )}
              </div>
            )}

            {mode === "listen" && (
              <div className="py-3 space-y-3">
                <div className="text-center space-y-2">
                  <div className="text-xs text-slate-400">点击播放发音，选出正确中文释义</div>
                  <button
                    type="button"
                    onClick={() => speakEnglish(getWord(current), { accent, rate: 0.9 })}
                    className="px-5 py-2.5 rounded-2xl bg-brand-50 hover:bg-brand-100 border border-brand-200 text-brand-700 font-bold text-sm"
                  >
                    🔊 播放发音（{accent === "en-GB" ? "英式" : "美式"}）
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {listenOptions.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      disabled={Boolean(feedback) || busy}
                      onClick={() => handleListenChoice(opt)}
                      className="p-3 rounded-xl border border-slate-200 hover:border-brand-500 text-left text-sm font-medium text-slate-800"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {feedback && (
              <div
                className={`p-3 rounded-xl border text-xs font-semibold ${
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
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-sm text-slate-700 whitespace-pre-line">
                <div className="font-bold text-slate-900">
                  {getWord(current)}{" "}
                  {typeof current.payload?.phonetic === "string" ? current.payload.phonetic : ""}
                </div>
                <div>{current.back_md}</div>
              </div>
            )}

            {mode === "recognize" ? (
              !revealed ? (
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="w-full py-2.5 rounded-xl bg-brand-50 hover:bg-brand-100 text-brand-700 text-sm font-semibold"
                >
                  查看释义与例句
                </button>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSelfRate("forgot")}
                    className="py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold"
                  >
                    忘了（次日重背）
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSelfRate("fuzzy")}
                    className="py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold"
                  >
                    有点模糊
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSelfRate("remembered")}
                    className="py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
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
                  className="w-full py-2.5 rounded-xl bg-brand-600 text-white text-sm font-semibold"
                >
                  {idx + 1 < cards.length ? "下一个单词 →" : "查看本轮结果"}
                </button>
              )
            )}
          </div>
        )
      )}
    </div>
  );
}
