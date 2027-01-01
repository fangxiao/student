"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { AppShell } from "@/components/AppShell";
import { SubjectEditionsPicker } from "@/components/SubjectEditionsPicker";
import { resolveActiveSubject, saveActiveSubject } from "@/lib/active-subject";
import {
  ApiError,
  claimDailyCheckin,
  getPointsBalance,
  getPointsLedger,
  getPointsTasks,
  getTodayDashboard,
  getToken,
  logoutAccount,
  updateMyProfile,
  type PointsBalance,
  type PointsLedgerItem,
  type PointsTaskItem,
  type TodaySummary,
} from "@/lib/api";
import {
  formatGradeLabel,
  getGradesForStage,
  recommendedSubjectsForGrade,
  type SchoolStage,
} from "@/lib/school-system";
import {
  formatRegion,
  getRecommendedPreset,
  parseRegion,
  type SchoolSystem,
} from "@/lib/textbook-editions";

const STAGE_OPTIONS = [
  { value: "primary", label: "小学" },
  { value: "middle", label: "初中" },
  { value: "high", label: "高中" },
] as const;

const ALL_SUBJECTS = ["数学", "语文", "英语", "物理", "化学", "生物", "历史", "地理", "政治"];

export default function MePage() {
  const router = useRouter();
  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [nickname, setNickname] = useState("");
  const [province, setProvince] = useState("全国通用");
  const [city, setCity] = useState("");
  const [schoolSystem, setSchoolSystem] = useState<SchoolSystem>("6-3");
  const [stage, setStage] = useState<SchoolStage>("middle");
  const [grade, setGrade] = useState<number>(8);
  const [subjects, setSubjects] = useState<string[]>(["数学", "语文", "英语", "物理"]);
  const [subjectEditions, setSubjectEditions] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [points, setPoints] = useState<PointsBalance | null>(null);
  const [tasks, setTasks] = useState<PointsTaskItem[]>([]);
  const [showTasks, setShowTasks] = useState(true);
  const [ledger, setLedger] = useState<PointsLedgerItem[]>([]);
  const [showLedger, setShowLedger] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  const [pointsMsg, setPointsMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    getTodayDashboard()
      .then((d) => {
        setSummary(d);
        setNickname(d.profile.nickname);
        const parsed = parseRegion(d.profile.region);
        setProvince(parsed.province);
        setCity(parsed.city);
        const sys: SchoolSystem =
          d.profile.school_system === "5-4" || d.profile.region?.includes("上海") || d.profile.region?.includes("五四")
            ? "5-4"
            : "6-3";
        setSchoolSystem(sys);
        setStage(d.profile.stage);
        setGrade(d.profile.grade);
        const subjs = d.profile.subjects.length > 0 ? d.profile.subjects : ["数学", "语文", "英语"];
        setSubjects(subjs);
        const rec = getRecommendedPreset({
          province: parsed.province,
          city: parsed.city,
          stage: d.profile.stage,
          subjects: subjs,
        });
        setSubjectEditions({ ...rec.editions, ...(d.profile.subject_editions || {}) });
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
        if (err instanceof ApiError && err.code === "profile_not_found") {
          router.replace("/onboarding");
        }
      });
    getPointsBalance().then(setPoints).catch(() => {});
    getPointsTasks()
      .then((res) => {
        const list = Array.isArray(res) ? res : res.tasks || res.items || [];
        setTasks(list);
      })
      .catch(() => {});
  }, [router]);

  function refreshPointsAndTasks() {
    getPointsBalance().then(setPoints).catch(() => {});
    getPointsTasks()
      .then((res) => {
        const list = Array.isArray(res) ? res : res.tasks || res.items || [];
        setTasks(list);
      })
      .catch(() => {});
  }

  async function handleToggleLedger() {
    const next = !showLedger;
    setShowLedger(next);
    if (next && ledger.length === 0) {
      getPointsLedger(20, true)
        .then((res) => {
          const rows = Array.isArray(res) ? res : res.items || [];
          setLedger(rows);
        })
        .catch(() => {});
    }
  }

  async function handleDailyCheckin() {
    if (checkingIn) return;
    setCheckingIn(true);
    setPointsMsg(null);
    try {
      const res = await claimDailyCheckin();
      if (res.already_claimed) {
        setPointsMsg("今日已领取过每日签到积分，明天再来吧！");
      } else {
        setPointsMsg(`🎉 签到成功！+${res.bonus || res.daily_checkin_bonus || 100} 积分已到账。`);
      }
      refreshPointsAndTasks();
      if (showLedger) {
        getPointsLedger(20, true)
          .then((r) => setLedger(Array.isArray(r) ? r : r.items || []))
          .catch(() => {});
      }
    } catch (err) {
      setPointsMsg(err instanceof ApiError ? err.message : "签到失败，请稍后重试");
    } finally {
      setCheckingIn(false);
    }
  }

  const regionStr = formatRegion(province, city);
  const availableGrades = getGradesForStage(stage, regionStr, schoolSystem);

  function applyRegionPreset(nextProv: string, nextCity: string, nextStage = stage, nextSubjs = subjects) {
    const rec = getRecommendedPreset({
      province: nextProv,
      city: nextCity,
      stage: nextStage,
      subjects: nextSubjs,
    });
    setSchoolSystem(rec.schoolSystem);
    setSubjectEditions(rec.editions);
    const nextGrades = getGradesForStage(nextStage, formatRegion(nextProv, nextCity), rec.schoolSystem);
    if (!nextGrades.includes(grade)) {
      setGrade(nextGrades[0]);
    }
  }

  function handleProvinceChange(nextProv: string) {
    setProvince(nextProv);
    setCity("");
    applyRegionPreset(nextProv, "");
  }

  function handleCityChange(nextCity: string) {
    setCity(nextCity);
    applyRegionPreset(province, nextCity);
  }

  function handleSystemChange(nextSys: SchoolSystem) {
    setSchoolSystem(nextSys);
    const nextGrades = getGradesForStage(stage, regionStr, nextSys);
    if (!nextGrades.includes(grade)) {
      setGrade(nextGrades[0]);
    }
  }

  function handleStageChange(next: SchoolStage) {
    setStage(next);
    const nextGrades = getGradesForStage(next, regionStr, schoolSystem);
    setGrade(nextGrades[0]);
    const rec = getRecommendedPreset({ province, city, stage: next, subjects });
    setSubjectEditions(rec.editions);
  }

  function toggleSubject(sub: string) {
    setSubjects((prev) => {
      const next = prev.includes(sub)
        ? prev.length > 1
          ? prev.filter((s) => s !== sub)
          : prev
        : [...prev, sub];
      const rec = getRecommendedPreset({ province, city, stage, subjects: next });
      setSubjectEditions((old) => ({ ...rec.editions, ...old }));
      return next;
    });
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const primaryEdition =
        subjectEditions["数学"] || subjectEditions["英语"] || Object.values(subjectEditions)[0] || "人教版";
      const updated = await updateMyProfile({
        nickname: nickname.trim() || "同学",
        region: regionStr,
        school_system: schoolSystem,
        stage,
        grade,
        textbook_version: primaryEdition,
        subject_editions: subjectEditions,
        subjects,
      });
      const nextActive = resolveActiveSubject(updated.subjects);
      saveActiveSubject(nextActive);
      const refreshed = await getTodayDashboard(nextActive);
      setSummary(refreshed);
      setNotice("学习档案已更新！分学科教材版本与 AI 教学深度已同步生效。");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "保存失败，请稍后重试");
    } finally {
      setSaving(false);
    }
  }

  async function handleLogout() {
    await logoutAccount();
    router.replace("/login");
  }

  return (
    <AppShell
      title="👤 我的与学习档案"
      profile={summary?.profile}
      quota={summary?.quota}
      dueCount={(summary?.due_mistakes_count || 0) + (summary?.due_cards_count || 0)}
      subjectDueCounts={summary?.subject_due_counts}
    >
      <div className="max-w-3xl mx-auto space-y-5">
        {/* ⭐ 墨枢统一积分钱包（置顶展示） */}
        <div id="earn" className="bg-white border border-slate-200 rounded-2xl p-5 md:p-6 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="font-bold text-sm text-slate-900">⭐ 积分钱包（墨枢统一账本）</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                全生态共用积分：新用户赠送 2,000 分，每日签到领 100 分，完成下方任务可持续赚取积分。
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setShowTasks((v) => !v)}
                className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-900 text-xs font-bold"
              >
                🎯 {showTasks ? "收起赚积分" : "赚积分"}
              </button>
              <button
                type="button"
                onClick={handleToggleLedger}
                className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-600"
              >
                {showLedger ? "收起流水" : "查看流水"}
              </button>
            </div>
          </div>

          {points ? (
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <div className="text-[11px] text-amber-700">当前积分</div>
                <div className="text-xl font-extrabold text-amber-900">{points.balance}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">今日已赚</div>
                <div className="text-xl font-extrabold text-slate-900">
                  {points.today_earned}
                  <span className="text-xs font-normal text-slate-400">
                    {" "}
                    / {points.today_earn_limit}
                  </span>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] text-slate-500">累计获得</div>
                <div className="text-xl font-extrabold text-slate-900">
                  {points.lifetime_earned ?? points.balance}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-400">暂未获取到积分余额（请确认已登录并连接墨枢平台）。</div>
          )}

          {points && points.balance < 50 && (
            <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              积分不够啦！每日签到可领 {points.daily_checkin_bonus || 100} 分，或去{" "}
              <a href="/arcade" className="font-bold underline">
                奇幻算术塔
              </a>{" "}
              闯一局赚积分～
            </div>
          )}

          {pointsMsg && (
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 font-medium">
              {pointsMsg}
            </div>
          )}

          {showTasks && (
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="text-xs font-bold text-slate-700">🎯 今日赚积分任务</div>
              {tasks.length === 0 ? (
                <div className="text-xs text-slate-400 py-1.5">
                  暂未加载到任务，你也可以直接去{" "}
                  <a href="/arcade" className="text-brand-600 font-semibold underline">
                    奇幻算术塔
                  </a>{" "}
                  闯关赚积分。
                </div>
              ) : (
                <div className="space-y-2">
                  {tasks.map((t) => {
                    const isCheckin = t.event_type === "daily_checkin";
                    const done = Boolean(t.completed) || (isCheckin && Boolean(points?.daily_checkin_claimed));
                    const href = t.target_path || (t.event_type === "arcade_clear" ? "/arcade" : "/");
                    return (
                      <div
                        key={t.event_type}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                            <span>{t.title}</span>
                            <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">
                              +{t.reward} 分
                            </span>
                            {typeof t.daily_limit === "number" && t.daily_limit > 0 && (
                              <span className="text-[10px] text-slate-400 font-normal">
                                今日 {t.done_count ?? 0}/{t.daily_limit}
                              </span>
                            )}
                          </div>
                          {t.description && (
                            <div className="text-[11px] text-slate-500 mt-0.5">{t.description}</div>
                          )}
                        </div>
                        {done ? (
                          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-semibold shrink-0">
                            ✓ 已完成
                          </span>
                        ) : isCheckin ? (
                          <button
                            type="button"
                            disabled={checkingIn}
                            onClick={handleDailyCheckin}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-[11px] font-semibold shrink-0"
                          >
                            {checkingIn ? "签到中..." : "立即签到"}
                          </button>
                        ) : (
                          <a
                            href={href}
                            className="px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-semibold shrink-0"
                          >
                            去完成
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {showLedger && (
            <div className="pt-2 border-t border-slate-100 space-y-1.5 max-h-52 overflow-y-auto">
              {ledger.length === 0 ? (
                <div className="text-xs text-slate-400 py-2">暂无积分流水记录。</div>
              ) : (
                ledger.map((item, idx) => {
                  const key = item.event_type || item.reward_type || "";
                  const isSpend = item.direction === "redeem" || item.amount < 0;
                  const absAmt = Math.abs(item.amount);
                  const label =
                    key === "arcade_clear"
                      ? "🎮 游乐场通关奖励"
                      : key === "welcome_bonus"
                        ? "🎁 新用户注册礼"
                        : key === "daily_checkin"
                          ? "📅 每日登录签到"
                          : key === "ai_generate_exam"
                            ? "📝 AI 模拟组卷"
                            : key === "ai_grade_exam" || key === "ai_grade_exam_submit"
                              ? "📄 AI 整卷改卷"
                              : key.startsWith("ai_essay_grade")
                                ? "✍️ AI 作文批改"
                                : key.startsWith("ai_")
                                  ? "🤖 AI 学习分析"
                                  : key || "积分变动";
                  return (
                    <div
                      key={item.id || idx}
                      className="flex items-center justify-between text-xs py-1.5 border-b border-slate-50 last:border-0"
                    >
                      <span className="text-slate-700">{label}</span>
                      <span className={`font-bold ${isSpend ? "text-rose-600" : "text-emerald-600"}`}>
                        {isSpend ? `-${absAmt}` : `+${absAmt}`}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        <form
          onSubmit={handleSave}
          className="bg-white border border-slate-200 rounded-2xl p-5 md:p-6 space-y-5"
        >
          <div>
            <h2 className="font-bold text-base text-slate-900">🎓 学习档案设置</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              支持按省市自动预填各学科教材版本并单科独立微调；左上角切换器只在已选学科间切换。
            </p>
          </div>

          {notice && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
              ✓ {notice}
            </div>
          )}
          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1.5">昵称</label>
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              maxLength={32}
              className="w-full max-w-xs px-3.5 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">学段</label>
              <div className="flex gap-2">
                {STAGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => handleStageChange(opt.value)}
                    className={`flex-1 py-2 rounded-xl text-xs font-semibold border transition ${
                      stage === opt.value
                        ? "bg-brand-600 text-white border-brand-600"
                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">年级</label>
              <div className="flex flex-wrap gap-1.5">
                {availableGrades.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGrade(g)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                      grade === g
                        ? "bg-brand-600 text-white border-brand-600"
                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {formatGradeLabel(stage, g, regionStr)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-semibold text-slate-600">
                学习学科（至少选 1 科）
              </label>
              <button
                type="button"
                onClick={() => {
                  const nextSubjs = recommendedSubjectsForGrade(stage, grade);
                  setSubjects(nextSubjs);
                  const rec = getRecommendedPreset({ province, city, stage, subjects: nextSubjs });
                  setSubjectEditions((old) => ({ ...rec.editions, ...old }));
                }}
                className="text-xs font-semibold text-brand-600 hover:underline"
              >
                ✨ 按 {grade} 年级一键推荐学科
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {ALL_SUBJECTS.map((sub) => {
                const active = subjects.includes(sub);
                return (
                  <button
                    key={sub}
                    type="button"
                    onClick={() => toggleSubject(sub)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition ${
                      active
                        ? "bg-brand-50 text-brand-700 border-brand-500"
                        : "bg-white text-slate-500 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {active ? "✓ " : "+ "}
                    {sub}
                  </button>
                );
              })}
            </div>
          </div>

          <SubjectEditionsPicker
            province={province}
            city={city}
            schoolSystem={schoolSystem}
            stage={stage}
            subjects={subjects}
            subjectEditions={subjectEditions}
            onProvinceChange={handleProvinceChange}
            onCityChange={handleCityChange}
            onSchoolSystemChange={handleSystemChange}
            onEditionChange={(subj, ed) =>
              setSubjectEditions((prev) => ({ ...prev, [subj]: ed }))
            }
          />

          <div className="pt-2">
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-semibold"
            >
              {saving ? "保存中..." : "保存学习档案"}
            </button>
          </div>
        </form>

        {/* 账户操作 */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex-1 space-y-1">
            <div className="font-bold text-sm text-slate-900">👤 当前账户</div>
            <div className="text-xs text-slate-500">
              {summary?.profile
                ? `${summary.profile.nickname} · ${summary.profile.region || "全国通用"}`
                : "已登录"}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="px-4 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold shrink-0"
          >
            退出登录
          </button>
        </div>
      </div>
    </AppShell>
  );
}
