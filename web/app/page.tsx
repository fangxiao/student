"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import {
  getSavedActiveSubject,
  getSubjectNavItems,
  resolveActiveSubject,
  SUBJECT_CHANGE_EVENT,
  SUBJECT_ICONS,
} from "@/lib/active-subject";
import {
  ApiError,
  ensureAuthenticated,
  getCachedTodayDashboard,
  getPointsBalance,
  getTodayDashboard,
  updatePlanTaskStatus,
  type PointsBalance,
  type TodaySummary,
} from "@/lib/api";

const ERROR_LABEL: Record<string, string> = {
  concept: "概念不清",
  calculation: "计算粗心",
  reading: "审题漏条件",
  strategy: "思路卡壳",
};

export default function TodayPage() {
  const router = useRouter();
  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [points, setPoints] = useState<PointsBalance | null>(null);
  const [activeSubject, setActiveSubject] = useState<string>("数学");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadForSubject = useCallback(async (subj?: string) => {
    const querySubj = subj || getSavedActiveSubject() || "default";
    const cached = getCachedTodayDashboard(querySubj);
    if (cached) {
      setSummary(cached);
      setActiveSubject(cached.active_subject || resolveActiveSubject(cached.profile.subjects));
      setLoading(false);
    }
    const fresh = await getTodayDashboard(querySubj);
    const resolved = fresh.active_subject || resolveActiveSubject(fresh.profile.subjects);
    setActiveSubject(resolved);
    setSummary(fresh);
    getPointsBalance().then(setPoints).catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    ensureAuthenticated().then((ok) => {
      if (!active) return;
      if (!ok) {
        router.replace("/login");
        return;
      }
      loadForSubject()
        .then(() => {
          if (active) setLoading(false);
        })
        .catch((err) => {
          if (!active) return;
          if (err instanceof ApiError) {
            if (err.status === 401) {
              router.replace("/login");
              return;
            }
            if (err.status === 404 && err.code === "profile_not_found") {
              router.replace("/onboarding");
              return;
            }
            setError(err.message);
          } else {
            setError("无法连接到学习工作台后端服务");
          }
          setLoading(false);
        });
    });

    function onSubjectChanged(ev: Event) {
      const nextSubj = (ev as CustomEvent<string>).detail;
      if (nextSubj) {
        loadForSubject(nextSubj).catch(() => {});
      }
    }
    window.addEventListener(SUBJECT_CHANGE_EVENT, onSubjectChanged);
    return () => {
      active = false;
      window.removeEventListener(SUBJECT_CHANGE_EVENT, onSubjectChanged);
    };
  }, [router, loadForSubject]);

  async function handleToggleTodayTask(taskId: string, done: boolean) {
    await updatePlanTaskStatus(taskId, done ? "done" : "todo");
    const refreshed = await getTodayDashboard(activeSubject);
    setSummary(refreshed);
  }

  if (loading) {
    return (
      <div className="min-h-screen grid place-items-center bg-[#F6F8FB] text-slate-500 text-sm">
        正在加载你的学习工作台...
      </div>
    );
  }

  if (error || !summary) {
    return (
      <div className="min-h-screen grid place-items-center p-4 bg-[#F6F8FB]">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-sm w-full text-center">
          <p className="text-sm text-red-600 mb-4">{error || "加载失败"}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold"
          >
            重试
          </button>
        </div>
      </div>
    );
  }

  const taskPct =
    summary.today_tasks_total > 0
      ? Math.round((summary.today_tasks_done / summary.today_tasks_total) * 100)
      : 0;

  const subjectIcon = SUBJECT_ICONS[activeSubject] || "📘";
  const subjectNav = getSubjectNavItems(activeSubject);
  const quickTools = subjectNav.filter((x) => !["home", "plans"].includes(x.id)).slice(0, 3);
  const mistakesHref =
    subjectNav.find((x) => x.id === "mistakes")?.href ||
    `/subjects/${encodeURIComponent(activeSubject)}?tab=mistakes`;

  return (
    <AppShell
      title={`${subjectIcon} 今日${activeSubject}`}
      profile={summary.profile}
      quota={summary.quota}
      dueCount={summary.due_mistakes_count + summary.due_cards_count}
      activeSubject={activeSubject}
      subjectDueCounts={summary.subject_due_counts}
    >
      <div className="space-y-5">
        {/* 单科纯净 Hero 横幅 */}
        <div className="rounded-2xl bg-gradient-to-br from-brand-600 via-brand-500 to-indigo-400 text-white p-5 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="text-xs text-white/80 mb-1">
              你好，{summary.profile.nickname} 👋 · 当前专注「{activeSubject}」
            </div>
            <h2 className="text-lg md:text-xl font-bold mb-1">
              {summary.due_mistakes_count > 0 || summary.due_cards_count > 0
                ? `今日${activeSubject}有 ${summary.due_mistakes_count} 道错题、${summary.due_cards_count} 张记忆卡待复习`
                : `今日${activeSubject}没有积压的到期复习，开始专项提升吧！`}
            </h2>
          </div>
          <div className="flex gap-2 flex-wrap">
            {quickTools.map((tool, idx) => (
              <Link
                key={tool.id}
                href={tool.href}
                className={
                  idx === 0
                    ? "px-4 py-2.5 rounded-xl bg-white text-brand-600 font-semibold text-sm hover:bg-slate-50 transition"
                    : "px-4 py-2.5 rounded-xl bg-white/20 border border-white/30 text-white font-semibold text-sm hover:bg-white/25 transition"
                }
              >
                {tool.icon} {tool.label}
              </Link>
            ))}
            <Link
              href={`/snap?mode=exam&subject=${encodeURIComponent(activeSubject)}`}
              className="px-4 py-2.5 rounded-xl bg-white/20 border border-white/30 text-white font-semibold text-sm hover:bg-white/25 transition"
            >
              📄 整卷改卷
            </Link>
            <Link
              href={`/snap?mode=generate&subject=${encodeURIComponent(activeSubject)}`}
              className="px-4 py-2.5 rounded-xl bg-white/20 border border-white/30 text-white font-semibold text-sm hover:bg-white/25 transition"
            >
              📝 模拟组卷
            </Link>
          </div>
        </div>

        {/* 当前学科核心指标卡 */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Link
            href={mistakesHref}
            className="bg-white border border-slate-200 hover:border-brand-500/50 rounded-2xl p-4 transition"
          >
            <div className="text-xs text-slate-500">{activeSubject}到期错题</div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">
              {summary.due_mistakes_count}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              本学科共 {summary.total_mistakes_count} 道错题
            </div>
          </Link>

          <Link
            href={subjectNav[1]?.href || mistakesHref}
            className="bg-white border border-slate-200 hover:border-brand-500/50 rounded-2xl p-4 transition"
          >
            <div className="text-xs text-slate-500">{activeSubject}到期记忆卡</div>
            <div className="text-2xl font-extrabold text-brand-600 mt-1">
              {summary.due_cards_count}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              本学科共 {summary.total_cards_count} 张记忆卡
            </div>
          </Link>

          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <div className="text-xs text-slate-500">今日{activeSubject}计划</div>
            <div className="text-2xl font-extrabold text-slate-900 mt-1">
              {summary.today_tasks_done} / {summary.today_tasks_total}
            </div>
            <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden mt-2">
              <div
                className="h-full bg-brand-600 rounded-full transition-all"
                style={{ width: `${taskPct}%` }}
              />
            </div>
          </div>

          <Link
            href="/me#earn"
            className="bg-white border border-slate-200 hover:border-amber-400 rounded-2xl p-4 transition"
          >
            <div className="text-xs text-slate-500">⭐ 我的积分</div>
            <div className="text-2xl font-extrabold text-amber-600 mt-1">
              {points ? points.balance : "--"}
            </div>
            <div className="text-[11px] text-amber-700 font-medium mt-1">
              {points
                ? points.daily_checkin_claimed
                  ? `今日已赚 ${points.today_earned} 分 · 去赚更多 →`
                  : "🎯 签到领 +100 分 / 赚积分 →"
                : "🎯 赚积分 →"}
            </div>
          </Link>
        </div>

        {/* 双栏：当前学科到期错题 + 今日学科计划任务 */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold text-sm text-slate-900">
                ⏰ 今日{activeSubject}到期复习
              </h3>
              <Link href={mistakesHref} className="text-xs text-brand-600 font-semibold">
                查看{activeSubject}错题本 →
              </Link>
            </div>
            {summary.due_mistakes.length === 0 ? (
              <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center space-y-3">
                <p className="text-sm text-slate-600">今天没有到期的{activeSubject}错题</p>
                <Link
                  href="/snap"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-semibold"
                >
                  📷 拍一道{activeSubject}新题
                </Link>
              </div>
            ) : (
              <div className="space-y-2.5">
                {summary.due_mistakes.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs md:text-sm font-semibold text-slate-800 truncate">
                        {m.sub_topic || m.stem_preview}
                      </div>
                      <div className="flex gap-1.5 mt-1">
                        <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-600 text-[10px] font-semibold">
                          {ERROR_LABEL[m.error_type] || m.error_type}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-semibold">
                          第 {m.review_stage}/5 阶
                        </span>
                      </div>
                    </div>
                    <Link
                      href={
                        activeSubject === "英语" || activeSubject === "语文"
                          ? `/practice?mistake_id=${m.id}`
                          : `/subjects/${encodeURIComponent(activeSubject)}?tab=drill&mistake_id=${m.id}`
                      }
                      className="px-3 py-1.5 rounded-lg border border-slate-200 hover:border-brand-600 text-xs font-semibold text-slate-700 shrink-0"
                    >
                      练变式
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold text-sm text-slate-900">
                🗓️ 今日{activeSubject}学习计划
              </h3>
              <Link href="/plans" className="text-xs text-brand-600 font-semibold">
                管理{activeSubject}计划 →
              </Link>
            </div>
            {summary.today_tasks.length === 0 ? (
              <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-6 text-center space-y-3">
                <p className="text-sm text-slate-600">今日暂无{activeSubject}排期任务</p>
                <Link
                  href="/plans"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-50 text-brand-600 text-xs font-semibold"
                >
                  ✨ 生成{activeSubject}学习计划
                </Link>
              </div>
            ) : (
              <div className="space-y-2.5">
                {summary.today_tasks.map((t) => (
                  <div
                    key={t.id}
                    className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                  >
                    <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0">
                      <input
                        type="checkbox"
                        checked={t.status === "done"}
                        onChange={(e) => handleToggleTodayTask(t.id, e.target.checked)}
                        className="w-4 h-4 accent-brand-600 shrink-0"
                      />
                      <div
                        className={`text-xs md:text-sm font-medium truncate ${
                          t.status === "done" ? "line-through text-slate-400" : "text-slate-800"
                        }`}
                      >
                        {t.title}
                      </div>
                    </label>
                    {t.status !== "done" && (
                      <Link
                        href={
                          t.target_href ||
                          `/subjects/${encodeURIComponent(activeSubject)}?tab=drill&plan_task_id=${t.id}`
                        }
                        className="px-2.5 py-1 rounded-lg bg-brand-50 text-brand-600 text-[11px] font-semibold shrink-0"
                      >
                        去完成
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
