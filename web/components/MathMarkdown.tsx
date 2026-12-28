"use client";

import katex from "katex";
import "katex/dist/katex.min.css";
import { useMemo, useState } from "react";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderLatex(expr: string, displayMode: boolean): string {
  try {
    return katex.renderToString(expr.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return escapeHtml(expr);
  }
}

function renderMarkdownWithKatex(md: string): string {
  const placeholders: string[] = [];
  const stash = (html: string) => {
    const token = `@@MATH_TOKEN_${placeholders.length}@@`;
    placeholders.push(html);
    return token;
  };

  // 1. 块级公式 $$...$$
  let working = md.replace(/\$\$([\s\S]+?)\$\$/g, (_, expr) =>
    stash(`<div class="my-2 overflow-x-auto">${renderLatex(expr, true)}</div>`)
  );
  // 2. 行内公式 $...$
  working = working.replace(/(?<!\\)\$([^$\n]+?)\$/g, (_, expr) =>
    stash(renderLatex(expr, false))
  );
  // 3. Markdown 图片 ![alt](url)
  working = working.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, url) =>
    stash(
      `<figure class="my-3 rounded-xl border border-slate-200 bg-white p-2 text-center">` +
        `<img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" data-zoomable="true" class="mx-auto max-h-72 rounded-lg cursor-zoom-in" />` +
        (alt
          ? `<figcaption class="mt-1 text-[11px] text-slate-400">${escapeHtml(alt)}</figcaption>`
          : "") +
        `</figure>`
    )
  );

  // 4. 基础 Markdown（转义后处理标题/加粗/行内代码/列表/换行）
  working = escapeHtml(working);
  working = working.replace(/^### (.+)$/gm, '<h4 class="font-bold text-sm text-slate-900 mt-3 mb-1">$1</h4>');
  working = working.replace(/^## (.+)$/gm, '<h3 class="font-bold text-base text-slate-900 mt-3 mb-1.5">$1</h3>');
  working = working.replace(/\*\*(.+?)\*\*/g, '<strong class="font-semibold text-slate-900">$1</strong>');
  working = working.replace(
    /`([^`]+)`/g,
    '<code class="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-800 text-[12px]">$1</code>'
  );
  working = working.replace(/\n/g, "<br />");

  // 5. 还原占位符
  for (let i = 0; i < placeholders.length; i++) {
    working = working.replace(`@@MATH_TOKEN_${i}@@`, placeholders[i]);
  }
  return working;
}

export function MathMarkdown({ content }: { content: string }) {
  const [zoomSrc, setZoomSrc] = useState<string | null>(null);
  const html = useMemo(() => renderMarkdownWithKatex(content), [content]);

  return (
    <>
      <div
        className="text-sm leading-relaxed text-slate-700 break-words"
        dangerouslySetInnerHTML={{ __html: html }}
        onClick={(e) => {
          const target = e.target as HTMLElement;
          if (target.tagName === "IMG" && target.dataset.zoomable === "true") {
            setZoomSrc((target as HTMLImageElement).src);
          }
        }}
      />
      {zoomSrc && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-4"
          onClick={() => setZoomSrc(null)}
        >
          <img
            src={zoomSrc}
            alt="图解放大预览"
            className="max-w-full max-h-[90vh] rounded-xl bg-white p-2 shadow-2xl"
          />
        </div>
      )}
    </>
  );
}
