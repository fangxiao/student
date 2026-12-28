"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { MathMarkdown } from "@/components/MathMarkdown";
import { VoiceInputButton } from "@/components/VoiceInputButton";
import {
  ApiError,
  apiFetch,
  deleteExam,
  gradeExam,
  importExamMistakes,
  listExams,
  type ExamSubmissionItem,
} from "@/lib/api";
import { cropAndCompressImage } from "@/lib/image-crop";

const ERROR_TYPE_LABEL: Record<string, string> = {
  concept: "概念/公式薄弱",
  calculation: "计算/粗心失误",
  reading: "审题偏差",
  strategy: "思路/采分点缺失",
};

interface UploadedPage {
  previewUrl: string;
  serverUrl: string;
}

interface ExamGraderPanelProps {
  subject: string;
  onChanged?: () => void;
}

export function ExamGraderPanel({ subject, onChanged }: ExamGraderPanelProps) {
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const albumRef = useRef<HTMLInputElement | null>(null);

  const [title, setTitle] = useState("");
  const [pages, setPages] = useState<UploadedPage[]>([]);
  const [uploading, setUploading] = useState(false);
  const [grading, setGrading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [history, setHistory] = useState<ExamSubmissionItem[]>([]);
  const [activeExam, setActiveExam] = useState<ExamSubmissionItem | null>(null);
  const [selectedQNos, setSelectedQNos] = useState<Set<string>>(new Set());

  const loadHistory = useCallback(async () => {
    try {
      const list = await listExams(subject);
      setHistory(list);
      setActiveExam((prev) => {
        if (prev && list.some((x) => x.id === prev.id)) {
          return list.find((x) => x.id === prev.id) || list[0] || null;
        }
        return list[0] || null;
      });
    } catch {
      // ignore initial history load errors
    }
  }, [subject]);

  useEffect(() => {
    setActiveExam(null);
    setSelectedQNos(new Set());
    setToast(null);
    setError(null);
    loadHistory();
  }, [loadHistory]);

  // 切换查看试卷时，默认全选未入错题本的错题/半对题
  useEffect(() => {
    if (!activeExam) {
      setSelectedQNos(new Set());
      return;
    }
    const defaults = activeExam.items
      .filter((it) => it.status !== "correct" && !it.saved_mistake_id)
      .map((it) => it.q_no);
    setSelectedQNos(new Set(defaults));
  }, [activeExam]);

  async function handleFilesSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const remaining = 4 - pages.length;
    if (remaining <= 0) {
      setError("单次最多上传 4 页试卷照片");
      return;
    }
    const picked = Array.from(fileList).slice(0, remaining);
    setUploading(true);
    setError(null);
    try {
      const added: UploadedPage[] = [];
      for (const file of picked) {
        const previewUrl = URL.createObjectURL(file);
        const { blob } = await cropAndCompressImage(previewUrl, { x: 0, y: 0, width: 1, height: 1 });
        const form = new FormData();
        form.append("file", blob, "exam-page.jpg");
        const up = await apiFetch<{ url: string }>("/api/files/upload", {
          method: "POST",
          body: form,
        });
        added.push({ previewUrl, serverUrl: up.url });
      }
      setPages((prev) => [...prev, ...added]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "试卷照片上传失败，请重试");
    } finally {
      setUploading(false);
    }
  }

  async function handleGradeExam() {
    if (pages.length === 0 || grading) {
      setError("请至少上传 1 页已作答的试卷照片");
      return;
    }
    setGrading(true);
    setError(null);
    setToast(null);
    try {
      const res = await gradeExam({
        subject,
        title: title.trim() || undefined,
        image_urls: pages.map((p) => p.serverUrl),
      });
      setActiveExam(res);
      setHistory((prev) => [res, ...prev.filter((x) => x.id !== res.id)]);
      setPages([]);
      setTitle("");
      setToast(`整卷批改完成！共识别 ${res.total_questions} 题，得分 ${res.total_score}/${res.max_score}`);
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "整卷批改失败，请确保照片清晰后重试");
    } finally {
      setGrading(false);
    }
  }

  async function handleImportMistakes() {
    if (!activeExam || importing || selectedQNos.size === 0) return;
    setImporting(true);
    setError(null);
    try {
      const res = await importExamMistakes(activeExam.id, Array.from(selectedQNos));
      setActiveExam(res.exam);
      setHistory((prev) => prev.map((x) => (x.id === res.exam.id ? res.exam : x)));
      setToast(`已将 ${res.imported_count} 道试卷错题收入错题本，并同步至个人知识库！`);
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "批量收入错题本失败");
    } finally {
      setImporting(false);
    }
  }

  async function handleDelete(examId: string) {
    if (!window.confirm("确定删除这份试卷批改记录吗？")) return;
    await deleteExam(examId);
    const next = history.filter((x) => x.id !== examId);
    setHistory(next);
    if (activeExam?.id === examId) setActiveExam(next[0] || null);
  }

  function toggleSelectQNo(qNo: string) {
    setSelectedQNos((prev) => {
      const next = new Set(prev);
      if (next.has(qNo)) next.delete(qNo);
      else next.add(qNo);
      return next;
    });
  }

  const wrongOrPartialCount = activeExam
    ? activeExam.items.filter((it) => it.status !== "correct").length
    : 0;
  const accuracy =
    activeExam && activeExam.total_questions > 0
      ? Math.round((activeExam.correct_count / activeExam.total_questions) * 100)
      : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* 左侧：上传试卷 + 历史记录 */}
      <div className="lg:col-span-5 space-y-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="font-bold text-sm md:text-base text-slate-900">
              📄 上传{subject}整套试卷（1~4 页）
            </h2>
            <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-brand-50 text-brand-700 font-semibold">
              多模态拆卷 + 决策模型复核
            </span>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={title}
              disabled={grading}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={`试卷名称（可选，如：${subject}期中模拟卷）`}
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs md:text-sm focus:outline-none focus:border-brand-600"
            />
            <VoiceInputButton
              compact
              lang="zh-CN"
              disabled={grading}
              onTranscript={(txt) => setTitle((prev) => (prev ? `${prev}${txt}` : txt))}
              onError={setError}
            />
          </div>

          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              handleFilesSelected(e.target.files);
              e.target.value = "";
            }}
          />
          <input
            ref={albumRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              handleFilesSelected(e.target.files);
              e.target.value = "";
            }}
          />

          <div className="p-4 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/50 space-y-3">
            {pages.length > 0 ? (
              <div className="grid grid-cols-2 gap-2.5">
                {pages.map((p, idx) => (
                  <div
                    key={p.serverUrl}
                    className="relative rounded-xl overflow-hidden border border-slate-200 bg-white"
                  >
                    <img
                      src={p.previewUrl}
                      alt={`试卷第 ${idx + 1} 页`}
                      className="w-full h-28 object-cover"
                    />
                    <span className="absolute left-1.5 top-1.5 px-2 py-0.5 rounded-md bg-slate-900/70 text-white text-[10px] font-semibold">
                      第 {idx + 1} 页
                    </span>
                    <button
                      type="button"
                      disabled={grading}
                      onClick={() => setPages((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute right-1.5 top-1.5 w-6 h-6 rounded-full bg-red-600 text-white text-xs font-bold flex items-center justify-center"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-4 space-y-1">
                <div className="text-3xl">📑</div>
                <div className="text-xs font-semibold text-slate-700">
                  拍下整页已作答的{subject}试卷，一次最多传 4 页
                </div>
                <div className="text-[11px] text-slate-400">
                  自动逐题识字批改、用决策模型语义复核填空题并精准归类错因
                </div>
              </div>
            )}

            {pages.length < 4 && (
              <div className="flex justify-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  disabled={uploading || grading}
                  onClick={() => cameraRef.current?.click()}
                  className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-xs font-semibold"
                >
                  📷 拍摄试卷页 ({pages.length}/4)
                </button>
                <button
                  type="button"
                  disabled={uploading || grading}
                  onClick={() => albumRef.current?.click()}
                  className="px-4 py-2 rounded-xl bg-white hover:bg-brand-50 text-brand-600 border border-brand-200 text-xs font-semibold"
                >
                  🖼️ 相册多选
                </button>
              </div>
            )}
            {uploading && (
              <div className="text-center text-xs text-brand-600">正在压缩并上传试卷照片...</div>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
              {error}
            </div>
          )}
          {toast && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium">
              {toast}
            </div>
          )}

          <button
            type="button"
            disabled={grading || uploading || pages.length === 0}
            onClick={handleGradeExam}
            className="w-full py-3 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-semibold transition"
          >
            {grading ? "AI 正在整卷识题批改并决策复核..." : "✨ 开始 AI 整卷判卷"}
          </button>
        </div>

        {/* 历史改卷记录 */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
          <div className="text-xs font-bold text-slate-700">
            🗂️ {subject}历史改卷记录（{history.length}）
          </div>
          {history.length === 0 ? (
            <div className="text-xs text-slate-400 py-4 text-center">暂无{subject}整卷批改记录</div>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {history.map((ex) => (
                <div
                  key={ex.id}
                  onClick={() => setActiveExam(ex)}
                  className={`p-2.5 rounded-xl border cursor-pointer flex items-center justify-between gap-2 text-xs transition ${
                    activeExam?.id === ex.id
                      ? "bg-brand-50/70 border-brand-400"
                      : "bg-slate-50/50 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 truncate">{ex.title}</div>
                    <div className="text-[11px] text-slate-500">
                      {ex.total_score}/{ex.max_score} 分 · 对 {ex.correct_count}/{ex.total_questions} 题
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(ex.id);
                    }}
                    className="px-2 py-1 rounded-lg text-[11px] text-slate-400 hover:text-red-600 hover:bg-red-50"
                  >
                    删除
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 右侧：整卷诊断报告与逐题明细 */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-4 min-h-[420px]">
        {!activeExam ? (
          <div className="h-full min-h-[340px] flex flex-col items-center justify-center text-center text-slate-400 text-xs px-6 space-y-2">
            <div className="text-4xl">📋</div>
            <div className="text-sm font-semibold text-slate-700">上传整套试卷照片，几秒拿到逐题批改报告</div>
            <p className="max-w-md">
              支持选择题、填空题、解答题混合整页判分；填空题自动经由平台决策模型二次语义复核，错题支持一键批量收入错题本。
            </p>
          </div>
        ) : (
          <>
            {/* 得分总览卡 */}
            <div className="p-4 rounded-2xl bg-gradient-to-r from-brand-50 to-slate-50 border border-brand-100 space-y-3">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <div className="text-xs font-semibold text-brand-600">{activeExam.subject} · 整卷诊断</div>
                  <h3 className="text-base md:text-lg font-bold text-slate-900">{activeExam.title}</h3>
                </div>
                <div className="text-right">
                  <div className="text-2xl font-extrabold text-brand-600">
                    {activeExam.total_score}
                    <span className="text-xs font-medium text-slate-500"> / {activeExam.max_score} 分</span>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    正确率 {accuracy}%（对 {activeExam.correct_count} / {activeExam.total_questions} 题）
                  </div>
                </div>
              </div>

              {activeExam.summary_md && (
                <div className="text-xs text-slate-700 pt-2 border-t border-brand-100/80">
                  <MathMarkdown content={activeExam.summary_md} />
                </div>
              )}

              {wrongOrPartialCount > 0 && (
                <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                  <span className="text-xs text-slate-600">
                    共发现 <strong className="text-red-600">{wrongOrPartialCount}</strong> 道错题/半对题，可勾选批量入错题本：
                  </span>
                  <button
                    type="button"
                    disabled={importing || selectedQNos.size === 0}
                    onClick={handleImportMistakes}
                    className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white text-xs font-semibold"
                  >
                    {importing
                      ? "正在批量收入错题本..."
                      : `📒 一键收入选中错题（${selectedQNos.size} 道）`}
                  </button>
                </div>
              )}
            </div>

            {/* 逐题批改清单 */}
            <div className="space-y-3">
              {activeExam.items.map((it) => {
                const isCorrect = it.status === "correct";
                const isPartial = it.status === "partial";
                const checked = selectedQNos.has(it.q_no);
                return (
                  <div
                    key={`${activeExam.id}-${it.q_no}`}
                    className={`p-3.5 rounded-xl border space-y-2 ${
                      isCorrect
                        ? "bg-emerald-50/40 border-emerald-200"
                        : isPartial
                          ? "bg-amber-50/50 border-amber-200"
                          : "bg-red-50/40 border-red-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        {!isCorrect && !it.saved_mistake_id && (
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectQNo(it.q_no)}
                            className="w-4 h-4 rounded accent-brand-600"
                          />
                        )}
                        <span className="font-bold text-xs text-slate-900">第 {it.q_no} 题</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            isCorrect
                              ? "bg-emerald-100 text-emerald-800"
                              : isPartial
                                ? "bg-amber-100 text-amber-800"
                                : "bg-red-100 text-red-700"
                          }`}
                        >
                          {isCorrect ? "✅ 正确" : isPartial ? "⚠️ 半对" : "❌ 错误"}（{it.score}/{it.max_score}分）
                        </span>
                        {it.error_type && ERROR_TYPE_LABEL[it.error_type] && (
                          <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600 text-[11px]">
                            {ERROR_TYPE_LABEL[it.error_type]}
                          </span>
                        )}
                        {it.verified_by_decide && (
                          <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-medium">
                            ⚡ 决策模型复核
                          </span>
                        )}
                      </div>

                      {it.saved_mistake_id && (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-semibold text-emerald-700">✓ 已入错题本</span>
                          <Link
                            href={`/practice?mistake_id=${it.saved_mistake_id}`}
                            className="px-2.5 py-1 rounded-lg bg-brand-600 text-white text-[11px] font-semibold"
                          >
                            🔁 举一反三
                          </Link>
                        </div>
                      )}
                    </div>

                    <div className="text-xs text-slate-800">
                      <MathMarkdown content={it.stem} />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="p-2 rounded-lg bg-white/80 border border-slate-200/80">
                        <span className="text-slate-400">学生作答：</span>
                        <span className="font-medium text-slate-800">{it.student_answer || "未作答"}</span>
                      </div>
                      <div className="p-2 rounded-lg bg-white/80 border border-slate-200/80">
                        <span className="text-slate-400">参考答案：</span>
                        <span className="font-medium text-emerald-800">{it.standard_answer || "见点评"}</span>
                      </div>
                    </div>

                    {it.comment && (
                      <div className="text-xs text-slate-600 pt-1">
                        <MathMarkdown content={it.comment} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
