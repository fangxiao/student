"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { MathMarkdown } from "@/components/MathMarkdown";
import { MemoryCardsPanel } from "@/components/MemoryCardsPanel";
import {
  ApiError,
  deleteMistake,
  getTodayDashboard,
  getToken,
  listMistakes,
  type MistakeItem,
  type TodaySummary,
} from "@/lib/api";

const ERROR_TYPE_LABEL: Record<string, string> = {
  concept: "概念不清",
  calculation: "计算粗心",
  reading: "审题漏条件",
  strategy: "思路卡壳",
};

export default function MistakesPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"mistakes" | "cards">("mistakes");
  const [cardInitSubject, setCardInitSubject] = useState("all");
  const [cardInitType, setCardInitType] = useState("all");
  const [cardInitDue, setCardInitDue] = useState(false);
  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [items, setItems] = useState<MistakeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [subject, setSubject] = useState("all");
  const [dueOnly, setDueOnly] = useState(false);
  const [selected, setSelected] = useState<MistakeItem | null>(null);

  const loadList = useCallback(async (subj: string, due: boolean) => {
    setLoading(true);
    try {
      const data = await listMistakes({ subject: subj, due_only: due });
      setItems(data);
    } catch {
      // handled in init
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get("tab") === "cards") setActiveTab("cards");
      if (sp.get("subject")) setCardInitSubject(sp.get("subject") || "all");
      if (sp.get("card_type")) setCardInitType(sp.get("card_type") || "all");
      if (sp.get("due") === "1") setCardInitDue(true);
    }
    getTodayDashboard()
      .then((d) => setSummary(d))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
        if (err instanceof ApiError && err.code === "profile_not_found") {
          router.replace("/onboarding");
        }
      });
    loadList("all", false);
  }, [router, loadList]);

  function handleFilter(nextSubj: string, nextDue: boolean) {
    setSubject(nextSubj);
    setDueOnly(nextDue);
    loadList(nextSubj, nextDue);
  }

  async function handleDelete(id: string) {
    if (!window.confirm("确定要删除这道错题吗？")) return;
    await deleteMistake(id);
    setSelected(null);
    loadList(subject, dueOnly);
    getTodayDashboard().then(setSummary).catch(() => {});
  }

  const subjects = ["all", ...(summary?.profile.subjects || ["数学", "物理", "英语", "语文"])];
  const studentSubjects = summary?.profile.subjects || ["数学", "语文", "英语", "物理"];

  return (
    <AppShell
      title="错题与记忆库"
      profile={summary?.profile}
      quota={summary?.quota}
      dueCount={(summary?.due_mistakes_count || 0) + (summary?.due_cards_count || 0)}
    >
      <div className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-4">
        {/* 二级 Tab：错题本 / 统一记忆卡库 */}
        <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-200 pb-3">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("mistakes")}
              className={`px-3.5 py-2 rounded-xl text-xs md:text-sm font-semibold transition ${
                activeTab === "mistakes"
                  ? "bg-brand-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              📒 错题本 ({summary?.total_mistakes_count ?? items.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("cards")}
              className={`px-3.5 py-2 rounded-xl text-xs md:text-sm font-semibold transition ${
                activeTab === "cards"
                  ? "bg-brand-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              🃏 记忆卡库 ({summary?.total_cards_count ?? 0})
              {(summary?.due_cards_count ?? 0) > 0 && (
                <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-900 text-[10px]">
                  {summary?.due_cards_count} 到期
                </span>
              )}
            </button>
          </div>
          {activeTab === "mistakes" && (
            <div className="flex gap-2">
              <Link
                href="/practice?mode=review"
                className="px-3 py-1.5 rounded-xl bg-brand-50 text-brand-600 text-xs font-semibold"
              >
                ⏰ 复习到期错题
              </Link>
              <Link
                href="/snap"
                className="px-3 py-1.5 rounded-xl bg-brand-600 text-white text-xs font-semibold"
              >
                + 拍新错题
              </Link>
            </div>
          )}
        </div>

        {activeTab === "cards" ? (
          <MemoryCardsPanel
            subjects={studentSubjects}
            stage={summary?.profile.stage}
            initialSubject={cardInitSubject}
            initialCardType={cardInitType}
            initialDueOnly={cardInitDue}
            onChanged={() => {
              getTodayDashboard().then(setSummary).catch(() => {});
            }}
          />
        ) : (
          <>

        {/* 多维筛选条 */}
        <div className="flex flex-wrap gap-2 items-center">
          {subjects.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => handleFilter(s, dueOnly)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                subject === s
                  ? "bg-brand-600 text-white border-brand-600"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {s === "all" ? "全部学科" : s}
            </button>
          ))}
          <span className="w-px h-4 bg-slate-200 mx-1" />
          <button
            type="button"
            onClick={() => handleFilter(subject, !dueOnly)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
              dueOnly
                ? "bg-amber-500 text-white border-amber-500"
                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            ⏰ 仅看今日到期
          </button>
        </div>

        {/* 列表 */}
        {loading ? (
          <div className="py-12 text-center text-xs text-slate-400">正在加载错题本...</div>
        ) : items.length === 0 ? (
          <div className="py-12 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200">
            <p className="text-sm text-slate-600 mb-3">当前筛选条件下暂无错题</p>
            <Link
              href="/snap"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold"
            >
              📷 去拍第一道题
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((m) => (
              <div
                key={m.id}
                className="p-4 rounded-xl border border-slate-200 hover:border-brand-500/50 bg-slate-50/40 flex flex-col sm:flex-row sm:items-start justify-between gap-3 transition"
              >
                <div className="flex-1 min-w-0 cursor-pointer" onClick={() => setSelected(m)}>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    <span className="px-2 py-0.5 rounded-full bg-brand-50 text-brand-600 text-[11px] font-semibold">
                      {m.subject}
                    </span>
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
                    {m.kb_synced && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px]">
                        已入个人库
                      </span>
                    )}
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
                    onClick={() => router.push(`/practice?mistake_id=${m.id}`)}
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
          </>
        )}
      </div>

      {/* 错题详情弹窗 */}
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
                错题详情 · {selected.subject}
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
                  router.push(`/practice?mistake_id=${id}`);
                }}
                className="flex-1 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
              >
                🔁 生成举一反三变式题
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
    </AppShell>
  );
}
