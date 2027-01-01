"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { claimArcadeReward, getToken } from "@/lib/api";

interface PaperPlaneProps {
  muted: boolean;
  onBack: () => void;
  onPointsUpdated: () => void;
}

interface StageSpec {
  id: string;
  name: string;
  windX: number; // px/s^2 horizontal wind acceleration
  launchX: number;
  launchY: number;
  goalX: number;
  goalY: number;
  feathers: { x: number; y: number }[];
  thermals: { x: number; w: number; lift: number }[];
  skyTop: string;
  skyBottom: string;
  mountainColor: string;
}

const LOGICAL_W = 800;
const LOGICAL_H = 440;
const GRAVITY = 310;
const DRAG = 0.08;

const STAGES: StageSpec[] = [
  {
    id: "v1",
    name: "第 1 关 · 晨光微风",
    windX: 18,
    launchX: 110,
    launchY: 260,
    goalX: 650,
    goalY: 210,
    feathers: [
      { x: 310, y: 175 },
      { x: 475, y: 155 },
    ],
    thermals: [{ x: 390, w: 68, lift: 440 }],
    skyTop: "#1e3a8a",
    skyBottom: "#bae6fd",
    mountainColor: "#334155",
  },
  {
    id: "v2",
    name: "第 2 关 · 逆风峡谷",
    windX: -52,
    launchX: 105,
    launchY: 280,
    goalX: 660,
    goalY: 165,
    feathers: [
      { x: 280, y: 205 },
      { x: 465, y: 135 },
      { x: 565, y: 150 },
    ],
    thermals: [
      { x: 260, w: 62, lift: 490 },
      { x: 510, w: 72, lift: 520 },
    ],
    skyTop: "#7c2d12",
    skyBottom: "#fed7aa",
    mountainColor: "#44403c",
  },
  {
    id: "v3",
    name: "第 3 关 · 黄金强风",
    windX: -85,
    launchX: 98,
    launchY: 295,
    goalX: 675,
    goalY: 140,
    feathers: [
      { x: 245, y: 215 },
      { x: 410, y: 150 },
      { x: 565, y: 115 },
    ],
    thermals: [
      { x: 220, w: 60, lift: 540 },
      { x: 440, w: 68, lift: 560 },
    ],
    skyTop: "#312e81",
    skyBottom: "#c4b5fd",
    mountainColor: "#1e1b4b",
  },
];

function playPlaneSfx(
  kind: "launch" | "feather" | "land" | "crash" | "win",
  muted: boolean
) {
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
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, f2), now + delay + dur);
      gain.gain.setValueAtTime(vol, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur);
    };

    if (kind === "launch") tone(280, 620, 0.16, "triangle", 0.09);
    else if (kind === "feather") {
      tone(880, 1320, 0.12, "sine", 0.08);
      tone(1174, 1760, 0.16, "sine", 0.06, 0.05);
    } else if (kind === "land") {
      [523, 659, 784].forEach((f, i) => tone(f, f * 1.04, 0.2, "triangle", 0.09, i * 0.07));
    } else if (kind === "crash") {
      tone(180, 55, 0.22, "sawtooth", 0.08);
    } else if (kind === "win") {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, f * 1.02, 0.25, "triangle", 0.1, i * 0.09));
    }
  } catch {
    // ignore autoplay restriction
  }
}

export function PaperPlaneGame({ muted, onBack, onPointsUpdated }: PaperPlaneProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const [stageIdx, setStageIdx] = useState(0);
  const [tries, setTries] = useState(0);
  const [collectedFeathers, setCollectedFeathers] = useState(0);
  const [totalFeathers, setTotalFeathers] = useState(0);
  const [phase, setPhase] = useState<"aim" | "fly" | "stage_clear" | "victory">("aim");
  const [hintText, setHintText] = useState("用鼠标或手指从纸飞机位置向后拖拽，松手发射飞进热气球吊篮！");
  const [rewardMsg, setRewardMsg] = useState<string | null>(null);

  const simRef = useRef({
    stageIdx: 0,
    runId:
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    mode: "aim" as "aim" | "fly" | "stage_clear" | "victory",
    dragging: false,
    dragX: STAGES[0].launchX,
    dragY: STAGES[0].launchY,
    px: STAGES[0].launchX,
    py: STAGES[0].launchY,
    vx: 0,
    vy: 0,
    t: 0,
    lastTs: 0,
    caught: [] as boolean[],
    trail: [] as { x: number; y: number }[],
    particles: [] as { x: number; y: number; vx: number; vy: number; life: number; color: string }[],
    windStreaks: Array.from({ length: 18 }, () => ({
      x: Math.random() * LOGICAL_W,
      y: Math.random() * (LOGICAL_H - 90),
      len: 28 + Math.random() * 34,
      alpha: 0.16 + Math.random() * 0.25,
    })),
  });

  const resetPlane = useCallback((nextIdx: number) => {
    const st = STAGES[nextIdx];
    const s = simRef.current;
    s.stageIdx = nextIdx;
    s.mode = "aim";
    s.dragging = false;
    s.px = st.launchX;
    s.py = st.launchY;
    s.dragX = st.launchX;
    s.dragY = st.launchY;
    s.vx = 0;
    s.vy = 0;
    s.caught = st.feathers.map(() => false);
    s.trail = [];
    setStageIdx(nextIdx);
    setCollectedFeathers(0);
    setPhase("aim");
  }, []);

  const restartAll = useCallback(() => {
    simRef.current.runId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setTries(0);
    setTotalFeathers(0);
    setRewardMsg(null);
    setHintText("用鼠标或手指从纸飞机位置向后拖拽，松手发射飞进热气球吊篮！");
    resetPlane(0);
  }, [resetPlane]);

  const spawnBurst = (x: number, y: number, color: string, count = 16) => {
    const s = simRef.current;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.3;
      const spd = 60 + Math.random() * 140;
      s.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 1,
        color,
      });
    }
  };

  // Pointer coordinates mapped to logical canvas size
  function getCanvasPos(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * LOGICAL_W,
      y: ((e.clientY - rect.top) / rect.height) * LOGICAL_H,
    };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const s = simRef.current;
    if (s.mode !== "aim") return;
    const st = STAGES[s.stageIdx];
    const pos = getCanvasPos(e);
    if (Math.hypot(pos.x - st.launchX, pos.y - st.launchY) < 95) {
      e.currentTarget.setPointerCapture(e.pointerId);
      s.dragging = true;
      s.dragX = pos.x;
      s.dragY = pos.y;
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const s = simRef.current;
    if (!s.dragging) return;
    const st = STAGES[s.stageIdx];
    const pos = getCanvasPos(e);
    const dx = pos.x - st.launchX;
    const dy = pos.y - st.launchY;
    const dist = Math.hypot(dx, dy);
    const maxPull = 125;
    if (dist > maxPull) {
      s.dragX = st.launchX + (dx / dist) * maxPull;
      s.dragY = st.launchY + (dy / dist) * maxPull;
    } else {
      s.dragX = pos.x;
      s.dragY = pos.y;
    }
  }

  function handlePointerUp() {
    const s = simRef.current;
    if (!s.dragging) return;
    s.dragging = false;
    const st = STAGES[s.stageIdx];
    const pullX = st.launchX - s.dragX;
    const pullY = st.launchY - s.dragY;
    if (Math.hypot(pullX, pullY) < 16) return;

    s.vx = pullX * 4.4;
    s.vy = pullY * 4.4;
    s.px = st.launchX;
    s.py = st.launchY;
    s.trail = [];
    s.mode = "fly";
    setPhase("fly");
    setTries((t) => t + 1);
    playPlaneSfx("launch", muted);
  }

  // Main 60fps physics loop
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
      const dt = Math.min(0.04, Math.max(0.001, (ts - (s.lastTs || ts)) / 1000));
      s.lastTs = ts;
      s.t += dt;
      const st = STAGES[s.stageIdx];

      // Wind streaks
      const windSpeed = st.windX * 3.2;
      for (const w of s.windStreaks) {
        w.x += (windSpeed === 0 ? 20 : windSpeed) * dt;
        if (w.x > LOGICAL_W + 60) w.x = -60;
        if (w.x < -60) w.x = LOGICAL_W + 60;
      }

      // Plane physics
      if (s.mode === "fly") {
        // Horizontal wind + drag
        s.vx += (st.windX - s.vx * DRAG) * dt;
        // Gravity
        s.vy += (GRAVITY - s.vy * DRAG) * dt;
        // Thermal updraft columns!
        for (const th of st.thermals) {
          if (s.px >= th.x - th.w / 2 && s.px <= th.x + th.w / 2) {
            s.vy -= th.lift * dt;
          }
        }
        s.px += s.vx * dt;
        s.py += s.vy * dt;
        s.trail.push({ x: s.px, y: s.py });
        if (s.trail.length > 48) s.trail.shift();

        // Feather pickup
        st.feathers.forEach((f, i) => {
          if (!s.caught[i] && Math.hypot(s.px - f.x, s.py - f.y) < 26) {
            s.caught[i] = true;
            setCollectedFeathers(s.caught.filter(Boolean).length);
            setTotalFeathers((tf) => tf + 1);
            spawnBurst(f.x, f.y, "#facc15", 14);
            playPlaneSfx("feather", muted);
          }
        });

        // Goal balloon basket check (gentle sway)
        const goalY = st.goalY + Math.sin(s.t * 1.8) * 8;
        if (Math.hypot(s.px - st.goalX, s.py - goalY) < 38) {
          spawnBurst(st.goalX, goalY, "#34d399", 26);
          if (s.stageIdx + 1 < STAGES.length) {
            playPlaneSfx("land", muted);
            s.mode = "stage_clear";
            setPhase("stage_clear");
            setHintText("🎉 稳稳落进热气球吊篮！准备进入下一关～");
          } else {
            playPlaneSfx("win", muted);
            s.mode = "victory";
            setPhase("victory");
            if (getToken()) {
              claimArcadeReward({
                run_id: s.runId,
                game: "circuit_keeper",
                grade: 5,
                level: STAGES.length,
                stars: 3,
                used_hint: false,
              })
                .then((res) => {
                  setRewardMsg(
                    res.idempotent
                      ? "本局积分已领取过"
                      : `⭐ 生态积分 +${res.amount}（已入钱包）`
                  );
                  onPointsUpdated();
                })
                .catch(() => {});
            }
          }
        } else if (s.px < -40 || s.px > LOGICAL_W + 40 || s.py > LOGICAL_H - 36) {
          spawnBurst(
            Math.max(20, Math.min(LOGICAL_W - 20, s.px)),
            Math.min(LOGICAL_H - 38, s.py),
            "#cbd5e1",
            12
          );
          playPlaneSfx("crash", muted);
          setHintText(
            s.px < st.goalX
              ? "飞短了或被逆风吹回来啦，借助中间「热气流」拉高角度再试！"
              : "飞过头啦，稍微收一点发射力度！"
          );
          resetPlane(s.stageIdx);
        }
      }

      // Decay particles
      s.particles = s.particles.filter((p) => {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt * 1.9;
        return p.life > 0;
      });

      // --- DRAW ---
      const sky = ctx.createLinearGradient(0, 0, 0, LOGICAL_H);
      sky.addColorStop(0, st.skyTop);
      sky.addColorStop(1, st.skyBottom);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

      // Wind streaks
      ctx.lineWidth = 2;
      for (const w of s.windStreaks) {
        ctx.strokeStyle = `rgba(255,255,255,${w.alpha})`;
        ctx.beginPath();
        ctx.moveTo(w.x, w.y);
        ctx.lineTo(w.x + (st.windX >= 0 ? w.len : -w.len), w.y);
        ctx.stroke();
      }

      // Thermal updraft columns
      for (const th of st.thermals) {
        const g = ctx.createLinearGradient(th.x, LOGICAL_H, th.x, 40);
        g.addColorStop(0, "rgba(254, 240, 138, 0.28)");
        g.addColorStop(1, "rgba(254, 240, 138, 0)");
        ctx.fillStyle = g;
        ctx.fillRect(th.x - th.w / 2, 40, th.w, LOGICAL_H - 40);

        // Rising chevron ribbons
        ctx.strokeStyle = "rgba(254, 249, 195, 0.65)";
        ctx.lineWidth = 2;
        for (let k = 0; k < 4; k++) {
          const ry = LOGICAL_H - ((s.t * 95 + k * 90) % (LOGICAL_H - 60)) - 30;
          ctx.beginPath();
          ctx.moveTo(th.x - 14, ry + 8);
          ctx.lineTo(th.x, ry);
          ctx.lineTo(th.x + 14, ry + 8);
          ctx.stroke();
        }
      }

      // Distant mountains & ground
      ctx.fillStyle = st.mountainColor;
      ctx.beginPath();
      ctx.moveTo(0, LOGICAL_H);
      ctx.lineTo(0, 310);
      ctx.lineTo(145, 290);
      ctx.lineTo(240, 395);
      ctx.lineTo(440, 395);
      ctx.lineTo(620, 360);
      ctx.lineTo(LOGICAL_W, 390);
      ctx.lineTo(LOGICAL_W, LOGICAL_H);
      ctx.closePath();
      ctx.fill();

      // Launch cliff platform
      ctx.fillStyle = "#166534";
      ctx.fillRect(0, st.launchY + 26, 155, 10);

      // Goal Hot Air Balloon
      const goalY = st.goalY + Math.sin(s.t * 1.8) * 8;
      ctx.save();
      ctx.translate(st.goalX, goalY);
      // Balloon envelope
      ctx.fillStyle = "#f43f5e";
      ctx.beginPath();
      ctx.arc(0, -56, 36, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fde047";
      ctx.beginPath();
      ctx.ellipse(0, -56, 16, 36, 0, 0, Math.PI * 2);
      ctx.fill();
      // Ropes
      ctx.strokeStyle = "#fef3c7";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-14, -24);
      ctx.lineTo(-16, -2);
      ctx.moveTo(14, -24);
      ctx.lineTo(16, -2);
      ctx.stroke();
      // Basket target
      ctx.fillStyle = "#92400e";
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 2.5;
      ctx.fillRect(-20, -4, 40, 26);
      ctx.strokeRect(-20, -4, 40, 26);
      ctx.restore();

      // Golden feathers
      st.feathers.forEach((f, i) => {
        if (s.caught[i]) return;
        const fy = f.y + Math.sin(s.t * 3 + i) * 6;
        ctx.save();
        ctx.translate(f.x, fy);
        ctx.font = "28px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("🪶", 0, 0);
        ctx.restore();
      });

      // Dotted trajectory preview while dragging
      if (s.dragging) {
        const pullX = st.launchX - s.dragX;
        const pullY = st.launchY - s.dragY;
        let tx = st.launchX;
        let ty = st.launchY;
        let tvx = pullX * 4.4;
        let tvy = pullY * 4.4;
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        for (let i = 0; i < 16; i++) {
          for (let step = 0; step < 3; step++) {
            const pDt = 0.025;
            tvx += (st.windX - tvx * DRAG) * pDt;
            tvy += (GRAVITY - tvy * DRAG) * pDt;
            for (const th of st.thermals) {
              if (tx >= th.x - th.w / 2 && tx <= th.x + th.w / 2) tvy -= th.lift * pDt;
            }
            tx += tvx * pDt;
            ty += tvy * pDt;
          }
          ctx.beginPath();
          ctx.arc(tx, ty, Math.max(1.8, 4.2 - i * 0.16), 0, Math.PI * 2);
          ctx.fill();
        }
        // Slingshot band
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(st.launchX, st.launchY);
        ctx.lineTo(s.dragX, s.dragY);
        ctx.stroke();
      }

      // Flight trail
      if (s.trail.length > 1) {
        ctx.strokeStyle = "rgba(255,255,255,0.75)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        s.trail.forEach((pt, i) => {
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();
      }

      // Paper Plane
      const drawX = s.dragging ? s.dragX : s.px;
      const drawY = s.dragging ? s.dragY : s.py;
      const angle =
        s.mode === "fly"
          ? Math.atan2(s.vy, s.vx)
          : s.dragging
            ? Math.atan2(st.launchY - s.dragY, st.launchX - s.dragX)
            : -0.22;
      ctx.save();
      ctx.translate(drawX, drawY);
      ctx.rotate(angle);
      ctx.fillStyle = "#f8fafc";
      ctx.strokeStyle = "#475569";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(20, 0);
      ctx.lineTo(-14, -10);
      ctx.lineTo(-9, 0);
      ctx.lineTo(-14, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Particles
      for (const p of s.particles) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4 * p.life, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [muted, onPointsUpdated, resetPlane]);

  const st = STAGES[stageIdx];
  const windLabel =
    st.windX > 0 ? `顺风 → +${st.windX}` : `逆风 ← ${Math.abs(st.windX)}`;

  return (
    <div className="space-y-3">
      <div className="bg-slate-900 text-white rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 text-xs md:text-sm font-bold">
          <span>✈️ {st.name}</span>
          <span className={st.windX > 0 ? "text-emerald-300" : "text-amber-300"}>{windLabel}</span>
          <span className="text-yellow-300">
            🪶 {collectedFeathers}/{st.feathers.length}
          </span>
          <span className="text-slate-300">发射 {tries} 次</span>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="text-xs font-semibold text-slate-300 hover:text-white"
        >
          ← 返回大厅
        </button>
      </div>

      <div className="relative rounded-3xl overflow-hidden border-2 border-sky-200 shadow-2xl">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full h-auto block cursor-grab active:cursor-grabbing select-none touch-none"
          style={{ aspectRatio: `${LOGICAL_W} / ${LOGICAL_H}` }}
        />

        {phase === "stage_clear" && (
          <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="text-5xl">🎈</div>
            <h3 className="text-2xl font-extrabold text-white">漂亮降落！</h3>
            <p className="text-sm text-sky-100">已收集羽毛 {collectedFeathers}/{st.feathers.length}</p>
            <button
              type="button"
              onClick={() => {
                setHintText("注意风向变化！利用黄色上升热气流调整高度～");
                resetPlane(stageIdx + 1);
              }}
              className="px-8 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm shadow-lg"
            >
              进入下一关 →
            </button>
          </div>
        )}

        {phase === "victory" && (
          <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="text-5xl">🏆</div>
            <h3 className="text-2xl md:text-3xl font-extrabold text-white">山谷邮差全部送达！</h3>
            <div className="flex gap-4 text-sm font-bold">
              <span className="text-yellow-300">累计羽毛：{totalFeathers}</span>
              <span className="text-sky-200">总发射：{tries} 次</span>
            </div>
            {rewardMsg && (
              <div className="px-4 py-2 rounded-xl bg-amber-400/20 border border-amber-300/40 text-amber-200 text-xs font-bold">
                {rewardMsg}
              </div>
            )}
            <div className="flex gap-3">
              <button
                type="button"
                onClick={restartAll}
                className="px-7 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm"
              >
                🔁 再飞一次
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

      <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-slate-600">
        <span>{hintText}</span>
        {phase === "fly" && (
          <button
            type="button"
            onClick={() => resetPlane(stageIdx)}
            className="px-3 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-semibold text-slate-700 shrink-0"
          >
            重新发射
          </button>
        )}
      </div>
    </div>
  );
}
