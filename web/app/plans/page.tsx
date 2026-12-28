"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { VoiceInputButton } from "@/components/VoiceInputButton";
import { getSavedActiveSubject, resolveActiveSubject, SUBJECT_CHANGE_EVENT } from "@/lib/active-subject";
import {
  ApiError,
  deleteKbDocument,
  deletePlanTask,
  deleteStudyPlan,
  generateStudyPlan,
  getCachedTodayDashboard,
  getTodayDashboard,
  getToken,
  getWeakPoints,
  listKbDocuments,
  listStudyPlans,
  updatePlanTaskStatus,
  updateStudyPlan,
  uploadKbDocument,
  type KbDocument,
  type StudyPlan,
  type TodaySummary,
  type WeakPoint,
} from "@/lib/api";

export default function PlansPage() {
  const router = useRouter();
  const kbFileRef = useRef<HTMLInputElement | null>(null);

  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [weakPoints, setWeakPoints] = useState<WeakPoint[]>([]);
  const [plans, setPlans] = useState<StudyPlan[]>([]);
  const [kbDocs, setKbDocs] = useState<KbDocument[]>([]);
  const [subject, setSubject] = useState("数学");
  const [goal, setGoal] = useState("");
  const [days, setDays] = useState(5);
  const [generating, setGenerating] = useState(false);
  const [uploadingKb, setUploadingKb] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async (overrideSubj?: string) => {
    const reqSubj = overrideSubj || getSavedActiveSubject() || "default";
    const cached = getCachedTodayDashboard(reqSubj);
    if (cached) {
      setSummary(cached);
      setSubject(cached.active_subject || resolveActiveSubject(cached.profile.subjects));
    }
    const [dash, weak, planList, docs] = await Promise.all([
      getTodayDashboard(reqSubj),
      getWeakPoints(),
      listStudyPlans(),
      listKbDocuments(),
    ]);
    const resolved = dash.active_subject || resolveActiveSubject(dash.profile.subjects);
    setSubject(resolved);
    setSummary(dash);
    setWeakPoints(weak.filter((w) => w.subject === resolved));
    setPlans(planList.filter((p) => p.subject === resolved));
    setKbDocs(docs);
  }, []);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    loadAll().catch((err) => {
      if (err instanceof ApiError && err.status === 401) router.replace("/login");
      if (err instanceof ApiError && err.code === "profile_not_found") {
        router.replace("/onboarding");
      }
    });
    function onSubjectChanged(ev: Event) {
      const nextSubj = (ev as CustomEvent<string>).detail;
      if (nextSubj) loadAll(nextSubj).catch(() => {});
    }
    window.addEventListener(SUBJECT_CHANGE_EVENT, onSubjectChanged);
    return () => window.removeEventListener(SUBJECT_CHANGE_EVENT, onSubjectChanged);
  }, [router, loadAll]);

  async function handleGeneratePlan() {
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const created = await generateStudyPlan({ subject, goal: goal.trim(), days });
      setPlans((prev) => [created, ...prev]);
      setGoal("");
      setNotice(`已生成「${created.title}」，今日任务已同步到工作台首页！`);
      getTodayDashboard().then(setSummary).catch(() => {});
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "生成学习计划失败");
    } finally {
      setGenerating(false);
    }
  }

  async function handleToggleTask(planId: string, taskId: string, done: boolean) {
    const updated = await updatePlanTaskStatus(taskId, done ? "done" : "todo");
    setPlans((prev) =>
      prev.map((p) =>
        p.id === planId
          ? { ...p, tasks: p.tasks.map((t) => (t.id === taskId ? updated : t)) }
          : p
      )
    );
    getTodayDashboard().then(setSummary).catch(() => {});
  }

  async function handleArchivePlan(planId: string, nextStatus: "active" | "archived") {
    const updated = await updateStudyPlan(planId, { status: nextStatus });
    setPlans((prev) => prev.map((p) => (p.id === planId ? updated : p)));
    setNotice(nextStatus === "archived" ? "已归档该学习计划" : "已恢复该学习计划");
    getTodayDashboard().then(setSummary).catch(() => {});
  }

  async function handleDeletePlan(planId: string) {
    if (!window.confirm("确定删除这份学习计划及全部任务吗？")) return;
    await deleteStudyPlan(planId);
    setPlans((prev) => prev.filter((p) => p.id !== planId));
    setNotice("学习计划已删除");
    getTodayDashboard().then(setSummary).catch(() => {});
  }

  async function handleDeleteTask(planId: string, taskId: string) {
    await deletePlanTask(taskId);
    setPlans((prev) =>
      prev.map((p) =>
        p.id === planId ? { ...p, tasks: p.tasks.filter((t) => t.id !== taskId) } : p
      )
    );
    getTodayDashboard().then(setSummary).catch(() => {});
  }

  async function handleDeleteKbDoc(docId: string, title: string) {
    if (!window.confirm(`确定从个人知识库删除「${title}」吗？`)) return;
    try {
      await deleteKbDocument(docId);
      setKbDocs((prev) => prev.filter((d) => d.id !== docId));
      setNotice(`已删除知识库资料「${title}」`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "删除资料失败");
    }
  }

  async function handleUploadKb(file: File | undefined) {
    if (!file) return;
    setUploadingKb(true);
    setError(null);
    setNotice(null);
    try {
      await uploadKbDocument(file);
      setNotice(`已上传「${file.name}」到个人学习知识库，讲题与规划时将自动检索！`);
      const docs = await listKbDocuments();
      setKbDocs(docs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "上传讲义失败");
    } finally {
      setUploadingKb(false);
    }
  }

  const subjects = summary?.profile.subjects?.length
    ? summary.profile.subjects
    : ["数学", "物理", "化学", "英语", "语文"];

  return (
    <AppShell
      title={`${subject}学习计划与个人知识库`}
      profile={summary?.profile}
      quota={summary?.quota}
      dueCount={(summary?.due_mistakes_count || 0) + (summary?.due_cards_count || 0)}
      activeSubject={subject}
      subjectDueCounts={summary?.subject_due_counts}
    >
      <div className="space-y-4">
        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium">
            {notice}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* 左列：薄弱点诊断 + 学习计划 */}
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <h2 className="font-bold text-sm md:text-base text-slate-900">
                🧭 薄弱知识点诊断 & 生成学习计划
              </h2>

              {weakPoints.length > 0 ? (
                <div className="space-y-2.5">
                  {weakPoints.slice(0, 5).map((w, idx) => (
                    <div key={`${w.subject}-${w.name}-${idx}`}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-medium text-slate-700">
                          {w.subject} · {w.name}（{w.mistake_count} 错题）
                        </span>
                        <span
                          className={`font-semibold ${
                            w.mastery_pct < 50
                              ? "text-red-600"
                              : w.mastery_pct < 80
                                ? "text-amber-600"
                                : "text-emerald-600"
                          }`}
                        >
                          掌握度 {w.mastery_pct}%
                        </span>
                      </div>
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            w.mastery_pct < 50
                              ? "bg-red-500"
                              : w.mastery_pct < 80
                                ? "bg-amber-500"
                                : "bg-emerald-500"
                          }`}
                          style={{ width: `${Math.max(8, w.mastery_pct)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  录入几道错题后，这里会自动呈现对齐新课标树的薄弱点诊断。
                </p>
              )}

              <div className="pt-3 border-t border-slate-100 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="px-3 py-1.5 rounded-xl bg-brand-50 text-brand-700 text-xs font-semibold">
                    当前规划学科：{subject}
                  </span>
                  <select
                    value={days}
                    onChange={(e) => setDays(Number(e.target.value))}
                    className="px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50 font-medium"
                  >
                    <option value={3}>3 天冲刺</option>
                    <option value={5}>5 天计划</option>
                    <option value={7}>7 天突破</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={goal}
                    onChange={(e) => setGoal(e.target.value)}
                    placeholder="文字或语音输入目标（留空按薄弱点生成），如：攻克二次函数配方法"
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs md:text-sm focus:outline-none focus:border-brand-600"
                  />
                  <VoiceInputButton
                    compact
                    lang={subject === "英语" ? "en-GB" : "zh-CN"}
                    onTranscript={(txt) => setGoal((prev) => (prev ? `${prev} ${txt}` : txt))}
                    onError={(msg) => setError(msg)}
                  />
                </div>

                <button
                  type="button"
                  disabled={generating}
                  onClick={handleGeneratePlan}
                  className="w-full py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white text-sm font-semibold"
                >
                  {generating ? "AI 正在编排每日微任务..." : "✨ 生成分天知识点学习计划"}
                </button>
              </div>
            </div>

            {/* 计划清单 */}
            {plans.map((p) => (
              <div key={p.id} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-sm text-slate-900">{p.title}</h3>
                    <p className="text-[11px] text-slate-400">
                      {p.start_date} ~ {p.end_date}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="px-2.5 py-0.5 rounded-full bg-brand-50 text-brand-600 text-xs font-semibold">
                      {p.status === "archived" ? "已归档" : p.subject}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleArchivePlan(p.id, p.status === "archived" ? "active" : "archived")
                      }
                      className="px-2 py-0.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] text-slate-600"
                    >
                      {p.status === "archived" ? "恢复" : "归档"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeletePlan(p.id)}
                      className="px-2 py-0.5 rounded-lg border border-red-200 hover:bg-red-50 text-[11px] text-red-600"
                    >
                      删除
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {p.tasks.map((t) => (
                    <div
                      key={t.id}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center justify-between gap-2"
                    >
                      <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0">
                        <input
                          type="checkbox"
                          checked={t.status === "done"}
                          onChange={(e) => handleToggleTask(p.id, t.id, e.target.checked)}
                          className="w-4 h-4 accent-brand-600 shrink-0"
                        />
                        <div className="min-w-0">
                          <div
                            className={`text-xs md:text-sm font-medium ${
                              t.status === "done" ? "line-through text-slate-400" : "text-slate-800"
                            }`}
                          >
                            Day {t.day_index} · {t.title}
                          </div>
                          <div className="text-[11px] text-slate-400">{t.scheduled_date}</div>
                        </div>
                      </label>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {t.status !== "done" && (
                          <button
                            type="button"
                            onClick={() =>
                              router.push(
                                t.target_href ||
                                  `/practice?mode=topic_drill&subject=${encodeURIComponent(p.subject)}&plan_task_id=${t.id}`
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-brand-50 text-brand-600 text-[11px] font-semibold"
                          >
                            去完成
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteTask(p.id, t.id)}
                          className="px-1.5 py-1 text-[11px] text-slate-400 hover:text-red-500"
                          title="删除任务"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* 右列：个人学习知识库 */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold text-sm md:text-base text-slate-900">
                📚 个人学习知识库
              </h2>
              <input
                ref={kbFileRef}
                type="file"
                accept=".pdf,.md,.txt,.docx"
                className="hidden"
                onChange={(e) => handleUploadKb(e.target.files?.[0])}
              />
              <button
                type="button"
                disabled={uploadingKb}
                onClick={() => kbFileRef.current?.click()}
                className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                {uploadingKb ? "上传入库中..." : "+ 上传讲义 PDF/笔记"}
              </button>
            </div>

            <p className="text-xs text-slate-500">
              复用 AgentPlatform 个人知识库：每次错题入库都会自动沉淀一份「避坑卡」，你也可以上传课堂讲义，讲题与出计划时 AI 会自动检索关联。
            </p>

            {kbDocs.length === 0 ? (
              <div className="p-8 rounded-xl bg-slate-50 border border-dashed border-slate-200 text-center text-xs text-slate-400">
                个人知识库里还没有资料。存入第一道错题或上传一份讲义 PDF 后会立刻出现在这里。
              </div>
            ) : (
              <div className="space-y-2.5">
                {kbDocs.map((doc) => (
                  <div
                    key={doc.id}
                    className="p-3 rounded-xl border border-slate-200 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs md:text-sm font-semibold text-slate-800 truncate">
                        {doc.title.startsWith("避坑卡") ? "📌 " : "📄 "}
                        {doc.title}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-medium">
                        {doc.status}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteKbDoc(doc.id, doc.title)}
                        className="px-1.5 py-0.5 text-[11px] text-slate-400 hover:text-red-500"
                        title="删除文档"
                      >
                        删除
                      </button>
                    </div>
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
