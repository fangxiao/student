"use client";

import { useRef, useState } from "react";
import type { CropRect } from "@/lib/image-crop";

interface ImageCropperProps {
  imageSrc: string;
  crop: CropRect;
  onChange: (next: CropRect) => void;
}

/** 轻量级试卷单题框选器（兼容 PC 鼠标与 iPad/手机触摸拖拽）。 */
export function ImageCropper({ imageSrc, crop, onChange }: ImageCropperProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);

  function getNormalizedPoint(clientX: number, clientY: number) {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)),
    };
  }

  return (
    <div
      ref={containerRef}
      className="relative select-none touch-none rounded-xl overflow-hidden border border-slate-200 bg-slate-900/5"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const pt = getNormalizedPoint(e.clientX, e.clientY);
        setDragStart(pt);
        onChange({ x: pt.x, y: pt.y, width: 0.05, height: 0.05 });
      }}
      onPointerMove={(e) => {
        if (!dragStart) return;
        const pt = getNormalizedPoint(e.clientX, e.clientY);
        const x = Math.min(dragStart.x, pt.x);
        const y = Math.min(dragStart.y, pt.y);
        const width = Math.max(0.05, Math.abs(pt.x - dragStart.x));
        const height = Math.max(0.05, Math.abs(pt.y - dragStart.y));
        onChange({
          x,
          y,
          width: Math.min(1 - x, width),
          height: Math.min(1 - y, height),
        });
      }}
      onPointerUp={() => setDragStart(null)}
    >
      <img src={imageSrc} alt="待框选试卷" className="w-full block max-h-[420px] object-contain" />
      <div
        className="absolute border-2 border-brand-600 bg-brand-600/15 pointer-events-none rounded-md shadow-[0_0_0_9999px_rgba(15,23,42,0.32)]"
        style={{
          left: `${crop.x * 100}%`,
          top: `${crop.y * 100}%`,
          width: `${crop.width * 100}%`,
          height: `${crop.height * 100}%`,
        }}
      >
        <span className="absolute -top-6 left-0 bg-brand-600 text-white text-[11px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap">
          已框选单题（可拖拽重选）
        </span>
      </div>
    </div>
  );
}
