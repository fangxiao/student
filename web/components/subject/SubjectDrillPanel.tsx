"use client";

import { useEffect, useRef, useState } from "react";
import { MathMarkdown } from "@/components/MathMarkdown";
import { ScratchpadCanvas, type ScratchpadCanvasHandle } from "@/components/ScratchpadCanvas";
import { VoiceInputButton } from "@/components/VoiceInputButton";
import {
  ApiError,
  apiFetch,
  completePracticeSession,
  createPracticeSession,
  gradePracticeItem,
  reportPracticeItemError,
  savePracticeItemToMistake,
  type CompletePracticeResult,
  type PracticeItem,
  type PracticeSession,
} from "@/lib/api";
import { cropAndCompressImage } from "@/lib/image-crop";

interface SubjectDrillPanelProps {
  subject: string;
  mistakeId?: string;
  planTaskId?: string;
  onChanged?: () => void;
}

const RUBRIC_SUBJECTS = new Set(["历史", "地理", "政治", "生物", "语文"]);

export function SubjectDrillPanel({
  subject,
  mistakeId,
  planTaskId,
  onChanged,
}: SubjectDrillPanelProps) {
  const draftFileRef = useRef<HTMLInputElement | null>(null);
  const scratchpadRef = useRef<ScratchpadCanvasHandle | null>(null);
  const startAbortRef = useRef<AbortController | null>(null);
  const [variantType, setVariantType] = useState<"same_pattern" | "new_context" | "advanced">(
    "same_pattern"
  );
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const [grading, setGrading] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [draftImageUrl, setDraftImageUrl] = useState<string | null>(null);
  const [answerMode, setAnswerMode] = useState<"canvas" | "text">(
    subject === "数学" ? "canvas" : "text"
  );
  const [hasCanvasStrokes, setHasCanvasStrokes] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingMistakeId, setSavingMistakeId] = useState<string | null>(null);
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [completion, setCompletion] = useState<CompletePracticeResult | null>(null);

  const isRubric = RUBRIC_SUBJECTS.has(subject);

  async function startSession(
    nextVariant = variantType,
    modeOverride?: "variant" | "topic_drill" | "plan_task"
  ) {
    // 取消上一次尚未完成的出题请求，避免连续点击造成并发堆积
    startAbortRef.current?.abort();
    const controller = new AbortController();
    startAbortRef.current = controller;

    setLoading(true);
    setError(null);
    setCompletion(null);
    setCurrentIdx(0);
    setDraftText("");
    setDraftImageUrl(null);
    try {
      const mode =
        modeOverride ||
        (mistakeId ? "variant" : planTaskId ? "plan_task" : "topic_drill");
      const created = await createPracticeSession(
        {
          mode,
          subject,
          mistake_id: mistakeId,
          plan_task_id: planTaskId,
          variant_type: nextVariant,
          count: 2,
        },
        controller.signal
      );
      if (controller.signal.aborted) return;
      setSession(created);
    } catch (err) {
      if ((err as Error)?.name === "AbortError" || controller.signal.aborted) return;
      setError(err instanceof ApiError ? err.message : `生成${subject}练习题失败，请重试`);
    } finally {
      if (startAbortRef.current === controller) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    return () => {
      startAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    setSession(null);
    setCompletion(null);
    setError(null);
    setAnswerMode(subject === "数学" ? "canvas" : "text");
    if (mistakeId || planTaskId) {
      startSession("same_pattern");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject, mistakeId, planTaskId]);

  const currentItem: PracticeItem | undefined = session?.items[currentIdx];

  async function handleSelectOption(key: string) {
    if (!session || !currentItem || currentItem.graded_at || grading) return;
    setGrading(true);
    setError(null);
    try {
      const graded = await gradePracticeItem(session.id, currentItem.id, { answer_key: key });
      setSession((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) => (it.id === graded.id ? graded : it)),
            }
          : prev
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "判题失败");
    } finally {
      setGrading(false);
    }
  }

  async function handleDraftPhoto(file: File | undefined) {
    if (!file) return;
    try {
      const url = URL.createObjectURL(file);
      const { blob } = await cropAndCompressImage(url, { x: 0, y: 0, width: 1, height: 1 });
      const form = new FormData();
      form.append("file", blob, "draft.jpg");
      const up = await apiFetch<{ url: string }>("/api/files/upload", {
        method: "POST",
        body: form,
      });
      setDraftImageUrl(up.url);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "草稿上传失败");
    }
  }

  async function handleGradeSubjective() {
    if (!session || !currentItem || grading) return;
    const canvasHasInk = Boolean(scratchpadRef.current?.hasStrokes());
    if (!draftText.trim() && !draftImageUrl && !canvasHasInk) {
      setError("请在画板手写作答、输入解答过程，或拍照上传草稿");
      return;
    }
    setGrading(true);
    setError(null);
    try {
      let finalImageUrl = draftImageUrl;
      if (!finalImageUrl && canvasHasInk && scratchpadRef.current) {
        const pngBlob = await scratchpadRef.current.exportPngBlob();
        if (pngBlob) {
          const form = new FormData();
          form.append("file", pngBlob, "scratchpad.png");
          const up = await apiFetch<{ url: string }>("/api/files/upload", {
            method: "POST",
            body: form,
          });
          finalImageUrl = up.url;
          setDraftImageUrl(up.url);
        }
      }
      const graded = await gradePracticeItem(session.id, currentItem.id, {
        answer_text: draftText.trim() || undefined,
        draft_image_file_id: finalImageUrl || undefined,
      });
      setSession((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) => (it.id === graded.id ? graded : it)),
            }
          : prev
      );
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "批改失败");
    } finally {
      setGrading(false);
    }
  }

  async function handleComplete() {
    if (!session) return;
    const res = await completePracticeSession(session.id);
    setCompletion(res);
    onChanged?.();
  }

  async function handleSaveWrongVariant(itemId: string) {
    if (!session || savingMistakeId) return;
    setSavingMistakeId(itemId);
    try {
      const res = await savePracticeItemToMistake(session.id, itemId);
      setSession((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) =>
                it.id === itemId ? { ...it, saved_mistake_id: res.mistake_id } : it
              ),
            }
          : prev
      );
      onChanged?.();
    } finally {
      setSavingMistakeId(null);
    }
  }

  async function handleReportBadQuestion(itemId: string) {
    if (!session || reportingId) return;
    setReportingId(itemId);
    try {
      await reportPracticeItemError(session.id, itemId);
      setSession((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) =>
                it.id === itemId ? { ...it, reported_bad: true, is_correct: null } : it
              ),
            }
          : prev
      );
    } finally {
      setReportingId(null);
    }
  }

  const allGraded = Boolean(session && session.items.every((it) => Boolean(it.graded_at)));

  return (
    <div className="space-y-4">
      {/* 控制条（仅当前学科） */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="px-2.5 py-1 rounded-full bg-brand-50 text-brand-600 text-xs font-semibold">
            {subject} · {mistakeId ? "错题举一反三" : isRubric ? "采分点大题专练" : "变式刻意练习"}
          </span>
          {session && (
            <span className="text-xs font-semibold text-slate-700">
              第 {currentIdx + 1} / {session.items.length} 题
            </span>
          )}
          {currentItem?.verified && (
            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
              ✓ 已通过验算校验
            </span>
          )}
        </div>

        <div className="flex gap-1.5 flex-wrap">
          {(
            [
              ["same_pattern", "同型换数"],
              ["new_context", "换情境"],
              ["advanced", "进阶拔高"],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              disabled={loading}
              onClick={() => {
                setVariantType(val);
                if (session) startSession(val);
              }}
              className={`px-3 py-1 rounded-full text-xs font-medium border transition ${
                variantType === val
                  ? "bg-brand-600 text-white border-brand-600"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
          {error}
        </div>
      )}

      {!session && !loading && (
        <div className="py-10 text-center space-y-4 rounded-xl bg-slate-50/60 border border-dashed border-slate-200">
          <div className="text-3xl">🎯</div>
          <h3 className="text-base font-bold text-slate-900">
            开始一轮「{subject}」{isRubric ? "采分点专项训练" : "举一反三变式练"}
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {isRubric
              ? `针对${subject}核心考点生成材料/主观练习，AI 按中高考采分点逐条核对命中与漏点。`
              : `针对${subject}核心考点与近期错题生成经过校验的变式题。客观题本地 0ms 秒判，解答题支持拍照传草稿按步批改。`}
          </p>
          <button
            type="button"
            onClick={() => startSession(variantType)}
            className="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
          >
            🚀 立即生成 2 道{subject}练习题
          </button>
        </div>
      )}

      {loading && (
        <div className="py-12 text-center text-xs text-slate-500">
          AI 正在为你命制并验算「{subject}」练习题...
        </div>
      )}

      {completion && (
        <div className="p-6 rounded-2xl bg-emerald-50/70 border border-emerald-200 text-center space-y-3">
          <div className="text-2xl font-extrabold text-emerald-700">
            本轮正确率 {completion.accuracy}% ({completion.correct_count}/{completion.total_count})
          </div>
          <p className="text-xs text-slate-600">
            已更新关联{subject}错题的艾宾浩斯复习进度与计划任务状态。
          </p>
          <button
            type="button"
            onClick={() => startSession(variantType)}
            className="px-5 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold"
          >
            再来一轮{subject}练习
          </button>
        </div>
      )}

      {session && currentItem && !completion && (
        <div className="space-y-4">
          {currentItem.tip_reminder && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
              <strong>📌 历史避坑提醒：</strong>
              {currentItem.tip_reminder}
            </div>
          )}

          <div className="p-5 rounded-xl bg-slate-50 border border-slate-200">
            <MathMarkdown content={currentItem.stem_md} />
          </div>

          {currentItem.question_type === "single_choice" && currentItem.options ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {currentItem.options.map((opt) => {
                const chosen = currentItem.user_answer?.answer_key === opt.key;
                const graded = Boolean(currentItem.graded_at);
                return (
                  <button
                    key={opt.key}
                    type="button"
                    disabled={graded || grading}
                    onClick={() => handleSelectOption(opt.key)}
                    className={`p-3.5 rounded-xl border text-left text-sm transition ${
                      chosen
                        ? currentItem.is_correct
                          ? "bg-emerald-50 border-emerald-500 text-emerald-900 font-semibold"
                          : "bg-red-50 border-red-400 text-red-800 font-semibold"
                        : "bg-white border-slate-200 hover:border-brand-500 text-slate-800"
                    }`}
                  >
                    <span className="font-bold mr-2">{opt.key}.</span>
                    <span>{opt.text}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              {/* 非选择题作答方式切换：画板手写 / 文字作答 / 拍照传草稿 */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setAnswerMode("text")}
                    className={`px-3 py-1.5 rounded-lg font-medium transition flex items-center gap-1.5 ${
                      answerMode === "text"
                        ? "bg-white text-brand-600 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <span>⌨️ 文字作答</span>
                    {draftText.trim() && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnswerMode("canvas")}
                    className={`px-3 py-1.5 rounded-lg font-medium transition flex items-center gap-1.5 ${
                      answerMode === "canvas"
                        ? "bg-white text-brand-600 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    <span>✏️ 手写画板</span>
                    {hasCanvasStrokes && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    )}
                  </button>
                </div>

                {!currentItem.graded_at && (
                  <div className="flex items-center gap-2">
                    <input
                      ref={draftFileRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        handleDraftPhoto(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => draftFileRef.current?.click()}
                      className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
                    >
                      📷 {draftImageUrl ? "已传草稿图（点此更换）" : "拍照传草稿"}
                    </button>
                  </div>
                )}
              </div>

              <div className={answerMode === "canvas" ? "block" : "hidden"}>
                <ScratchpadCanvas
                  ref={scratchpadRef}
                  storageKey={currentItem.id}
                  disabled={Boolean(currentItem.graded_at)}
                  defaultPaper={isRubric ? "lined" : "grid"}
                  placeholderHint={
                    currentItem.question_type === "fill_blank"
                      ? "可在此手写演算与填空答案，提交时自动交由 AI 识别批改"
                      : "在此手写推理步骤、列竖式或画辅助图，提交时自动交由 AI 按步批改"
                  }
                  onChange={setHasCanvasStrokes}
                />
              </div>

              <div className={answerMode === "text" ? "space-y-2" : "hidden"}>
                {!currentItem.graded_at && (
                  <div className="flex justify-end">
                    <VoiceInputButton
                      compact
                      lang={subject === "英语" ? "en-GB" : "zh-CN"}
                      onTranscript={(txt) =>
                        setDraftText((prev) => (prev ? `${prev} ${txt}` : txt))
                      }
                      onError={(msg) => setError(msg)}
                    />
                  </div>
                )}
                <textarea
                  rows={4}
                  value={draftText}
                  disabled={Boolean(currentItem.graded_at)}
                  onChange={(e) => setDraftText(e.target.value)}
                  placeholder={
                    currentItem.question_type === "fill_blank"
                      ? "输入或语音说出填空答案，也可切到「手写画板」演算作答..."
                      : isRubric
                        ? `分点写出或语音口述你的${subject}核心采分要点...`
                        : "输入或语音口述推导步骤与最终答案，也可切到「手写画板」直接演算..."
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              {draftImageUrl && !currentItem.graded_at && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                  <span>🖼️ 已附加手写草稿图片，将一并提交给 AI 批改</span>
                  <button
                    type="button"
                    onClick={() => setDraftImageUrl(null)}
                    className="text-red-600 hover:underline"
                  >
                    移除
                  </button>
                </div>
              )}

              {!currentItem.graded_at && (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] text-slate-400">
                    提示：画板手写与文字作答可配合使用，提交时自动合成识图批改
                  </span>
                  <button
                    type="button"
                    disabled={grading}
                    onClick={handleGradeSubjective}
                    className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    {grading ? "AI 批改中..." : isRubric ? "提交 AI 采分点批改" : "提交 AI 按步批改"}
                  </button>
                </div>
              )}
            </div>
          )}

          {currentItem.graded_at && (
            <div
              className={`p-4 rounded-xl border space-y-2 ${
                currentItem.is_correct
                  ? "bg-emerald-50/70 border-emerald-200"
                  : "bg-red-50/60 border-red-200"
              }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs font-bold text-slate-900">
                  {currentItem.reported_bad
                    ? "🚩 已标记题目有误（不计入错题扣分）"
                    : currentItem.is_correct
                      ? "✅ 回答正确"
                      : "❌ 需要订正"}
                  {!currentItem.reported_bad && typeof currentItem.score === "number"
                    ? `（得分：${currentItem.score}）`
                    : ""}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {currentItem.is_correct === false &&
                    !currentItem.reported_bad &&
                    (currentItem.saved_mistake_id ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-semibold">
                        ✓ {currentItem.origin_mistake_id ? "已收入错题本" : "已自动收入错题本"}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={savingMistakeId === currentItem.id}
                        onClick={() => handleSaveWrongVariant(currentItem.id)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-red-200 hover:bg-red-50 text-red-700 text-[11px] font-semibold"
                      >
                        {savingMistakeId === currentItem.id
                          ? "收录中..."
                          : "📒 也收入错题本（原题将自动回炉）"}
                      </button>
                    ))}
                  {!currentItem.reported_bad && (
                    <button
                      type="button"
                      disabled={reportingId === currentItem.id}
                      onClick={() => handleReportBadQuestion(currentItem.id)}
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-amber-400 text-slate-600 text-[11px] font-medium"
                    >
                      {reportingId === currentItem.id ? "上报中..." : "🚩 答案有误"}
                    </button>
                  )}
                </div>
              </div>
              {currentItem.ai_feedback_md && <MathMarkdown content={currentItem.ai_feedback_md} />}
              {currentItem.solution_md && (
                <div className="pt-2 border-t border-slate-200/70">
                  <div className="text-[11px] font-semibold text-slate-500 mb-1">标准解析</div>
                  <MathMarkdown content={currentItem.solution_md} />
                </div>
              )}
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              disabled={currentIdx === 0}
              onClick={() => {
                setCurrentIdx((i) => Math.max(0, i - 1));
                setDraftText("");
                setDraftImageUrl(null);
              }}
              className="px-3.5 py-2 rounded-xl border border-slate-200 disabled:opacity-40 text-xs font-semibold text-slate-700"
            >
              ← 上一题
            </button>
            {currentIdx + 1 < session.items.length ? (
              <button
                type="button"
                onClick={() => {
                  setCurrentIdx((i) => i + 1);
                  setDraftText("");
                  setDraftImageUrl(null);
                }}
                className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold"
              >
                下一题 →
              </button>
            ) : (
              <button
                type="button"
                disabled={!allGraded}
                onClick={handleComplete}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold"
              >
                结算本轮练习 ✓
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
