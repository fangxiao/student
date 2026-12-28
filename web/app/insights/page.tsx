"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import {
  ApiError,
  getLearningInsights,
  getTodayDashboard,
  getToken,
  type LearningInsights,
  type TodaySummary,
} from "@/lib/api";

const ERROR_META: Array<{ key: string; label: string; color: string }> = [
  { key: "concept", label: "概念不清", color: "bg-indigo-500" },
  { key: "calculation", label: "计算粗心", color: "bg-amber-500" },
  { key: "reading", label: "审题漏条件", color: "bg-rose-500" },
  { key: "strategy", label: "思路卡壳", color: "bg-emerald-500" },
];

export default function InsightsPage() {
  const router = useRouter();
  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [insights, setInsights] = useState<LearningInsights | null>(null);
  const [days, setDays] = useState<7 | 14 | 30>(14);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    setLoading(true);
    Promise.all([getTodayDashboard(), getLearningInsights(days)])
      .then(([dash, ins]) => {
        setSummary(dash);
        setInsights(ins);
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          router.replace("/login");
          return;
        }
        if (err instanceof ApiError && err.code === "profile_not_found") {
          router.replace("/onboarding");
          return;
        }
        setError(err instanceof ApiError ? err.message : "加载学情报告失败");
        setLoading(false);
      });
  }, [router, days]);

  const totalErrors = insights
    ? Object.values(insights.error_type_breakdown).reduce((a, b) => a + b, 0)
    : 0;
  const maxDailyActivity = insights
    ? Math.max(
        1,
        ...insights.daily_trend.map((d) => d.mistakes_added + d.practice_count + d.ai_calls)
      )
    : 1;

  return (
    <AppShell
      title="📊 学情报告与成长看板"
      profile={summary?.profile}
      quota={summary?.quota}
      dueCount={(summary?.due_mistakes_count || 0) + (summary?.due_cards_count || 0)}
      subjectDueCounts={summary?.subject_due_counts}
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-base font-bold text-slate-900">近 {days} 天学习成长轨迹</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              汇总你的错题攻克、刻意练习、记忆卡、模拟试卷与薄弱知识点分布
            </p>
          </div>
          <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1">
            {([7, 14, 30] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                  days === d ? "bg-brand-600 text-white" : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                近 {d} 天
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-400">
            正在生成学情分析报告...
          </div>
        ) : error || !insights ? (
          <div className="bg-white border border-red-200 rounded-2xl p-6 text-center text-sm text-red-600">
            {error || "暂无学情数据"}
          </div>
        ) : (
          <>
            {/* 核心成就指标 */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-gradient-to-br from-amber-500 to-orange-500 text-white rounded-2xl p-4">
                <div className="text-xs text-white/85">🔥 连续学习</div>
                <div className="text-3xl font-extrabold mt-1">
                  {insights.streak_days}
                  <span className="text-sm font-semibold ml-1">天</span>
                </div>
                <div className="text-[11px] text-white/80 mt-1">
                  近 {days} 天活跃 {insights.active_days_14d} 天
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-4">
                <div className="text-xs text-slate-500">📒 错题攻克</div>
                <div className="text-2xl font-extrabold text-slate-900 mt-1">
                  {insights.mastered_mistakes}
                  <span className="text-sm font-medium text-slate-400">
                    {" "}
                    / {insights.total_mistakes}
                  </span>
                </div>
                <div className="text-[11px] text-emerald-600 mt-1">
                  掌握率{" "}
                  {insights.total_mistakes
                    ? Math.round((insights.mastered_mistakes / insights.total_mistakes) * 100)
                    : 0}
                  %
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-4">
                <div className="text-xs text-slate-500">🃏 记忆卡掌握</div>
                <div className="text-2xl font-extrabold text-brand-600 mt-1">
                  {insights.mastered_cards}
                  <span className="text-sm font-medium text-slate-400">
                    {" "}
                    / {insights.total_cards}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  掌握率{" "}
                  {insights.total_cards
                    ? Math.round((insights.mastered_cards / insights.total_cards) * 100)
                    : 0}
                  %
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-4">
                <div className="text-xs text-slate-500">🎯 累计训练</div>
                <div className="text-2xl font-extrabold text-slate-900 mt-1">
                  {insights.total_practice_sessions + insights.total_exams}
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  刷题 {insights.total_practice_sessions} · 试卷 {insights.total_exams} · 作文{" "}
                  {insights.total_essays} · 跟读 {insights.total_audio_attempts}
                </div>
              </div>
            </div>

            {/* 趋势图 + 错因分布 */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-bold text-sm text-slate-900">📈 每日学习活跃趋势</h3>
                  <span className="text-[11px] text-slate-400">录错题 + 练习 + AI 辅导</span>
                </div>
                <div className="flex items-end gap-1.5 h-44 pt-4">
                  {insights.daily_trend.map((d) => {
                    const total = d.mistakes_added + d.practice_count + d.ai_calls;
                    const hPct = total > 0 ? Math.max(8, Math.round((total / maxDailyActivity) * 100)) : 2;
                    return (
                      <div key={d.date} className="flex-1 flex flex-col items-center justify-end h-full min-w-0">
                        <div className="text-[10px] text-slate-500 mb-1 h-3">
                          {total > 0 ? total : ""}
                        </div>
                        <div
                          className={`w-full rounded-t-md transition-all ${
                            total > 0 ? "bg-brand-500 hover:bg-brand-600" : "bg-slate-100"
                          }`}
                          style={{ height: `${hPct}%` }}
                          title={`${d.date}: 错题 ${d.mistakes_added} / 练习 ${d.practice_count} / AI ${d.ai_calls}`}
                        />
                        <div className="text-[9px] text-slate-400 mt-1.5 truncate w-full text-center">
                          {days <= 14 || d.date.endsWith("1") || d.date.endsWith("5") ? d.label : ""}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <h3 className="font-bold text-sm text-slate-900 mb-4">🧩 错因结构分布</h3>
                {totalErrors === 0 ? (
                  <div className="text-xs text-slate-400 py-8 text-center">
                    暂无错题记录，录入错题后自动分析薄弱原因
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {ERROR_META.map((item) => {
                      const cnt = insights.error_type_breakdown[item.key] || 0;
                      const pct = Math.round((cnt / totalErrors) * 100);
                      return (
                        <div key={item.key}>
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="font-medium text-slate-700">{item.label}</span>
                            <span className="text-slate-500">
                              {cnt} 题 ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${item.color}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* 各学科掌握情况 + 薄弱知识点 */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <h3 className="font-bold text-sm text-slate-900 mb-3">📚 各学科掌握总览</h3>
                <div className="space-y-2.5">
                  {insights.subject_mastery.map((sm) => (
                    <div
                      key={sm.subject}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900">{sm.subject}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          错题 {sm.mastered_mistakes}/{sm.total_mistakes} 已攻克 · 卡片{" "}
                          {sm.mastered_cards}/{sm.total_cards}
                          {sm.avg_exam_score_pct !== null && sm.avg_exam_score_pct !== undefined
                            ? ` · 均分率 ${sm.avg_exam_score_pct}%`
                            : ""}
                        </div>
                      </div>
                      <Link
                        href={`/subjects/${encodeURIComponent(sm.subject)}?tab=mistakes`}
                        className="text-xs font-semibold text-brand-600 hover:underline shrink-0"
                      >
                        {sm.due_mistakes > 0 ? `${sm.due_mistakes} 待复习 →` : "进入 →"}
                      </Link>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-bold text-sm text-slate-900">⚠️ 高频薄弱知识点 Top 10</h3>
                  <Link href="/plans" className="text-xs font-semibold text-brand-600 hover:underline">
                    生成攻克计划 →
                  </Link>
                </div>
                {insights.weak_nodes.length === 0 ? (
                  <div className="text-xs text-slate-400 py-8 text-center">
                    暂无薄弱知识点统计，保持良好学习节奏！
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {insights.weak_nodes.map((w, idx) => (
                      <div key={`${w.subject}-${w.name}-${idx}`}>
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-medium text-slate-800 truncate">
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 mr-1.5">
                              {w.subject}
                            </span>
                            {w.name}
                          </span>
                          <span className="text-[11px] text-slate-500 shrink-0 ml-2">
                            {w.mistake_count} 错 · 掌握 {w.mastery_pct}%
                          </span>
                        </div>
                        <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              w.mastery_pct < 40
                                ? "bg-rose-500"
                                : w.mastery_pct < 75
                                  ? "bg-amber-500"
                                  : "bg-emerald-500"
                            }`}
                            style={{ width: `${Math.max(4, w.mastery_pct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
