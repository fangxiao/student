/** 前端 Canvas 试卷单题裁剪与图片压缩（长边 ≤ 1600px，JPEG 0.82）。 */

export interface CropRect {
  /** 相对原图宽高的归一化坐标 (0 ~ 1) */
  x: number;
  y: number;
  width: number;
  height: number;
}

export async function cropAndCompressImage(
  imageSrc: string,
  crop: CropRect,
  maxEdge = 1600,
  quality = 0.82
): Promise<{ blob: Blob; previewUrl: string; width: number; height: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("图片加载失败"));
    el.src = imageSrc;
  });

  const sx = Math.max(0, Math.round(crop.x * img.naturalWidth));
  const sy = Math.max(0, Math.round(crop.y * img.naturalHeight));
  const sw = Math.max(16, Math.round(crop.width * img.naturalWidth));
  const sh = Math.max(16, Math.round(crop.height * img.naturalHeight));

  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement("canvas");
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("浏览器不支持 Canvas 裁剪");

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, dw, dh);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("图片压缩失败"))),
      "image/jpeg",
      quality
    );
  });

  return {
    blob,
    previewUrl: URL.createObjectURL(blob),
    width: dw,
    height: dh,
  };
}
