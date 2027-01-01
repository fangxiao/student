"use client";

import { useEffect, useState } from "react";
import { claimArcadeReward, getToken, type PointsBalance } from "@/lib/api";
import { generateHanziRun, type HanziRound } from "@/lib/arcade-games";
import { playGameSound } from "@/lib/math-dungeon";

interface HanziGameProps {
  muted: boolean;
  onBack: () => void;
  onPointsUpdated: (balance?: PointsBalance) => void;
}

export function HanziGame({ muted, onBack, onPointsUpdated }: HanziGameProps) {
  const [rounds, setRounds] = useState<HanziRound[]>([]);
  const [idx, setIdx] = useState(0);
  const [runId, setRunId] = useState("");
  const [selSem, setSelSem] = useState<string | null>(null);
  const [selPho, setSelPho] = useState<string | null>(null);
  const [mistakes, setMistakes] = useState(0);
  const [usedHint, setUsedHint] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "idle" | "hit" | "miss"; text: string }>({
    type: "idle",
    text: "先选一个「形旁」（表意思），再选一个「声旁」（表读音），拼出目标汉字！",
  });
  const [victory, setVictory] = useState(false);
  const [rewardMsg, setRewardMsg] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);

  function startNew() {
    setRounds(generateHanziRun(5));
    setIdx(0);
    setRunId(
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    );
    setSelSem(null);
    setSelPho(null);
    setMistakes(0);
    setUsedHint(false);
    setShowHint(false);
    setVictory(false);
    setRewardMsg(null);
    setLocking(false);
    setFeedback({
      type: "idle",
      text: "先选一个「形旁」（表意思），再选一个「声旁」（表读音），拼出目标汉字！",
    });
  }

  useEffect(() => {
    startNew();
  }, []);

  const current = rounds[idx];
  const stars = mistakes === 0 ? 3 : mistakes <= 2 ? 2 : 1;

  function handleForge() {
    if (!current || locking) return;
    if (!selSem || !selPho) {
      playGameSound("miss", muted);
      setFeedback({ type: "miss", text: "请同时选出 1 个形旁和 1 个声旁再合成哦！" });
      return;
    }

    if (selSem === current.semanticRadical && selPho === current.phoneticRadical) {
      playGameSound("hit", muted);
      setLocking(true);
      setFeedback({
        type: "hit",
        text: `✨ 拼出了「${current.targetChar}」（${current.pinyin}）！${current.explain}`,
      });
      window.setTimeout(() => {
        if (idx + 1 < rounds.length) {
          setIdx((i) => i + 1);
          setSelSem(null);
          setSelPho(null);
          setShowHint(false);
          setLocking(false);
          setFeedback({
            type: "idle",
            text: "太棒了！继续下一道形声字拼合～",
          });
        } else {
          playGameSound("victory", muted);
          setVictory(true);
          setLocking(false);
          if (getToken()) {
            const finalStars = mistakes === 0 ? 3 : mistakes <= 2 ? 2 : 1;
            claimArcadeReward({
              run_id: runId,
              game: "hanzi_builder",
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
      }, 1350);
    } else {
      playGameSound("miss", muted);
      setMistakes((m) => m + 1);
      if (selSem !== current.semanticRadical && selPho === current.phoneticRadical) {
        setFeedback({ type: "miss", text: `声旁「${selPho}」选对了！再想想这个字的意思与什么有关？` });
      } else if (selSem === current.semanticRadical && selPho !== current.phoneticRadical) {
        setFeedback({ type: "miss", text: `形旁「${selSem}」选对了！再读读拼音「${current.pinyin}」，换个声旁试试～` });
      } else {
        setFeedback({ type: "miss", text: "差一点点！先看释义确定形旁，再读拼音找声旁。" });
      }
    }
  }

  if (!current) return null;

  if (victory) {
    return (
      <div className="bg-white border border-slate-200 rounded-3xl p-6 md:p-8 text-center space-y-5 shadow-md">
        <div className="text-5xl">📜</div>
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">《拼出个字》通关啦！</h2>
          <p className="text-sm text-slate-500 mt-1">共拼出 {rounds.length} 个形声汉字</p>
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
            📜 第 {idx + 1} / {rounds.length} 字
          </span>
          <span className="text-[11px] text-slate-400">形旁 + 声旁 = 汉字</span>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="text-xs font-semibold text-slate-500 hover:text-slate-800"
        >
          ← 返回大厅
        </button>
      </div>

      {/* 店铺需求卡 */}
      <div className="bg-gradient-to-br from-amber-900 via-orange-900 to-stone-900 text-amber-50 rounded-3xl p-5 md:p-6 space-y-3 shadow-lg">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="space-y-1">
            <div className="text-[11px] text-amber-300 font-semibold">造字工坊 · 掌柜要的字</div>
            <div className="text-xl md:text-2xl font-extrabold">
              组词：{current.sampleWord}　<span className="text-amber-300 text-lg">({current.pinyin})</span>
            </div>
            <div className="text-sm text-amber-100/90">含义：{current.meaning}</div>
          </div>
          <div className="w-20 h-20 rounded-2xl bg-amber-100/15 border border-amber-200/30 grid place-items-center text-3xl font-extrabold text-amber-200">
            {feedback.type === "hit" ? current.targetChar : "？"}
          </div>
        </div>

        <div
          className={`rounded-xl px-4 py-2.5 text-xs md:text-sm font-medium ${
            feedback.type === "hit"
              ? "bg-emerald-500/25 border border-emerald-300/40 text-emerald-100"
              : feedback.type === "miss"
                ? "bg-rose-500/25 border border-rose-300/40 text-rose-100"
                : "bg-white/10 text-amber-100"
          }`}
        >
          {feedback.text}
        </div>
      </div>

      {/* 部件拼合区 */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-5">
        <div>
          <div className="text-xs font-bold text-slate-600 mb-2">
            第一步：选择「形旁」（决定这个字的意思类别）
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {current.semanticOptions.map((opt) => {
              const active = selSem === opt.radical;
              return (
                <button
                  key={opt.radical}
                  type="button"
                  disabled={locking}
                  onClick={() => {
                    playGameSound("tap", muted);
                    setSelSem(opt.radical);
                  }}
                  className={`p-3 rounded-2xl border-2 text-center transition active:scale-95 ${
                    active
                      ? "bg-amber-50 border-amber-500 text-amber-900 shadow-sm"
                      : "bg-slate-50 border-slate-200 hover:border-amber-300 text-slate-800"
                  }`}
                >
                  <div className="text-2xl font-extrabold">{opt.radical}</div>
                  {showHint && (
                    <div className="text-[10px] text-amber-700 mt-0.5">{opt.meaning}</div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="text-xs font-bold text-slate-600 mb-2">
            第二步：选择「声旁」（提示这个字的读音 {current.pinyin}）
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {current.phoneticOptions.map((pho) => {
              const active = selPho === pho;
              return (
                <button
                  key={pho}
                  type="button"
                  disabled={locking}
                  onClick={() => {
                    playGameSound("tap", muted);
                    setSelPho(pho);
                  }}
                  className={`p-3 rounded-2xl border-2 text-2xl font-extrabold text-center transition active:scale-95 ${
                    active
                      ? "bg-indigo-50 border-indigo-500 text-indigo-800 shadow-sm"
                      : "bg-slate-50 border-slate-200 hover:border-indigo-300 text-slate-800"
                  }`}
                >
                  {pho}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-3 flex-wrap pt-1">
          <button
            type="button"
            disabled={locking}
            onClick={handleForge}
            className="flex-1 min-w-[180px] py-3.5 rounded-2xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-900 font-extrabold text-base shadow-sm transition active:scale-95"
          >
            ✨ 合成汉字（{selSem || "?"} + {selPho || "?"}）
          </button>
          <button
            type="button"
            disabled={locking || showHint}
            onClick={() => {
              playGameSound("hint", muted);
              setShowHint(true);
              setUsedHint(true);
            }}
            className="px-4 py-3.5 rounded-2xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 font-bold text-sm disabled:opacity-50"
          >
            💡 {showHint ? "已显示部首意思" : "显示部首提示"}
          </button>
        </div>
      </div>
    </div>
  );
}
