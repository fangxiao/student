"use client";

import { useState } from "react";
import { claimArcadeReward, getToken, type ArcadeGameId } from "@/lib/api";
import { playGameSound } from "@/lib/math-dungeon";
import {
  calcCircuit,
  calcPunnett,
  CHEM_EQUATIONS,
  CIRCUIT_LEVELS,
  GENE_ORDERS,
  type CircuitMode,
  type Genotype,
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

function awardPoints(
  game: ArcadeGameId,
  runId: string,
  level: number,
  mistakes: number,
  usedHint: boolean,
  onDone: (msg: string) => void,
  onPointsUpdated: () => void
) {
  if (!getToken()) return;
  const stars = mistakes === 0 ? 3 : mistakes <= 2 ? 2 : 1;
  claimArcadeReward({ run_id: runId, game, grade: 6, level, stars, used_hint: usedHint })
    .then((res) => {
      onDone(
        res.idempotent
          ? "本局积分已领取过"
          : `🎉 通关奖励 +${res.amount} 积分！${!usedHint ? "（含独立通关 +10）" : ""}`
      );
      onPointsUpdated();
    })
    .catch(() => {});
}

/* ==================== 1. 物理 · 点亮小镇 ==================== */
export function CircuitGame({ muted, onBack, onPointsUpdated }: GameCommonProps) {
  const [idx, setIdx] = useState(0);
  const [runId, setRunId] = useState(makeRunId);
  const [mode, setMode] = useState<CircuitMode>("series");
  const [mistakes, setMistakes] = useState(0);
  const [usedHint, setUsedHint] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [feedback, setFeedback] = useState("选择接线方式，让总电流落在安全亮灯区间且不烧断保险丝！");
  const [victory, setVictory] = useState(false);
  const [rewardMsg, setRewardMsg] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);

  const level = CIRCUIT_LEVELS[idx];
  const { resistance, current } = calcCircuit(level, mode);
  const blown = current > level.fuseMax;
  const inRange = current >= level.targetMin && current <= level.targetMax && !blown;
  const stars = mistakes === 0 ? 3 : mistakes <= 2 ? 2 : 1;

  function restart() {
    setIdx(0);
    setRunId(makeRunId());
    setMode("series");
    setMistakes(0);
    setUsedHint(false);
    setShowHint(false);
    setVictory(false);
    setRewardMsg(null);
    setLocking(false);
    setFeedback("选择接线方式，让总电流落在安全亮灯区间且不烧断保险丝！");
  }

  function handleSwitchOn() {
    if (locking) return;
    if (inRange) {
      playGameSound("hit", muted);
      setLocking(true);
      setFeedback(`💡 完美通电！${level.explain}`);
      window.setTimeout(() => {
        if (idx + 1 < CIRCUIT_LEVELS.length) {
          setIdx((i) => i + 1);
          setMode("series");
          setShowHint(false);
          setLocking(false);
          setFeedback("切换成功！请继续给下一家小店接线～");
        } else {
          playGameSound("victory", muted);
          setVictory(true);
          setLocking(false);
          awardPoints("circuit_keeper", runId, CIRCUIT_LEVELS.length, mistakes, usedHint, setRewardMsg, onPointsUpdated);
        }
      }, 1350);
    } else {
      playGameSound("miss", muted);
      setMistakes((m) => m + 1);
      setFeedback(
        blown
          ? `🔥 啪！电流 ${current}A 超过保险丝上限 ${level.fuseMax}A，保险丝熔断啦！试试增大电阻。`
          : current < level.targetMin
            ? `🌑 灯光太暗了！当前 ${current}A 小于要求 ${level.targetMin}A，试试减小总电阻。`
            : `⚠️ 电流 ${current}A 高于目标上限 ${level.targetMax}A，再调整一下接法。`
      );
    }
  }

  if (victory) {
    return (
      <VictoryCard
        emoji="⚡"
        title="《点亮小镇》全部通电！"
        subtitle={`成功完成 ${CIRCUIT_LEVELS.length} 家小店电路设计`}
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
        <span className="text-xs font-bold text-slate-800">⚡ 物理 · 第 {idx + 1}/{CIRCUIT_LEVELS.length} 店</span>
        <button type="button" onClick={onBack} className="text-xs font-semibold text-slate-500 hover:text-slate-800">
          ← 返回大厅
        </button>
      </div>

      <div className="bg-gradient-to-br from-slate-900 via-sky-950 to-slate-900 text-white rounded-3xl p-5 md:p-6 space-y-4 shadow-lg">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="text-[11px] text-sky-300 font-semibold">欧姆定律实战 · I = U ÷ R</div>
            <h3 className="text-xl font-extrabold mt-0.5">{level.title}</h3>
            <div className="text-xs text-sky-100/80 mt-1">
              电源电压 <strong>{level.voltage}V</strong> · 灯泡电阻 <strong>{level.r1}Ω</strong> 与 <strong>{level.r2}Ω</strong> · 保险丝上限 <strong className="text-rose-300">{level.fuseMax}A</strong>
            </div>
          </div>
          <div className="px-4 py-2.5 rounded-2xl bg-sky-400/20 border border-sky-300/40 text-center">
            <div className="text-[10px] text-sky-200">目标安全电流</div>
            <div className="text-lg font-extrabold text-amber-300">
              {level.targetMin}~{level.targetMax} A
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="p-3 rounded-xl bg-white/10">
            <div className="text-[10px] text-sky-200">当前总电阻 R</div>
            <div className="text-lg font-extrabold">{resistance} Ω</div>
          </div>
          <div className={`p-3 rounded-xl ${blown ? "bg-rose-500/30" : inRange ? "bg-emerald-500/30" : "bg-white/10"}`}>
            <div className="text-[10px] text-sky-200">实时电流 I</div>
            <div className="text-lg font-extrabold">{current} A</div>
          </div>
          <div className="p-3 rounded-xl bg-white/10">
            <div className="text-[10px] text-sky-200">灯光状态</div>
            <div className="text-lg font-extrabold">{blown ? "🔥 熔断" : inRange ? "💡 刚好" : current < level.targetMin ? "🌑 过暗" : "⚠️ 偏高"}</div>
          </div>
        </div>

        <div className="rounded-xl px-4 py-2.5 text-xs bg-white/10 text-sky-50">
          {showHint ? `💡 提示：${level.hint}` : feedback}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {([
            { id: "single1", label: `单接灯泡 ${level.r1}Ω`, desc: `R = ${level.r1}Ω` },
            { id: "series", label: `串联 ${level.r1}Ω + ${level.r2}Ω`, desc: `R 变大 = ${level.r1 + level.r2}Ω` },
            { id: "parallel", label: `并联 ${level.r1}Ω ∥ ${level.r2}Ω`, desc: `R 变小 = ${Math.round(((level.r1 * level.r2) / (level.r1 + level.r2)) * 100) / 100}Ω` },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={locking}
              onClick={() => {
                playGameSound("tap", muted);
                setMode(opt.id);
              }}
              className={`p-3.5 rounded-2xl border-2 text-left transition ${
                mode === opt.id
                  ? "bg-sky-50 border-sky-500 text-sky-900"
                  : "bg-slate-50 border-slate-200 hover:border-sky-300 text-slate-800"
              }`}
            >
              <div className="text-sm font-bold">{opt.label}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</div>
            </button>
          ))}
        </div>

        <div className="flex gap-2.5 flex-wrap">
          <button
            type="button"
            disabled={locking}
            onClick={handleSwitchOn}
            className="flex-1 min-w-[160px] py-3.5 rounded-2xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white font-extrabold text-sm"
          >
            🔌 合闸通电测试
          </button>
          <button
            type="button"
            disabled={locking || showHint}
            onClick={() => {
              playGameSound("hint", muted);
              setShowHint(true);
              setUsedHint(true);
            }}
            className="px-4 py-3.5 rounded-2xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 font-bold text-xs disabled:opacity-50"
          >
            💡 提示
          </button>
        </div>
      </div>
    </div>
  );
}

/* ==================== 2. 化学 · 一个原子都不浪费 ==================== */
export function AtomBalancerGame({ muted, onBack, onPointsUpdated }: GameCommonProps) {
  const [idx, setIdx] = useState(0);
  const [runId, setRunId] = useState(makeRunId);
  const [leftCoef, setLeftCoef] = useState<number[]>([1, 1]);
  const [rightCoef, setRightCoef] = useState<number[]>([1]);
  const [mistakes, setMistakes] = useState(0);
  const [usedHint, setUsedHint] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [feedback, setFeedback] = useState("调节左右化学计量数，让每种元素的原子总数完全相等！");
  const [victory, setVictory] = useState(false);
  const [rewardMsg, setRewardMsg] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);

  const eq = CHEM_EQUATIONS[idx];
  const elements = Array.from(
    new Set([...eq.left.flatMap((x) => Object.keys(x.atoms)), ...eq.right.flatMap((x) => Object.keys(x.atoms))])
  );

  function countSide(items: { atoms: Record<string, number> }[], coefs: number[], el: string) {
    return items.reduce((sum, item, i) => sum + (item.atoms[el] || 0) * (coefs[i] || 1), 0);
  }

  function loadEq(nextIdx: number) {
    const next = CHEM_EQUATIONS[nextIdx];
    setIdx(nextIdx);
    setLeftCoef(next.left.map(() => 1));
    setRightCoef(next.right.map(() => 1));
    setShowHint(false);
    setLocking(false);
  }

  function restart() {
    setRunId(makeRunId());
    setMistakes(0);
    setUsedHint(false);
    setVictory(false);
    setRewardMsg(null);
    loadEq(0);
    setFeedback("调节左右化学计量数，让每种元素的原子总数完全相等！");
  }

  const allBalanced = elements.every(
    (el) => countSide(eq.left, leftCoef, el) === countSide(eq.right, rightCoef, el)
  );
  const stars = mistakes === 0 ? 3 : mistakes <= 2 ? 2 : 1;

  function handleVerify() {
    if (locking) return;
    if (allBalanced) {
      playGameSound("hit", muted);
      setLocking(true);
      setFeedback(`🧪 配平成功！${eq.explain}`);
      window.setTimeout(() => {
        if (idx + 1 < CHEM_EQUATIONS.length) {
          loadEq(idx + 1);
          setFeedback("太棒了！继续下一道反应方程式配平～");
        } else {
          playGameSound("victory", muted);
          setVictory(true);
          setLocking(false);
          awardPoints("atom_balancer", runId, CHEM_EQUATIONS.length, mistakes, usedHint, setRewardMsg, onPointsUpdated);
        }
      }, 1350);
    } else {
      playGameSound("miss", muted);
      setMistakes((m) => m + 1);
      const unbalanced = elements.filter(
        (el) => countSide(eq.left, leftCoef, el) !== countSide(eq.right, rightCoef, el)
      );
      setFeedback(`原子还没守恒哦！请再核对：${unbalanced.join("、")}。`);
    }
  }

  if (victory) {
    return (
      <VictoryCard
        emoji="🧪"
        title="《一个原子都不浪费》通关！"
        subtitle={`已精准配平 ${CHEM_EQUATIONS.length} 个经典化学方程式`}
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
        <span className="text-xs font-bold text-slate-800">🧪 化学 · 第 {idx + 1}/{CHEM_EQUATIONS.length} 反应</span>
        <button type="button" onClick={onBack} className="text-xs font-semibold text-slate-500 hover:text-slate-800">
          ← 返回大厅
        </button>
      </div>

      <div className="bg-gradient-to-br from-violet-900 via-purple-900 to-slate-900 text-white rounded-3xl p-5 md:p-6 space-y-4 shadow-lg">
        <div>
          <div className="text-[11px] text-purple-300 font-semibold">质量守恒定律 · 反应前后原子数相等</div>
          <h3 className="text-xl font-extrabold mt-0.5">{eq.title}</h3>
        </div>

        <div className="flex items-center justify-center gap-2 flex-wrap py-2">
          {eq.left.map((item, i) => (
            <div key={`l-${item.formula}`} className="flex items-center gap-1.5">
              {i > 0 && <span className="text-lg font-bold text-purple-300">+</span>}
              <div className="flex items-center gap-1 bg-white/15 rounded-xl px-2 py-1.5">
                <button
                  type="button"
                  onClick={() => {
                    playGameSound("tap", muted);
                    setLeftCoef((prev) => prev.map((v, k) => (k === i ? Math.max(1, v - 1) : v)));
                  }}
                  className="w-6 h-6 rounded-lg bg-white/20 hover:bg-white/30 font-bold text-xs"
                >
                  -
                </button>
                <span className="w-5 text-center font-extrabold text-amber-300">{leftCoef[i] ?? 1}</span>
                <button
                  type="button"
                  onClick={() => {
                    playGameSound("tap", muted);
                    setLeftCoef((prev) => prev.map((v, k) => (k === i ? Math.min(6, v + 1) : v)));
                  }}
                  className="w-6 h-6 rounded-lg bg-white/20 hover:bg-white/30 font-bold text-xs"
                >
                  +
                </button>
                <span className="font-extrabold text-lg pl-1">{item.formula}</span>
              </div>
            </div>
          ))}
          <span className="text-xl font-extrabold text-purple-200 px-1">→</span>
          {eq.right.map((item, i) => (
            <div key={`r-${item.formula}`} className="flex items-center gap-1.5">
              {i > 0 && <span className="text-lg font-bold text-purple-300">+</span>}
              <div className="flex items-center gap-1 bg-white/15 rounded-xl px-2 py-1.5">
                <button
                  type="button"
                  onClick={() => {
                    playGameSound("tap", muted);
                    setRightCoef((prev) => prev.map((v, k) => (k === i ? Math.max(1, v - 1) : v)));
                  }}
                  className="w-6 h-6 rounded-lg bg-white/20 hover:bg-white/30 font-bold text-xs"
                >
                  -
                </button>
                <span className="w-5 text-center font-extrabold text-amber-300">{rightCoef[i] ?? 1}</span>
                <button
                  type="button"
                  onClick={() => {
                    playGameSound("tap", muted);
                    setRightCoef((prev) => prev.map((v, k) => (k === i ? Math.min(6, v + 1) : v)));
                  }}
                  className="w-6 h-6 rounded-lg bg-white/20 hover:bg-white/30 font-bold text-xs"
                >
                  +
                </button>
                <span className="font-extrabold text-lg pl-1">{item.formula}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {elements.map((el) => {
            const l = countSide(eq.left, leftCoef, el);
            const r = countSide(eq.right, rightCoef, el);
            const ok = l === r;
            return (
              <div
                key={el}
                className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between ${
                  ok ? "bg-emerald-500/30 border border-emerald-300/50" : "bg-white/10"
                }`}
              >
                <span>{el} 原子</span>
                <span>
                  {l} vs {r} {ok ? "✓" : ""}
                </span>
              </div>
            );
          })}
        </div>

        <div className="rounded-xl px-4 py-2.5 text-xs bg-white/10">
          {showHint ? `💡 提示：${eq.hint}` : feedback}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex gap-2.5 flex-wrap">
        <button
          type="button"
          disabled={locking}
          onClick={handleVerify}
          className="flex-1 min-w-[160px] py-3.5 rounded-2xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white font-extrabold text-sm"
        >
          ⚗️ 开始合成验平
        </button>
        <button
          type="button"
          disabled={locking || showHint}
          onClick={() => {
            playGameSound("hint", muted);
            setShowHint(true);
            setUsedHint(true);
          }}
          className="px-4 py-3.5 rounded-2xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 font-bold text-xs disabled:opacity-50"
        >
          💡 提示
        </button>
      </div>
    </div>
  );
}

/* ==================== 3. 生物 · 开什么花 ==================== */
export function GeneGardenGame({ muted, onBack, onPointsUpdated }: GameCommonProps) {
  const [idx, setIdx] = useState(0);
  const [runId, setRunId] = useState(makeRunId);
  const [p1, setP1] = useState<Genotype>("AA");
  const [p2, setP2] = useState<Genotype>("aa");
  const [mistakes, setMistakes] = useState(0);
  const [usedHint, setUsedHint] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [feedback, setFeedback] = useState("挑选两株亲本花朵进行杂交，观察 2×2 棋盘法后代比例！");
  const [victory, setVictory] = useState(false);
  const [rewardMsg, setRewardMsg] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);

  const order = GENE_ORDERS[idx];
  const { grid, dominantPct } = calcPunnett(p1, p2);
  const ok = dominantPct === order.targetDominantPct;
  const stars = mistakes === 0 ? 3 : mistakes <= 2 ? 2 : 1;

  function restart() {
    setIdx(0);
    setRunId(makeRunId());
    setP1("AA");
    setP2("aa");
    setMistakes(0);
    setUsedHint(false);
    setShowHint(false);
    setVictory(false);
    setRewardMsg(null);
    setLocking(false);
    setFeedback("挑选两株亲本花朵进行杂交，观察 2×2 棋盘法后代比例！");
  }

  function handleDeliver() {
    if (locking) return;
    if (ok) {
      playGameSound("hit", muted);
      setLocking(true);
      setFeedback(`🌸 杂交成功！${order.explain}`);
      window.setTimeout(() => {
        if (idx + 1 < GENE_ORDERS.length) {
          setIdx((i) => i + 1);
          setShowHint(false);
          setLocking(false);
          setFeedback("客人非常满意！继续下一份花店遗传订单～");
        } else {
          playGameSound("victory", muted);
          setVictory(true);
          setLocking(false);
          awardPoints("gene_garden", runId, GENE_ORDERS.length, mistakes, usedHint, setRewardMsg, onPointsUpdated);
        }
      }, 1350);
    } else {
      playGameSound("miss", muted);
      setMistakes((m) => m + 1);
      setFeedback(`当前紫花比例是 ${dominantPct}%，目标是 ${order.targetDominantPct}%，换一对亲本基因型试试！`);
    }
  }

  if (victory) {
    return (
      <VictoryCard
        emoji="🧬"
        title="《开什么花》全部交付！"
        subtitle={`成功完成 ${GENE_ORDERS.length} 份孟德尔遗传育种订单`}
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
        <span className="text-xs font-bold text-slate-800">🧬 生物 · 订单 {idx + 1}/{GENE_ORDERS.length}</span>
        <button type="button" onClick={onBack} className="text-xs font-semibold text-slate-500 hover:text-slate-800">
          ← 返回大厅
        </button>
      </div>

      <div className="bg-gradient-to-br from-emerald-900 via-teal-900 to-slate-900 text-white rounded-3xl p-5 md:p-6 space-y-4 shadow-lg">
        <div>
          <div className="text-[11px] text-emerald-300 font-semibold">孟德尔遗传 · A 紫花（显性）/ a 白花（隐性）</div>
          <h3 className="text-xl font-extrabold mt-0.5">{order.title}</h3>
        </div>

        <div className="grid grid-cols-2 gap-3 max-w-xs mx-auto">
          {grid.map((g, i) => {
            const isDom = g.includes("A");
            return (
              <div
                key={i}
                className={`p-3 rounded-2xl text-center border ${
                  isDom
                    ? "bg-fuchsia-500/25 border-fuchsia-300/50 text-fuchsia-100"
                    : "bg-white/15 border-white/30 text-white"
                }`}
              >
                <div className="text-xl">{isDom ? "🌸" : "🌼"}</div>
                <div className="text-sm font-extrabold">{g}</div>
                <div className="text-[10px] opacity-80">{isDom ? "紫花" : "白花"}</div>
              </div>
            );
          })}
        </div>

        <div className="text-center text-xs font-bold">
          当前后代预测：<span className="text-fuchsia-300">紫花 {dominantPct}%</span> · 白花 {100 - dominantPct}%
        </div>

        <div className="rounded-xl px-4 py-2.5 text-xs bg-white/10">
          {showHint ? `💡 提示：${order.hint}` : feedback}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-4">
        <div className="grid grid-cols-2 gap-4">
          {([
            { label: "亲本 1", value: p1, set: setP1 },
            { label: "亲本 2", value: p2, set: setP2 },
          ] as const).map((parent) => (
            <div key={parent.label} className="space-y-1.5">
              <div className="text-xs font-bold text-slate-600">{parent.label}</div>
              <div className="flex gap-1.5">
                {(["AA", "Aa", "aa"] as Genotype[]).map((g) => (
                  <button
                    key={g}
                    type="button"
                    disabled={locking}
                    onClick={() => {
                      playGameSound("tap", muted);
                      parent.set(g);
                    }}
                    className={`flex-1 py-2.5 rounded-xl font-extrabold text-sm border-2 transition ${
                      parent.value === g
                        ? "bg-emerald-50 border-emerald-500 text-emerald-800"
                        : "bg-slate-50 border-slate-200 text-slate-700"
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="flex gap-2.5 flex-wrap">
          <button
            type="button"
            disabled={locking}
            onClick={handleDeliver}
            className="flex-1 min-w-[160px] py-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-sm"
          >
            🌱 培育并交付订单
          </button>
          <button
            type="button"
            disabled={locking || showHint}
            onClick={() => {
              playGameSound("hint", muted);
              setShowHint(true);
              setUsedHint(true);
            }}
            className="px-4 py-3.5 rounded-2xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 font-bold text-xs disabled:opacity-50"
          >
            💡 提示
          </button>
        </div>
      </div>
    </div>
  );
}
