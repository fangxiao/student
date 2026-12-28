"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

interface Point {
  x: number;
  y: number;
}

interface Stroke {
  tool: "pen" | "eraser";
  color: string;
  width: number;
  points: Point[];
}

export interface ScratchpadCanvasHandle {
  hasStrokes: () => boolean;
  exportPngBlob: () => Promise<Blob | null>;
  clear: () => void;
}

interface ScratchpadCanvasProps {
  /** 用于切题后保留本题笔迹的唯一键（例如 practice item id） */
  storageKey?: string;
  disabled?: boolean;
  defaultPaper?: "blank" | "grid" | "lined";
  placeholderHint?: string;
  onChange?: (hasStrokes: boolean) => void;
}

const PEN_COLORS = [
  { id: "black", value: "#0f172a", label: "黑" },
  { id: "blue", value: "#2563eb", label: "蓝" },
  { id: "red", value: "#dc2626", label: "红" },
] as const;

const PEN_WIDTHS = [
  { id: "thin", value: 2, label: "细" },
  { id: "medium", value: 3.5, label: "中" },
  { id: "thick", value: 6, label: "粗" },
] as const;

const PAPER_MODES = [
  { id: "grid", label: "方格" },
  { id: "lined", label: "横线" },
  { id: "blank", label: "空白" },
] as const;

// 内存暂存每道题的笔迹，切题再切回不丢失
const strokeCache = new Map<string, Stroke[]>();

function drawStrokeOnCtx(ctx: CanvasRenderingContext2D, stroke: Stroke) {
  if (stroke.points.length === 0) return;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = stroke.width;
  if (stroke.tool === "eraser") {
    ctx.globalCompositeOperation = "destination-out";
    ctx.strokeStyle = "rgba(0,0,0,1)";
    ctx.fillStyle = "rgba(0,0,0,1)";
  } else {
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
  }

  const pts = stroke.points;
  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, stroke.width / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
  ctx.restore();
}

export const ScratchpadCanvas = forwardRef<ScratchpadCanvasHandle, ScratchpadCanvasProps>(
  function ScratchpadCanvas(
    {
      storageKey,
      disabled = false,
      defaultPaper = "grid",
      placeholderHint = "在此手写推理步骤、列竖式或画辅助图，提交时自动转高清白底图给 AI 批改",
      onChange,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    const [strokes, setStrokes] = useState<Stroke[]>(() =>
      storageKey ? strokeCache.get(storageKey) ?? [] : []
    );
    const [redoStack, setRedoStack] = useState<Stroke[]>([]);
    const [tool, setTool] = useState<"pen" | "eraser">("pen");
    const [color, setColor] = useState<string>(PEN_COLORS[0].value);
    const [penWidth, setPenWidth] = useState<number>(PEN_WIDTHS[1].value);
    const [paper, setPaper] = useState<"blank" | "grid" | "lined">(defaultPaper);
    const [expanded, setExpanded] = useState(false);

    const activeStrokeRef = useRef<Stroke | null>(null);
    const strokesRef = useRef<Stroke[]>(strokes);
    strokesRef.current = strokes;

    // 切换题目时恢复对应笔迹
    useEffect(() => {
      const saved = storageKey ? strokeCache.get(storageKey) ?? [] : [];
      setStrokes(saved);
      setRedoStack([]);
      activeStrokeRef.current = null;
      onChange?.(saved.length > 0);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storageKey]);

    const redraw = useCallback((list: Stroke[], active?: Stroke | null) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = canvas.clientWidth;
      const cssH = canvas.clientHeight;
      if (cssW === 0 || cssH === 0) return;

      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      for (const s of list) {
        drawStrokeOnCtx(ctx, s);
      }
      if (active) {
        drawStrokeOnCtx(ctx, active);
      }
      ctx.restore();
    }, []);

    // 监听容器尺寸变化（含展开/收起全屏、窗口缩放）重绘高清笔迹
    useEffect(() => {
      redraw(strokes, activeStrokeRef.current);
      const el = containerRef.current;
      if (!el || typeof ResizeObserver === "undefined") return;
      const ro = new ResizeObserver(() => {
        redraw(strokesRef.current, activeStrokeRef.current);
      });
      ro.observe(el);
      return () => ro.disconnect();
    }, [strokes, expanded, redraw]);

    const commitStrokes = useCallback(
      (next: Stroke[]) => {
        setStrokes(next);
        if (storageKey) {
          if (next.length > 0) {
            strokeCache.set(storageKey, next);
          } else {
            strokeCache.delete(storageKey);
          }
        }
        onChange?.(next.length > 0);
      },
      [storageKey, onChange]
    );

    const getPoint = (e: ReactPointerEvent<HTMLCanvasElement>): Point => {
      const rect = e.currentTarget.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
    };

    const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (disabled) return;
      if (e.button !== 0 && e.pointerType === "mouse") return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = getPoint(e);
      const nextStroke: Stroke = {
        tool,
        color,
        width: tool === "eraser" ? 20 : penWidth,
        points: [pt],
      };
      activeStrokeRef.current = nextStroke;
      redraw(strokesRef.current, nextStroke);
    };

    const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
      if (disabled || !activeStrokeRef.current) return;
      e.preventDefault();
      const pt = getPoint(e);
      const pts = activeStrokeRef.current.points;
      const prev = pts[pts.length - 1];
      if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 1.2) return;
      pts.push(pt);
      redraw(strokesRef.current, activeStrokeRef.current);
    };

    const finishStroke = (e?: ReactPointerEvent<HTMLCanvasElement>) => {
      if (!activeStrokeRef.current) return;
      if (e && e.currentTarget.hasPointerCapture(e.pointerId)) {
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
      const finished = activeStrokeRef.current;
      activeStrokeRef.current = null;
      const next = [...strokesRef.current, finished];
      setRedoStack([]);
      commitStrokes(next);
    };

    const handleUndo = () => {
      if (disabled || strokes.length === 0) return;
      const popped = strokes[strokes.length - 1];
      const next = strokes.slice(0, -1);
      setRedoStack((prev) => [...prev, popped]);
      commitStrokes(next);
    };

    const handleRedo = () => {
      if (disabled || redoStack.length === 0) return;
      const restored = redoStack[redoStack.length - 1];
      setRedoStack((prev) => prev.slice(0, -1));
      commitStrokes([...strokes, restored]);
    };

    const handleClear = useCallback(() => {
      if (disabled) return;
      setRedoStack([]);
      activeStrokeRef.current = null;
      commitStrokes([]);
    }, [disabled, commitStrokes]);

    useImperativeHandle(
      ref,
      () => ({
        hasStrokes: () => strokesRef.current.some((s) => s.tool === "pen"),
        clear: handleClear,
        exportPngBlob: async () => {
          const current = strokesRef.current;
          if (!current.some((s) => s.tool === "pen")) return null;

          const canvas = canvasRef.current;
          let maxX = canvas?.clientWidth || 720;
          let maxY = canvas?.clientHeight || 340;
          for (const s of current) {
            for (const p of s.points) {
              if (p.x + 24 > maxX) maxX = Math.ceil(p.x + 24);
              if (p.y + 24 > maxY) maxY = Math.ceil(p.y + 24);
            }
          }

          const scale = 2;
          // 1. 先在透明离屏画布绘制全部笔迹（保证橡皮擦只擦笔迹不擦白底）
          const inkCanvas = document.createElement("canvas");
          inkCanvas.width = Math.round(maxX * scale);
          inkCanvas.height = Math.round(maxY * scale);
          const inkCtx = inkCanvas.getContext("2d");
          if (!inkCtx) return null;
          inkCtx.scale(scale, scale);
          for (const s of current) {
            drawStrokeOnCtx(inkCtx, s);
          }

          // 2. 合成到纯白底画布，提升 AI 多模态识图准确率
          const outCanvas = document.createElement("canvas");
          outCanvas.width = inkCanvas.width;
          outCanvas.height = inkCanvas.height;
          const outCtx = outCanvas.getContext("2d");
          if (!outCtx) return null;
          outCtx.fillStyle = "#ffffff";
          outCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
          outCtx.drawImage(inkCanvas, 0, 0);

          return new Promise<Blob | null>((resolve) => {
            outCanvas.toBlob((blob) => resolve(blob), "image/png", 0.92);
          });
        },
      }),
      [handleClear]
    );

    const paperStyle: React.CSSProperties =
      paper === "grid"
        ? {
            backgroundColor: "#ffffff",
            backgroundImage:
              "linear-gradient(to right, rgba(148,163,184,0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.18) 1px, transparent 1px)",
            backgroundSize: "24px 24px",
          }
        : paper === "lined"
          ? {
              backgroundColor: "#ffffff",
              backgroundImage:
                "linear-gradient(to bottom, transparent 27px, rgba(148,163,184,0.24) 28px)",
              backgroundSize: "100% 28px",
            }
          : { backgroundColor: "#ffffff" };

    const toolbar = (
      <div className="flex items-center justify-between gap-2 flex-wrap px-2.5 py-2 bg-slate-50 border-b border-slate-200 text-xs">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            disabled={disabled}
            onClick={() => setTool("pen")}
            className={`px-2 py-1 rounded-lg border font-medium transition ${
              tool === "pen"
                ? "bg-brand-600 text-white border-brand-600"
                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
            }`}
          >
            ✏️ 画笔
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setTool("eraser")}
            className={`px-2 py-1 rounded-lg border font-medium transition ${
              tool === "eraser"
                ? "bg-brand-600 text-white border-brand-600"
                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
            }`}
          >
            🧹 橡皮
          </button>

          <span className="h-4 w-px bg-slate-200 mx-0.5" />

          {/* 颜色 */}
          <div className="flex items-center gap-1">
            {PEN_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                disabled={disabled}
                title={c.label}
                onClick={() => {
                  setColor(c.value);
                  setTool("pen");
                }}
                className={`w-5 h-5 rounded-full border-2 transition ${
                  tool === "pen" && color === c.value
                    ? "border-brand-600 scale-110"
                    : "border-slate-300"
                }`}
                style={{ backgroundColor: c.value }}
              />
            ))}
          </div>

          <span className="h-4 w-px bg-slate-200 mx-0.5" />

          {/* 粗细 */}
          <div className="flex items-center gap-1">
            {PEN_WIDTHS.map((w) => (
              <button
                key={w.id}
                type="button"
                disabled={disabled}
                onClick={() => {
                  setPenWidth(w.value);
                  setTool("pen");
                }}
                className={`px-1.5 py-0.5 rounded border text-[11px] transition ${
                  tool === "pen" && penWidth === w.value
                    ? "bg-slate-800 text-white border-slate-800"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>

          <span className="h-4 w-px bg-slate-200 mx-0.5" />

          {/* 底纹 */}
          <div className="flex items-center gap-1">
            {PAPER_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setPaper(m.id)}
                className={`px-1.5 py-0.5 rounded border text-[11px] transition ${
                  paper === m.id
                    ? "bg-brand-50 text-brand-700 border-brand-300 font-medium"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={disabled || strokes.length === 0}
            onClick={handleUndo}
            className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            ↩ 撤销
          </button>
          <button
            type="button"
            disabled={disabled || redoStack.length === 0}
            onClick={handleRedo}
            className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            ↪ 重做
          </button>
          <button
            type="button"
            disabled={disabled || strokes.length === 0}
            onClick={handleClear}
            className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-red-600 hover:bg-red-50 disabled:opacity-40"
          >
            清空
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 font-medium"
          >
            {expanded ? "收起画板" : "⛶ 放大"}
          </button>
        </div>
      </div>
    );

    const canvasBody = (
      <div
        ref={containerRef}
        className={`relative w-full overflow-hidden ${expanded ? "flex-1 min-h-[65vh]" : "h-[280px] sm:h-[320px]"}`}
        style={paperStyle}
      >
        {strokes.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4 text-center text-xs text-slate-400">
            {placeholderHint}
          </div>
        )}
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className={`w-full h-full block touch-none select-none ${
            disabled ? "cursor-default" : tool === "eraser" ? "cursor-cell" : "cursor-crosshair"
          }`}
        />
      </div>
    );

    if (expanded) {
      return (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
          <div className="w-full max-w-5xl h-[88vh] bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col">
            {toolbar}
            {canvasBody}
          </div>
        </div>
      );
    }

    return (
      <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
        {toolbar}
        {canvasBody}
      </div>
    );
  }
);
