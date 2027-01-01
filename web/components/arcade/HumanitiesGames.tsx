"use client";

import { useEffect, useState } from "react";
import { claimArcadeReward, getToken, type ArcadeGameId } from "@/lib/api";
import { playGameSound } from "@/lib/math-dungeon";
import {
  CLIMATE_ROUNDS,
  generateShuffledHistory,
  HISTORY_ROUNDS,
  LAW_CASES,
} from "@/lib/science-games";

interface GameCommonProps {
  muted: boolean;
  onBack: () => void;
  onPointsUpdated: () => void;
}

function makeRunId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function awardPoints(
  game: ArcadeGameId,
  runId: string,
  level: number,
  mistakes: number,
  onDone: (msg: string) => void,
  onPointsUpdated: () => void
) {
  if (!getToken()) return;
  const stars = mistakes === 0 ? 3 : mistakes <= 2 ? 2 : 1;
  claimArcadeReward({ run_id: runId, game, grade: 6, level, stars, used_hint: false })
    .then((res) => {
      onDone(
        res.idempotent
          ? "本局积分已领取过"
          : `🎉 通关奖励 +${res.amount} 积分！（含独立通关 +10）`
      );
      onPointsUpdated();
    })
    .catch(() => {});
}

function VictoryCard({
  emoji,
  title,
  subtitle,
  stars,
  rewardMsg,
  onRestart,
  onBack,
}: {
  emoji: string;
  title: string;
  subtitle: string;
  stars: number;
  rewardMsg: string | null;
  onRestart: () => void;
  onBack: () => void;
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-3xl p-6 md:p-8 text-center space-y-5 shadow-md">
      <div className="text-5xl">{emoji}</div>
      <div>
        <h2 className="text-2xl font-extrabold text-slate-900">{title}</h2>
        <p className="text-sm text-slate-500 mt-1">{subtitle}</p>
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
          onClick={onRestart}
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

/* ==================== 4. 历史 · 时空秩序官 ==================== */
export function HistoryOrderGame({ muted, onBack, onPointsUpdated }: GameCommonProps) {
  const [idx, setIdx] = useState(0);
  const [runId, setRunId] = useState(makeRunId);
  const [shuffled, setShuffled] = useState<{ label: string; year: string; order: number }[]>([]);
  const [picked, setPicked] = useState<{ label: string; year: string; order: number }[]>([]);
  const [mistakes, setMistakes] = useState(0);
  const [feedback, setFeedback] = useState("请按「从早到晚」的顺序依次点击 4 个历史事件！");
  const [victory, setVictory] = useState(false);
  const [rewardMsg, setRewardMsg] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);

  const round = HISTORY_ROUNDS[idx];

  useEffect(() => {
    setShuffled(generateShuffledHistory(HISTORY_ROUNDS[idx]));
    setPicked([]);
  }, [idx]);

  function restart() {
    setIdx(0);
    setRunId(makeRunId());
    setShuffled(generateShuffledHistory(HISTORY_ROUNDS[0]));
    setPicked([]);
    setMistakes(0);
    setVictory(false);
    setRewardMsg(null);
    setLocking(false);
    setFeedback("请按「从早到晚」的顺序依次点击 4 个历史事件！");
  }

  function handlePick(ev: { label: string; year: string; order: number }) {
    if (locking || picked.some((p) => p.label === ev.label)) return;
    if (ev.order === picked.length) {
      playGameSound("tap", muted);
      const nextPicked = [...picked, ev];
      setPicked(nextPicked);
      if (nextPicked.length === round.events.length) {
        playGameSound("hit", muted);
        setLocking(true);
        setFeedback(`🏛️ 时空修复成功！${round.summary}`);
        window.setTimeout(() => {
          if (idx + 1 < HISTORY_ROUNDS.length) {
            setIdx((i) => i + 1);
            setLocking(false);
            setFeedback("进入下一处历史时空，请继续按从早到晚排序！");
          } else {
            playGameSound("victory", muted);
            setVictory(true);
            setLocking(false);
            awardPoints("history_order", runId, HISTORY_ROUNDS.length, mistakes, setRewardMsg, onPointsUpdated);
          }
        }, 1500);
      } else {
        setFeedback(`✓ 正确！「${ev.label}」发生于 ${ev.year}，继续找下一个事件～`);
      }
    } else {
      playGameSound("miss", muted);
      setMistakes((m) => m + 1);
      setFeedback(`「${ev.label}」发生得更晚哦，再找找更早发生的事件！`);
    }
  }

  const stars = mistakes === 0 ? 3 : mistakes <= 2 ? 2 : 1;

  if (victory) {
    return (
      <VictoryCard
        emoji="🏛️"
        title="《时空秩序官》任务完成！"
        subtitle={`已修复全部 ${HISTORY_ROUNDS.length} 段历史时间线`}
        stars={stars}
        rewardMsg={rewardMsg}
        onRestart={restart}
        onBack={onBack}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 flex items-center justify-between">
        <span className="text-xs font-bold text-slate-800">🏛️ 历史 · 篇章 {idx + 1}/{HISTORY_ROUNDS.length}</span>
        <button type="button" onClick={onBack} className="text-xs font-semibold text-slate-500 hover:text-slate-800">
          ← 返回大厅
        </button>
      </div>

      <div className="bg-gradient-to-br from-stone-900 via-amber-950 to-stone-900 text-amber-50 rounded-3xl p-5 md:p-6 space-y-3 shadow-lg">
        <div className="text-[11px] text-amber-300 font-semibold">时空秩序修复 · 从早到晚</div>
        <h3 className="text-xl font-extrabold">{round.era}</h3>
        <div className="rounded-xl px-4 py-2.5 text-xs bg-white/10">{feedback}</div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {shuffled.map((ev) => {
            const doneIdx = picked.findIndex((p) => p.label === ev.label);
            const done = doneIdx !== -1;
            return (
              <button
                key={ev.label}
                type="button"
                disabled={done || locking}
                onClick={() => handlePick(ev)}
                className={`p-4 rounded-2xl border-2 text-left transition ${
                  done
                    ? "bg-emerald-50 border-emerald-400 text-emerald-900"
                    : "bg-slate-50 border-slate-200 hover:border-amber-400 text-slate-800"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold">{ev.label}</span>
                  {done && (
                    <span className="text-xs font-extrabold text-emerald-700">
                      #{doneIdx + 1} · {ev.year}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ==================== 5. 地理 · 气候侦探 ==================== */
export function ClimateDetectiveGame({ muted, onBack, onPointsUpdated }: GameCommonProps) {
  const [idx, setIdx] = useState(0);
  const [runId, setRunId] = useState(makeRunId);
  const [mistakes, setMistakes] = useState(0);
  const [feedback, setFeedback] = useState("根据气温、降水与植被线索，推断正确的气候类型！");
  const [victory, setVictory] = useState(false);
  const [rewardMsg, setRewardMsg] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);

  const round = CLIMATE_ROUNDS[idx];
  const stars = mistakes === 0 ? 3 : mistakes <= 2 ? 2 : 1;

  function restart() {
    setIdx(0);
    setRunId(makeRunId());
    setMistakes(0);
    setVictory(false);
    setRewardMsg(null);
    setLocking(false);
    setFeedback("根据气温、降水与植被线索，推断正确的气候类型！");
  }

  function handleGuess(opt: string) {
    if (locking) return;
    if (opt === round.answer) {
      playGameSound("hit", muted);
      setLocking(true);
      setFeedback(`🌍 破案成功！${round.explain}`);
      window.setTimeout(() => {
        if (idx + 1 < CLIMATE_ROUNDS.length) {
          setIdx((i) => i + 1);
          setLocking(false);
          setFeedback("线索更新！请判断下一处神秘地点的气候类型～");
        } else {
          playGameSound("victory", muted);
          setVictory(true);
          setLocking(false);
          awardPoints("climate_detective", runId, CLIMATE_ROUNDS.length, mistakes, setRewardMsg, onPointsUpdated);
        }
      }, 1400);
    } else {
      playGameSound("miss", muted);
      setMistakes((m) => m + 1);
      setFeedback(`不是「${opt}」哦，再仔细看看「雨热搭配」和典型城市/物产线索！`);
    }
  }

  if (victory) {
    return (
      <VictoryCard
        emoji="🌍"
        title="《气候侦探》全部破案！"
        subtitle={`成功识别 ${CLIMATE_ROUNDS.length} 种世界典型气候`}
        stars={stars}
        rewardMsg={rewardMsg}
        onRestart={restart}
        onBack={onBack}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 flex items-center justify-between">
        <span className="text-xs font-bold text-slate-800">🌍 地理 · 线索 {idx + 1}/{CLIMATE_ROUNDS.length}</span>
        <button type="button" onClick={onBack} className="text-xs font-semibold text-slate-500 hover:text-slate-800">
          ← 返回大厅
        </button>
      </div>

      <div className="bg-gradient-to-br from-cyan-900 via-sky-900 to-slate-900 text-white rounded-3xl p-5 md:p-6 space-y-3 shadow-lg">
        <div className="text-[11px] text-cyan-300 font-semibold">气象档案线索卡</div>
        <ul className="space-y-1.5 text-sm">
          {round.clues.map((c) => (
            <li key={c} className="flex items-start gap-2">
              <span>🔎</span>
              <span>{c}</span>
            </li>
          ))}
        </ul>
        <div className="rounded-xl px-4 py-2.5 text-xs bg-white/10">{feedback}</div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {round.options.map((opt) => (
          <button
            key={opt}
            type="button"
            disabled={locking}
            onClick={() => handleGuess(opt)}
            className="p-4 rounded-2xl border-2 border-slate-200 hover:border-cyan-500 hover:bg-cyan-50 text-sm font-bold text-slate-800 transition"
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ==================== 6. 政治/道法 · 法治辩论庭 ==================== */
export function LawCourtGame({ muted, onBack, onPointsUpdated }: GameCommonProps) {
  const [idx, setIdx] = useState(0);
  const [runId, setRunId] = useState(makeRunId);
  const [mistakes, setMistakes] = useState(0);
  const [feedback, setFeedback] = useState("仔细阅读案情，选择最符合法治与道德规范的判断！");
  const [victory, setVictory] = useState(false);
  const [rewardMsg, setRewardMsg] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);

  const cur = LAW_CASES[idx];
  const stars = mistakes === 0 ? 3 : mistakes <= 2 ? 2 : 1;

  function restart() {
    setIdx(0);
    setRunId(makeRunId());
    setMistakes(0);
    setVictory(false);
    setRewardMsg(null);
    setLocking(false);
    setFeedback("仔细阅读案情，选择最符合法治与道德规范的判断！");
  }

  function handleAnswer(opt: { label: string; correct: boolean }) {
    if (locking) return;
    if (opt.correct) {
      playGameSound("hit", muted);
      setLocking(true);
      setFeedback(`⚖️ 判决成立！${cur.explain}`);
      window.setTimeout(() => {
        if (idx + 1 < LAW_CASES.length) {
          setIdx((i) => i + 1);
          setLocking(false);
          setFeedback("开庭下一案！请做出最合法合理的判断。");
        } else {
          playGameSound("victory", muted);
          setVictory(true);
          setLocking(false);
          awardPoints("law_court", runId, LAW_CASES.length, mistakes, setRewardMsg, onPointsUpdated);
        }
      }, 1450);
    } else {
      playGameSound("miss", muted);
      setMistakes((m) => m + 1);
      setFeedback("法官敲槌：这个判断不够合法/妥当哦，换个选项再审一遍！");
    }
  }

  if (victory) {
    return (
      <VictoryCard
        emoji="⚖️"
        title="《法治辩论庭》全部结案！"
        subtitle={`成功审理 ${LAW_CASES.length} 起生活法治案例`}
        stars={stars}
        rewardMsg={rewardMsg}
        onRestart={restart}
        onBack={onBack}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 flex items-center justify-between">
        <span className="text-xs font-bold text-slate-800">⚖️ 道法/政治 · 案件 {idx + 1}/{LAW_CASES.length}</span>
        <button type="button" onClick={onBack} className="text-xs font-semibold text-slate-500 hover:text-slate-800">
          ← 返回大厅
        </button>
      </div>

      <div className="bg-gradient-to-br from-rose-950 via-slate-900 to-indigo-950 text-white rounded-3xl p-5 md:p-6 space-y-3 shadow-lg">
        <div className="text-[11px] text-rose-300 font-semibold">模拟小法庭 · 依法维权与公民素养</div>
        <h3 className="text-lg font-extrabold">{cur.title}</h3>
        <p className="text-sm text-slate-100 leading-relaxed">{cur.scenario}</p>
        <div className="rounded-xl px-4 py-2.5 text-xs bg-white/10">{feedback}</div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
        {cur.options.map((opt) => (
          <button
            key={opt.label}
            type="button"
            disabled={locking}
            onClick={() => handleAnswer(opt)}
            className="w-full p-3.5 rounded-2xl border-2 border-slate-200 hover:border-indigo-500 hover:bg-indigo-50 text-left text-sm font-semibold text-slate-800 transition"
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}
