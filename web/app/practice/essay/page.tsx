"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { AppShell } from "@/components/AppShell";
import { MathMarkdown } from "@/components/MathMarkdown";
import {
  ApiError,
  collectEssayCards,
  deleteEssay,
  getTodayDashboard,
  getToken,
  gradeEssay,
  listEssays,
  uploadMediaFile,
  type EssaySubmissionItem,
  type TodaySummary,
} from "@/lib/api";

const ANN_META: Record<string, { label: string; badge: string }> = {
  grammar: { label: "语法/病句", badge: "bg-red-100 text-red-700" },
  wording: { label: "表达升格", badge: "bg-amber-100 text-amber-800" },
  highlight: { label: "文采亮点", badge: "bg-emerald-100 text-emerald-700" },
};

export default function EssayPracticePage() {
  const router = useRouter();
  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [history, setHistory] = useState<EssaySubmissionItem[]>([]);
  const [subject, setSubject] = useState<"语文" | "英语">("语文");
  const [title, setTitle] = useState("");
  const [promptText, setPromptText] = useState("");
  const [contentText, setContentText] = useState("");
  const [draftImageUrl, setDraftImageUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [grading, setGrading] = useState(false);
  const [activeEssay, setActiveEssay] = useState<EssaySubmissionItem | null>(null);
  const [collecting, setCollecting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    listEssays()
      .then((rows) => {
        setHistory(rows);
        if (rows.length > 0) setActiveEssay(rows[0]);
      })
      .catch(() => {});
  }, [router]);

  async function handlePhotoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const up = await uploadMediaFile(file);
      setDraftImageUrl(up.url || up.file_url || up.id || null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "上传手写作文照片失败");
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!contentText.trim() && !draftImageUrl) {
      setError("请输入作文正文，或拍照上传你的手写作文");
      return;
    }
    setGrading(true);
    setError(null);
    setNotice(null);
    try {
      const graded = await gradeEssay({
        subject,
        title: title.trim() || (subject === "英语" ? "English Writing" : "语文作文练习"),
        prompt_text: promptText.trim(),
        content_text: contentText.trim(),
        draft_image_file_id: draftImageUrl,
        max_score: subject === "英语" ? 20 : 50,
      });
      setActiveEssay(graded);
      setHistory((prev) => [graded, ...prev]);
      setNotice("批改完成！已同步存档至个人学习知识库。");
      getTodayDashboard().then(setSummary).catch(() => {});
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "作文批改失败，请稍后重试");
    } finally {
      setGrading(false);
    }
  }

  async function handleCollectCards(essayId: string) {
    setCollecting(true);
    setNotice(null);
    try {
      const res = await collectEssayCards(essayId);
      setNotice(
        `已收录 ${res.imported_count} 条好词好句/地道表达到记忆卡库（跳过重复 ${res.skipped_count} 条）！`
      );
      getTodayDashboard().then(setSummary).catch(() => {});
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "收录失败");
    } finally {
      setCollecting(false);
    }
  }

  async function handleDelete(essayId: string) {
    if (!window.confirm("确定删除这篇作文批改档案吗？")) return;
    await deleteEssay(essayId);
    const next = history.filter((x) => x.id !== essayId);
    setHistory(next);
    if (activeEssay?.id === essayId) {
      setActiveEssay(next[0] || null);
    }
  }

  return (
    <AppShell
      title="中英文作文批改与升格"
      profile={summary?.profile}
      quota={summary?.quota}
      dueCount={(summary?.due_mistakes_count || 0) + (summary?.due_cards_count || 0)}
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* 左栏：提交表单 + 历史档案 */}
        <div className="lg:col-span-5 space-y-4">
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm text-slate-900">📝 提交新作文</h2>
              <div className="flex gap-1.5">
                {(["语文", "英语"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSubject(s)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                      subject === s
                        ? "bg-brand-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {s}作文（满分{s === "英语" ? 20 : 50}）
                  </button>
                ))}
              </div>
            </div>

            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={subject === "英语" ? "作文标题（如 My Favorite Season）" : "作文标题（如 那一刻，我长大了）"}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />

            <input
              type="text"
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder="题目要求 / 提示词 / 字数要求（可选）"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />

            <textarea
              rows={7}
              value={contentText}
              onChange={(e) => setContentText(e.target.value)}
              placeholder={
                subject === "英语"
                  ? "直接输入英文作文正文，或下方拍照上传手写稿..."
                  : "直接输入语文作文正文，或下方拍照上传手写作文本..."
              }
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm leading-relaxed"
            />

            <div className="p-3 rounded-xl bg-slate-50 border border-dashed border-slate-200 space-y-1.5">
              <label className="block text-xs font-semibold text-slate-600">
                📷 或拍照上传手写作文（AI 自动识别并批改）
              </label>
              <input
                type="file"
                accept="image/*"
                onChange={handlePhotoUpload}
                className="block w-full text-xs text-slate-500"
              />
              {uploading && <div className="text-xs text-brand-600">正在上传照片...</div>}
              {draftImageUrl && (
                <div className="text-xs text-emerald-600">✓ 已上传手写作文照片</div>
              )}
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={grading || uploading}
              className="w-full py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-semibold"
            >
              {grading ? "AI 名师正在逐句批改与升格..." : "✨ 提交 AI 批改与升格"}
            </button>
          </form>

          {/* 历史作文档案 */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
            <h3 className="font-bold text-sm text-slate-900">🗂️ 作文成长档案 ({history.length})</h3>
            {history.length === 0 ? (
              <div className="text-xs text-slate-400 py-4 text-center">暂无批改记录</div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {history.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => setActiveEssay(item)}
                    className={`p-3 rounded-xl border cursor-pointer flex items-center justify-between gap-2 transition ${
                      activeEssay?.id === item.id
                        ? "border-brand-600 bg-brand-50/40"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">
                        [{item.subject}] {item.title}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">
                        {item.content_text.slice(0, 42)}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-brand-100 text-brand-700 text-xs font-bold shrink-0">
                      {item.score}/{item.max_score}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 右栏：批改详情、逐句批注、升格范文与好词沉淀 */}
        <div className="lg:col-span-7 space-y-4">
          {notice && (
            <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
              {notice}
            </div>
          )}

          {!activeEssay ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-3">
              <div className="text-4xl">✍️</div>
              <div className="font-bold text-sm text-slate-900">
                在左侧提交一篇语文或英语作文
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                AI 将按中高考课标分维度打分，提供逐句病句/语法批注、保留原意的升格示范稿，并自动提炼好词好句一键沉淀到你的记忆卡库。
              </p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 md:p-6 space-y-5">
              {/* 标题与总分 */}
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="px-2.5 py-0.5 rounded-full bg-brand-50 text-brand-600 text-xs font-semibold">
                      {activeEssay.subject}作文
                    </span>
                    {activeEssay.kb_synced && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px]">
                        ✓ 已入个人知识库
                      </span>
                    )}
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">{activeEssay.title}</h2>
                </div>
                <div className="text-right">
                  <div className="text-3xl font-extrabold text-brand-600 leading-none">
                    {activeEssay.score}
                    <span className="text-sm font-medium text-slate-400">
                      {" "}
                      / {activeEssay.max_score}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(activeEssay.id)}
                    className="text-[11px] text-slate-400 hover:text-red-600 mt-1"
                  >
                    删除档案
                  </button>
                </div>
              </div>

              {/* 分维度评分 */}
              {Object.keys(activeEssay.rubric_scores).length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {Object.entries(activeEssay.rubric_scores).map(([dim, val]) => (
                    <div
                      key={dim}
                      className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-center"
                    >
                      <div className="text-[11px] text-slate-500">{dim}</div>
                      <div className="text-base font-extrabold text-slate-900 mt-0.5">
                        {String(val)}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 逐句批注 */}
              {activeEssay.annotations.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="font-bold text-sm text-slate-900">🔍 逐句批注与修改建议</h3>
                  <div className="space-y-2">
                    {activeEssay.annotations.map((ann, i) => {
                      const meta = ANN_META[ann.type] || ANN_META.wording;
                      return (
                        <div
                          key={i}
                          className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5"
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${meta.badge}`}
                            >
                              {meta.label}
                            </span>
                            {ann.quote && (
                              <span className="text-xs font-semibold text-slate-800">
                                “{ann.quote}”
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-600">{ann.comment}</div>
                          {ann.suggestion && (
                            <div className="text-xs text-brand-700 bg-brand-50/70 rounded-lg px-2.5 py-1.5">
                              <strong>建议改写：</strong>
                              {ann.suggestion}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 升格示范稿 */}
              <div className="p-4 rounded-xl bg-brand-50/40 border border-brand-200 space-y-2">
                <h3 className="font-bold text-sm text-brand-800">✨ 保留原意 · 升格示范稿</h3>
                <MathMarkdown content={activeEssay.polished_md} />
              </div>

              {/* 好词好句 / 地道表达一键沉淀 */}
              {activeEssay.extracted_cards.length > 0 && (
                <div className="p-4 rounded-xl bg-amber-50/50 border border-amber-200 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h3 className="font-bold text-sm text-amber-900">
                      🌟 本篇好词好句 / 地道表达 ({activeEssay.extracted_cards.length})
                    </h3>
                    <button
                      type="button"
                      disabled={collecting}
                      onClick={() => handleCollectCards(activeEssay.id)}
                      className="px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-xs font-semibold"
                    >
                      {collecting ? "收录中..." : "+ 一键收入记忆卡库"}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {activeEssay.extracted_cards.map((card, i) => (
                      <div
                        key={i}
                        className="p-2.5 rounded-lg bg-white border border-amber-200/80 text-xs"
                      >
                        <div className="font-bold text-slate-900">{card.front_md}</div>
                        <div className="text-slate-600 mt-0.5">{card.back_md}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
