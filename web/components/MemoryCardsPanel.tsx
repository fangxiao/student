"use client";

import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { EnglishAccentToggle } from "@/components/EnglishAccentToggle";
import { MathMarkdown } from "@/components/MathMarkdown";
import {
  ApiError,
  createMemoryCard,
  deleteMemoryCard,
  importCardsFromMedia,
  importPresetCardPack,
  listMemoryCards,
  listPresetCardPacks,
  reviewMemoryCard,
  updateMemoryCard,
  uploadMediaFile,
  type MemoryCardItem,
  type PresetCardPack,
} from "@/lib/api";
import {
  getSavedEnglishAccent,
  saveEnglishAccent,
  speakBySubject,
  type EnglishAccent,
} from "@/lib/speech";

const CARD_TYPE_META: Record<string, { label: string; icon: string }> = {
  vocab: { label: "英语单词", icon: "🔤" },
  poem: { label: "古诗文", icon: "📜" },
  dictation: { label: "字词听写", icon: "✍️" },
  formula: { label: "公式卡", icon: "📐" },
  flashcard: { label: "知识点闪卡", icon: "🃏" },
};

const STAGE_LABEL: Record<string, string> = {
  primary: "小学",
  middle: "初中",
  high: "高中",
};

interface MemoryCardsPanelProps {
  subjects: string[];
  stage?: string;
  lockedSubject?: string;
  initialSubject?: string;
  initialCardType?: string;
  initialDueOnly?: boolean;
  onChanged?: () => void;
}

function speakText(text: string, subject: string, accent: EnglishAccent) {
  speakBySubject(text, subject, { accent });
}

export function MemoryCardsPanel({
  subjects,
  stage,
  lockedSubject,
  initialSubject = "all",
  initialCardType = "all",
  initialDueOnly = false,
  onChanged,
}: MemoryCardsPanelProps) {
  const [cards, setCards] = useState<MemoryCardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [subject, setSubject] = useState(lockedSubject || initialSubject);
  const [accent, setAccent] = useState<EnglishAccent>("en-GB");
  const [cardType, setCardType] = useState(initialCardType);
  const [dueOnly, setDueOnly] = useState(initialDueOnly);
  const [searchQuery, setSearchQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [editingCard, setEditingCard] = useState<MemoryCardItem | null>(null);
  const [editFront, setEditFront] = useState("");
  const [editBack, setEditBack] = useState("");
  const [editUnit, setEditUnit] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // 预置包弹窗
  const [showPresets, setShowPresets] = useState(false);
  const [presets, setPresets] = useState<PresetCardPack[]>([]);
  const [importingPackId, setImportingPackId] = useState<string | null>(null);

  // AI 拍照/文本导入弹窗
  const [showAiImport, setShowAiImport] = useState(false);
  const [aiSubject, setAiSubject] = useState(lockedSubject || subjects[0] || "英语");
  const [aiCardType, setAiCardType] = useState<MemoryCardItem["card_type"]>("vocab");
  const [aiUnitTag, setAiUnitTag] = useState("");
  const [aiText, setAiText] = useState("");
  const [aiImageUrl, setAiImageUrl] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);

  // 手动新建弹窗
  const [showCreate, setShowCreate] = useState(false);
  const [newSubject, setNewSubject] = useState(lockedSubject || subjects[0] || "英语");
  const [newType, setNewType] = useState<MemoryCardItem["card_type"]>("vocab");
  const [newUnit, setNewUnit] = useState("");
  const [newFront, setNewFront] = useState("");
  const [newBack, setNewBack] = useState("");
  const [creating, setCreating] = useState(false);

  // 沉浸式复习弹窗
  const [reviewQueue, setReviewQueue] = useState<MemoryCardItem[]>([]);
  const [reviewIdx, setReviewIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [typedAnswer, setTypedAnswer] = useState("");
  const [reviewFeedback, setReviewFeedback] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);

  const loadCards = useCallback(async (subj: string, ctype: string, due: boolean, qStr = "") => {
    setLoading(true);
    try {
      const data = await listMemoryCards({
        subject: subj,
        card_type: ctype,
        due_only: due,
        q: qStr.trim() || undefined,
      });
      setCards(data);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setAccent(getSavedEnglishAccent());
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      loadCards(subject, cardType, dueOnly, searchQuery);
    }, 180);
    return () => window.clearTimeout(t);
  }, [subject, cardType, dueOnly, searchQuery, loadCards]);

  function openEditModal(card: MemoryCardItem) {
    setEditingCard(card);
    setEditFront(card.front_md);
    setEditBack(card.back_md);
    setEditUnit(card.unit_tag || "");
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingCard || !editFront.trim()) return;
    setSavingEdit(true);
    try {
      const updated = await updateMemoryCard(editingCard.id, {
        front_md: editFront.trim(),
        back_md: editBack.trim(),
        unit_tag: editUnit.trim() || null,
      });
      setCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setEditingCard(null);
      setNotice("记忆卡已更新！");
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "保存修改失败");
    } finally {
      setSavingEdit(false);
    }
  }

  async function openPresetsModal() {
    setShowPresets(true);
    try {
      const data = await listPresetCardPacks(
        lockedSubject ? { subject: lockedSubject } : undefined
      );
      setPresets(data);
    } catch {
      setPresets([]);
    }
  }

  async function handleImportPreset(packId: string) {
    setImportingPackId(packId);
    setNotice(null);
    try {
      const res = await importPresetCardPack(packId);
      setNotice(`已导入 ${res.imported_count} 张记忆卡（跳过重复 ${res.skipped_count} 张）`);
      setShowPresets(false);
      await loadCards(subject, cardType, dueOnly);
      onChanged?.();
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "导入失败，请稍后重试");
    } finally {
      setImportingPackId(null);
    }
  }

  async function handleUploadImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setAiBusy(true);
    try {
      const uploaded = await uploadMediaFile(file);
      const url = uploaded.url || uploaded.file_url || uploaded.id || null;
      setAiImageUrl(url);
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "图片上传失败");
    } finally {
      setAiBusy(false);
    }
  }

  async function handleAiImport(e: FormEvent) {
    e.preventDefault();
    if (!aiText.trim() && !aiImageUrl && !aiUnitTag.trim()) {
      setNotice("请填写教材单元名（如 八上 Unit 3），或上传课本图片 / 粘贴文本");
      return;
    }
    setAiBusy(true);
    setNotice(null);
    try {
      const res = await importCardsFromMedia({
        subject: aiSubject,
        card_type: aiCardType,
        unit_tag: aiUnitTag.trim() || undefined,
        source_text: aiText.trim(),
        image_file_id: aiImageUrl,
      });
      setNotice(`AI 已为你生成并入库 ${res.imported_count} 张记忆卡！`);
      setShowAiImport(false);
      setAiText("");
      setAiImageUrl(null);
      await loadCards(subject, cardType, dueOnly);
      onChanged?.();
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "AI 制卡失败，请稍后重试");
    } finally {
      setAiBusy(false);
    }
  }

  async function handleManualCreate(e: FormEvent) {
    e.preventDefault();
    if (!newFront.trim()) return;
    setCreating(true);
    try {
      await createMemoryCard({
        subject: newSubject,
        card_type: newType,
        unit_tag: newUnit.trim() || undefined,
        front_md: newFront.trim(),
        back_md: newBack.trim(),
      });
      setShowCreate(false);
      setNewFront("");
      setNewBack("");
      setNotice("已新增 1 张记忆卡");
      await loadCards(subject, cardType, dueOnly);
      onChanged?.();
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "创建失败");
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm("确定删除这张记忆卡吗？")) return;
    await deleteMemoryCard(id);
    await loadCards(subject, cardType, dueOnly);
    onChanged?.();
  }

  function startReview(targetCards: MemoryCardItem[]) {
    if (targetCards.length === 0) return;
    setReviewQueue(targetCards);
    setReviewIdx(0);
    setFlipped(false);
    setTypedAnswer("");
    setReviewFeedback(null);
  }

  async function submitReview(payload: {
    result?: "remembered" | "fuzzy" | "forgot";
    typed_answer?: string;
  }) {
    const current = reviewQueue[reviewIdx];
    if (!current) return;
    setReviewing(true);
    try {
      const res = await reviewMemoryCard(current.id, payload);
      if (payload.typed_answer !== undefined) {
        setFlipped(true);
        setReviewFeedback(
          res.passed
            ? "✅ 拼写/默写完全正确！已推进艾宾浩斯熟练度。"
            : `❌ 略有偏差，标准答案：${res.expected_answer || current.back_md}`
        );
      } else {
        advanceReviewQueue();
      }
      onChanged?.();
    } catch (err) {
      setReviewFeedback(err instanceof ApiError ? err.message : "提交失败");
    } finally {
      setReviewing(false);
    }
  }

  function advanceReviewQueue() {
    if (reviewIdx + 1 < reviewQueue.length) {
      setReviewIdx((i) => i + 1);
      setFlipped(false);
      setTypedAnswer("");
      setReviewFeedback(null);
    } else {
      setReviewQueue([]);
      setNotice("本轮记忆卡复习已完成！");
      loadCards(subject, cardType, dueOnly);
    }
  }

  const dueCards = cards.filter((c) => c.is_due);
  const allSubjects = ["all", ...subjects];
  const currentReviewCard = reviewQueue[reviewIdx] || null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-xs text-slate-500">
          统一承载英语单词、语文古诗文/字词听写、数理公式与政史地生闪卡，复用艾宾浩斯复习曲线。
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <EnglishAccentToggle
            accent={accent}
            onChange={(next) => {
              setAccent(next);
              saveEnglishAccent(next);
            }}
          />
          <button
            type="button"
            disabled={dueCards.length === 0}
            onClick={() => startReview(dueCards)}
            className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-white text-xs font-semibold"
          >
            ⏰ 开始复习到期卡 ({dueCards.length})
          </button>
          <button
            type="button"
            onClick={openPresetsModal}
            className="px-3 py-1.5 rounded-xl bg-brand-50 hover:bg-brand-100 text-brand-700 text-xs font-semibold"
          >
            📦 导入预置精选包
          </button>
          <button
            type="button"
            onClick={() => setShowAiImport(true)}
            className="px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold"
          >
            ✨ AI 拍课本 / 文本制卡
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold"
          >
            + 手动建卡
          </button>
        </div>
      </div>

      {notice && (
        <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-600 ml-3">
            关闭
          </button>
        </div>
      )}

      {/* 筛选条 */}
      <div className="flex flex-wrap gap-2 items-center">
        {!lockedSubject &&
          allSubjects.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSubject(s)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                subject === s
                  ? "bg-brand-600 text-white border-brand-600"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {s === "all" ? "全部学科" : s}
            </button>
          ))}
        {!lockedSubject && <span className="w-px h-4 bg-slate-200 mx-1" />}
        {(["all", "vocab", "poem", "dictation", "formula", "flashcard"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setCardType(t)}
            className={`px-2.5 py-1.5 rounded-full text-xs font-medium border transition ${
              cardType === t
                ? "bg-slate-900 text-white border-slate-900"
                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            {t === "all" ? "全部类型" : `${CARD_TYPE_META[t].icon} ${CARD_TYPE_META[t].label}`}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setDueOnly((v) => !v)}
          className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
            dueOnly
              ? "bg-amber-500 text-white border-amber-500"
              : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
          }`}
        >
          ⏰ 仅看今日到期
        </button>
      </div>

      {/* 卡片列表 */}
      {loading ? (
        <div className="py-12 text-center text-xs text-slate-400">正在加载记忆卡...</div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="🔍 搜索卡片正面、释义或单元标签..."
              className="w-full max-w-sm px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="text-xs text-slate-500 hover:text-slate-700"
              >
                清除
              </button>
            )}
          </div>
          {cards.length === 0 ? (
        <div className="py-12 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200 space-y-3">
          <p className="text-sm text-slate-600">当前筛选条件下暂无记忆卡</p>
          <div className="flex justify-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={openPresetsModal}
              className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold"
            >
              📦 一键导入预置单词/古诗包
            </button>
            <button
              type="button"
              onClick={() => setShowAiImport(true)}
              className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-semibold"
            >
              ✨ 拍课本词表 AI 自动制卡
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {cards.map((c) => {
            const meta = CARD_TYPE_META[c.card_type] || CARD_TYPE_META.flashcard;
            const speakSource =
              typeof c.payload?.word === "string" ? c.payload.word : c.front_md;
            return (
              <div
                key={c.id}
                className="p-4 rounded-xl border border-slate-200 bg-slate-50/40 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex flex-wrap gap-1.5 mb-2 items-center">
                    <span className="px-2 py-0.5 rounded-full bg-brand-50 text-brand-600 text-[11px] font-semibold">
                      {c.subject}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-200/70 text-slate-700 text-[11px]">
                      {meta.icon} {meta.label}
                    </span>
                    {c.unit_tag && (
                      <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-500 text-[11px]">
                        {c.unit_tag}
                      </span>
                    )}
                    <span
                      className={`ml-auto px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                        c.is_due
                          ? "bg-amber-100 text-amber-800"
                          : c.mastery_level >= 5
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {c.mastery_level >= 5
                        ? "✓ 已掌握"
                        : c.is_due
                          ? "⏰ 待复习"
                          : `第 ${c.review_stage}/5 阶`}
                    </span>
                  </div>
                  <div className="text-sm font-bold text-slate-900 mb-1 whitespace-pre-line">
                    {c.front_md}
                  </div>
                  {typeof c.payload?.phonetic === "string" && (
                    <div className="text-xs text-slate-500 mb-1">{c.payload.phonetic}</div>
                  )}
                  <div className="text-xs text-slate-600 line-clamp-2 whitespace-pre-line">
                    {c.back_md}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  {(c.subject === "英语" || c.card_type === "dictation" || c.card_type === "poem") && (
                    <button
                      type="button"
                      onClick={() => speakText(speakSource, c.subject, accent)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs text-slate-700"
                    >
                      🔊 朗读
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditModal(c)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs text-slate-700"
                  >
                    ✏️ 编辑
                  </button>
                  <button
                    type="button"
                    onClick={() => startReview([c])}
                    className="px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold"
                  >
                    背诵/自测
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(c.id)}
                    className="ml-auto text-xs text-slate-400 hover:text-red-600"
                  >
                    删除
                  </button>
                </div>
              </div>
            );
          })}
        </div>
          )}
        </div>
      )}

      {/* 预置精选包弹窗 */}
      {showPresets && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => setShowPresets(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-slate-900">📦 预置精选记忆卡包</h3>
              <button
                type="button"
                onClick={() => setShowPresets(false)}
                className="px-3 py-1 rounded-lg border border-slate-200 text-xs text-slate-600"
              >
                关闭
              </button>
            </div>
            <div className="space-y-2.5">
              {presets.map((p) => {
                const recommended = stage && p.stage === stage;
                return (
                  <div
                    key={p.pack_id}
                    className="p-4 rounded-xl border border-slate-200 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-1.5 mb-1">
                        <span className="px-2 py-0.5 rounded-full bg-brand-50 text-brand-600 text-[11px] font-semibold">
                          {p.subject}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px]">
                          {STAGE_LABEL[p.stage] || p.stage}
                        </span>
                        {recommended && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                            适配当前学段
                          </span>
                        )}
                      </div>
                      <div className="font-semibold text-sm text-slate-900">{p.title}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {p.description} · 共 {p.card_count} 张
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={importingPackId === p.pack_id}
                      onClick={() => handleImportPreset(p.pack_id)}
                      className="px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-xs font-semibold shrink-0"
                    >
                      {importingPackId === p.pack_id ? "导入中..." : "一键导入"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* AI 拍照/文本制卡弹窗 */}
      {showAiImport && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => setShowAiImport(false)}
        >
          <form
            onSubmit={handleAiImport}
            className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-slate-900">✨ AI 拍课本 / 文本一键制卡</h3>
              <button
                type="button"
                onClick={() => setShowAiImport(false)}
                className="px-3 py-1 rounded-lg border border-slate-200 text-xs text-slate-600"
              >
                关闭
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">学科</label>
                <select
                  value={aiSubject}
                  onChange={(e) => setAiSubject(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                >
                  {subjects.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">卡片类型</label>
                <select
                  value={aiCardType}
                  onChange={(e) => setAiCardType(e.target.value as MemoryCardItem["card_type"])}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                >
                  {Object.entries(CARD_TYPE_META).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.icon} {v.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                教材单元/篇目名（仅填此项也可按你的年级与教材直接生成！）
              </label>
              <input
                type="text"
                value={aiUnitTag}
                onChange={(e) => setAiUnitTag(e.target.value)}
                placeholder="如：八年级上册 Unit 3 / 七上必背古诗 / 九上化学方程式"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                拍照上传课本词表/古诗页（可选）
              </label>
              <input
                type="file"
                accept="image/*"
                onChange={handleUploadImage}
                className="block w-full text-xs text-slate-600"
              />
              {aiImageUrl && (
                <div className="mt-1.5 text-xs text-emerald-600">✓ 已上传图片，将由 AI 自动识别</div>
              )}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">
                或直接粘贴词表 / 古诗文 / 笔记文本
              </label>
              <textarea
                rows={4}
                value={aiText}
                onChange={(e) => setAiText(e.target.value)}
                placeholder={"例：\nencourage - 鼓励\nenvironment - 环境\n或直接粘贴一整首古诗/知识点列表"}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={aiBusy}
              className="w-full py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-semibold"
            >
              {aiBusy ? "AI 正在提取制卡..." : "开始生成记忆卡组"}
            </button>
          </form>
        </div>
      )}

      {/* 手动建卡弹窗 */}
      {showCreate && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => setShowCreate(false)}
        >
          <form
            onSubmit={handleManualCreate}
            className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-slate-900">+ 新建记忆卡</h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-3 py-1 rounded-lg border border-slate-200 text-xs text-slate-600"
              >
                关闭
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={newSubject}
                onChange={(e) => setNewSubject(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
              >
                {subjects.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                value={newType}
                onChange={(e) => setNewType(e.target.value as MemoryCardItem["card_type"])}
                className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
              >
                {Object.entries(CARD_TYPE_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.icon} {v.label}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              value={newUnit}
              onChange={(e) => setNewUnit(e.target.value)}
              placeholder="单元/标签（可选）"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
            <textarea
              rows={2}
              required
              value={newFront}
              onChange={(e) => setNewFront(e.target.value)}
              placeholder="正面（单词 / 诗题 / 拼音 / 问题）"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
            <textarea
              rows={3}
              value={newBack}
              onChange={(e) => setNewBack(e.target.value)}
              placeholder="背面（释义与例句 / 诗文全文 / 答案与避坑提醒）"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
            <button
              type="submit"
              disabled={creating}
              className="w-full py-2.5 rounded-xl bg-brand-600 text-white text-sm font-semibold"
            >
              {creating ? "保存中..." : "保存记忆卡"}
            </button>
          </form>
        </div>
      )}

      {/* 沉浸式记忆卡复习弹窗 */}
      {currentReviewCard && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          onClick={() => setReviewQueue([])}
        >
          <div
            className="bg-white rounded-2xl max-w-xl w-full p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>
                {currentReviewCard.subject} ·{" "}
                {CARD_TYPE_META[currentReviewCard.card_type]?.label || "记忆卡"}
                {currentReviewCard.unit_tag ? ` · ${currentReviewCard.unit_tag}` : ""}
              </span>
              <span>
                {reviewIdx + 1} / {reviewQueue.length}
              </span>
            </div>

            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 min-h-[140px] flex flex-col justify-center">
              <div className="text-lg font-bold text-slate-900 whitespace-pre-line">
                <MathMarkdown content={currentReviewCard.front_md} />
              </div>
              {typeof currentReviewCard.payload?.phonetic === "string" && (
                <div className="text-sm text-slate-500 mt-1">
                  {currentReviewCard.payload.phonetic}
                </div>
              )}
              {(currentReviewCard.subject === "英语" ||
                currentReviewCard.card_type === "dictation" ||
                currentReviewCard.card_type === "poem") && (
                <button
                  type="button"
                  onClick={() =>
                    speakText(
                      typeof currentReviewCard.payload?.word === "string"
                        ? currentReviewCard.payload.word
                        : currentReviewCard.front_md,
                      currentReviewCard.subject,
                      accent
                    )
                  }
                  className="mt-3 self-start px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  🔊 朗读发音
                </button>
              )}
            </div>

            {/* 拼写/默写输入框（英语单词、字词听写、古诗文） */}
            {!flipped &&
              (currentReviewCard.card_type === "vocab" ||
                currentReviewCard.card_type === "dictation" ||
                currentReviewCard.card_type === "poem") && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={typedAnswer}
                    onChange={(e) => setTypedAnswer(e.target.value)}
                    placeholder={
                      currentReviewCard.card_type === "vocab"
                        ? "可选：尝试默写英文单词核对"
                        : "可选：输入默写内容校验错别字"
                    }
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-sm"
                  />
                  <button
                    type="button"
                    disabled={reviewing || !typedAnswer.trim()}
                    onClick={() => submitReview({ typed_answer: typedAnswer })}
                    className="px-4 py-2 rounded-xl bg-slate-900 disabled:opacity-40 text-white text-xs font-semibold"
                  >
                    核对
                  </button>
                </div>
              )}

            {flipped ? (
              <div className="p-4 rounded-xl bg-brand-50/60 border border-brand-200 space-y-2">
                <div className="text-xs font-semibold text-brand-700">参考释义 / 原文解析</div>
                <MathMarkdown content={currentReviewCard.back_md || "（无背面说明）"} />
                {reviewFeedback && (
                  <div className="text-xs font-semibold text-slate-800 pt-2 border-t border-brand-200">
                    {reviewFeedback}
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setFlipped(true)}
                className="w-full py-2.5 rounded-xl border border-brand-200 bg-brand-50 text-brand-700 text-sm font-semibold hover:bg-brand-100"
              >
                翻转查看答案 / 解析
              </button>
            )}

            {reviewFeedback ? (
              <button
                type="button"
                onClick={advanceReviewQueue}
                className="w-full py-2.5 rounded-xl bg-brand-600 text-white text-sm font-semibold"
              >
                {reviewIdx + 1 < reviewQueue.length ? "下一张 →" : "完成本轮复习"}
              </button>
            ) : (
              <div className="grid grid-cols-3 gap-2 pt-1">
                <button
                  type="button"
                  disabled={reviewing}
                  onClick={() => submitReview({ result: "forgot" })}
                  className="py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold"
                >
                  忘了（明天重背）
                </button>
                <button
                  type="button"
                  disabled={reviewing}
                  onClick={() => submitReview({ result: "fuzzy" })}
                  className="py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold"
                >
                  有点模糊
                </button>
                <button
                  type="button"
                  disabled={reviewing}
                  onClick={() => submitReview({ result: "remembered" })}
                  className="py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                >
                  记住了 ✓
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 编辑记忆卡弹窗 */}
      {editingCard && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => setEditingCard(null)}
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-slate-900">✏️ 编辑记忆卡</h3>
              <button
                type="button"
                onClick={() => setEditingCard(null)}
                className="text-xs text-slate-500 px-2 py-1 rounded-lg border border-slate-200"
              >
                关闭
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">单元 / 标签</label>
              <input
                type="text"
                value={editUnit}
                onChange={(e) => setEditUnit(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">正面（单词 / 问题 / 标题）</label>
              <textarea
                rows={2}
                required
                value={editFront}
                onChange={(e) => setEditFront(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">背面（释义 / 答案 / 解析）</label>
              <textarea
                rows={4}
                value={editBack}
                onChange={(e) => setEditBack(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingCard(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {savingEdit ? "保存中..." : "保存修改"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
