"use client";

import { useEffect, useState } from "react";
import { claimArcadeReward, getToken, type PointsBalance } from "@/lib/api";
import { generateWordRun, type WordRound } from "@/lib/arcade-games";
import { playGameSound } from "@/lib/math-dungeon";
import { speakBySubject } from "@/lib/speech";

interface WordGameProps {
  muted: boolean;
  onBack: () => void;
  onPointsUpdated: (balance?: PointsBalance) => void;
}

export function WordGame({ muted, onBack, onPointsUpdated }: WordGameProps) {
  const [rounds, setRounds] = useState<WordRound[]>([]);
  const [idx, setIdx] = useState(0);
  const [runId, setRunId] = useState("");
  const [picked, setPicked] = useState<{ id: string; letter: string }[]>([]);
  const [mistakes, setMistakes] = useState(0);
  const [usedHint, setUsedHint] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "idle" | "hit" | "miss"; text: string }>({
    type: "idle",
    text: "听发音、看中文释义，点选字母砖块拼出完整单词！",
  });
  const [victory, setVictory] = useState(false);
  const [rewardMsg, setRewardMsg] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);

  function startNew() {
    setRounds(generateWordRun(5));
    setIdx(0);
    setRunId(
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    );
    setPicked([]);
    setMistakes(0);
    setUsedHint(false);
    setShowHint(false);
    setVictory(false);
    setRewardMsg(null);
    setLocking(false);
    setFeedback({
      type: "idle",
      text: "听发音、看中文释义，点选字母砖块拼出完整单词！",
    });
  }

  useEffect(() => {
    startNew();
  }, []);

  const current = rounds[idx];
  const pickedIds = new Set(picked.map((p) => p.id));
  const assembled = picked.map((p) => p.letter).join("");
  const stars = mistakes === 0 ? 3 : mistakes <= 2 ? 2 : 1;

  function handleCheck() {
    if (!current || locking) return;
    if (!assembled) {
      playGameSound("miss", muted);
      setFeedback({ type: "miss", text: "先点击下方字母砖块开始拼词吧！" });
      return;
    }
    if (assembled === current.word) {
      playGameSound("hit", muted);
      speakBySubject(current.word, "英语");
      setLocking(true);
      setFeedback({
        type: "hit",
        text: `🎉 拼写正确！${current.word} ${current.phonetic} — ${current.meaningZh}`,
      });
      window.setTimeout(() => {
        if (idx + 1 < rounds.length) {
          setIdx((i) => i + 1);
          setPicked([]);
          setShowHint(false);
          setLocking(false);
          setFeedback({ type: "idle", text: "Nice! 继续挑战下一个单词～" });
        } else {
          playGameSound("victory", muted);
          setVictory(true);
          setLocking(false);
          if (getToken()) {
            const finalStars = mistakes === 0 ? 3 : mistakes <= 2 ? 2 : 1;
            claimArcadeReward({
              run_id: runId,
              game: "word_builder",
              grade: 3,
              level: rounds.length,
              stars: finalStars,
              used_hint: usedHint,
            })
              .then((res) => {
                setRewardMsg(
                  res.idempotent
                    ? "本局积分已领取过"
                    : `🎉 通关奖励 +${res.amount} 积分！${!usedHint ? "（含独立通关 +10）" : ""}`
                );
                onPointsUpdated();
              })
              .catch(() => {});
          }
        }
      }, 1250);
    } else {
      playGameSound("miss", muted);
      setMistakes((m) => m + 1);
      setFeedback({
        type: "miss",
        text:
          assembled.length !== current.word.length
            ? `提示：目标单词一共 ${current.word.length} 个字母（当前 ${assembled.length} 个）`
            : "差一点点！再听一遍发音核对字母顺序～",
      });
    }
  }

  if (!current) return null;

  if (victory) {
    return (
      <div className="bg-white border border-slate-200 rounded-3xl p-6 md:p-8 text-center space-y-5 shadow-md">
        <div className="text-5xl">🔤</div>
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">《单词炼金坊》通关啦！</h2>
          <p className="text-sm text-slate-500 mt-1">共完成 {rounds.length} 个高频单词拼写</p>
        </div>
        <div className="text-3xl tracking-widest">
          {"⭐".repeat(stars)}
          {"☆".repeat(3 - stars)}
        </div>
        {rewardMsg && (
          <div className="max-w-md mx-auto p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
            {rewardMsg}
          </div>
        )}
        <div className="flex justify-center gap-3 flex-wrap pt-2">
          <button
            type="button"
            onClick={startNew}
            className="px-7 py-3 rounded-2xl bg-brand-600 hover:bg-brand-700 text-white font-bold text-sm"
          >
            🔁 再来一局
          </button>
          <button
            type="button"
            onClick={onBack}
            className="px-6 py-3 rounded-2xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-sm"
          >
            返回游乐场大厅
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-slate-800">
            🔤 第 {idx + 1} / {rounds.length} 词
          </span>
          <span className="text-[11px] text-slate-400">共 {current.word.length} 个字母</span>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="text-xs font-semibold text-slate-500 hover:text-slate-800"
        >
          ← 返回大厅
        </button>
      </div>

      {/* 线索卡 */}
      <div className="bg-gradient-to-br from-emerald-800 via-teal-800 to-slate-900 text-white rounded-3xl p-5 md:p-6 space-y-3 shadow-lg">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="space-y-1">
            <div className="text-[11px] text-emerald-300 font-semibold">英语炼金坊 · 听音拼词</div>
            <div className="text-2xl font-extrabold">{current.meaningZh}</div>
            <div className="text-xs text-emerald-200">{current.phonetic}</div>
            <div className="text-sm text-white/90 pt-1">例句：{current.exampleEn}</div>
          </div>
          <button
            type="button"
            onClick={() => speakBySubject(current.word, "英语")}
            className="px-4 py-2.5 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-bold shrink-0"
          >
            🔊 听发音
          </button>
        </div>

        <div
          className={`rounded-xl px-4 py-2.5 text-xs md:text-sm font-medium ${
            feedback.type === "hit"
              ? "bg-emerald-400/25 border border-emerald-300/50 text-emerald-100"
              : feedback.type === "miss"
                ? "bg-amber-500/25 border border-amber-300/50 text-amber-100"
                : "bg-white/10 text-emerald-50"
          }`}
        >
          {showHint ? `💡 线索：${current.hint}` : feedback.text}
        </div>
      </div>

      {/* 拼词槽 + 字母砖 */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-4">
        <div className="min-h-[60px] flex items-center justify-center gap-2 flex-wrap p-3 rounded-2xl bg-slate-50 border-2 border-dashed border-emerald-200">
          {Array.from({ length: current.word.length }).map((_, slotIdx) => {
            const ch = picked[slotIdx]?.letter;
            return (
              <span
                key={slotIdx}
                className={`w-10 h-12 rounded-xl grid place-items-center text-xl font-extrabold border-2 ${
                  ch
                    ? "bg-emerald-50 border-emerald-500 text-emerald-800"
                    : "bg-white border-slate-200 text-slate-300"
                }`}
              >
                {ch || "_"}
              </span>
            );
          })}
        </div>

        <div className="flex items-center justify-center gap-2 flex-wrap">
          {current.tiles.map((tile) => {
            const used = pickedIds.has(tile.id);
            return (
              <button
                key={tile.id}
                type="button"
                disabled={used || locking}
                onClick={() => {
                  if (picked.length >= current.word.length) return;
                  playGameSound("tap", muted);
                  setPicked((prev) => [...prev, tile]);
                }}
                className={`w-12 h-14 rounded-2xl font-extrabold text-xl border-2 transition active:scale-95 ${
                  used
                    ? "bg-slate-100 border-slate-200 text-slate-300 cursor-not-allowed"
                    : "bg-white border-teal-400 text-teal-800 hover:-translate-y-0.5 hover:shadow-md"
                }`}
              >
                {tile.letter}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5 flex-wrap pt-1">
          <button
            type="button"
            disabled={locking}
            onClick={handleCheck}
            className="flex-1 min-w-[160px] py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-base transition active:scale-95"
          >
            ✓ 提交拼写
          </button>
          <button
            type="button"
            disabled={locking || picked.length === 0}
            onClick={() => {
              playGameSound("tap", muted);
              setPicked((prev) => prev.slice(0, -1));
            }}
            className="px-3.5 py-3.5 rounded-2xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-600 disabled:opacity-40"
          >
            ← 退格
          </button>
          <button
            type="button"
            disabled={locking || showHint}
            onClick={() => {
              playGameSound("hint", muted);
              setShowHint(true);
              setUsedHint(true);
            }}
            className="px-3.5 py-3.5 rounded-2xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 text-xs font-bold disabled:opacity-50"
          >
            💡 线索
          </button>
        </div>
      </div>
    </div>
  );
}
