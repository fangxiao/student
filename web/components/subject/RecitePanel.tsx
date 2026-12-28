"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ScratchpadCanvas, type ScratchpadCanvasHandle } from "@/components/ScratchpadCanvas";
import { VoiceInputButton } from "@/components/VoiceInputButton";
import {
  apiFetch,
  importPresetCardPack,
  listMemoryCards,
  reviewMemoryCard,
  type MemoryCardItem,
} from "@/lib/api";
import { speakChinese } from "@/lib/speech";

function getPoemBlank(card: MemoryCardItem) {
  const blanks = card.payload?.key_blanks;
  if (Array.isArray(blanks) && blanks.length > 0 && typeof blanks[0] === "object" && blanks[0]) {
    const first = blanks[0] as Record<string, unknown>;
    return {
      prompt: String(first.prompt || card.front_md),
      answer: String(first.answer || card.back_md),
      hard_chars: Array.isArray(first.hard_chars) ? (first.hard_chars as string[]) : [],
    };
  }
  return { prompt: card.front_md, answer: card.back_md.split("\n")[0] || card.back_md, hard_chars: [] };
}

function getDictationTarget(card: MemoryCardItem) {
  const word =
    typeof card.payload?.word === "string" && card.payload.word
      ? card.payload.word
      : card.back_md.split("\n")[0] || card.back_md;
  const pinyin = typeof card.payload?.pinyin === "string" ? card.payload.pinyin : "";
  const hint = typeof card.payload?.hint === "string" ? card.payload.hint : card.front_md;
  return { word, pinyin, hint };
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

interface RecitePanelProps {
  mode: "poem" | "dictation";
  onChanged?: () => void;
}

export function RecitePanel({ mode, onChanged }: RecitePanelProps) {
  const scratchpadRef = useRef<ScratchpadCanvasHandle | null>(null);
  const [cards, setCards] = useState<MemoryCardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [idx, setIdx] = useState(0);
  const [inputMode, setInputMode] = useState<"handwrite" | "text">("text");
  const [hasStrokes, setHasStrokes] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [answerInput, setAnswerInput] = useState("");
  const [checked, setChecked] = useState<{ passed: boolean; expected: string; given: string } | null>(
    null
  );
  const [showFullText, setShowFullText] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);

  const loadCards = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listMemoryCards({ subject: "语文", card_type: mode });
      setCards(data);
      setIdx(0);
      setAnswerInput("");
      setChecked(null);
      setShowFullText(false);
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    loadCards();
  }, [loadCards]);

  async function handleImportPreset() {
    setImporting(true);
    try {
      const packId = mode === "poem" ? "zh-middle-poems-1" : "zh-middle-dictation-1";
      await importPresetCardPack(packId);
      await loadCards();
      onChanged?.();
    } finally {
      setImporting(false);
    }
  }

  const current = cards[idx] || null;
  const finished = !loading && cards.length > 0 && idx >= cards.length;

  async function handleCheck() {
    if (!current || busy) return;
    setVoiceError(null);
    const expected =
      mode === "poem" ? getPoemBlank(current).answer : getDictationTarget(current).word;

    if (inputMode === "handwrite") {
      if (!scratchpadRef.current?.hasStrokes()) {
        setVoiceError("请先在手写板上写出汉字");
        return;
      }
      setBusy(true);
      try {
        const blob = await scratchpadRef.current.exportPngBlob();
        if (!blob) return;
        const form = new FormData();
        form.append("file", blob, `zh-${mode}.png`);
        const up = await apiFetch<{ url: string }>("/api/files/upload", {
          method: "POST",
          body: form,
        });
        const res = await reviewMemoryCard(current.id, { handwriting_image_url: up.url });
        setChecked({
          passed: res.passed,
          expected: res.expected_answer || expected,
          given: res.recognized_text?.trim() || "",
        });
        setShowFullText(true);
        onChanged?.();
      } catch {
        setVoiceError("手写识字上传失败，请重试");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!answerInput.trim()) return;
    setBusy(true);
    try {
      const res = await reviewMemoryCard(current.id, { typed_answer: answerInput.trim() });
      setChecked({
        passed: res.passed,
        expected: res.expected_answer || expected,
        given: answerInput.trim(),
      });
      setShowFullText(true);
      onChanged?.();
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

  if (loading) {
    return <div className="py-12 text-center text-xs text-slate-400">正在加载语文背诵卡片...</div>;
  }

  if (cards.length === 0) {
    return (
      <div className="py-10 text-center space-y-3 rounded-xl bg-slate-50 border border-dashed border-slate-200">
        <div className="text-3xl">{mode === "poem" ? "📜" : "✍️"}</div>
        <div className="text-sm font-bold text-slate-900">
          {mode === "poem" ? "还没有语文古诗文卡片" : "还没有语文字词听写卡片"}
        </div>
        <button
          type="button"
          disabled={importing}
          onClick={handleImportPreset}
          className="px-5 py-2.5 rounded-xl bg-brand-600 text-white text-xs font-semibold"
        >
          {importing
            ? "导入中..."
            : mode === "poem"
              ? "📦 一键导入必背古诗精选包"
              : "📦 一键导入高频易错字词包"}
        </button>
      </div>
    );
  }

  if (finished) {
    return (
      <div className="py-10 text-center space-y-3">
        <div className="text-3xl">🎉</div>
        <div className="text-base font-bold text-slate-900">
          本轮{mode === "poem" ? "古诗文默写" : "字词听写"}完成！
        </div>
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
            {current.unit_tag || "语文积累本"} · 第 {current.review_stage}/5 阶
          </span>
          <span>
            {idx + 1} / {cards.length}
          </span>
        </div>

        {mode === "poem" ? (
          (() => {
            const blank = getPoemBlank(current);
            return (
              <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="text-xs font-semibold text-brand-600">
                  {typeof current.payload?.title === "string"
                    ? `《${current.payload.title}》 · ${current.payload.author || ""}`
                    : current.front_md}
                </div>
                <div className="text-lg font-bold text-slate-900">{blank.prompt}</div>
                {blank.hard_chars.length > 0 && (
                  <div className="text-xs text-amber-800">
                    ⚠️ 易错字提醒：{blank.hard_chars.join("、")}
                  </div>
                )}
              </div>
            );
          })()
        ) : (
          (() => {
            const dt = getDictationTarget(current);
            return (
              <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-2.5">
                <button
                  type="button"
                  onClick={() => speakChinese(`${dt.word}。${dt.hint}`)}
                  className="px-5 py-2.5 rounded-2xl bg-brand-50 hover:bg-brand-100 border border-brand-200 text-brand-700 font-bold text-sm"
                >
                  🔊 语音播报听写词
                </button>
                {dt.pinyin && <div className="text-base font-semibold text-slate-700">{dt.pinyin}</div>}
                <div className="text-xs text-slate-500">释义提示：{dt.hint}</div>
              </div>
            );
          })()
        )}

        {/* 手写板（防拼音输入法泄字） / 语音背诵与键盘输入切换 */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setInputMode("text");
                setVoiceError(null);
              }}
              className={`px-3 py-1.5 rounded-lg font-medium transition ${
                inputMode === "text"
                  ? "bg-white text-brand-600 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {mode === "poem" ? "🎙️ 语音背诵 / 键盘" : "⌨️ 键盘输入"}
            </button>
            <button
              type="button"
              onClick={() => {
                setInputMode("handwrite");
                setVoiceError(null);
              }}
              className={`px-3 py-1.5 rounded-lg font-medium transition ${
                inputMode === "handwrite"
                  ? "bg-white text-brand-600 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              ✍️ 手写板默写
            </button>
          </div>
          <span className="text-[11px] text-slate-400">
            {inputMode === "handwrite"
              ? "亲手写汉字，避免拼音选字，精准揪出错别字"
              : mode === "poem"
                ? "可直接语音背出诗句，自动转文字逐字核对"
                : "输入听写词语后逐字核对"}
          </span>
        </div>

        {voiceError && (
          <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
            {voiceError}
          </div>
        )}

        {inputMode === "handwrite" ? (
          <div className="space-y-2.5">
            <ScratchpadCanvas
              ref={scratchpadRef}
              storageKey={`recite-${mode}-${current.id}`}
              disabled={Boolean(checked)}
              defaultPaper="grid"
              placeholderHint={
                mode === "poem"
                  ? "在方格纸上手写挖空诗句，提交后 AI 逐字识别核对易错字"
                  : "听完语音播报后，在方格纸上手写听写词语，提交后 AI 逐字核对"
              }
              onChange={setHasStrokes}
            />
            {!checked && (
              <button
                type="button"
                disabled={busy || !hasStrokes}
                onClick={handleCheck}
                className="w-full py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white text-xs font-semibold"
              >
                {busy ? "AI 正在识字并逐字核对..." : "提交手写逐字核对"}
              </button>
            )}
          </div>
        ) : (
          <div className="flex gap-2 items-center">
            {mode === "poem" && (
              <VoiceInputButton
                compact
                lang="zh-CN"
                disabled={Boolean(checked) || busy}
                onTranscript={(txt) =>
                  setAnswerInput((prev) => (prev ? `${prev}${txt}` : txt))
                }
                onError={(msg) => setVoiceError(msg)}
              />
            )}
            <input
              type="text"
              value={answerInput}
              disabled={Boolean(checked)}
              onChange={(e) => setAnswerInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCheck();
              }}
              placeholder={mode === "poem" ? "语音背诵或输入挖空处的完整诗句..." : "输入听写词语..."}
              className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-medium"
            />
            <button
              type="button"
              disabled={busy || Boolean(checked) || !answerInput.trim()}
              onClick={handleCheck}
              className="px-5 py-2.5 rounded-xl bg-brand-600 disabled:opacity-40 text-white text-xs font-semibold"
            >
              逐字核对
            </button>
          </div>
        )}

        {checked && (
          <div
            className={`p-4 rounded-xl border space-y-2 ${
              checked.passed ? "bg-emerald-50/70 border-emerald-200" : "bg-red-50/60 border-red-200"
            }`}
          >
            <div className={`text-xs font-bold ${checked.passed ? "text-emerald-800" : "text-red-700"}`}>
              {checked.passed ? "✅ 一字不差，完全正确！" : "❌ 有错别字或漏字，请重点订正标红汉字："}
            </div>
            {renderCharDiff(checked.given, checked.expected)}
          </div>
        )}

        {showFullText ? (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">原文与解析</span>
              <button
                type="button"
                onClick={() => speakChinese(current.back_md)}
                className="text-xs text-brand-600 font-semibold"
              >
                🔊 朗读
              </button>
            </div>
            <div className="text-sm text-slate-800 whitespace-pre-line">{current.back_md}</div>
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
            className="w-full py-2.5 rounded-xl bg-brand-600 text-white text-sm font-semibold"
          >
            {idx + 1 < cards.length ? "下一题 →" : "完成本轮默写"}
          </button>
        )}
      </div>
    )
  );
}
