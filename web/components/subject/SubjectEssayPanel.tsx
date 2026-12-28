"use client";

import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { MathMarkdown } from "@/components/MathMarkdown";
import { VoiceInputButton } from "@/components/VoiceInputButton";
import {
  ApiError,
  collectEssayCards,
  deleteEssay,
  gradeEssay,
  listEssays,
  uploadMediaFile,
  type EssaySubmissionItem,
} from "@/lib/api";

const ANN_META: Record<string, { label: string; badge: string }> = {
  grammar: { label: "语法/病句", badge: "bg-red-100 text-red-700" },
  wording: { label: "表达升格", badge: "bg-amber-100 text-amber-800" },
  highlight: { label: "文采亮点", badge: "bg-emerald-100 text-emerald-700" },
};

interface SubjectEssayPanelProps {
  subject: "语文" | "英语";
  onChanged?: () => void;
}

export function SubjectEssayPanel({ subject, onChanged }: SubjectEssayPanelProps) {
  const [history, setHistory] = useState<EssaySubmissionItem[]>([]);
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

  const maxScore = subject === "英语" ? 20 : 50;

  useEffect(() => {
    listEssays(subject)
      .then((rows) => {
        setHistory(rows);
        setActiveEssay(rows[0] || null);
      })
      .catch(() => {});
  }, [subject]);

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
      setError(`请输入${subject}作文正文，或拍照上传手写稿`);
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
        max_score: maxScore,
      });
      setActiveEssay(graded);
      setHistory((prev) => [graded, ...prev]);
      setNotice("批改完成！已同步存档至个人学习知识库。");
      onChanged?.();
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
        `已收录 ${res.imported_count} 条${subject === "英语" ? "地道表达" : "好词好句"}到本学科记忆卡库！`
      );
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "收录失败");
    } finally {
      setCollecting(false);
    }
  }

  async function handleDelete(essayId: string) {
    if (!window.confirm("确定删除这篇作文档案吗？")) return;
    await deleteEssay(essayId);
    const next = history.filter((x) => x.id !== essayId);
    setHistory(next);
    if (activeEssay?.id === essayId) setActiveEssay(next[0] || null);
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      <div className="lg:col-span-5 space-y-4">
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-slate-200 bg-slate-50/40 p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm text-slate-900">📝 提交{subject}作文</h3>
            <span className="px-2 py-0.5 rounded-full bg-brand-50 text-brand-600 text-[11px] font-semibold">
              满分 {maxScore} 分
            </span>
          </div>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              subject === "英语" ? "作文标题（如 My Favorite Season）" : "作文标题（如 那一刻，我长大了）"
            }
            className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
          />
          <input
            type="text"
            value={promptText}
            onChange={(e) => setPromptText(e.target.value)}
            placeholder="题目要求 / 字数要求（可选）"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm"
          />
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600">作文正文（支持打字或语音口述）</span>
              <VoiceInputButton
                compact
                lang={subject === "英语" ? "en-GB" : "zh-CN"}
                disabled={grading}
                onTranscript={(txt) =>
                  setContentText((prev) =>
                    prev ? `${prev}${subject === "英语" ? " " : ""}${txt}` : txt
                  )
                }
                onError={(msg) => setError(msg)}
              />
            </div>
            <textarea
              rows={6}
              value={contentText}
              onChange={(e) => setContentText(e.target.value)}
              placeholder={`输入或语音口述${subject}作文正文，或下方拍照上传手写稿...`}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm leading-relaxed"
            />
          </div>
          <div className="p-2.5 rounded-xl bg-white border border-dashed border-slate-200 space-y-1">
            <label className="block text-xs font-semibold text-slate-600">
              📷 拍照上传手写作文（AI 自动识别批改）
            </label>
            <input
              type="file"
              accept="image/*"
              onChange={handlePhotoUpload}
              className="block w-full text-xs text-slate-500"
            />
            {uploading && <div className="text-xs text-brand-600">上传中...</div>}
            {draftImageUrl && <div className="text-xs text-emerald-600">✓ 已上传照片</div>}
          </div>
          {error && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
              {error}
            </div>
          )}
          <button
            type="submit"
            disabled={grading || uploading}
            className="w-full py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-semibold"
          >
            {grading ? "AI 正在逐句批改与升格..." : `✨ 提交 AI ${subject}作文批改`}
          </button>
        </form>

        <div className="rounded-2xl border border-slate-200 p-4 space-y-2">
          <h4 className="font-bold text-xs text-slate-700">
            🗂️ {subject}作文历史 ({history.length})
          </h4>
          {history.length === 0 ? (
            <div className="text-xs text-slate-400 py-3 text-center">暂无{subject}作文记录</div>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {history.map((item) => (
                <div
                  key={item.id}
                  onClick={() => setActiveEssay(item)}
                  className={`p-2.5 rounded-xl border cursor-pointer flex items-center justify-between gap-2 ${
                    activeEssay?.id === item.id
                      ? "border-brand-600 bg-brand-50/40"
                      : "border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  <span className="text-xs font-semibold text-slate-800 truncate">{item.title}</span>
                  <span className="px-2 py-0.5 rounded-full bg-brand-100 text-brand-700 text-[11px] font-bold shrink-0">
                    {item.score}/{item.max_score}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="lg:col-span-7 space-y-4">
        {notice && (
          <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
            {notice}
          </div>
        )}
        {!activeEssay ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-12 text-center space-y-2">
            <div className="text-3xl">✍️</div>
            <div className="text-sm font-bold text-slate-800">
              在左侧提交一篇{subject}作文即可查看详批与升格
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">{activeEssay.title}</h3>
                {activeEssay.kb_synced && (
                  <span className="text-[11px] text-emerald-600">✓ 已沉淀至个人知识库</span>
                )}
              </div>
              <div className="text-right">
                <div className="text-2xl font-extrabold text-brand-600">
                  {activeEssay.score}
                  <span className="text-xs font-medium text-slate-400">
                    {" "}
                    / {activeEssay.max_score}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(activeEssay.id)}
                  className="text-[11px] text-slate-400 hover:text-red-600"
                >
                  删除
                </button>
              </div>
            </div>

            {Object.keys(activeEssay.rubric_scores).length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {Object.entries(activeEssay.rubric_scores).map(([dim, val]) => (
                  <div
                    key={dim}
                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-center"
                  >
                    <div className="text-[11px] text-slate-500">{dim}</div>
                    <div className="text-sm font-extrabold text-slate-900">{String(val)}</div>
                  </div>
                ))}
              </div>
            )}

            {activeEssay.annotations.length > 0 && (
              <div className="space-y-2">
                <div className="font-bold text-xs text-slate-800">🔍 逐句批注</div>
                {activeEssay.annotations.map((ann, i) => {
                  const meta = ANN_META[ann.type] || ANN_META.wording;
                  return (
                    <div
                      key={i}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1 text-xs"
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${meta.badge}`}>
                          {meta.label}
                        </span>
                        {ann.quote && <span className="font-semibold text-slate-800">“{ann.quote}”</span>}
                      </div>
                      <div className="text-slate-600">{ann.comment}</div>
                      {ann.suggestion && (
                        <div className="text-brand-700 bg-brand-50/70 rounded-lg px-2 py-1">
                          <strong>升格：</strong>
                          {ann.suggestion}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="p-4 rounded-xl bg-brand-50/40 border border-brand-200 space-y-1.5">
              <div className="font-bold text-xs text-brand-800">✨ 保留原意 · 升格示范稿</div>
              <MathMarkdown content={activeEssay.polished_md} />
            </div>

            {activeEssay.extracted_cards.length > 0 && (
              <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-xs text-amber-900">
                    🌟 {subject === "英语" ? "地道表达" : "好词好句"} ({activeEssay.extracted_cards.length})
                  </span>
                  <button
                    type="button"
                    disabled={collecting}
                    onClick={() => handleCollectCards(activeEssay.id)}
                    className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold"
                  >
                    {collecting ? "收录中..." : "+ 一键收入本学科记忆卡"}
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {activeEssay.extracted_cards.map((card, i) => (
                    <div key={i} className="p-2 rounded-lg bg-white border border-amber-200 text-xs">
                      <div className="font-bold text-slate-900">{card.front_md}</div>
                      <div className="text-slate-600">{card.back_md}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
