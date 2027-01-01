"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { claimArcadeReward, getToken } from "@/lib/api";
import { speakBySubject } from "@/lib/speech";

interface WordBubbleProps {
  muted: boolean;
  onBack: () => void;
  onPointsUpdated: () => void;
}

interface WordSpec {
  word: string;
  phonetic: string;
  zh: string;
}

const WORD_POOL: WordSpec[] = [
  { word: "APPLE", phonetic: "/ˈæp.əl/", zh: "苹果" },
  { word: "SMILE", phonetic: "/smaɪl/", zh: "微笑" },
  { word: "CLOUD", phonetic: "/klaʊd/", zh: "云朵" },
  { word: "RIVER", phonetic: "/ˈrɪv.ər/", zh: "河流" },
  { word: "WATER", phonetic: "/ˈwɔː.tər/", zh: "水" },
  { word: "MUSIC", phonetic: "/ˈmjuː.zɪk/", zh: "音乐" },
  { word: "DREAM", phonetic: "/driːm/", zh: "梦想" },
  { word: "EARTH", phonetic: "/ɜːθ/", zh: "地球" },
  { word: "PLANT", phonetic: "/plɑːnt/", zh: "植物" },
  { word: "GREEN", phonetic: "/ɡriːn/", zh: "绿色" },
  { word: "HEART", phonetic: "/hɑːt/", zh: "心脏；内心" },
  { word: "STAR", phonetic: "/stɑːr/", zh: "星星" },
];

interface Bubble {
  id: number;
  letter: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  wobble: number;
  phase: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
  r: number;
}

interface Ring {
  x: number;
  y: number;
  r: number;
  life: number;
  color: string;
}

const LOGICAL_W = 800;
const LOGICAL_H = 420;
const COLORS = ["#38bdf8", "#34d399", "#fbbf24", "#f472b6", "#a78bfa", "#fb923c"];
const TARGET_WORDS = 4;

function playBubbleSfx(kind: "pop" | "wrong" | "word" | "win", muted: boolean, pitchIdx = 0) {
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
    if (kind === "pop") {
      const mult = 1 + pitchIdx * 0.1;
      tone(520 * mult, 960 * mult, 0.09, "sine", 0.1);
    } else if (kind === "wrong") {
      tone(190, 130, 0.15, "sawtooth", 0.05);
    } else if (kind === "word") {
      [523, 659, 784].forEach((f, i) => tone(f, f * 1.05, 0.18, "triangle", 0.09, i * 0.06));
    } else if (kind === "win") {
      [523, 659, 784, 1046].forEach((f, i) => tone(f, f * 1.02, 0.25, "triangle", 0.1, i * 0.09));
    }
  } catch {
    // ignore autoplay restriction
  }
}

export function WordBubbleGame({ muted, onBack, onPointsUpdated }: WordBubbleProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const [uiState, setUiState] = useState<"ready" | "playing" | "victory" | "gameover">("ready");
  const [wordIdx, setWordIdx] = useState(0);
  const [currentWord, setCurrentWord] = useState<WordSpec>(WORD_POOL[0]);
  const [typedLen, setTypedLen] = useState(0);
  const [score, setScore] = useState(0);
  const [timeLeft, setTimeLeft] = useState(60);
  const [rewardMsg, setRewardMsg] = useState<string | null>(null);

  const simRef = useRef({
    running: false,
    lastTs: 0,
    t: 0,
    nextId: 1,
    timeLeft: 60,
    score: 0,
    wordIdx: 0,
    typedLen: 0,
    runId: "",
    queue: [] as WordSpec[],
    bubbles: [] as Bubble[],
    particles: [] as Particle[],
    rings: [] as Ring[],
    ambient: Array.from({ length: 24 }, () => ({
      x: Math.random() * LOGICAL_W,
      y: Math.random() * LOGICAL_H,
      r: 3 + Math.random() * 8,
      speed: 14 + Math.random() * 22,
    })),
  });

  const spawnWordBubbles = useCallback((spec: WordSpec) => {
    const s = simRef.current;
    const needed = spec.word.split("");
    const extraPool = "AEIOURLNSTDMBPCG".split("").filter((c) => !needed.includes(c));
    const extras = extraPool.sort(() => Math.random() - 0.5).slice(0, 3);
    const all = [...needed, ...extras].sort(() => Math.random() - 0.5);

    s.bubbles = all.map((letter, idx) => {
      const r = 34;
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const bx = 130 + col * 175 + (Math.random() - 0.5) * 60;
      const by = 110 + row * 125 + (Math.random() - 0.5) * 40;
      return {
        id: s.nextId++,
        letter,
        x: Math.max(r + 20, Math.min(LOGICAL_W - r - 20, bx)),
        y: Math.max(r + 20, Math.min(LOGICAL_H - r - 20, by)),
        vx: (Math.random() - 0.5) * 90,
        vy: (Math.random() - 0.5) * 75,
        r,
        color: COLORS[idx % COLORS.length],
        wobble: 0,
        phase: Math.random() * Math.PI * 2,
      };
    });
    setCurrentWord(spec);
    setTypedLen(0);
    s.typedLen = 0;
  }, []);

  const spawnBurst = (x: number, y: number, color: string, count = 16) => {
    const s = simRef.current;
    s.rings.push({ x, y, r: 16, life: 1, color });
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.3;
      const spd = 70 + Math.random() * 170;
      s.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 1,
        color,
        r: 3 + Math.random() * 4,
      });
    }
  };

  const startGame = useCallback(() => {
    const s = simRef.current;
    const picked = [...WORD_POOL].sort(() => Math.random() - 0.5).slice(0, TARGET_WORDS);
    s.running = true;
    s.lastTs = performance.now();
    s.queue = picked;
    s.wordIdx = 0;
    s.score = 0;
    s.timeLeft = 60;
    s.particles = [];
    s.rings = [];
    s.runId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    setWordIdx(0);
    setScore(0);
    setTimeLeft(60);
    setRewardMsg(null);
    setUiState("playing");
    spawnWordBubbles(picked[0]);
    speakBySubject(picked[0].word, "英语");
  }, [spawnWordBubbles]);

  function handleCanvasPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const s = simRef.current;
    if (!s.running || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * LOGICAL_W;
    const y = ((e.clientY - rect.top) / rect.height) * LOGICAL_H;

    const hit = s.bubbles.find((b) => Math.hypot(b.x - x, b.y - y) <= b.r + 12);
    if (!hit) return;

    const targetSpec = s.queue[s.wordIdx];
    const neededLetter = targetSpec.word[s.typedLen];

    if (hit.letter === neededLetter) {
      playBubbleSfx("pop", muted, s.typedLen);
      spawnBurst(hit.x, hit.y, hit.color, 18);
      s.bubbles = s.bubbles.filter((b) => b.id !== hit.id);
      s.typedLen += 1;
      s.score += 25;
      setTypedLen(s.typedLen);
      setScore(s.score);

      if (s.typedLen >= targetSpec.word.length) {
        playBubbleSfx("word", muted);
        speakBySubject(targetSpec.word, "英语");
        s.score += 50;
        setScore(s.score);
        if (s.wordIdx + 1 >= s.queue.length) {
          s.running = false;
          playBubbleSfx("win", muted);
          setUiState("victory");
          if (getToken()) {
            claimArcadeReward({
              run_id: s.runId,
              game: "word_builder",
              grade: 4,
              level: TARGET_WORDS,
              stars: s.timeLeft >= 25 ? 3 : 2,
              used_hint: false,
            })
              .then((res) => {
                setRewardMsg(
                  res.idempotent
                    ? "本局积分已领取过"
                    : `⭐ 生态积分 +${res.amount}（已入钱包；本局战绩仅用于局内评价）`
                );
                onPointsUpdated();
              })
              .catch(() => {});
          }
        } else {
          s.wordIdx += 1;
          setWordIdx(s.wordIdx);
          const next = s.queue[s.wordIdx];
          window.setTimeout(() => {
            if (s.running) {
              spawnWordBubbles(next);
              speakBySubject(next.word, "英语");
            }
          }, 420);
        }
      }
    } else {
      playBubbleSfx("wrong", muted);
      hit.wobble = 1;
      s.timeLeft = Math.max(0, s.timeLeft - 2);
      setTimeLeft(Math.ceil(s.timeLeft));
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

      // Ambient ocean bubbles
      for (const ab of s.ambient) {
        ab.y -= ab.speed * dt;
        if (ab.y < -16) {
          ab.y = LOGICAL_H + 16;
          ab.x = Math.random() * LOGICAL_W;
        }
      }

      if (s.running) {
        s.timeLeft -= dt;
        const ceilT = Math.max(0, Math.ceil(s.timeLeft));
        setTimeLeft((prev) => (prev !== ceilT ? ceilT : prev));
        if (s.timeLeft <= 0) {
          s.running = false;
          setUiState("gameover");
        }

        // Move & bounce bubbles
        for (const b of s.bubbles) {
          b.x += b.vx * dt;
          b.y += b.vy * dt + Math.sin(s.t * 2 + b.phase) * 14 * dt;
          b.wobble = Math.max(0, b.wobble - dt * 4);
          if (b.x < b.r + 12) {
            b.x = b.r + 12;
            b.vx = Math.abs(b.vx);
          } else if (b.x > LOGICAL_W - b.r - 12) {
            b.x = LOGICAL_W - b.r - 12;
            b.vx = -Math.abs(b.vx);
          }
          if (b.y < b.r + 12) {
            b.y = b.r + 12;
            b.vy = Math.abs(b.vy);
          } else if (b.y > LOGICAL_H - b.r - 12) {
            b.y = LOGICAL_H - b.r - 12;
            b.vy = -Math.abs(b.vy);
          }
        }
      }

      s.particles = s.particles.filter((p) => {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.94;
        p.vy *= 0.94;
        p.life -= dt * 2.2;
        return p.life > 0;
      });
      s.rings = s.rings.filter((r) => {
        r.r += dt * 150;
        r.life -= dt * 2.8;
        return r.life > 0;
      });

      // DRAW
      const bg = ctx.createLinearGradient(0, 0, 0, LOGICAL_H);
      bg.addColorStop(0, "#0c4a6e");
      bg.addColorStop(0.55, "#0369a1");
      bg.addColorStop(1, "#0f172a");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

      // Ambient bubbles
      for (const ab of s.ambient) {
        ctx.fillStyle = "rgba(255,255,255,0.1)";
        ctx.beginPath();
        ctx.arc(ab.x, ab.y, ab.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Pop rings
      for (const r of s.rings) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, r.life);
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 4 * r.life;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Letter bubbles
      for (const b of s.bubbles) {
        ctx.save();
        const wobbleX = b.wobble > 0 ? Math.sin(s.t * 50) * 6 * b.wobble : 0;
        ctx.translate(b.x + wobbleX, b.y);
        const grad = ctx.createRadialGradient(-b.r * 0.3, -b.r * 0.3, 4, 0, 0, b.r);
        grad.addColorStop(0, "rgba(255,255,255,0.88)");
        grad.addColorStop(0.45, b.color);
        grad.addColorStop(1, b.wobble > 0 ? "#ef4444" : "rgba(15,23,42,0.55)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, b.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = "rgba(255,255,255,0.75)";
        ctx.stroke();

        // Gloss highlight
        ctx.fillStyle = "rgba(255,255,255,0.55)";
        ctx.beginPath();
        ctx.ellipse(-b.r * 0.3, -b.r * 0.32, 9, 5, -0.5, 0, Math.PI * 2);
        ctx.fill();

        // Crisp letter
        ctx.fillStyle = "#0f172a";
        ctx.font = '900 24px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(b.letter, 0, 1);
        ctx.restore();
      }

      // Particles
      for (const p of s.particles) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * p.life, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <div className="space-y-3">
      <div className="bg-slate-900 text-white rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 text-xs md:text-sm font-bold">
          <span className="text-sky-300">🫧 第 {wordIdx + 1}/{TARGET_WORDS} 词</span>
          <span className="text-amber-300">战绩 {score}</span>
          <span className={timeLeft <= 15 ? "text-rose-400 animate-pulse" : "text-emerald-300"}>
            ⏱️ {timeLeft}s
          </span>
        </div>
        <button type="button" onClick={onBack} className="text-xs font-semibold text-slate-300 hover:text-white">
          ← 返回大厅
        </button>
      </div>

      {uiState === "playing" && (
        <div className="bg-white border border-sky-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <div>
              <div className="text-base font-extrabold text-slate-900">{currentWord.zh}</div>
              <div className="text-[11px] text-slate-400">{currentWord.phonetic}</div>
            </div>
            <button
              type="button"
              onClick={() => speakBySubject(currentWord.word, "英语")}
              className="px-2.5 py-1 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-bold"
            >
              🔊 发音
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            {currentWord.word.split("").map((ch, i) => (
              <span
                key={i}
                className={`w-8 h-9 rounded-lg grid place-items-center text-base font-extrabold border ${
                  i < typedLen
                    ? "bg-emerald-50 border-emerald-400 text-emerald-700"
                    : "bg-slate-50 border-slate-200 text-slate-300"
                }`}
              >
                {i < typedLen ? ch : "_"}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="relative rounded-3xl overflow-hidden border-2 border-sky-300/60 shadow-2xl">
        <canvas
          ref={canvasRef}
          onPointerDown={handleCanvasPointerDown}
          className="w-full h-auto block cursor-pointer select-none touch-manipulation"
          style={{ aspectRatio: `${LOGICAL_W} / ${LOGICAL_H}` }}
        />

        {uiState === "ready" && (
          <div className="absolute inset-0 bg-slate-950/65 backdrop-blur-[2px] flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="text-5xl">🫧</div>
            <h2 className="text-2xl md:text-3xl font-extrabold text-white">单词泡泡突围</h2>
            <p className="text-xs md:text-sm text-sky-100 max-w-md">
              一边听标准发音、一边按顺序戳破漂浮的字母泡泡！连续爆破拼出 {TARGET_WORDS} 个单词，赢取墨枢积分！
            </p>
            <button
              type="button"
              onClick={startGame}
              className="px-9 py-3.5 rounded-2xl bg-sky-300 hover:bg-sky-200 text-slate-950 font-extrabold text-base shadow-lg transition active:scale-95"
            >
              🫧 开始戳泡泡
            </button>
          </div>
        )}

        {(uiState === "victory" || uiState === "gameover") && (
          <div className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="text-5xl">{uiState === "victory" ? "🏆" : "⏰"}</div>
            <h2 className="text-2xl font-extrabold text-white">
              {uiState === "victory" ? "泡泡突围成功！" : "时间到啦，差一点点！"}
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
                className="px-7 py-3 rounded-2xl bg-sky-300 hover:bg-sky-200 text-slate-950 font-extrabold text-sm"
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
