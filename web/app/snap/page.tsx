"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { ExamGeneratorPanel } from "@/components/ExamGeneratorPanel";
import { ExamGraderPanel } from "@/components/ExamGraderPanel";
import { ImageCropper } from "@/components/ImageCropper";
import { MathMarkdown } from "@/components/MathMarkdown";
import { VoiceInputButton } from "@/components/VoiceInputButton";
import { getSavedActiveSubject, resolveActiveSubject, SUBJECT_CHANGE_EVENT } from "@/lib/active-subject";
import {
  ApiError,
  apiFetch,
  deleteSnapSession,
  extractAndSaveMistake,
  getCachedTodayDashboard,
  getTodayDashboard,
  getToken,
  listSnapSessions,
  saveSnapMessages,
  type SnapHistoryItem,
  type TodaySummary,
} from "@/lib/api";
import { cropAndCompressImage, type CropRect } from "@/lib/image-crop";
import { speakBySubject, stopSpeech } from "@/lib/speech";
import { streamSnapExplain } from "@/lib/sse";

interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
}

const DEFAULT_CROP: CropRect = { x: 0.06, y: 0.08, width: 0.88, height: 0.84 };

export default function SnapPage() {
  const router = useRouter();
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const albumInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [subject, setSubject] = useState("数学");
  const [snapMode, setSnapMode] = useState<"single" | "exam" | "generate">("single");
  const [rawImageSrc, setRawImageSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState<CropRect>(DEFAULT_CROP);
  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(null);
  const [compressedKB, setCompressedKB] = useState<number | null>(null);
  const [promptText, setPromptText] = useState("");
  const [followupText, setFollowupText] = useState("");

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savingMistake, setSavingMistake] = useState(false);
  const [savedMistakeId, setSavedMistakeId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [speakingTurnId, setSpeakingTurnId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyList, setHistoryList] = useState<SnapHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    const querySubject =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("subject")
        : null;
    const queryMode =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("mode")
        : null;
    if (queryMode === "exam") {
      setSnapMode("exam");
    } else if (queryMode === "generate") {
      setSnapMode("generate");
    }
    const reqSubj = querySubject || getSavedActiveSubject() || "default";
    const cached = getCachedTodayDashboard(reqSubj);
    if (cached) {
      setSummary(cached);
      setSubject(querySubject || cached.active_subject || resolveActiveSubject(cached.profile.subjects));
    }
    getTodayDashboard(reqSubj)
      .then((scoped) => {
        setSummary(scoped);
        setSubject(
          querySubject || scoped.active_subject || resolveActiveSubject(scoped.profile.subjects)
        );
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
        if (err instanceof ApiError && err.code === "profile_not_found") {
          router.replace("/onboarding");
        }
      });

    function onSubjectChanged(ev: Event) {
      const nextSubj = (ev as CustomEvent<string>).detail;
      if (nextSubj) {
        setSubject(nextSubj);
        getTodayDashboard(nextSubj).then(setSummary).catch(() => {});
      }
    }
    window.addEventListener(SUBJECT_CHANGE_EVENT, onSubjectChanged);
    return () => window.removeEventListener(SUBJECT_CHANGE_EVENT, onSubjectChanged);
  }, [router]);

  function handleFilePick(file: File | undefined) {
    if (!file) return;
    setError(null);
    setUploadedImageUrl(null);
    setCompressedKB(null);
    setCrop(DEFAULT_CROP);
    const url = URL.createObjectURL(file);
    setRawImageSrc(url);
  }

  async function ensureSessionAndUpload(): Promise<{ sid: string; imgUrl: string | null }> {
    let imgUrl = uploadedImageUrl;
    if (rawImageSrc && !imgUrl) {
      setStatusText("正在裁剪并压缩题目图片...");
      const { blob } = await cropAndCompressImage(rawImageSrc, crop);
      setCompressedKB(Math.max(1, Math.round(blob.size / 1024)));

      const form = new FormData();
      form.append("file", blob, "snap.jpg");
      const up = await apiFetch<{ url: string; size: number }>("/api/files/upload", {
        method: "POST",
        body: form,
      });
      imgUrl = up.url;
      setUploadedImageUrl(imgUrl);
    }

    let sid = sessionId;
    if (!sid) {
      setStatusText("正在创建启发式讲题会话...");
      const created = await apiFetch<{ session_id: string }>("/api/snap/sessions", {
        method: "POST",
        body: JSON.stringify({ subject }),
      });
      sid = created.session_id;
      setSessionId(sid);
    }

    return { sid, imgUrl };
  }

  async function runExplain(
    mode: "hint_first" | "next_hint" | "full_solution" | "followup",
    customPrompt?: string,
    audios?: string[]
  ) {
    const hasAudio = Boolean(audios && audios.length > 0);
    if (mode === "hint_first" && !rawImageSrc && !promptText.trim() && !hasAudio) {
      setError("请先拍一张题目照片，或在下方文字/语音提问");
      return;
    }
    if (mode === "followup" && !(customPrompt ?? followupText).trim() && !hasAudio) return;

    setError(null);
    setStreaming(true);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const userLabel =
      mode === "hint_first"
        ? promptText.trim() || (hasAudio ? "🎙️ 语音提问，请启发式引导我" : "📷 已上传框选题目，请启发式引导我")
        : mode === "next_hint"
          ? "💡 再提示我一步"
          : mode === "full_solution"
            ? "📖 我想看完整规范解析"
            : (customPrompt ?? followupText).trim() || "🎙️ 语音追问";

    const assistantId = `a-${Date.now()}`;
    setTurns((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", content: userLabel },
      { id: assistantId, role: "assistant", content: "" },
    ]);
    if (mode === "followup") setFollowupText("");

    let accAssistant = "";
    try {
      const { sid, imgUrl } = await ensureSessionAndUpload();
      setStatusText(hasAudio ? "AI 正在听取语音并思考..." : "AI 正在拆解题目条件...");

      await streamSnapExplain(
        sid,
        {
          subject,
          mode,
          prompt: mode === "followup" ? (hasAudio ? "" : userLabel) : promptText.trim(),
          images: mode === "hint_first" && imgUrl ? [imgUrl] : [],
          audios: audios || [],
        },
        {
          onStatus: (text) => setStatusText(text),
          onDelta: (chunk) => {
            setStatusText(null);
            accAssistant += chunk;
            setTurns((prev) =>
              prev.map((t) => (t.id === assistantId ? { ...t, content: t.content + chunk } : t))
            );
          },
          onImageUrl: (url) => {
            const imgMd = `\n\n![几何/辅助图解](${url})\n\n`;
            accAssistant += imgMd;
            setTurns((prev) =>
              prev.map((t) =>
                t.id === assistantId ? { ...t, content: `${t.content}${imgMd}` } : t
              )
            );
          },
          onError: (msg) => setError(msg),
          onDone: () => setStatusText(null),
        },
        controller.signal
      );
      const nextSnapshot = [
        ...turns.map((t) => ({ role: t.role, content: t.content })),
        { role: "user" as const, content: userLabel },
        { role: "assistant" as const, content: accAssistant },
      ];
      const derivedTitle = (
        promptText.trim() ||
        turns[0]?.content ||
        userLabel ||
        `${subject}拍题讲题`
      ).slice(0, 36);
      saveSnapMessages(sid, {
        title: derivedTitle,
        image_urls: imgUrl ? [imgUrl] : uploadedImageUrl ? [uploadedImageUrl] : [],
        messages: nextSnapshot,
      })
        .then(() => {
          if (historyOpen) loadHistory(subject);
        })
        .catch(() => {});
      // 刷新额度显示
      getTodayDashboard().then(setSummary).catch(() => {});
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setError(err instanceof ApiError ? err.message : "讲题连接中断，请点击重试");
      }
    } finally {
      setStreaming(false);
      setStatusText(null);
    }
  }

  function loadHistory(subj = subject) {
    setHistoryLoading(true);
    listSnapSessions(subj)
      .then((rows) => setHistoryList(rows))
      .catch(() => {})
      .finally(() => setHistoryLoading(false));
  }

  function openHistorySession(item: SnapHistoryItem) {
    abortRef.current?.abort();
    setSnapMode("single");
    setSubject(item.subject);
    setSessionId(item.session_id);
    setUploadedImageUrl(item.image_urls[0] || null);
    setRawImageSrc(null);
    setTurns(
      item.messages.map((m, idx) => ({
        id: `hist-${item.id}-${idx}`,
        role: m.role,
        content: m.content,
      }))
    );
    setHistoryOpen(false);
    setToast(`已恢复历史讲题「${item.title}」，可继续追问或存入错题本`);
  }

  async function handleDeleteHistory(id: string) {
    await deleteSnapSession(id).catch(() => {});
    setHistoryList((prev) => prev.filter((x) => x.id !== id));
    if (historyList.find((x) => x.id === id)?.session_id === sessionId) {
      resetAll();
    }
  }

  function resetAll() {
    abortRef.current?.abort();
    setRawImageSrc(null);
    setUploadedImageUrl(null);
    setCompressedKB(null);
    setSessionId(null);
    setTurns([]);
    setPromptText("");
    setError(null);
    setSavedMistakeId(null);
    setToast(null);
  }

  async function handleSaveMistake() {
    if (savingMistake) return;
    setSavingMistake(true);
    setError(null);
    try {
      const assistantText = turns
        .filter((t) => t.role === "assistant")
        .map((t) => t.content)
        .join("\n\n");
      const saved = await extractAndSaveMistake({
        subject,
        problem_text: promptText.trim() || "拍照错题（见原图）",
        explanation_text: assistantText,
        image_file_id: uploadedImageUrl,
        platform_session_id: sessionId,
      });
      setSavedMistakeId(saved.id);
      setToast("已存入错题本，并自动同步避坑卡到个人知识库！");
      getTodayDashboard().then(setSummary).catch(() => {});
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "保存错题失败，请重试");
    } finally {
      setSavingMistake(false);
    }
  }

  const subjects = summary?.profile.subjects?.length
    ? summary.profile.subjects
    : ["数学", "物理", "化学", "英语", "语文"];

  return (
    <AppShell
      title={
        snapMode === "exam"
          ? `拍${subject}试卷 · AI 整卷改卷`
          : snapMode === "generate"
            ? `${subject} · AI 模拟组卷`
            : `拍${subject}题 · 启发式讲题`
      }
      profile={summary?.profile}
      quota={summary?.quota}
      dueCount={(summary?.due_mistakes_count || 0) + (summary?.due_cards_count || 0)}
      activeSubject={subject}
      subjectDueCounts={summary?.subject_due_counts}
    >
      <div className="space-y-4">
        {/* 顶部三模式切换：单题启发讲 / 整卷拍照改卷 / AI 模拟组卷 */}
        <div className="no-print flex items-center justify-between gap-3 flex-wrap">
          <div className="inline-flex rounded-2xl bg-white border border-slate-200 p-1 shadow-xs flex-wrap">
            <button
              type="button"
              onClick={() => setSnapMode("single")}
              className={`px-3.5 py-2 rounded-xl text-xs md:text-sm font-semibold transition ${
                snapMode === "single"
                  ? "bg-brand-600 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              📷 单题启发讲
            </button>
            <button
              type="button"
              onClick={() => setSnapMode("exam")}
              className={`px-3.5 py-2 rounded-xl text-xs md:text-sm font-semibold transition ${
                snapMode === "exam"
                  ? "bg-brand-600 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              📄 整卷拍照改卷
            </button>
            <button
              type="button"
              onClick={() => setSnapMode("generate")}
              className={`px-3.5 py-2 rounded-xl text-xs md:text-sm font-semibold transition ${
                snapMode === "generate"
                  ? "bg-brand-600 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              📝 AI 模拟组卷
            </button>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {snapMode === "single" && (
              <button
                type="button"
                onClick={() => {
                  const next = !historyOpen;
                  setHistoryOpen(next);
                  if (next) loadHistory(subject);
                }}
                className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:border-brand-400 text-xs font-semibold text-slate-700"
              >
                🕒 {historyOpen ? "收起历史" : "讲题历史"}
              </button>
            )}
            <span className="text-xs text-slate-500">
              {snapMode === "exam"
                ? "做完一套纸质卷？拍 1~4 页整卷判分 + 决策模型复核 + 错题一键入错题本"
                : snapMode === "generate"
                  ? "按学期（上/下学期、期中期末）或勾选知识点智能组卷，支持在线交卷或一键打印"
                  : "卡壳某一道题？框选单题分步启发引导，防直接抄答案"}
            </span>
          </div>
        </div>

        {snapMode === "single" && historyOpen && (
          <div className="no-print bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-800">
                🕒 {subject} 历史讲题记录（点击恢复并继续追问）
              </h3>
              <button
                type="button"
                onClick={() => loadHistory(subject)}
                className="text-[11px] text-brand-600 font-semibold"
              >
                刷新
              </button>
            </div>
            {historyLoading ? (
              <div className="text-xs text-slate-400 py-3">正在加载历史记录...</div>
            ) : historyList.length === 0 ? (
              <div className="text-xs text-slate-400 py-3">暂无历史讲题记录，拍题或提问后会自动保存。</div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto">
                {historyList.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-2 p-3 rounded-xl border border-slate-200 hover:border-brand-400 bg-slate-50/70 transition"
                  >
                    <button
                      type="button"
                      onClick={() => openHistorySession(item)}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {item.messages.length} 条对话 ·{" "}
                        {new Date(item.updated_at).toLocaleDateString("zh-CN")}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteHistory(item.id)}
                      className="text-[11px] text-slate-400 hover:text-red-500 shrink-0 px-1"
                      title="删除记录"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {snapMode === "exam" ? (
          <ExamGraderPanel
            subject={subject}
            onChanged={() => {
              getTodayDashboard(subject).then(setSummary).catch(() => {});
            }}
          />
        ) : snapMode === "generate" ? (
          <ExamGeneratorPanel
            subject={subject}
            onChanged={() => {
              getTodayDashboard(subject).then(setSummary).catch(() => {});
            }}
          />
        ) : (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* 左侧：拍照 / 框选单题 */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="font-bold text-sm md:text-base text-slate-900">
              📷 第一步：拍{subject}题 / 框选单题
            </h2>
            <div className="flex items-center gap-2">
              <span className="text-xs px-3 py-1 rounded-full bg-brand-50 text-brand-700 font-semibold">
                当前学科：{subject}
              </span>
              {compressedKB && (
                <span className="text-[11px] px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                  已压缩 {compressedKB}KB
                </span>
              )}
            </div>
          </div>

          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              handleFilePick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <input
            ref={albumInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              handleFilePick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />

          {rawImageSrc ? (
            <div className="space-y-2">
              <ImageCropper imageSrc={rawImageSrc} crop={crop} onChange={setCrop} />
              <div className="flex justify-between items-center text-[11px] text-slate-500 gap-2 flex-wrap">
                <span>提示：在图片上按住拖拽，框选需要讲解的 1 道题</span>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="text-brand-600 font-semibold hover:underline"
                  >
                    重拍
                  </button>
                  <button
                    type="button"
                    onClick={() => albumInputRef.current?.click()}
                    className="text-brand-600 font-semibold hover:underline"
                  >
                    从相册重选
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="w-full py-9 px-4 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/50 flex flex-col items-center gap-3 text-slate-600">
              <span className="text-3xl">📸</span>
              <span className="text-sm font-semibold text-slate-800">
                拍照或从相册选择试卷 / 错题
              </span>
              <div className="flex gap-3 flex-wrap justify-center">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold transition"
                >
                  📷 直接拍照
                </button>
                <button
                  type="button"
                  onClick={() => albumInputRef.current?.click()}
                  className="px-4 py-2.5 rounded-xl bg-white hover:bg-brand-50 text-brand-600 border border-brand-200 text-xs font-semibold transition"
                >
                  🖼️ 从相册选择
                </button>
              </div>
              <span className="text-[11px] text-slate-400">
                支持 iPad / 手机 / 学习机，上传前自动框选裁剪并压缩
              </span>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-semibold text-slate-600">
                文字或语音提问 / 描述卡壳知识点（不拍图也可直接问）
              </label>
              <VoiceInputButton
                compact
                lang={subject === "英语" ? "en-GB" : "zh-CN"}
                disabled={streaming}
                onTranscript={(txt) =>
                  setPromptText((prev) => (prev ? `${prev} ${txt}` : txt))
                }
                onAudioUploaded={(url) => void runExplain("hint_first", undefined, [url])}
                onError={(msg) => setError(msg)}
              />
            </div>
            <textarea
              rows={3}
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder="例如：在 △ABC 中，AB=AC，∠C=36°，我卡在不知道怎么用 AD=BD...（也可点右上角语音说出）"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-brand-600"
            />
          </div>

          <div className="flex gap-2.5">
            <button
              type="button"
              disabled={streaming}
              onClick={() => runExplain("hint_first")}
              className="flex-1 py-3 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-semibold text-sm transition"
            >
              {streaming ? "正在讲解中..." : "✨ 开始启发式讲题"}
            </button>
            {(rawImageSrc || turns.length > 0) && (
              <button
                type="button"
                onClick={resetAll}
                className="px-4 py-3 rounded-xl border border-slate-200 text-slate-600 text-sm font-medium hover:bg-slate-50"
              >
                换新题
              </button>
            )}
          </div>
        </div>

        {/* 右侧：启发式分步讲解流 */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 flex flex-col min-h-[420px]">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <h2 className="font-bold text-sm md:text-base text-slate-900">
              🧠 第二步：启发式分步讲解
            </h2>
            <span className="text-[11px] px-2.5 py-1 rounded-full bg-brand-50 text-brand-600 font-semibold">
              先引导思路 · 防抄答案
            </span>
          </div>

          {error && (
            <div className="mt-3 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
              {error}
            </div>
          )}
          {toast && (
            <div className="mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium">
              {toast}
            </div>
          )}

          <div className="flex-1 py-4 space-y-3 overflow-y-auto max-h-[520px]">
            {turns.length === 0 ? (
              <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center text-slate-400 text-xs px-6">
                <div className="text-3xl mb-2">💡</div>
                <p className="text-sm font-medium text-slate-600 mb-1">
                  准备好拆解你的难题了吗？
                </p>
                <p>
                  AI 会先帮你拆出已知条件、画出几何/电路图解并给出第一步引导，你可以随时追问或展开完整解析。
                </p>
              </div>
            ) : (
              turns.map((turn) => (
                <div
                  key={turn.id}
                  className={
                    turn.role === "user"
                      ? "ml-8 p-3 rounded-xl bg-brand-50 text-slate-800 text-xs md:text-sm border-r-2 border-brand-600"
                      : "p-3.5 rounded-xl bg-slate-50 border-l-2 border-brand-600"
                  }
                >
                  {turn.role === "user" ? (
                    <span>{turn.content}</span>
                  ) : turn.content ? (
                    <div className="space-y-2">
                      <MathMarkdown content={turn.content} />
                      {!streaming && (
                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              if (speakingTurnId === turn.id) {
                                stopSpeech();
                                setSpeakingTurnId(null);
                                return;
                              }
                              const plain = turn.content
                                .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
                                .replace(/[#*`>$_]/g, " ")
                                .replace(/\s+/g, " ")
                                .trim();
                              if (!plain) return;
                              setSpeakingTurnId(turn.id);
                              speakBySubject(plain, subject);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-brand-400 text-[11px] font-medium text-slate-600"
                          >
                            {speakingTurnId === turn.id ? "⏹ 停止朗读" : "🔊 朗读讲解"}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs text-slate-400">正在生成思考引导...</span>
                  )}
                </div>
              ))
            )}
            {statusText && (
              <div className="text-xs text-brand-600 flex items-center gap-2 px-1">
                <span className="inline-block w-2 h-2 rounded-full bg-brand-600 animate-pulse" />
                <span>{statusText}</span>
              </div>
            )}
          </div>

          {/* 快捷引导与追问条 */}
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            {turns.length > 0 && (
              <div className="flex gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={streaming}
                  onClick={() => runExplain("next_hint")}
                  className="px-3 py-1.5 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-600 text-xs font-semibold disabled:opacity-50"
                >
                  💡 再提示一步
                </button>
                <button
                  type="button"
                  disabled={streaming}
                  onClick={() => runExplain("full_solution")}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold disabled:opacity-50"
                >
                  📖 看完整解析
                </button>
                <button
                  type="button"
                  disabled={streaming || savingMistake}
                  onClick={handleSaveMistake}
                  className="px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {savingMistake
                    ? "正在归类入库..."
                    : savedMistakeId
                      ? "✓ 已存入错题本"
                      : "📒 一键存入错题本"}
                </button>
                {savedMistakeId && (
                  <button
                    type="button"
                    onClick={() => router.push(`/practice?mistake_id=${savedMistakeId}`)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    🔁 直接举一反三
                  </button>
                )}
                {streaming && (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="ml-auto px-3 py-1.5 rounded-lg bg-red-50 text-red-600 text-xs font-semibold"
                  >
                    停止生成
                  </button>
                )}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                runExplain("followup");
              }}
              className="flex gap-2 items-center"
            >
              <VoiceInputButton
                compact
                lang={subject === "英语" ? "en-GB" : "zh-CN"}
                disabled={streaming || !sessionId}
                onTranscript={(txt) =>
                  setFollowupText((prev) => (prev ? `${prev} ${txt}` : txt))
                }
                onAudioUploaded={(url) => void runExplain("followup", undefined, [url])}
                onError={(msg) => setError(msg)}
              />
              <input
                type="text"
                disabled={streaming || !sessionId}
                value={followupText}
                onChange={(e) => setFollowupText(e.target.value)}
                placeholder={sessionId ? "文字或语音说出你的思路/追问..." : "开始讲题后可在此继续追问"}
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs md:text-sm focus:outline-none focus:border-brand-600 disabled:bg-slate-50"
              />
              <button
                type="submit"
                disabled={streaming || !sessionId || !followupText.trim()}
                className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-xs font-semibold"
              >
                发送
              </button>
            </form>
          </div>
        </div>
      </div>
        )}
      </div>
    </AppShell>
  );
}
