"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { MathMarkdown } from "@/components/MathMarkdown";
import { deleteMistake, listMistakes, type MistakeItem } from "@/lib/api";

const ERROR_TYPE_LABEL: Record<string, string> = {
  concept: "概念不清",
  calculation: "计算粗心",
  reading: "审题漏条件",
  strategy: "思路卡壳",
};

interface SubjectMistakesPanelProps {
  subject: string;
  onPracticeMistake: (mistakeId: string) => void;
  onChanged?: () => void;
}

export function SubjectMistakesPanel({
  subject,
  onPracticeMistake,
  onChanged,
}: SubjectMistakesPanelProps) {
  const [items, setItems] = useState<MistakeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [dueOnly, setDueOnly] = useState(false);
  const [selected, setSelected] = useState<MistakeItem | null>(null);
  const [printWithAnswers, setPrintWithAnswers] = useState(true);

  const loadList = useCallback(
    async (due: boolean) => {
      setLoading(true);
      try {
        const data = await listMistakes({ subject, due_only: due });
        setItems(data);
      } finally {
        setLoading(false);
      }
    },
    [subject]
  );

  useEffect(() => {
    loadList(dueOnly);
  }, [dueOnly, loadList]);

  async function handleDelete(id: string) {
    if (!window.confirm("确定删除这道错题吗？")) return;
    await deleteMistake(id);
    setSelected(null);
    await loadList(dueOnly);
    onChanged?.();
  }

  return (
    <div className="space-y-4">
      <div className="no-print flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDueOnly(false)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
              !dueOnly
                ? "bg-brand-600 text-white border-brand-600"
                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            全部{subject}错题 ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setDueOnly(true)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
              dueOnly
                ? "bg-amber-500 text-white border-amber-500"
                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            ⏰ 仅看今日到期
          </button>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {items.length > 0 && (
            <>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={printWithAnswers}
                  onChange={(e) => setPrintWithAnswers(e.target.checked)}
                />
                附解析页
              </label>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:border-brand-400 text-slate-700 text-xs font-semibold"
              >
                🖨️ 打印 A4 错题卷
              </button>
            </>
          )}
          <Link
            href={`/snap?subject=${encodeURIComponent(subject)}`}
            className="px-3.5 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold"
          >
            + 拍一道{subject}新题
          </Link>
        </div>
      </div>

      {/* 打印专用 A4 错题重做卷（浏览器打印/另存 PDF） */}
      <div className="hidden print-only space-y-5">
        <div className="border-b-2 border-slate-800 pb-3 flex items-end justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              知行学伴 · {subject}错题重做卷（A4 打印版）
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              共 {items.length} 道错题 · 导出日期：{new Date().toLocaleDateString("zh-CN")}
              {dueOnly ? " · 仅包含今日到期错题" : ""}
            </p>
          </div>
          <div className="text-xs text-slate-600">姓名：__________ &nbsp; 得分：__________</div>
        </div>
        <div className="space-y-6">
          {items.map((m, idx) => (
            <div key={`p-${m.id}`} className="print-avoid-break border-b border-dashed border-slate-300 pb-4">
              <div className="flex items-center gap-2 text-xs text-slate-600 mb-1.5">
                <span className="font-bold text-slate-900">第 {idx + 1} 题</span>
                {(m.knowledge_name || m.sub_topic) && <span>[{m.knowledge_name || m.sub_topic}]</span>}
                <span>错因：{ERROR_TYPE_LABEL[m.error_type] || m.error_type}</span>
              </div>
              <MathMarkdown content={m.stem_md} />
              <div className="h-24 mt-3 border border-slate-200 rounded-lg" />
            </div>
          ))}
        </div>
        {printWithAnswers && (
          <div className="print-break-before space-y-4">
            <h2 className="text-lg font-bold text-slate-900 border-b border-slate-400 pb-2">
              参考解析与避坑卡
            </h2>
            {items.map((m, idx) => (
              <div key={`pa-${m.id}`} className="print-avoid-break space-y-1 text-xs border-b border-slate-200 pb-3">
                <div className="font-bold text-slate-900">第 {idx + 1} 题解析</div>
                {m.analysis_md ? <MathMarkdown content={m.analysis_md} /> : <p className="text-slate-500">暂无解析</p>}
                {m.summary_tip && (
                  <p className="text-slate-700 font-medium">💡 避坑提醒：{m.summary_tip}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {loading ? (
        <div className="py-12 text-center text-xs text-slate-400">正在加载{subject}错题...</div>
      ) : items.length === 0 ? (
        <div className="py-12 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200 space-y-3">
          <p className="text-sm text-slate-600">
            {dueOnly ? `今天没有到期的${subject}错题` : `还没有收录${subject}错题`}
          </p>
          <Link
            href={`/snap?subject=${encodeURIComponent(subject)}`}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold"
          >
            📷 去拍一道{subject}题
          </Link>
        </div>
      ) : (
        <div className="no-print space-y-3">
          {items.map((m) => (
            <div
              key={m.id}
              className="p-4 rounded-xl border border-slate-200 hover:border-brand-500/50 bg-slate-50/40 flex flex-col sm:flex-row sm:items-start justify-between gap-3 transition"
            >
              <div className="flex-1 min-w-0 cursor-pointer" onClick={() => setSelected(m)}>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {(m.knowledge_name || m.sub_topic) && (
                    <span className="px-2 py-0.5 rounded-full bg-slate-200/70 text-slate-700 text-[11px] font-medium">
                      {m.knowledge_name || m.sub_topic}
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-600 text-[11px] font-semibold">
                    {ERROR_TYPE_LABEL[m.error_type] || m.error_type}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      m.is_due
                        ? "bg-amber-100 text-amber-800"
                        : m.mastery_level >= 5
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {m.mastery_level >= 5
                      ? "✓ 已攻克"
                      : m.is_due
                        ? "⏰ 今日到期"
                        : `艾宾浩斯第 ${m.review_stage}/5 阶`}
                  </span>
                </div>
                <div className="text-sm font-semibold text-slate-900 line-clamp-2 mb-1">
                  {m.stem_md}
                </div>
                {m.summary_tip && (
                  <div className="text-xs text-slate-500">💡 避坑卡：{m.summary_tip}</div>
                )}
              </div>

              <div className="flex sm:flex-col gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onPracticeMistake(m.id)}
                  className="px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold"
                >
                  🔁 举一反三
                </button>
                <button
                  type="button"
                  onClick={() => setSelected(m)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-white text-slate-700 text-xs font-medium"
                >
                  查看详情
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selected && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => setSelected(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5 md:p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-bold text-base text-slate-900">
                {selected.subject}错题详情
              </h3>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="px-3 py-1 rounded-lg border border-slate-200 text-xs text-slate-600"
              >
                关闭
              </button>
            </div>
            {selected.image_file_id && (
              <img
                src={selected.image_file_id}
                alt="错题原图"
                className="max-h-60 rounded-xl border border-slate-200 mx-auto"
              />
            )}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs font-semibold text-slate-500 mb-1">原题</div>
              <MathMarkdown content={selected.stem_md} />
            </div>
            {selected.analysis_md && (
              <div className="p-3.5 rounded-xl bg-white border border-slate-200">
                <div className="text-xs font-semibold text-slate-500 mb-1">规范解析</div>
                <MathMarkdown content={selected.analysis_md} />
              </div>
            )}
            {selected.summary_tip && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                <strong>📌 避坑卡：</strong>
                {selected.summary_tip}
              </div>
            )}
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  const id = selected.id;
                  setSelected(null);
                  onPracticeMistake(id);
                }}
                className="flex-1 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
              >
                🔁 生成{subject}举一反三变式题
              </button>
              <button
                type="button"
                onClick={() => handleDelete(selected.id)}
                className="px-4 py-2.5 rounded-xl border border-red-200 text-red-600 text-xs font-semibold hover:bg-red-50"
              >
                删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
