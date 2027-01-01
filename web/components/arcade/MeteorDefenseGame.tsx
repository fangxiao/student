"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { claimArcadeReward, getToken } from "@/lib/api";

interface MeteorDefenseProps {
  muted: boolean;
  onBack: () => void;
  onPointsUpdated: () => void;
}

interface Meteor {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  rot: number;
  rotSpeed: number;
  expr: string;
  answer: number;
  options: number[];
  hp: number;
  maxHp: number;
  kind: "normal" | "ice" | "boss";
  verts: number[];
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface LaserBeam {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  color: string;
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
}

interface RingWave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  color: string;
}

interface Star {
  x: number;
  y: number;
  r: number;
  speed: number;
  alpha: number;
}

function playArcadeSfx(
  kind: "laser" | "boom" | "wrong" | "hurt" | "freeze" | "emp" | "win",
  muted: boolean,
  combo = 0
) {
  if (muted || typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const tone = (
      f1: number,
      f2: number,
      dur: number,
      wave: OscillatorType,
      vol: number,
      delay = 0
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(f1, now + delay);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, f2), now + delay + dur);
      gain.gain.setValueAtTime(vol, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur);
    };

    if (kind === "laser") {
      const pitch = Math.min(1.6, 1 + combo * 0.06);
      tone(980 * pitch, 260, 0.11, "sawtooth", 0.06);
    } else if (kind === "boom") {
      tone(220, 48, 0.22, "triangle", 0.14);
      tone(120, 32, 0.26, "sawtooth", 0.07);
    } else if (kind === "wrong") {
      tone(190, 120, 0.14, "square", 0.05);
    } else if (kind === "hurt") {
      tone(150, 40, 0.35, "sawtooth", 0.16);
      tone(95, 35, 0.35, "square", 0.08);
    } else if (kind === "freeze") {
      tone(1046, 1568, 0.18, "sine", 0.09);
      tone(1318, 2093, 0.25, "sine", 0.07, 0.08);
    } else if (kind === "emp") {
      tone(520, 65, 0.45, "sawtooth", 0.14);
      tone(880, 120, 0.4, "triangle", 0.1, 0.04);
    } else if (kind === "win") {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, f * 1.02, 0.25, "triangle", 0.09, i * 0.09));
    }
  } catch {
    // ignore autoplay restriction
  }
}

type DifficultyTier = "primary_low" | "primary_high" | "middle";

const DIFFICULTY_META: Record<DifficultyTier, { label: string; desc: string }> = {
  primary_low: { label: "小学基础", desc: "加减与基础乘法" },
  primary_high: { label: "小学进阶", desc: "乘除与混合运算" },
  middle: { label: "初中挑战", desc: "负数、乘方与方程" },
};

const BEST_SCORE_KEY = "zhixing_meteor_best_score_v1";

function makeProblem(
  wave: number,
  tier: DifficultyTier
): { expr: string; answer: number; options: number[] } {
  const rand = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;
  let expr = "";
  let answer = 0;

  if (tier === "middle") {
    const mode = rand(0, 3);
    if (mode === 0) {
      const a = rand(-12, 8);
      const b = rand(3, 15);
      expr = `${a} - ${b}`;
      answer = a - b;
    } else if (mode === 1) {
      const base = rand(2, 9);
      expr = `${base}² + ${rand(1, 9)}`;
      const extra = Number(expr.split("+")[1].trim());
      answer = base * base + extra;
    } else if (mode === 2) {
      const a = rand(-9, -2);
      const b = rand(2, 8);
      expr = `(${a}) × ${b}`;
      answer = a * b;
    } else {
      const x = rand(2, 12);
      const k = rand(2, 5);
      const b = rand(1, 10);
      expr = `${k}x+${b}=${k * x + b}`;
      answer = x;
    }
  } else if (tier === "primary_low") {
    if (wave === 1 || Math.random() > 0.35) {
      if (Math.random() > 0.45) {
        const a = rand(3, 18);
        const b = rand(2, 14);
        expr = `${a} + ${b}`;
        answer = a + b;
      } else {
        const a = rand(10, 26);
        const b = rand(2, 9);
        expr = `${a} - ${b}`;
        answer = a - b;
      }
    } else {
      const a = rand(2, 7);
      const b = rand(2, 8);
      expr = `${a} × ${b}`;
      answer = a * b;
    }
  } else {
    if (wave === 1) {
      const a = rand(2, 9);
      const b = rand(2, 9);
      expr = `${a} × ${b}`;
      answer = a * b;
    } else if (wave === 2) {
      if (Math.random() > 0.5) {
        const b = rand(2, 9);
        const q = rand(3, 12);
        expr = `${b * q} ÷ ${b}`;
        answer = q;
      } else {
        const a = rand(3, 9);
        const b = rand(3, 8);
        const c = rand(2, 12);
        expr = `${a}×${b}+${c}`;
        answer = a * b + c;
      }
    } else {
      const mode = rand(0, 2);
      if (mode === 0) {
        const a = rand(6, 13);
        const b = rand(4, 9);
        expr = `${a} × ${b}`;
        answer = a * b;
      } else if (mode === 1) {
        const a = rand(4, 9);
        const b = rand(3, 9);
        const c = rand(2, 9);
        expr = `${a}×${b}-${c}`;
        answer = a * b - c;
      } else {
        const b = rand(3, 9);
        const q = rand(5, 14);
        expr = `${b * q} ÷ ${b}`;
        answer = q;
      }
    }
  }

  const opts = new Set<number>([answer]);
  while (opts.size < 4) {
    const delta = rand(1, 5) * (Math.random() > 0.5 ? 1 : -1);
    const cand = answer + delta;
    if ((tier === "middle" || cand >= 0) && cand !== answer) opts.add(cand);
  }
  return {
    expr,
    answer,
    options: Array.from(opts).sort(() => Math.random() - 0.5),
  };
}

function makeVerts(sides = 8): number[] {
  return Array.from({ length: sides }, () => 0.8 + Math.random() * 0.28);
}

const LOGICAL_W = 800;
const LOGICAL_H = 440;
const SHIELD_Y = 392;
const TARGET_KILLS = 18;

export function MeteorDefenseGame({ muted, onBack, onPointsUpdated }: MeteorDefenseProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const [uiState, setUiState] = useState<"ready" | "playing" | "victory" | "gameover">("ready");
  const [tier, setTier] = useState<DifficultyTier>("primary_high");
  const [bestScore, setBestScore] = useState(0);
  const [isNewRecord, setIsNewRecord] = useState(false);
  const [score, setScore] = useState(0);
  const [kills, setKills] = useState(0);
  const [hp, setHp] = useState(3);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [wave, setWave] = useState(1);
  const [empCharge, setEmpCharge] = useState(0);
  const [frozenSec, setFrozenSec] = useState(0);
  const [ammoOptions, setAmmoOptions] = useState<number[]>([]);
  const [targetExpr, setTargetExpr] = useState<string>("");
  const [rewardMsg, setRewardMsg] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = Number(window.localStorage.getItem(BEST_SCORE_KEY) || "0");
    if (Number.isFinite(saved) && saved > 0) setBestScore(saved);
  }, []);

  // Mutable simulation state inside ref for zero-jank 60fps loop
  const simRef = useRef({
    running: false,
    tier: "primary_high" as DifficultyTier,
    lastTs: 0,
    spawnTimer: 0,
    nextId: 1,
    score: 0,
    kills: 0,
    hp: 3,
    combo: 0,
    maxCombo: 0,
    wave: 1,
    empCharge: 0,
    freezeTimer: 0,
    shake: 0,
    redFlash: 0,
    turretAngle: -Math.PI / 2,
    lockedId: null as number | null,
    bossSpawned: false,
    runId: "",
    meteors: [] as Meteor[],
    particles: [] as Particle[],
    lasers: [] as LaserBeam[],
    floats: [] as FloatingText[],
    rings: [] as RingWave[],
    stars: Array.from({ length: 70 }, () => ({
      x: Math.random() * LOGICAL_W,
      y: Math.random() * LOGICAL_H,
      r: Math.random() * 1.8 + 0.4,
      speed: Math.random() * 18 + 6,
      alpha: Math.random() * 0.65 + 0.25,
    })) as Star[],
  });

  const syncTargetUI = useCallback(() => {
    const s = simRef.current;
    if (s.meteors.length === 0) {
      s.lockedId = null;
      setAmmoOptions([]);
      setTargetExpr("");
      return;
    }
    let target = s.meteors.find((m) => m.id === s.lockedId);
    if (!target) {
      // Auto-lock the lowest (most urgent) meteor
      target = s.meteors.reduce((best, cur) => (cur.y > best.y ? cur : best), s.meteors[0]);
      s.lockedId = target.id;
    }
    setAmmoOptions(target.options);
    setTargetExpr(target.expr);
  }, []);

  const spawnExplosion = (x: number, y: number, color: string, count = 20) => {
    const s = simRef.current;
    s.rings.push({ x, y, r: 10, maxR: 72, life: 1, color });
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = 70 + Math.random() * 210;
      s.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 1,
        maxLife: 0.45 + Math.random() * 0.45,
        size: 2.5 + Math.random() * 4,
        color,
      });
    }
  };

  const spawnMeteor = useCallback((kind: "normal" | "ice" | "boss" = "normal") => {
    const s = simRef.current;
    const prob = makeProblem(kind === "boss" ? 3 : s.wave, s.tier);
    const radius = kind === "boss" ? 48 : kind === "ice" ? 30 : 28 + Math.random() * 6;
    const x = radius + 40 + Math.random() * (LOGICAL_W - (radius + 40) * 2);
    const baseSpeed = kind === "boss" ? 26 : 36 + s.wave * 11 + Math.random() * 10;
    s.meteors.push({
      id: s.nextId++,
      x,
      y: -radius - 10,
      vx: (Math.random() - 0.5) * 14,
      vy: baseSpeed,
      radius,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 1.1,
      expr: prob.expr,
      answer: prob.answer,
      options: prob.options,
      hp: kind === "boss" ? 3 : 1,
      maxHp: kind === "boss" ? 3 : 1,
      kind,
      verts: makeVerts(kind === "boss" ? 10 : 8),
    });
    syncTargetUI();
  }, [syncTargetUI]);

  const finishGame = useCallback(
    (outcome: "victory" | "gameover") => {
      const s = simRef.current;
      s.running = false;
      if (typeof window !== "undefined") {
        const prevBest = Number(window.localStorage.getItem(BEST_SCORE_KEY) || "0");
        if (s.score > prevBest) {
          window.localStorage.setItem(BEST_SCORE_KEY, String(s.score));
          setBestScore(s.score);
          setIsNewRecord(true);
        } else {
          setIsNewRecord(false);
        }
      }
      setUiState(outcome);
      if (outcome === "victory") {
        playArcadeSfx("win", muted);
        spawnExplosion(LOGICAL_W * 0.3, 180, "#fbbf24", 28);
        spawnExplosion(LOGICAL_W * 0.7, 160, "#38bdf8", 28);
        if (getToken()) {
          const stars = s.hp >= 3 ? 3 : s.hp === 2 ? 2 : 1;
          claimArcadeReward({
            run_id: s.runId,
            game: "math_tower",
            grade: 4,
            level: s.wave,
            stars,
            used_hint: false,
          })
            .then((res) => {
              setRewardMsg(
                res.idempotent
                  ? "本局积分已领取过"
                  : `⭐ 生态积分 +${res.amount}（已入钱包；本局战绩仅用于冲击最高纪录）`
              );
              onPointsUpdated();
            })
            .catch(() => {});
        }
      }
    },
    [muted, onPointsUpdated]
  );

  const startGame = useCallback(() => {
    const s = simRef.current;
    s.running = true;
    s.tier = tier;
    s.lastTs = performance.now();
    s.spawnTimer = 0.2;
    s.score = 0;
    s.kills = 0;
    s.hp = 3;
    s.combo = 0;
    s.maxCombo = 0;
    s.wave = 1;
    s.empCharge = 0;
    s.freezeTimer = 0;
    s.shake = 0;
    s.redFlash = 0;
    s.lockedId = null;
    s.bossSpawned = false;
    s.runId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    s.meteors = [];
    s.particles = [];
    s.lasers = [];
    s.floats = [];
    s.rings = [];

    setScore(0);
    setKills(0);
    setHp(3);
    setCombo(0);
    setMaxCombo(0);
    setWave(1);
    setEmpCharge(0);
    setFrozenSec(0);
    setIsNewRecord(false);
    setRewardMsg(null);
    setUiState("playing");
    spawnMeteor("normal");
  }, [spawnMeteor, tier]);

  const fireAnswer = useCallback(
    (value: number) => {
      const s = simRef.current;
      if (!s.running || s.meteors.length === 0) return;
      const target = s.meteors.find((m) => m.id === s.lockedId) || s.meteors[0];
      if (!target) return;

      const turretX = LOGICAL_W / 2;
      const turretY = SHIELD_Y - 6;
      s.turretAngle = Math.atan2(target.y - turretY, target.x - turretX);

      if (value === target.answer) {
        s.combo += 1;
        s.maxCombo = Math.max(s.maxCombo, s.combo);
        playArcadeSfx("laser", muted, s.combo);
        s.lasers.push({
          x1: turretX,
          y1: turretY,
          x2: target.x,
          y2: target.y,
          life: 1,
          color: target.kind === "ice" ? "#38bdf8" : "#facc15",
        });

        target.hp -= 1;
        if (target.hp > 0) {
          // Boss meteor cracked, roll next equation!
          const nextProb = makeProblem(3, s.tier);
          target.expr = nextProb.expr;
          target.answer = nextProb.answer;
          target.options = nextProb.options;
          s.shake = Math.max(s.shake, 7);
          spawnExplosion(target.x, target.y, "#fb923c", 14);
          s.floats.push({
            x: target.x,
            y: target.y - 20,
            vy: -45,
            text: `装甲破损！剩 ${target.hp} 层`,
            color: "#fdba74",
            life: 1,
          });
          playArcadeSfx("boom", muted);
          setCombo(s.combo);
          setMaxCombo(s.maxCombo);
          syncTargetUI();
          return;
        }

        // Destroy meteor!
        s.meteors = s.meteors.filter((m) => m.id !== target.id);
        s.lockedId = null;
        s.kills += 1;
        const pts = (target.kind === "boss" ? 150 : 30) + s.combo * 8;
        s.score += pts;
        s.empCharge = Math.min(100, s.empCharge + 20);
        s.shake = Math.max(s.shake, target.kind === "boss" ? 16 : 9);

        const color =
          target.kind === "ice" ? "#38bdf8" : target.kind === "boss" ? "#f43f5e" : "#fbbf24";
        spawnExplosion(target.x, target.y, color, target.kind === "boss" ? 34 : 22);
        playArcadeSfx(target.kind === "ice" ? "freeze" : "boom", muted);

        if (target.kind === "ice") {
          s.freezeTimer = 4.5;
          s.floats.push({
            x: target.x,
            y: target.y,
            vy: -38,
            text: "❄️ 时间凝滞 4.5s!",
            color: "#7dd3fc",
            life: 1.2,
          });
        } else {
          s.floats.push({
            x: target.x,
            y: target.y,
            vy: -52,
            text: s.combo >= 3 ? `+${pts}  🔥${s.combo}连击!` : `+${pts}`,
            color: s.combo >= 3 ? "#fde047" : "#ffffff",
            life: 1,
          });
        }

        // Wave progression
        const nextWave = s.kills >= 12 ? 3 : s.kills >= 5 ? 2 : 1;
        if (nextWave > s.wave) {
          s.wave = nextWave;
          s.floats.push({
            x: LOGICAL_W / 2,
            y: 120,
            vy: -24,
            text: `WAVE ${nextWave} · 陨石加速！`,
            color: "#c084fc",
            life: 1.4,
          });
        }

        setScore(s.score);
        setKills(s.kills);
        setCombo(s.combo);
        setMaxCombo(s.maxCombo);
        setWave(s.wave);
        setEmpCharge(s.empCharge);

        if (target.kind === "boss" || s.kills >= TARGET_KILLS) {
          finishGame("victory");
          return;
        }
        syncTargetUI();
      } else {
        playArcadeSfx("wrong", muted);
        s.combo = 0;
        s.shake = Math.max(s.shake, 4);
        s.floats.push({
          x: turretX,
          y: turretY - 36,
          vy: -40,
          text: "MISS! 再算一次",
          color: "#fb7185",
          life: 0.85,
        });
        setCombo(0);
      }
    },
    [finishGame, muted, syncTargetUI]
  );

  const fireEmp = useCallback(() => {
    const s = simRef.current;
    if (!s.running || s.empCharge < 100) return;
    s.empCharge = 0;
    s.shake = 18;
    playArcadeSfx("emp", muted);
    const turretX = LOGICAL_W / 2;
    const turretY = SHIELD_Y - 6;
    const cleared = s.meteors.length;
    s.meteors.forEach((m) => {
      s.lasers.push({ x1: turretX, y1: turretY, x2: m.x, y2: m.y, life: 1.2, color: "#a855f7" });
      spawnExplosion(m.x, m.y, "#c084fc", 18);
      s.score += 40;
      s.kills += 1;
    });
    s.meteors = [];
    s.lockedId = null;
    s.floats.push({
      x: LOGICAL_W / 2,
      y: 200,
      vy: -30,
      text: `⚡ 雷暴清屏！击毁 ${cleared} 颗陨石`,
      color: "#e879f9",
      life: 1.3,
    });
    setEmpCharge(0);
    setScore(s.score);
    setKills(s.kills);
    if (s.kills >= TARGET_KILLS) {
      finishGame("victory");
      return;
    }
    syncTargetUI();
  }, [finishGame, muted, syncTargetUI]);

  // Keyboard shortcuts: 1-4 rapid fire, Space = EMP
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (uiState !== "playing") return;
      if (["1", "2", "3", "4"].includes(e.key)) {
        const idx = Number(e.key) - 1;
        if (ammoOptions[idx] !== undefined) {
          fireAnswer(ammoOptions[idx]);
        }
      } else if (e.code === "Space" && empCharge >= 100) {
        e.preventDefault();
        fireEmp();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ammoOptions, empCharge, fireAnswer, fireEmp, uiState]);

  // Main 60fps Canvas Loop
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

      // Update stars always for living space feel
      for (const st of s.stars) {
        st.y += st.speed * dt * (s.freezeTimer > 0 ? 0.2 : 1);
        if (st.y > LOGICAL_H) {
          st.y = 0;
          st.x = Math.random() * LOGICAL_W;
        }
      }

      if (s.running) {
        if (s.freezeTimer > 0) {
          s.freezeTimer = Math.max(0, s.freezeTimer - dt);
          setFrozenSec(Math.ceil(s.freezeTimer));
        } else if (frozenSec !== 0) {
          setFrozenSec(0);
        }

        // Spawning
        s.spawnTimer -= dt;
        const maxOnScreen = s.wave === 1 ? 3 : s.wave === 2 ? 4 : 5;
        if (s.spawnTimer <= 0 && s.meteors.length < maxOnScreen) {
          if (s.kills >= TARGET_KILLS - 4 && !s.bossSpawned) {
            s.bossSpawned = true;
            spawnMeteor("boss");
          } else {
            const isIce = s.wave >= 2 && Math.random() < 0.2;
            spawnMeteor(isIce ? "ice" : "normal");
          }
          s.spawnTimer = Math.max(1.5, 3.3 - s.wave * 0.55);
        }

        // Move meteors
        const speedFactor = s.freezeTimer > 0 ? 0.12 : 1;
        for (const m of s.meteors) {
          m.y += m.vy * dt * speedFactor;
          m.x += m.vx * dt * speedFactor;
          m.rot += m.rotSpeed * dt * speedFactor;
          if (m.x < m.radius + 16 || m.x > LOGICAL_W - m.radius - 16) m.vx *= -1;
        }

        // Check collision with shield wall
        const survivors: Meteor[] = [];
        let hurt = false;
        for (const m of s.meteors) {
          if (m.y + m.radius >= SHIELD_Y) {
            hurt = true;
            s.hp -= 1;
            s.combo = 0;
            s.shake = 18;
            s.redFlash = 1;
            spawnExplosion(m.x, SHIELD_Y, "#ef4444", 24);
            playArcadeSfx("hurt", muted);
          } else {
            survivors.push(m);
          }
        }
        if (hurt) {
          s.meteors = survivors;
          if (!s.meteors.some((m) => m.id === s.lockedId)) s.lockedId = null;
          setHp(Math.max(0, s.hp));
          setCombo(0);
          syncTargetUI();
          if (s.hp <= 0) {
            finishGame("gameover");
          }
        }

        // Smooth turret rotation toward locked meteor
        const locked = s.meteors.find((m) => m.id === s.lockedId) || s.meteors[0];
        if (locked) {
          const desired = Math.atan2(locked.y - (SHIELD_Y - 6), locked.x - LOGICAL_W / 2);
          s.turretAngle += (desired - s.turretAngle) * Math.min(1, dt * 10);
        }
      }

      // Decay VFX
      s.shake = Math.max(0, s.shake - dt * 38);
      s.redFlash = Math.max(0, s.redFlash - dt * 2.8);
      s.particles = s.particles.filter((p) => {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.96;
        p.vy *= 0.96;
        p.life -= dt / p.maxLife;
        return p.life > 0;
      });
      s.lasers = s.lasers.filter((l) => {
        l.life -= dt * 5.2;
        return l.life > 0;
      });
      s.rings = s.rings.filter((r) => {
        r.r += (r.maxR - r.r) * dt * 8;
        r.life -= dt * 2.6;
        return r.life > 0;
      });
      s.floats = s.floats.filter((f) => {
        f.y += f.vy * dt;
        f.life -= dt * 1.1;
        return f.life > 0;
      });

      // --- DRAW ---
      ctx.save();
      if (s.shake > 0.2) {
        const dx = (Math.random() - 0.5) * s.shake;
        const dy = (Math.random() - 0.5) * s.shake;
        ctx.translate(dx, dy);
      }

      // Space backdrop
      const bg = ctx.createLinearGradient(0, 0, 0, LOGICAL_H);
      bg.addColorStop(0, "#050918");
      bg.addColorStop(0.65, "#0f173a");
      bg.addColorStop(1, s.freezeTimer > 0 ? "#0c3558" : "#1e1b4b");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

      // Stars
      for (const st of s.stars) {
        ctx.fillStyle = `rgba(226, 232, 240, ${st.alpha})`;
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Shield energy wall
      const shieldColor = s.hp >= 3 ? "#38bdf8" : s.hp === 2 ? "#fbbf24" : "#f43f5e";
      ctx.strokeStyle = shieldColor;
      ctx.lineWidth = 4;
      ctx.shadowColor = shieldColor;
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.moveTo(0, SHIELD_Y);
      ctx.lineTo(LOGICAL_W, SHIELD_Y);
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Ground base
      ctx.fillStyle = "#0b1120";
      ctx.fillRect(0, SHIELD_Y + 2, LOGICAL_W, LOGICAL_H - SHIELD_Y);

      // Lasers
      for (const l of s.lasers) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, l.life);
        ctx.strokeStyle = l.color;
        ctx.lineWidth = 6 * l.life + 1;
        ctx.shadowColor = l.color;
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.moveTo(l.x1, l.y1);
        ctx.lineTo(l.x2, l.y2);
        ctx.stroke();
        ctx.restore();
      }

      // Shockwave rings
      for (const r of s.rings) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, r.life);
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Meteors
      for (const m of s.meteors) {
        const isLocked = m.id === s.lockedId;
        ctx.save();
        ctx.translate(m.x, m.y);

        // Targeting reticle for locked meteor
        if (isLocked) {
          ctx.strokeStyle = "#fde047";
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.arc(0, 0, m.radius + 11, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Rotating rock body
        ctx.save();
        ctx.rotate(m.rot);
        ctx.beginPath();
        m.verts.forEach((v, i) => {
          const ang = (Math.PI * 2 * i) / m.verts.length;
          const rx = Math.cos(ang) * m.radius * v;
          const ry = Math.sin(ang) * m.radius * v;
          if (i === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        });
        ctx.closePath();

        if (m.kind === "ice") {
          ctx.fillStyle = "#0369a1";
          ctx.strokeStyle = "#7dd3fc";
        } else if (m.kind === "boss") {
          ctx.fillStyle = "#881337";
          ctx.strokeStyle = "#fb7185";
        } else {
          ctx.fillStyle = "#334155";
          ctx.strokeStyle = m.y > SHIELD_Y - 120 ? "#fb923c" : "#94a3b8";
        }
        ctx.lineWidth = 2.5;
        ctx.shadowColor = isLocked ? "#fde047" : ctx.strokeStyle;
        ctx.shadowBlur = isLocked ? 14 : 6;
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // Crisp expression label (upright!)
        ctx.shadowBlur = 0;
        ctx.fillStyle = "#ffffff";
        ctx.font = `800 ${m.kind === "boss" ? 18 : 15}px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(m.expr, 0, 0);

        // Boss HP pips
        if (m.kind === "boss") {
          for (let i = 0; i < m.maxHp; i++) {
            ctx.fillStyle = i < m.hp ? "#fb7185" : "rgba(255,255,255,0.2)";
            ctx.fillRect(-24 + i * 18, -m.radius - 12, 12, 5);
          }
        }
        ctx.restore();
      }

      // Rotating Laser Turret
      ctx.save();
      ctx.translate(LOGICAL_W / 2, SHIELD_Y - 4);
      ctx.save();
      ctx.rotate(s.turretAngle);
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(0, -6, 30, 12);
      ctx.fillStyle = "#e0f2fe";
      ctx.fillRect(22, -3, 10, 6);
      ctx.restore();
      ctx.fillStyle = "#1e293b";
      ctx.strokeStyle = shieldColor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 4, 20, Math.PI, 0);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Particles
      for (const p of s.particles) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Floating text
      for (const f of s.floats) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, f.life);
        ctx.font = '800 18px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
        ctx.textAlign = "center";
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
        ctx.restore();
      }

      // Damage red flash
      if (s.redFlash > 0) {
        ctx.fillStyle = `rgba(239, 68, 68, ${s.redFlash * 0.28})`;
        ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
      }

      ctx.restore();
      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [finishGame, frozenSec, muted, spawnMeteor, syncTargetUI]);

  // Allow clicking any meteor on canvas to switch lock target
  function handleCanvasClick(e: React.MouseEvent<HTMLCanvasElement>) {
    const s = simRef.current;
    if (!s.running || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * LOGICAL_W;
    const y = ((e.clientY - rect.top) / rect.height) * LOGICAL_H;
    const hit = s.meteors.find((m) => Math.hypot(m.x - x, m.y - y) <= m.radius + 14);
    if (hit) {
      s.lockedId = hit.id;
      syncTargetUI();
    }
  }

  return (
    <div className="space-y-3">
      {/* 顶部 HUD */}
      <div className="bg-slate-900 text-white rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 text-xs md:text-sm font-bold">
          <span className="text-rose-400">{"❤️".repeat(hp)}{"🖤".repeat(Math.max(0, 3 - hp))}</span>
          <span className="text-amber-300">战绩 {score}</span>
          {bestScore > 0 && <span className="text-slate-300">🏆 最高 {bestScore}</span>}
          <span className="text-sky-300">WAVE {wave}</span>
          <span className="text-emerald-300">击毁 {kills}/{TARGET_KILLS}</span>
          {combo >= 2 && <span className="text-yellow-300">🔥 {combo} 连击</span>}
          {frozenSec > 0 && <span className="text-cyan-300">❄️ {frozenSec}s</span>}
        </div>
        <button
          type="button"
          onClick={onBack}
          className="text-xs font-semibold text-slate-300 hover:text-white"
        >
          ← 返回大厅
        </button>
      </div>

      {/* 60fps Canvas 游戏画布 */}
      <div className="relative rounded-3xl overflow-hidden border-2 border-slate-700 shadow-2xl bg-slate-950">
        <canvas
          ref={canvasRef}
          onClick={handleCanvasClick}
          className="w-full h-auto block cursor-crosshair select-none touch-manipulation"
          style={{ aspectRatio: `${LOGICAL_W} / ${LOGICAL_H}` }}
        />

        {uiState === "ready" && (
          <div className="absolute inset-0 bg-slate-950/65 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="text-5xl">🚀</div>
            <div>
              <h2 className="text-2xl md:text-3xl font-extrabold text-white">数字陨石防卫战</h2>
              <p className="text-xs md:text-sm text-slate-300 mt-1.5 max-w-md">
                60fps 街机射击！算式陨石正在坠落，电脑可按键盘{" "}
                <strong className="text-amber-300">1 / 2 / 3 / 4</strong> 连发，空格键释放{" "}
                <strong className="text-purple-300">⚡雷暴清屏</strong>。
              </p>
            </div>
            <div className="flex gap-2 flex-wrap justify-center">
              {(Object.keys(DIFFICULTY_META) as DifficultyTier[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTier(t)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${
                    tier === t
                      ? "bg-amber-400 text-slate-950 border-amber-300"
                      : "bg-white/10 text-slate-200 border-white/20 hover:bg-white/20"
                  }`}
                >
                  <div>{DIFFICULTY_META[t].label}</div>
                  <div className="text-[10px] font-normal opacity-80">{DIFFICULTY_META[t].desc}</div>
                </button>
              ))}
            </div>
            {bestScore > 0 && (
              <div className="text-xs font-bold text-amber-300">🏆 历史最高分：{bestScore}</div>
            )}
            <button
              type="button"
              onClick={startGame}
              className="px-9 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-base shadow-lg transition active:scale-95"
            >
              🔥 开始防卫
            </button>
          </div>
        )}

        {(uiState === "victory" || uiState === "gameover") && (
          <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="text-5xl">{uiState === "victory" ? "🏆" : "💥"}</div>
            <h2 className="text-2xl md:text-3xl font-extrabold text-white">
              {uiState === "victory" ? "地球护盾保卫成功！" : "护盾被击穿了…"}
            </h2>
            <div className="flex gap-4 text-sm font-bold flex-wrap justify-center">
              <span className="text-amber-300">本局战绩：{score}</span>
              <span className="text-slate-200">🏆 最高：{bestScore}</span>
              <span className="text-emerald-300">击毁：{kills}</span>
              <span className="text-yellow-300">最高连击：{maxCombo}</span>
            </div>
            {isNewRecord && (
              <div className="px-3 py-1 rounded-full bg-rose-500 text-white text-xs font-extrabold animate-bounce">
                🎉 刷新最高纪录！
              </div>
            )}
            {rewardMsg && (
              <div className="px-4 py-2 rounded-xl bg-amber-400/20 border border-amber-300/40 text-amber-200 text-xs font-bold">
                {rewardMsg}
              </div>
            )}
            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={startGame}
                className="px-7 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-sm"
              >
                🔁 再来一局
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

      {/* 炮弹发射台（大触控按钮 + 键盘 1/2/3/4） */}
      {uiState === "playing" && (
        <div className="bg-slate-900 border border-slate-700 rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-300">
              当前锁定：
              <strong className="text-amber-300 text-sm ml-1">
                {targetExpr ? `${targetExpr} = ?` : "等待陨石进入雷达..."}
              </strong>
            </span>
            <button
              type="button"
              disabled={empCharge < 100}
              onClick={fireEmp}
              className={`px-3 py-1 rounded-xl font-bold transition ${
                empCharge >= 100
                  ? "bg-purple-500 hover:bg-purple-400 text-white animate-pulse"
                  : "bg-slate-800 text-slate-400 cursor-not-allowed"
              }`}
            >
              ⚡ 雷暴清屏 {empCharge}%
            </button>
          </div>

          <div className="grid grid-cols-4 gap-2.5">
            {ammoOptions.length > 0 ? (
              ammoOptions.map((val, i) => (
                <button
                  key={`${targetExpr}-${val}-${i}`}
                  type="button"
                  onClick={() => fireAnswer(val)}
                  className="h-14 md:h-16 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 hover:from-amber-200 hover:to-amber-400 text-slate-950 font-extrabold text-xl md:text-2xl shadow-md transition active:scale-95 relative"
                >
                  <span className="absolute top-1 left-2 text-[10px] font-bold opacity-60">
                    {i + 1}
                  </span>
                  {val}
                </button>
              ))
            ) : (
              <div className="col-span-4 h-14 grid place-items-center text-xs text-slate-500">
                雷达扫描中…
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
