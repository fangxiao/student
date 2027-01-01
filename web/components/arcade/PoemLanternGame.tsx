"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { claimArcadeReward, getToken } from "@/lib/api";

interface PoemLanternProps {
  muted: boolean;
  onBack: () => void;
  onPointsUpdated: () => void;
}

interface Couplet {
  prompt: string;
  answer: string;
  full: string;
  author: string;
  distractors: string[];
}

const COUPLETS: Couplet[] = [
  { prompt: "床前明月光，疑是地上（　）。", answer: "霜", full: "床前明月光，疑是地上霜。", author: "李白《静夜思》", distractors: ["雪", "水", "花", "月"] },
  { prompt: "春眠不觉晓，处处闻啼（　）。", answer: "鸟", full: "春眠不觉晓，处处闻啼鸟。", author: "孟浩然《春晓》", distractors: ["风", "雨", "花", "鸡"] },
  { prompt: "白日依山尽，黄河入海（　）。", answer: "流", full: "白日依山尽，黄河入海流。", author: "王之涣《登鹳雀楼》", distractors: ["去", "来", "飞", "游"] },
  { prompt: "飞流直下三千尺，疑是银河落九（　）。", answer: "天", full: "飞流直下三千尺，疑是银河落九天。", author: "李白《望庐山瀑布》", distractors: ["州", "霄", "山", "海"] },
  { prompt: "海内存知己，天涯若比（　）。", answer: "邻", full: "海内存知己，天涯若比邻。", author: "王勃《送杜少府之任蜀州》", distractors: ["亲", "近", "友", "人"] },
  { prompt: "谁言寸草心，报得三春（　）。", answer: "晖", full: "谁言寸草心，报得三春晖。", author: "孟郊《游子吟》", distractors: ["光", "风", "阳", "暖"] },
  { prompt: "小荷才露尖尖角，早有蜻蜓立上（　）。", answer: "头", full: "小荷才露尖尖角，早有蜻蜓立上头。", author: "杨万里《小池》", distractors: ["尖", "边", "梢", "端"] },
  { prompt: "欲穷千里目，更上一层（　）。", answer: "楼", full: "欲穷千里目，更上一层楼。", author: "王之涣《登鹳雀楼》", distractors: ["台", "阁", "山", "云"] },
];

interface Lantern {
  id: number;
  char: string;
  x: number;
  y: number;
  vy: number;
  swayPhase: number;
  r: number;
  isAnswer: boolean;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

const LOGICAL_W = 800;
const LOGICAL_H = 420;
const TARGET_COUNT = 5;

function playLanternSfx(kind: "hit" | "miss" | "win", muted: boolean) {
  if (muted || typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const tone = (f1: number, f2: number, dur: number, wave: OscillatorType, vol: number, delay = 0) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(f1, now + delay);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, f2), now + delay + dur);
      gain.gain.setValueAtTime(vol, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur);
    };
    if (kind === "hit") {
      tone(587, 880, 0.14, "sine", 0.1);
      tone(880, 1174, 0.22, "triangle", 0.08, 0.08);
    } else if (kind === "miss") {
      tone(220, 140, 0.18, "sawtooth", 0.05);
    } else if (kind === "win") {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, f * 1.02, 0.25, "triangle", 0.1, i * 0.09));
    }
  } catch {
    // ignore autoplay restriction
  }
}

export function PoemLanternGame({ muted, onBack, onPointsUpdated }: PoemLanternProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const [uiState, setUiState] = useState<"ready" | "playing" | "victory" | "gameover">("ready");
  const [idx, setIdx] = useState(0);
  const [hp, setHp] = useState(3);
  const [score, setScore] = useState(0);
  const [curCouplet, setCurCouplet] = useState<Couplet>(COUPLETS[0]);
  const [banner, setBanner] = useState<string | null>(null);
  const [rewardMsg, setRewardMsg] = useState<string | null>(null);

  const simRef = useRef({
    running: false,
    lastTs: 0,
    t: 0,
    nextId: 1,
    idx: 0,
    hp: 3,
    score: 0,
    runId: "",
    queue: [] as Couplet[],
    lanterns: [] as Lantern[],
    sparks: [] as Spark[],
    stars: Array.from({ length: 48 }, () => ({
      x: Math.random() * LOGICAL_W,
      y: Math.random() * 240,
      r: 0.8 + Math.random() * 1.4,
      p: Math.random() * Math.PI * 2,
    })),
  });

  const spawnLanternWave = useCallback((c: Couplet) => {
    const s = simRef.current;
    const chars = [c.answer, ...c.distractors.slice(0, 3)].sort(() => Math.random() - 0.5);
    s.lanterns = chars.map((ch, i) => ({
      id: s.nextId++,
      char: ch,
      x: 130 + i * 180 + (Math.random() - 0.5) * 40,
      y: LOGICAL_H + 30 + Math.random() * 55,
      vy: -(48 + s.idx * 7 + Math.random() * 16), // float gently upward!
      swayPhase: Math.random() * Math.PI * 2,
      r: 32,
      isAnswer: ch === c.answer,
    }));
    setCurCouplet(c);
  }, []);

  const spawnFirework = (x: number, y: number, color: string, count = 24) => {
    const s = simRef.current;
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.25;
      const spd = 60 + Math.random() * 180;
      s.sparks.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 1,
        color,
      });
    }
  };

  const startGame = useCallback(() => {
    const s = simRef.current;
    const picked = [...COUPLETS].sort(() => Math.random() - 0.5).slice(0, TARGET_COUNT);
    s.running = true;
    s.lastTs = performance.now();
    s.queue = picked;
    s.idx = 0;
    s.hp = 3;
    s.score = 0;
    s.sparks = [];
    s.runId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    setIdx(0);
    setHp(3);
    setScore(0);
    setBanner(null);
    setRewardMsg(null);
    setUiState("playing");
    spawnLanternWave(picked[0]);
  }, [spawnLanternWave]);

  function handleCanvasPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const s = simRef.current;
    if (!s.running || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * LOGICAL_W;
    const y = ((e.clientY - rect.top) / rect.height) * LOGICAL_H;

    const hit = s.lanterns.find((l) => Math.hypot(l.x - x, l.y - y) <= l.r + 14);
    if (!hit) return;

    const cur = s.queue[s.idx];
    if (hit.isAnswer) {
      playLanternSfx("hit", muted);
      spawnFirework(hit.x, hit.y, "#fde047", 28);
      spawnFirework(hit.x, hit.y, "#fb923c", 16);
      s.lanterns = [];
      s.score += 100;
      setScore(s.score);
      setBanner(`✨ ${cur.full} —— ${cur.author}`);

      window.setTimeout(() => {
        if (!s.running) return;
        if (s.idx + 1 >= s.queue.length) {
          s.running = false;
          playLanternSfx("win", muted);
          setUiState("victory");
          if (getToken()) {
            claimArcadeReward({
              run_id: s.runId,
              game: "hanzi_builder",
              grade: 4,
              level: TARGET_COUNT,
              stars: s.hp >= 3 ? 3 : s.hp === 2 ? 2 : 1,
              used_hint: false,
            })
              .then((res) => {
                setRewardMsg(
                  res.idempotent
                    ? "本局生态积分已领取过"
                    : `⭐ 生态积分 +${res.amount}（已入钱包；本局战绩仅用于局内评价）`
                );
                onPointsUpdated();
              })
              .catch(() => {});
          }
        } else {
          s.idx += 1;
          setIdx(s.idx);
          setBanner(null);
          spawnLanternWave(s.queue[s.idx]);
        }
      }, 1100);
    } else {
      playLanternSfx("miss", muted);
      spawnFirework(hit.x, hit.y, "#94a3b8", 10);
      s.lanterns = s.lanterns.filter((l) => l.id !== hit.id);
      s.hp -= 1;
      setHp(Math.max(0, s.hp));
      if (s.hp <= 0) {
        s.running = false;
        setUiState("gameover");
      }
    }
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = LOGICAL_W * dpr;
    canvas.height = LOGICAL_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const loop = (ts: number) => {
      const s = simRef.current;
      const dt = Math.min(0.05, Math.max(0.001, (ts - (s.lastTs || ts)) / 1000));
      s.lastTs = ts;
      s.t += dt;

      if (s.running) {
        let escapedCorrect = false;
        for (const l of s.lanterns) {
          l.y += l.vy * dt;
          l.x += Math.sin(s.t * 1.8 + l.swayPhase) * 22 * dt;
          if (l.y < -45 && l.isAnswer) escapedCorrect = true;
        }
        if (escapedCorrect) {
          playLanternSfx("miss", muted);
          s.hp -= 1;
          setHp(Math.max(0, s.hp));
          if (s.hp <= 0) {
            s.running = false;
            setUiState("gameover");
          } else {
            spawnLanternWave(s.queue[s.idx]);
          }
        }
      }

      s.sparks = s.sparks.filter((sp) => {
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vy += 120 * dt;
        sp.life -= dt * 1.4;
        return sp.life > 0;
      });

      // DRAW warm night sky
      const bg = ctx.createLinearGradient(0, 0, 0, LOGICAL_H);
      bg.addColorStop(0, "#17153b");
      bg.addColorStop(0.65, "#432c52");
      bg.addColorStop(1, "#7c2d12");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

      // Stars
      for (const st of s.stars) {
        ctx.fillStyle = `rgba(254, 249, 195, ${0.4 + 0.4 * Math.sin(s.t * 2 + st.p)})`;
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Moon
      ctx.fillStyle = "#fef08a";
      ctx.shadowColor = "#fde047";
      ctx.shadowBlur = 24;
      ctx.beginPath();
      ctx.arc(690, 72, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      // Floating glowing lanterns
      for (const l of s.lanterns) {
        ctx.save();
        ctx.translate(l.x, l.y);
        // Glow halo
        ctx.fillStyle = "rgba(251, 146, 60, 0.25)";
        ctx.beginPath();
        ctx.arc(0, 0, l.r + 14, 0, Math.PI * 2);
        ctx.fill();

        // Lantern body
        const g = ctx.createRadialGradient(0, 6, 4, 0, 0, l.r);
        g.addColorStop(0, "#fef08a");
        g.addColorStop(0.65, "#f97316");
        g.addColorStop(1, "#b91c1c");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect(-26, -32, 52, 64, 18);
        ctx.fill();
        ctx.strokeStyle = "#fde68a";
        ctx.lineWidth = 2;
        ctx.stroke();

        // Tassel
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 32);
        ctx.lineTo(0, 48);
        ctx.stroke();

        // Character
        ctx.fillStyle = "#450a0a";
        ctx.font = '900 28px "PingFang SC", "Hiragino Sans GB", sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(l.char, 0, 2);
        ctx.restore();
      }

      // Sparks
      for (const sp of s.sparks) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, sp.life);
        ctx.fillStyle = sp.color;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 4 * sp.life, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [muted, spawnLanternWave]);

  return (
    <div className="space-y-3">
      <div className="bg-slate-900 text-white rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 text-xs md:text-sm font-bold">
          <span className="text-rose-400">{"❤️".repeat(hp)}{"🖤".repeat(Math.max(0, 3 - hp))}</span>
          <span className="text-amber-300">战绩 {score}</span>
          <span className="text-orange-200">🏮 第 {idx + 1}/{TARGET_COUNT} 首</span>
        </div>
        <button type="button" onClick={onBack} className="text-xs font-semibold text-slate-300 hover:text-white">
          ← 返回大厅
        </button>
      </div>

      {uiState === "playing" && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 text-center">
          <div className="text-base md:text-lg font-extrabold text-amber-950">
            {banner || curCouplet.prompt}
          </div>
          <div className="text-[11px] text-amber-700 mt-0.5">
            {banner ? "正在放飞下一盏孔明灯…" : "在孔明灯飘出夜空前，点击正确的汉字灯笼！"}
          </div>
        </div>
      )}

      <div className="relative rounded-3xl overflow-hidden border-2 border-amber-400/50 shadow-2xl">
        <canvas
          ref={canvasRef}
          onPointerDown={handleCanvasPointerDown}
          className="w-full h-auto block cursor-pointer select-none touch-manipulation"
          style={{ aspectRatio: `${LOGICAL_W} / ${LOGICAL_H}` }}
        />

        {uiState === "ready" && (
          <div className="absolute inset-0 bg-slate-950/65 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="text-5xl">🏮</div>
            <h2 className="text-2xl md:text-3xl font-extrabold text-white">诗词灯笼雨</h2>
            <p className="text-xs md:text-sm text-amber-100 max-w-md">
              孔明灯载着汉字缓缓升空！在它飘走前点亮正确诗句字灯，绽放金色烟花赢取墨枢积分！
            </p>
            <button
              type="button"
              onClick={startGame}
              className="px-9 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-base shadow-lg transition active:scale-95"
            >
              🏮 点灯开场
            </button>
          </div>
        )}

        {(uiState === "victory" || uiState === "gameover") && (
          <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="text-5xl">{uiState === "victory" ? "🎆" : "💨"}</div>
            <h2 className="text-2xl font-extrabold text-white">
              {uiState === "victory" ? "满天诗灯为你点亮！" : "灯笼飘走啦，再来一次！"}
            </h2>
            <div className="text-sm font-bold text-amber-300">本局战绩：{score}</div>
            {rewardMsg && (
              <div className="px-4 py-2 rounded-xl bg-amber-400/20 border border-amber-300/40 text-amber-200 text-xs font-bold">
                {rewardMsg}
              </div>
            )}
            <div className="flex gap-3">
              <button
                type="button"
                onClick={startGame}
                className="px-7 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm"
              >
                🔁 再玩一局
              </button>
              <button
                type="button"
                onClick={onBack}
                className="px-5 py-3 rounded-2xl bg-white/15 hover:bg-white/25 text-white font-semibold text-sm"
              >
                返回大厅
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
