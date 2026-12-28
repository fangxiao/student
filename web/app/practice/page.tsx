"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { MathMarkdown } from "@/components/MathMarkdown";
import { ScratchpadCanvas, type ScratchpadCanvasHandle } from "@/components/ScratchpadCanvas";
import { VoiceInputButton } from "@/components/VoiceInputButton";
import {
  ApiError,
  apiFetch,
  completePracticeSession,
  createPracticeSession,
  getTodayDashboard,
  getToken,
  gradePracticeItem,
  savePracticeItemToMistake,
  type CompletePracticeResult,
  type PracticeItem,
  type PracticeSession,
  type TodaySummary,
} from "@/lib/api";
import { cropAndCompressImage } from "@/lib/image-crop";

function PracticeRoomInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const draftFileRef = useRef<HTMLInputElement | null>(null);
  const scratchpadRef = useRef<ScratchpadCanvasHandle | null>(null);
  const startAbortRef = useRef<AbortController | null>(null);

  const mistakeId = searchParams.get("mistake_id") || undefined;
  const modeParam = (searchParams.get("mode") as "variant" | "review" | "topic_drill") || (mistakeId ? "variant" : "review");
  const subjectParam = searchParams.get("subject") || undefined;
  const planTaskId = searchParams.get("plan_task_id") || undefined;

  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [variantType, setVariantType] = useState<"same_pattern" | "new_context" | "advanced">("same_pattern");
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const [grading, setGrading] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [draftImageUrl, setDraftImageUrl] = useState<string | null>(null);
  const [answerMode, setAnswerMode] = useState<"canvas" | "text">(
    subjectParam === "数学" ? "canvas" : "text"
  );
  const [hasCanvasStrokes, setHasCanvasStrokes] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingMistakeId, setSavingMistakeId] = useState<string | null>(null);
  const [completion, setCompletion] = useState<CompletePracticeResult | null>(null);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    getTodayDashboard()
      .then(setSummary)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
      });
  }, [router]);

  async function startSession(nextVariant = variantType) {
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
      const created = await createPracticeSession(
        {
          mode: mistakeId ? "variant" : modeParam,
          subject: subjectParam || summary?.profile.subjects[0] || "数学",
          mistake_id: mistakeId,
          plan_task_id: planTaskId,
          variant_type: nextVariant,
          count: 2,
        },
        controller.signal
      );
      if (controller.signal.aborted) return;
      setSession(created);
      setAnswerMode(created.subject === "数学" ? "canvas" : "text");
    } catch (err) {
      if ((err as Error)?.name === "AbortError" || controller.signal.aborted) return;
      setError(err instanceof ApiError ? err.message : "生成练习题失败，请重试");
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

  // 从错题本或复习入口跳进来时自动开练
  useEffect(() => {
    if (mistakeId || searchParams.get("mode")) {
      startSession("same_pattern");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mistakeId, modeParam]);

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
    } catch {
      setError("草稿图上传失败，请重试");
    }
  }

  async function handleSubmitSubjective() {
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
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "AI 批改失败");
    } finally {
      setGrading(false);
    }
  }

  async function handleFinish() {
    if (!session) return;
    setLoading(true);
    try {
      const res = await completePracticeSession(session.id);
      setCompletion(res);
      getTodayDashboard().then(setSummary).catch(() => {});
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "结算失败");
    } finally {
      setLoading(false);
    }
  }

  return (
    <AppShell
      title="刻意练习室"
      profile={summary?.profile}
      quota={summary?.quota}
      dueCount={summary?.due_mistakes_count}
    >
      <div className="space-y-4">
        {/* 顶部控制条 */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-1 rounded-full bg-brand-50 text-brand-600 text-xs font-semibold">
              {mistakeId ? "举一反三 · 变式练习" : "艾宾浩斯刻意练习"}
            </span>
            {session && (
              <span className="text-xs font-semibold text-slate-700">
                第 {currentIdx + 1} / {session.items.length} 题
              </span>
            )}
            {currentItem?.verified && (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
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
                    : "bg-white text-slate-600 border-slate-200"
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

        {/* 未开练启动页 */}
        {!session && !loading && (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-4">
            <div className="text-4xl">🎯</div>
            <h2 className="text-base font-bold text-slate-900">开始一轮专注刻意练习</h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              系统将基于你的到期错题或当前学科薄弱点，自动生成经过校验的举一反三变式题。客观题本地 0ms 秒判，解答题支持拍照传草稿按步批改。
            </p>
            <div className="flex justify-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={() => startSession(variantType)}
                className="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
              >
                🚀 开始今日错题变式复习
              </button>
              <button
                type="button"
                onClick={async () => {
                  setLoading(true);
                  try {
                    const created = await createPracticeSession({
                      mode: "topic_drill",
                      subject: summary?.profile.subjects[0] || "数学",
                      variant_type: variantType,
                      count: 2,
                    });
                    setSession(created);
                  } catch (err) {
                    setError(err instanceof ApiError ? err.message : "出题失败");
                  } finally {
                    setLoading(false);
                  }
                }}
                className="px-5 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-semibold"
              >
                ✨ 生成学科专项练习
              </button>
            </div>
          </div>
        )}

        {loading && (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
            正在生成举一反三变式题并进行答案验算...
          </div>
        )}

        {/* 左题右作答 */}
        {session && currentItem && !loading && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm text-slate-900">
                  题 {currentIdx + 1} ·{" "}
                  {currentItem.question_type === "single_choice"
                    ? "选择题（秒判）"
                    : currentItem.question_type === "fill_blank"
                      ? "填空题（支持手写画板）"
                      : "解答 / 推理题（按步批改）"}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-brand-50 text-brand-600 text-xs font-semibold">
                  {currentItem.subject}
                </span>
              </div>

              <MathMarkdown content={currentItem.stem_md} />

              {currentItem.tip_reminder && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                  ⚠️ <strong>历史避坑提醒：</strong>
                  {currentItem.tip_reminder}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              {currentItem.question_type === "single_choice" && currentItem.options ? (
                <>
                  <div className="text-sm font-bold text-slate-900">请选择答案</div>
                  <div className="space-y-2.5">
                    {currentItem.options.map((opt) => {
                      const picked = currentItem.user_answer?.answer_key === opt.key;
                      const style =
                        currentItem.graded_at && picked
                          ? currentItem.is_correct
                            ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                            : "border-red-500 bg-red-50 text-red-900"
                          : "border-slate-200 hover:border-brand-600 hover:bg-brand-50/30";
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          disabled={Boolean(currentItem.graded_at) || grading}
                          onClick={() => handleSelectOption(opt.key)}
                          className={`w-full text-left px-4 py-3 rounded-xl border-2 text-sm flex items-start gap-2.5 transition ${style}`}
                        >
                          <strong className="shrink-0">{opt.key}.</strong>
                          <span className="flex-1">
                            <MathMarkdown content={opt.text} />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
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
                      <>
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
                          className="px-3 py-1.5 rounded-lg bg-brand-50 text-brand-600 text-xs font-semibold"
                        >
                          📷 拍照传草稿
                        </button>
                      </>
                    )}
                  </div>

                  <div className={answerMode === "canvas" ? "block" : "hidden"}>
                    <ScratchpadCanvas
                      ref={scratchpadRef}
                      storageKey={currentItem.id}
                      disabled={Boolean(currentItem.graded_at)}
                      defaultPaper="grid"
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
                          lang={currentItem.subject === "英语" ? "en-GB" : "zh-CN"}
                          onTranscript={(txt) =>
                            setDraftText((prev) => (prev ? `${prev} ${txt}` : txt))
                          }
                          onError={(msg) => setError(msg)}
                        />
                      </div>
                    )}
                    <textarea
                      rows={4}
                      disabled={Boolean(currentItem.graded_at)}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      placeholder={
                        currentItem.question_type === "fill_blank"
                          ? "输入或语音说出填空答案，也可切到「手写画板」演算作答..."
                          : "输入或语音口述关键推导步骤，也可切到「手写画板」直接演算..."
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-brand-600"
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
                    <button
                      type="button"
                      disabled={grading}
                      onClick={handleSubmitSubjective}
                      className="w-full py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white text-sm font-semibold"
                    >
                      {grading ? "AI 正在按步批改..." : "提交 AI 按步批改"}
                    </button>
                  )}
                </>
              )}

              {/* 判题反馈 */}
              {currentItem.graded_at && (
                <div
                  className={`p-4 rounded-xl border text-xs space-y-2 ${
                    currentItem.is_correct
                      ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                      : "bg-red-50 border-red-200 text-red-900"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap font-bold text-sm">
                    <span>
                      {currentItem.is_correct ? "✅ 回答正确！" : "❌ 还差一点"}
                      {currentItem.score !== null && currentItem.score !== undefined
                        ? `（得分 ${currentItem.score}/100）`
                        : ""}
                    </span>
                    <div className="flex items-center gap-2 flex-wrap">
                      {currentItem.error_step && (
                        <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[11px]">
                          定位：{currentItem.error_step}
                        </span>
                      )}
                      {currentItem.is_correct === false &&
                        (currentItem.saved_mistake_id ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px]">
                            ✓ {currentItem.origin_mistake_id ? "已收入错题本" : "已自动收入错题本"}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={savingMistakeId === currentItem.id}
                            onClick={async () => {
                              if (!session || savingMistakeId) return;
                              setSavingMistakeId(currentItem.id);
                              try {
                                const res = await savePracticeItemToMistake(
                                  session.id,
                                  currentItem.id
                                );
                                setSession((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        items: prev.items.map((it) =>
                                          it.id === currentItem.id
                                            ? { ...it, saved_mistake_id: res.mistake_id }
                                            : it
                                        ),
                                      }
                                    : prev
                                );
                              } finally {
                                setSavingMistakeId(null);
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white border border-red-200 hover:bg-red-50 text-red-700 text-[11px] font-semibold"
                          >
                            {savingMistakeId === currentItem.id
                              ? "收录中..."
                              : "📒 也收入错题本（原题将自动回炉）"}
                          </button>
                        ))}
                    </div>
                  </div>
                  {currentItem.ai_feedback_md && (
                    <MathMarkdown content={currentItem.ai_feedback_md} />
                  )}
                  {currentItem.solution_md && (
                    <div className="pt-2 border-t border-black/10">
                      <div className="font-semibold mb-1">📖 规范解析</div>
                      <MathMarkdown content={currentItem.solution_md} />
                    </div>
                  )}

                  <div className="pt-2 flex gap-2">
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
                        onClick={handleFinish}
                        className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold"
                      >
                        完成本轮结算 🎉
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 结算弹窗 */}
      {completion && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl text-center">
            <div className="text-4xl">🎉</div>
            <h3 className="text-lg font-bold text-slate-900">本轮刻意练习结算</h3>
            <p className="text-sm text-slate-600">
              正确率 <strong className="text-brand-600">{completion.accuracy}%</strong>（
              {completion.correct_count} / {completion.total_count} 题）
            </p>

            {completion.mistake_updates.length > 0 && (
              <div className="space-y-2 text-left">
                {completion.mistake_updates.map((u) => (
                  <div
                    key={u.mistake_id}
                    className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="truncate flex-1">{u.stem_preview}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full font-semibold shrink-0 ${
                        u.passed
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {u.passed ? `✓ 进阶第 ${u.new_stage} 阶` : "↺ 次日回炉"}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => router.push("/")}
              className="w-full py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
            >
              返回今日工作台
            </button>
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default function PracticePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen grid place-items-center text-sm text-slate-500">
          正在进入刻意练习室...
        </div>
      }
    >
      <PracticeRoomInner />
    </Suspense>
  );
}
