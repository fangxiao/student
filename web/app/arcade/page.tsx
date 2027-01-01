"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { HanziGame } from "@/components/arcade/HanziGame";
import {
  ClimateDetectiveGame,
  HistoryOrderGame,
  LawCourtGame,
} from "@/components/arcade/HumanitiesGames";
import {
  AtomBalancerGame,
  CircuitGame,
  GeneGardenGame,
} from "@/components/arcade/StemGames";
import { MeteorDefenseGame } from "@/components/arcade/MeteorDefenseGame";
import { PaperPlaneGame } from "@/components/arcade/PaperPlaneGame";
import { PoemLanternGame } from "@/components/arcade/PoemLanternGame";
import { WordBubbleGame } from "@/components/arcade/WordBubbleGame";
import { WordGame } from "@/components/arcade/WordGame";
import {
  ApiError,
  claimArcadeReward,
  claimDailyCheckin,
  createMemoryCard,
  getCachedTodayDashboard,
  getPointsBalance,
  getTodayDashboard,
  getToken,
  type PointsBalance,
  type TodaySummary,
} from "@/lib/api";
import {
  evaluateTokens,
  generateChallenge,
  generateDungeonRun,
  getGradeLabel,
  playGameSound,
  type DungeonChallenge,
  type MonsterSpec,
  type Operator,
  type RuneCard,
} from "@/lib/math-dungeon";

interface ExprToken {
  kind: "card" | "op" | "paren";
  value: string;
  cardId?: string;
}

type Phase = "lobby" | "playing" | "victory";
type SelectedGame =
  | "hub"
  | "meteor"
  | "plane"
  | "lantern"
  | "bubble"
  | "math"
  | "hanzi"
  | "word"
  | "circuit"
  | "atom"
  | "gene"
  | "history"
  | "climate"
  | "law";
type CategoryFilter = "all" | "core" | "stem" | "humanities";

const GAME_CARDS: Array<{
  id: Exclude<SelectedGame, "hub">;
  subject: string;
  category: Exclude<CategoryFilter, "all">;
  icon: string;
  title: string;
  desc: string;
  action: string;
  badgeCls: string;
  borderCls: string;
  iconBgCls: string;
  actionCls: string;
}> = [
  {
    id: "math",
    subject: "数学",
    category: "core",
    icon: "🧮",
    title: "奇幻算术塔",
    desc: "用魔法数字卡凑出怪物护盾数字，破盾暴击爬上塔顶（小学 1–6 年级自适应）。",
    action: "开始闯关 →",
    badgeCls: "bg-indigo-50 text-indigo-700",
    borderCls: "border-indigo-200 hover:border-indigo-500",
    iconBgCls: "bg-indigo-50",
    actionCls: "text-indigo-600",
  },
  {
    id: "hanzi",
    subject: "语文",
    category: "core",
    icon: "📜",
    title: "拼出个字",
    desc: "选「形旁」表意、选「声旁」表音，亲手合成形声汉字（借鉴 Game-Anything）。",
    action: "开始造字 →",
    badgeCls: "bg-amber-50 text-amber-800",
    borderCls: "border-amber-200 hover:border-amber-500",
    iconBgCls: "bg-amber-50",
    actionCls: "text-amber-700",
  },
  {
    id: "word",
    subject: "英语",
    category: "core",
    icon: "🔤",
    title: "单词炼金坊",
    desc: "听标准发音、看例句线索，点选字母砖块拼出完整高频单词。",
    action: "开始拼词 →",
    badgeCls: "bg-emerald-50 text-emerald-700",
    borderCls: "border-emerald-200 hover:border-emerald-500",
    iconBgCls: "bg-emerald-50",
    actionCls: "text-emerald-700",
  },
  {
    id: "circuit",
    subject: "物理",
    category: "stem",
    icon: "⚡",
    title: "点亮小镇",
    desc: "切换串并联与单灯接线，用欧姆定律算准电流，撑过高峰不烧保险丝。",
    action: "开始接线 →",
    badgeCls: "bg-sky-50 text-sky-700",
    borderCls: "border-sky-200 hover:border-sky-500",
    iconBgCls: "bg-sky-50",
    actionCls: "text-sky-700",
  },
  {
    id: "atom",
    subject: "化学",
    category: "stem",
    icon: "🧪",
    title: "一个原子都不浪费",
    desc: "调节化学计量数，让反应前后每种元素的原子总数严丝合缝。",
    action: "开始配平 →",
    badgeCls: "bg-violet-50 text-violet-700",
    borderCls: "border-violet-200 hover:border-violet-500",
    iconBgCls: "bg-violet-50",
    actionCls: "text-violet-700",
  },
  {
    id: "gene",
    subject: "生物",
    category: "stem",
    icon: "🧬",
    title: "开什么花",
    desc: "选亲本基因型杂交，看 2×2 棋盘法预测紫花/白花比例，交付花店订单。",
    action: "开始育种 →",
    badgeCls: "bg-fuchsia-50 text-fuchsia-700",
    borderCls: "border-fuchsia-200 hover:border-fuchsia-500",
    iconBgCls: "bg-fuchsia-50",
    actionCls: "text-fuchsia-700",
  },
  {
    id: "history",
    subject: "历史",
    category: "humanities",
    icon: "🏛️",
    title: "时空秩序官",
    desc: "把打乱的重大历史事件按从早到晚依次排列，修复秦汉、隋唐与近代时间线。",
    action: "修复时空 →",
    badgeCls: "bg-orange-50 text-orange-800",
    borderCls: "border-orange-200 hover:border-orange-500",
    iconBgCls: "bg-orange-50",
    actionCls: "text-orange-700",
  },
  {
    id: "climate",
    subject: "地理",
    category: "humanities",
    icon: "🌍",
    title: "气候侦探",
    desc: "读懂气温、降水与物产线索，推断世界典型气候带（如雨热不同期）。",
    action: "开始推理 →",
    badgeCls: "bg-cyan-50 text-cyan-800",
    borderCls: "border-cyan-200 hover:border-cyan-500",
    iconBgCls: "bg-cyan-50",
    actionCls: "text-cyan-700",
  },
  {
    id: "law",
    subject: "政治/道法",
    category: "humanities",
    icon: "⚖️",
    title: "法治辩论庭",
    desc: "审理网购维权、隐私保护、交规与宪法小案例，做出合法合规判决。",
    action: "开始审案 →",
    badgeCls: "bg-rose-50 text-rose-700",
    borderCls: "border-rose-200 hover:border-rose-500",
    iconBgCls: "bg-rose-50",
    actionCls: "text-rose-700",
  },
];

export default function ArcadePage() {
  const [selectedGame, setSelectedGame] = useState<SelectedGame>("hub");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [grade, setGrade] = useState<number>(3);
  const [muted, setMuted] = useState(false);

  const [phase, setPhase] = useState<Phase>("lobby");
  const [monsters, setMonsters] = useState<MonsterSpec[]>([]);
  const [floorIdx, setFloorIdx] = useState(0);
  const [shieldIdx, setShieldIdx] = useState(0);
  const [challenge, setChallenge] = useState<DungeonChallenge | null>(null);
  const [tokens, setTokens] = useState<ExprToken[]>([]);

  const [combo, setCombo] = useState(0);
  const [coins, setCoins] = useState(0);
  const [mistakesCount, setMistakesCount] = useState(0);
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2>(0);
  const [feedback, setFeedback] = useState<{
    type: "idle" | "hit" | "miss" | "hint";
    text: string;
  }>({ type: "idle", text: "" });
  const [monsterShake, setMonsterShake] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const [savingTip, setSavingTip] = useState(false);
  const [tipSaved, setTipSaved] = useState(false);
  const [runId, setRunId] = useState<string>("");
  const [usedHintInRun, setUsedHintInRun] = useState(false);
  const [points, setPoints] = useState<PointsBalance | null>(null);
  const [rewardStatus, setRewardStatus] = useState<string | null>(null);
  const [checkingIn, setCheckingIn] = useState(false);

  useEffect(() => {
    const cached = getCachedTodayDashboard();
    if (cached) {
      setSummary(cached);
      const g = cached.profile.grade;
      if (g >= 1 && g <= 6) setGrade(g);
    }
    if (getToken()) {
      getTodayDashboard()
        .then((d) => {
          setSummary(d);
          const g = d.profile.grade;
          if (g >= 1 && g <= 6) setGrade(g);
        })
        .catch(() => {});
      getPointsBalance()
        .then((p) => setPoints(p))
        .catch(() => {});
    }
  }, []);

  const currentMonster = monsters[floorIdx] || null;
  const usedCardIds = useMemo(
    () => new Set(tokens.filter((t) => t.kind === "card" && t.cardId).map((t) => t.cardId!)),
    [tokens]
  );

  const liveValue = useMemo(() => {
    if (tokens.length === 0) return null;
    return evaluateTokens(tokens.map((t) => t.value));
  }, [tokens]);

  function startRun(selectedGrade = grade) {
    const run = generateDungeonRun();
    const newRunId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    setRunId(newRunId);
    setUsedHintInRun(false);
    setRewardStatus(null);
    setGrade(selectedGrade);
    setMonsters(run);
    setFloorIdx(0);
    setShieldIdx(0);
    setChallenge(generateChallenge(selectedGrade, 1));
    setTokens([]);
    setCombo(0);
    setCoins(0);
    setMistakesCount(0);
    setHintLevel(0);
    setTipSaved(false);
    setFeedback({ type: "idle", text: run[0].taunt });
    setPhase("playing");
    playGameSound("hint", muted);
  }

  function handleTapCard(card: RuneCard) {
    if (transitioning || usedCardIds.has(card.id)) return;
    const last = tokens[tokens.length - 1];
    // 防止连续点两张数字牌而没有运算符
    if (last && (last.kind === "card" || last.value === ")")) return;
    playGameSound("tap", muted);
    setTokens((prev) => [...prev, { kind: "card", value: String(card.value), cardId: card.id }]);
  }

  function handleTapOp(op: Operator) {
    if (transitioning) return;
    const last = tokens[tokens.length - 1];
    if (!last || last.kind === "op" || last.value === "(") return;
    playGameSound("tap", muted);
    setTokens((prev) => [...prev, { kind: "op", value: op }]);
  }

  function handleTapParen(p: "(" | ")") {
    if (transitioning) return;
    const last = tokens[tokens.length - 1];
    if (p === "(" && last && (last.kind === "card" || last.value === ")")) return;
    if (p === ")" && (!last || last.kind === "op" || last.value === "(")) return;
    playGameSound("tap", muted);
    setTokens((prev) => [...prev, { kind: "paren", value: p }]);
  }

  function handleBackspace() {
    if (transitioning) return;
    playGameSound("tap", muted);
    setTokens((prev) => prev.slice(0, -1));
  }

  function handleClear() {
    if (transitioning) return;
    playGameSound("tap", muted);
    setTokens([]);
  }

  function handleHint() {
    if (!challenge || transitioning) return;
    playGameSound("hint", muted);
    if (hintLevel === 0) {
      setHintLevel(1);
      setFeedback({ type: "hint", text: `🧚 小精灵：${challenge.hintFirstStep}` });
    } else {
      setHintLevel(2);
      setUsedHintInRun(true);
      setFeedback({
        type: "hint",
        text: `🧚 悄悄告诉你一种解法：${challenge.solutionExpr} = ${challenge.target}`,
      });
    }
  }

  function handleAttack() {
    if (!challenge || !currentMonster || transitioning) return;
    if (tokens.length === 0) {
      setFeedback({ type: "miss", text: "先点击下方魔法数字牌和符号，拼出你的破盾算式吧！" });
      return;
    }
    const val = evaluateTokens(tokens.map((t) => t.value));
    if (val === null) {
      playGameSound("miss", muted);
      setFeedback({ type: "miss", text: "这个算式好像没拼完整哦（检查括号或末尾符号）" });
      return;
    }

    if (Math.abs(val - challenge.target) < 1e-6) {
      playGameSound("hit", muted);
      const nextCombo = combo + 1;
      const earnedCoins = 20 + nextCombo * 5 + (hintLevel === 0 ? 10 : 0);
      setCombo(nextCombo);
      setCoins((c) => c + earnedCoins);
      setMonsterShake(true);
      setTransitioning(true);

      const hasMoreShields = shieldIdx + 1 < currentMonster.maxShields;
      setFeedback({
        type: "hit",
        text: hasMoreShields
          ? `⚡ 暴击破盾！+${earnedCoins} 金币 · ${currentMonster.name}还剩最后 1 层护盾！`
          : `💥 完美击破！+${earnedCoins} 金币 · 「${currentMonster.defeatLine}」`,
      });

      window.setTimeout(() => {
        setMonsterShake(false);
        setTokens([]);
        setHintLevel(0);
        if (hasMoreShields) {
          setShieldIdx((s) => s + 1);
          setChallenge(generateChallenge(grade, currentMonster.floor));
          setTransitioning(false);
        } else if (floorIdx + 1 < monsters.length) {
          const nextFloor = floorIdx + 1;
          setFloorIdx(nextFloor);
          setShieldIdx(0);
          setChallenge(generateChallenge(grade, monsters[nextFloor].floor));
          setFeedback({ type: "idle", text: monsters[nextFloor].taunt });
          setTransitioning(false);
        } else {
          playGameSound("victory", muted);
          setPhase("victory");
          setTransitioning(false);
          if (getToken()) {
            const finalMistakes = mistakesCount;
            const finalStars = finalMistakes === 0 ? 3 : finalMistakes <= 2 ? 2 : 1;
            claimArcadeReward({
              run_id: runId || `${Date.now()}`,
              grade,
              level: monsters.length,
              stars: finalStars,
              used_hint: usedHintInRun,
            })
              .then((res) => {
                setRewardStatus(
                  res.idempotent
                    ? "本局积分已领取过"
                    : `🎉 通关奖励 +${res.amount} 积分！${!usedHintInRun ? "（含无剧透独立通关 +10）" : ""}`
                );
                getPointsBalance().then(setPoints).catch(() => {});
              })
              .catch((err) => {
                if (err instanceof ApiError && err.code === "points_daily_limit_exceeded") {
                  setRewardStatus("今日游戏赚取积分已达上限（200 分），明天继续！");
                } else {
                  setRewardStatus(null);
                }
              });
          }
        }
      }, 950);
    } else {
      playGameSound("miss", muted);
      setCombo(0);
      setMistakesCount((m) => m + 1);
      const diff = Math.round((challenge.target - val) * 100) / 100;
      setFeedback({
        type: "miss",
        text:
          diff > 0
            ? `差一点点！你的算式是 ${val}，还差 ${diff} 才能击破护盾 ${challenge.target}～`
            : `威力过头啦！你的算式是 ${val}，比护盾 ${challenge.target} 多了 ${Math.abs(diff)}～`,
      });
    }
  }

  async function handleCollectTip() {
    if (!summary || savingTip || tipSaved || monsters.length === 0) return;
    const bossTip = monsters[monsters.length - 1].tip;
    setSavingTip(true);
    try {
      await createMemoryCard({
        subject: "数学",
        card_type: "formula",
        unit_tag: "奇幻算术塔战利品",
        front_md: bossTip.front,
        back_md: bossTip.back,
      });
      setTipSaved(true);
    } catch {
      // ignore if unauthenticated
    } finally {
      setSavingTip(false);
    }
  }

  const stars = mistakesCount === 0 ? 3 : mistakesCount <= 2 ? 2 : 1;

  return (
    <AppShell
      title="🎮 奇幻算术塔 · 趣味闯关"
      profile={summary?.profile}
      quota={summary?.quota}
      dueCount={(summary?.due_mistakes_count || 0) + (summary?.due_cards_count || 0)}
      subjectDueCounts={summary?.subject_due_counts}
    >
      <div className="max-w-3xl mx-auto space-y-5">
        {/* 顶栏音效与说明 */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="text-xs text-slate-500">
            独立游乐场 · 通关赚取墨枢统一积分，全生态通用
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {points && !points.daily_checkin_claimed && (
              <button
                type="button"
                disabled={checkingIn}
                onClick={async () => {
                  setCheckingIn(true);
                  try {
                    const res = await claimDailyCheckin();
                    setFeedback({
                      type: "hint",
                      text: res.already_claimed
                        ? "今日已完成签到，明天再来领 100 积分！"
                        : `🎁 每日签到成功！+${res.bonus || res.daily_checkin_bonus || 100} 积分已到账！`,
                    });
                    getPointsBalance().then(setPoints).catch(() => {});
                  } catch {
                    // ignore
                  } finally {
                    setCheckingIn(false);
                  }
                }}
                className="px-3 py-1 rounded-full bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold text-emerald-700"
              >
                {checkingIn ? "签到中..." : `📅 签到 +${points.daily_checkin_bonus || 100}`}
              </button>
            )}
            {points && (
              <span className="px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-xs font-bold text-amber-800">
                ⭐ {points.balance} 积分
              </span>
            )}
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="px-3 py-1 rounded-full bg-white border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              {muted ? "🔇 音效已关" : "🔊 音效已开"}
            </button>
          </div>
        </div>

        {selectedGame === "meteor" ? (
          <MeteorDefenseGame
            muted={muted}
            onBack={() => setSelectedGame("hub")}
            onPointsUpdated={() => getPointsBalance().then(setPoints).catch(() => {})}
          />
        ) : selectedGame === "plane" ? (
          <PaperPlaneGame
            muted={muted}
            onBack={() => setSelectedGame("hub")}
            onPointsUpdated={() => getPointsBalance().then(setPoints).catch(() => {})}
          />
        ) : selectedGame === "lantern" ? (
          <PoemLanternGame
            muted={muted}
            onBack={() => setSelectedGame("hub")}
            onPointsUpdated={() => getPointsBalance().then(setPoints).catch(() => {})}
          />
        ) : selectedGame === "bubble" ? (
          <WordBubbleGame
            muted={muted}
            onBack={() => setSelectedGame("hub")}
            onPointsUpdated={() => getPointsBalance().then(setPoints).catch(() => {})}
          />
        ) : selectedGame === "hanzi" ? (
          <HanziGame
            muted={muted}
            onBack={() => setSelectedGame("hub")}
            onPointsUpdated={() => getPointsBalance().then(setPoints).catch(() => {})}
          />
        ) : selectedGame === "word" ? (
          <WordGame
            muted={muted}
            onBack={() => setSelectedGame("hub")}
            onPointsUpdated={() => getPointsBalance().then(setPoints).catch(() => {})}
          />
        ) : selectedGame === "circuit" ? (
          <CircuitGame
            muted={muted}
            onBack={() => setSelectedGame("hub")}
            onPointsUpdated={() => getPointsBalance().then(setPoints).catch(() => {})}
          />
        ) : selectedGame === "atom" ? (
          <AtomBalancerGame
            muted={muted}
            onBack={() => setSelectedGame("hub")}
            onPointsUpdated={() => getPointsBalance().then(setPoints).catch(() => {})}
          />
        ) : selectedGame === "gene" ? (
          <GeneGardenGame
            muted={muted}
            onBack={() => setSelectedGame("hub")}
            onPointsUpdated={() => getPointsBalance().then(setPoints).catch(() => {})}
          />
        ) : selectedGame === "history" ? (
          <HistoryOrderGame
            muted={muted}
            onBack={() => setSelectedGame("hub")}
            onPointsUpdated={() => getPointsBalance().then(setPoints).catch(() => {})}
          />
        ) : selectedGame === "climate" ? (
          <ClimateDetectiveGame
            muted={muted}
            onBack={() => setSelectedGame("hub")}
            onPointsUpdated={() => getPointsBalance().then(setPoints).catch(() => {})}
          />
        ) : selectedGame === "law" ? (
          <LawCourtGame
            muted={muted}
            onBack={() => setSelectedGame("hub")}
            onPointsUpdated={() => getPointsBalance().then(setPoints).catch(() => {})}
          />
        ) : selectedGame === "hub" ? (
          <div className="space-y-4">
            {/* 主打真游戏双王牌：60fps Canvas 街机 + 物理弹射 */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-gradient-to-br from-slate-900 via-indigo-950 to-purple-950 text-white rounded-3xl p-5 shadow-xl border border-indigo-500/30 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-300 text-[11px] font-bold">
                    🔥 60fps 数学街机
                  </div>
                  <h2 className="text-xl md:text-2xl font-extrabold">🚀 数字陨石防卫战</h2>
                  <p className="text-xs text-indigo-100/85 leading-relaxed">
                    支持<strong>小学基础/进阶/初中挑战</strong> + 历史最高分纪录 + 冰冻/雷暴清屏大招 + 键盘{" "}
                    <strong className="text-amber-300">1/2/3/4</strong> 连发。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedGame("meteor")}
                  className="w-full py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm shadow-lg transition active:scale-95"
                >
                  🔥 立即开战
                </button>
              </div>

              <div className="bg-gradient-to-br from-sky-700 via-blue-800 to-indigo-900 text-white rounded-3xl p-5 shadow-xl border border-sky-300/30 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sky-300/20 border border-sky-200/40 text-sky-200 text-[11px] font-bold">
                    ✨ 60fps 物理弹射
                  </div>
                  <h2 className="text-xl md:text-2xl font-extrabold">✈️ 山谷纸飞机</h2>
                  <p className="text-xs text-sky-100/90 leading-relaxed">
                    拖拽蓄力发射！真实<strong>重力 + 逆风/顺风 + 上升热气流</strong>，吃掉金羽毛飞进热气球吊篮。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedGame("plane")}
                  className="w-full py-3 rounded-2xl bg-sky-300 hover:bg-sky-200 text-slate-950 font-extrabold text-sm shadow-lg transition active:scale-95"
                >
                  🛫 起飞挑战
                </button>
              </div>

              <div className="bg-gradient-to-br from-amber-900 via-orange-900 to-rose-950 text-white rounded-3xl p-5 shadow-xl border border-amber-400/30 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-300/20 border border-amber-200/40 text-amber-200 text-[11px] font-bold">
                    🏮 NEW · 60fps 语文街机
                  </div>
                  <h2 className="text-xl md:text-2xl font-extrabold">🏮 诗词灯笼雨</h2>
                  <p className="text-xs text-amber-100/90 leading-relaxed">
                    孔明灯载着汉字缓缓升空！在它飘走前点亮正确诗句字灯，绽放金色烟花。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedGame("lantern")}
                  className="w-full py-3 rounded-2xl bg-amber-300 hover:bg-amber-200 text-slate-950 font-extrabold text-sm shadow-lg transition active:scale-95"
                >
                  🏮 点灯开场
                </button>
              </div>

              <div className="bg-gradient-to-br from-cyan-800 via-teal-800 to-slate-900 text-white rounded-3xl p-5 shadow-xl border border-cyan-300/30 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-cyan-300/20 border border-cyan-200/40 text-cyan-200 text-[11px] font-bold">
                    🫧 NEW · 60fps 英语街机
                  </div>
                  <h2 className="text-xl md:text-2xl font-extrabold">🫧 单词泡泡突围</h2>
                  <p className="text-xs text-cyan-100/90 leading-relaxed">
                    听标准发音、倒计时戳破漂浮的字母泡泡！连续爆破拼出完整单词。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedGame("bubble")}
                  className="w-full py-3 rounded-2xl bg-cyan-300 hover:bg-cyan-200 text-slate-950 font-extrabold text-sm shadow-lg transition active:scale-95"
                >
                  🫧 开始戳泡泡
                </button>
              </div>
            </div>

            <div className="bg-gradient-to-br from-indigo-600 via-brand-600 to-purple-600 text-white rounded-3xl p-5 shadow-md flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-white/80 tracking-wider uppercase">
                  Zhixing Arcade · 全科 9 款互动闯关
                </div>
                <h3 className="text-lg font-extrabold mt-0.5">更多学科小游戏</h3>
              </div>
              <div className="inline-flex rounded-xl bg-white/15 p-1 text-xs shrink-0 flex-wrap">
                {([
                  { id: "all", label: "全部 9 科" },
                  { id: "core", label: "语数外" },
                  { id: "stem", label: "理化生" },
                  { id: "humanities", label: "史地政" },
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCategoryFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-lg font-semibold transition ${
                      categoryFilter === tab.id
                        ? "bg-white text-indigo-700"
                        : "text-white/90 hover:bg-white/10"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {GAME_CARDS.filter((g) => categoryFilter === "all" || g.category === categoryFilter).map(
                (card) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => {
                      setSelectedGame(card.id);
                      if (card.id === "math") setPhase("lobby");
                    }}
                    className={`text-left bg-white border-2 ${card.borderCls} rounded-2xl p-5 space-y-2.5 transition hover:-translate-y-0.5 hover:shadow-md`}
                  >
                    <div className={`w-12 h-12 rounded-2xl ${card.iconBgCls} grid place-items-center text-2xl`}>
                      {card.icon}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-full ${card.badgeCls} text-[10px] font-bold`}>
                        {card.subject}
                      </span>
                      <span className="text-[10px] text-amber-700 font-semibold">通关 +10~40 分</span>
                    </div>
                    <h3 className="text-base font-extrabold text-slate-900">{card.title}</h3>
                    <p className="text-xs text-slate-500 leading-relaxed">{card.desc}</p>
                    <div className={`text-xs font-bold ${card.actionCls} pt-1`}>{card.action}</div>
                  </button>
                )
              )}
            </div>
          </div>
        ) : null}

        {selectedGame === "math" && phase === "lobby" && (
          <div className="bg-gradient-to-br from-indigo-600 via-brand-600 to-purple-600 text-white rounded-3xl p-6 md:p-8 shadow-lg space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="w-16 h-16 rounded-2xl bg-white/15 backdrop-blur grid place-items-center text-4xl shrink-0">
                🏰
              </div>
              <div>
                <div className="text-xs font-semibold text-white/80 tracking-wider uppercase">
                  Math Dungeon · 小学专场
                </div>
                <h2 className="text-2xl md:text-3xl font-extrabold mt-0.5">奇幻算术塔</h2>
                <p className="text-sm text-white/90 mt-1">
                  用你手里的魔法数字卡组合出怪物头上的「护盾数字」，破盾暴击爬上塔顶，赢取秘籍卡！
                </p>
              </div>
            </div>

            <div className="bg-white/10 rounded-2xl p-4 space-y-2.5">
              <div className="text-xs font-semibold text-white/90">选择挑战难度（小学 1–6 年级）</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {[1, 2, 3, 4, 5, 6].map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGrade(g)}
                    className={`px-3 py-2.5 rounded-xl text-xs font-semibold transition border ${
                      grade === g
                        ? "bg-white text-indigo-700 border-white shadow-sm"
                        : "bg-white/10 text-white border-white/20 hover:bg-white/20"
                    }`}
                  >
                    {getGradeLabel(g)}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => startRun(grade)}
                className="px-8 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-900 font-extrabold text-base shadow-md transition active:scale-95"
              >
                ⚔️ 开始闯关（3 层 · 约 3 分钟）
              </button>
              <button
                type="button"
                onClick={() => setSelectedGame("hub")}
                className="px-5 py-3.5 rounded-2xl bg-white/15 hover:bg-white/25 text-white text-sm font-semibold transition"
              >
                ← 返回大厅
              </button>
            </div>
          </div>
        )}

        {selectedGame === "math" && phase === "playing" && currentMonster && challenge && (
          <div className="space-y-4">
            {/* 顶部进度与战绩栏 */}
            <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                {monsters.map((m, idx) => (
                  <div
                    key={m.id}
                    className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                      idx < floorIdx
                        ? "bg-emerald-100 text-emerald-700"
                        : idx === floorIdx
                          ? "bg-brand-600 text-white"
                          : "bg-slate-100 text-slate-400"
                    }`}
                  >
                    {idx < floorIdx ? "✓ " : ""}第 {m.floor} 层
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-3 text-xs font-bold">
                <span className="text-amber-600">🪙 {coins}</span>
                <span className="text-orange-600">🔥 连击 {combo}</span>
                <button
                  type="button"
                  onClick={() => setPhase("lobby")}
                  className="text-slate-400 hover:text-slate-600 font-medium"
                >
                  退出
                </button>
              </div>
            </div>

            {/* 怪物竞技场 */}
            <div className="bg-gradient-to-b from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-5 md:p-6 shadow-lg space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="text-[11px] text-indigo-300 font-semibold">
                    {currentMonster.title}
                  </div>
                  <div className="text-lg md:text-xl font-extrabold flex items-center gap-2">
                    <span>{currentMonster.name}</span>
                    {currentMonster.isBoss && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500 text-white">
                        BOSS
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 pt-1">
                    {Array.from({ length: currentMonster.maxShields }).map((_, i) => (
                      <span
                        key={i}
                        className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                          i < shieldIdx
                            ? "bg-slate-700 text-slate-400 line-through"
                            : i === shieldIdx
                              ? "bg-amber-400/20 text-amber-300 border border-amber-400/50"
                              : "bg-indigo-800 text-indigo-300"
                        }`}
                      >
                        🛡️ {i < shieldIdx ? "已破" : `第${i + 1}盾`}
                      </span>
                    ))}
                  </div>
                </div>

                <div
                  className={`text-6xl md:text-7xl select-none transition-transform duration-200 ${
                    monsterShake ? "scale-90 -rotate-12 opacity-80" : "hover:scale-105"
                  }`}
                >
                  {currentMonster.emoji}
                </div>

                {/* 护盾目标数字 */}
                <div className="bg-amber-400 text-slate-900 rounded-2xl px-4 py-3 text-center shadow-lg min-w-[96px]">
                  <div className="text-[10px] font-bold uppercase tracking-wide opacity-75">
                    目标护盾
                  </div>
                  <div className="text-3xl md:text-4xl font-extrabold leading-tight">
                    {challenge.target}
                  </div>
                </div>
              </div>

              {/* 实时反馈条 */}
              <div
                className={`rounded-xl px-4 py-2.5 text-xs md:text-sm font-medium ${
                  feedback.type === "hit"
                    ? "bg-emerald-500/20 border border-emerald-400/40 text-emerald-200"
                    : feedback.type === "miss"
                      ? "bg-amber-500/20 border border-amber-400/40 text-amber-200"
                      : feedback.type === "hint"
                        ? "bg-sky-500/20 border border-sky-400/40 text-sky-200"
                        : "bg-white/10 text-indigo-100"
                }`}
              >
                {feedback.text}
              </div>
            </div>

            {/* 算式蓄力槽 */}
            <div className="bg-white border-2 border-indigo-200 rounded-2xl p-4 flex items-center justify-between gap-3 flex-wrap min-h-[76px]">
              <div className="flex items-center gap-1.5 flex-wrap flex-1 min-w-0">
                {tokens.length === 0 ? (
                  <span className="text-sm text-slate-400">
                    点击下方魔法牌，拼出等于 <strong>{challenge.target}</strong> 的算式…
                  </span>
                ) : (
                  tokens.map((t, idx) => (
                    <span
                      key={idx}
                      className={`px-3 py-1.5 rounded-xl font-extrabold text-base md:text-lg ${
                        t.kind === "card"
                          ? "bg-indigo-100 text-indigo-800 border border-indigo-200"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {t.value}
                    </span>
                  ))
                )}
              </div>
              <div className="text-right shrink-0">
                <div className="text-[10px] text-slate-400">当前算式结果</div>
                <div
                  className={`text-xl font-extrabold ${
                    liveValue !== null && Math.abs(liveValue - challenge.target) < 1e-6
                      ? "text-emerald-600"
                      : "text-slate-700"
                  }`}
                >
                  {liveValue !== null ? `= ${liveValue}` : "= ?"}
                </div>
              </div>
            </div>

            {/* 手牌区：魔法数字卡 */}
            <div className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-4">
              <div>
                <div className="text-[11px] font-semibold text-slate-400 mb-2">
                  魔法数字卡（每张牌每回合用 1 次，不用全用完）
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-5 gap-2.5">
                  {challenge.cards.map((card) => {
                    const used = usedCardIds.has(card.id);
                    return (
                      <button
                        key={card.id}
                        type="button"
                        disabled={used || transitioning}
                        onClick={() => handleTapCard(card)}
                        className={`h-16 md:h-20 rounded-2xl font-extrabold text-2xl md:text-3xl border-2 transition active:scale-95 ${
                          used
                            ? "bg-slate-100 border-slate-200 text-slate-300 cursor-not-allowed"
                            : "bg-gradient-to-b from-white to-indigo-50 border-indigo-400 text-indigo-700 shadow-sm hover:-translate-y-0.5 hover:shadow-md"
                        }`}
                      >
                        {card.value}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 运算符按钮 */}
              <div className="flex items-center gap-2 flex-wrap">
                {challenge.allowedOps.map((op) => (
                  <button
                    key={op}
                    type="button"
                    disabled={transitioning}
                    onClick={() => handleTapOp(op)}
                    className="w-12 h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 font-extrabold text-lg transition active:scale-95"
                  >
                    {op}
                  </button>
                ))}
                {grade >= 3 && (
                  <>
                    <button
                      type="button"
                      disabled={transitioning}
                      onClick={() => handleTapParen("(")}
                      className="w-11 h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-base"
                    >
                      (
                    </button>
                    <button
                      type="button"
                      disabled={transitioning}
                      onClick={() => handleTapParen(")")}
                      className="w-11 h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-base"
                    >
                      )
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={transitioning}
                  onClick={handleBackspace}
                  className="px-3 h-11 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-600"
                >
                  ← 退格
                </button>
                <button
                  type="button"
                  disabled={transitioning}
                  onClick={handleClear}
                  className="px-3 h-11 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-600"
                >
                  清空
                </button>
              </div>

              {/* 行动按钮 */}
              <div className="flex items-center gap-3 pt-1 flex-wrap">
                <button
                  type="button"
                  disabled={transitioning}
                  onClick={handleAttack}
                  className="flex-1 min-w-[180px] py-3.5 rounded-2xl bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-extrabold text-base shadow-md transition active:scale-95"
                >
                  ⚡ 发射破盾！
                </button>
                <button
                  type="button"
                  disabled={transitioning}
                  onClick={handleHint}
                  className="px-4 py-3.5 rounded-2xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 font-bold text-sm transition"
                >
                  🧚 {hintLevel === 0 ? "精灵提示" : "看解法"}
                </button>
              </div>
            </div>
          </div>
        )}

        {selectedGame === "math" && phase === "victory" && monsters.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-3xl p-6 md:p-8 text-center space-y-5 shadow-md">
            <div className="text-5xl">🏆</div>
            <div>
              <h2 className="text-2xl font-extrabold text-slate-900">算术塔通关成功！</h2>
              <p className="text-sm text-slate-500 mt-1">
                {getGradeLabel(grade)} · 共击破 3 层守卫
              </p>
            </div>

            <div className="text-3xl tracking-widest">
              {"⭐".repeat(stars)}
              {"☆".repeat(3 - stars)}
            </div>

            <div className="grid grid-cols-3 gap-3 max-w-md mx-auto">
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200">
                <div className="text-[11px] text-amber-700">收获金币</div>
                <div className="text-xl font-extrabold text-amber-900">{coins}</div>
              </div>
              <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
                <div className="text-[11px] text-emerald-700">最终连击</div>
                <div className="text-xl font-extrabold text-emerald-900">{combo}</div>
              </div>
              <div className="p-3 rounded-2xl bg-indigo-50 border border-indigo-200">
                <div className="text-[11px] text-indigo-700">失误次数</div>
                <div className="text-xl font-extrabold text-indigo-900">{mistakesCount}</div>
              </div>
            </div>

            {/* 战利品秘籍卡 */}
            <div className="max-w-md mx-auto text-left p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
              {rewardStatus && (
                <div className="mb-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
                  {rewardStatus}
                </div>
              )}
              {points && (
                <div className="mb-2 flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white border border-slate-200">
                  <div className="text-xs text-slate-700">
                    当前余额：<strong className="text-amber-700">{points.balance} 积分</strong>
                    <span className="text-[11px] text-slate-400 ml-1">
                      （今日已赚 {points.today_earned}/{points.today_earn_limit}）
                    </span>
                  </div>
                  <Link
                    href="/me"
                    className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-semibold shrink-0"
                  >
                    查看积分钱包 →
                  </Link>
                </div>
              )}
              <div className="text-xs font-bold text-brand-600">📜 掉落战利品 · 巧算秘籍卡</div>
              <div className="text-sm font-bold text-slate-900">
                {monsters[monsters.length - 1].tip.front}
              </div>
              <div className="text-xs text-slate-600 leading-relaxed">
                {monsters[monsters.length - 1].tip.back}
              </div>
              {summary && (
                <div className="pt-2">
                  <button
                    type="button"
                    disabled={savingTip || tipSaved}
                    onClick={handleCollectTip}
                    className="px-3.5 py-1.5 rounded-xl bg-brand-50 hover:bg-brand-100 text-brand-700 text-xs font-semibold disabled:opacity-60"
                  >
                    {tipSaved
                      ? "✓ 已收进我的公式记忆卡"
                      : savingTip
                        ? "收藏中..."
                        : "+ 收进我的公式记忆卡"}
                  </button>
                </div>
              )}
            </div>

            <div className="flex justify-center gap-3 flex-wrap pt-2">
              <button
                type="button"
                onClick={() => startRun(grade)}
                className="px-7 py-3 rounded-2xl bg-brand-600 hover:bg-brand-700 text-white font-bold text-sm shadow-sm"
              >
                🔁 再来一局
              </button>
              <button
                type="button"
                onClick={() => setPhase("lobby")}
                className="px-6 py-3 rounded-2xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-sm"
              >
                切换年级难度
              </button>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
