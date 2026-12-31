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
  getTodayDashboard,
  getToken,
  logoutAccount,
  redeemExtraQuota,
  updateMyProfile,
  type PointsBalance,
  type PointsLedgerItem,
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
  const [ledger, setLedger] = useState<PointsLedgerItem[]>([]);
  const [showLedger, setShowLedger] = useState(false);
  const [redeeming, setRedeeming] = useState(false);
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
  }, [router]);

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
      getPointsBalance().then(setPoints).catch(() => {});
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

  async function handleRedeemQuota() {
    if (redeeming) return;
    setRedeeming(true);
    setPointsMsg(null);
    try {
      const res = await redeemExtraQuota({ quantity: 1, source: "me_page" });
      setSummary((prev) => (prev ? { ...prev, quota: res.quota } : prev));
      setPointsMsg(
        `✅ 兑换成功！今日 AI 额度 +${res.redeemed}，当前剩余 ${res.quota.remaining} 次。`
      );
      getPointsBalance().then(setPoints).catch(() => {});
      if (showLedger) {
        getPointsLedger(20, true)
          .then((r) => setLedger(Array.isArray(r) ? r : r.items || []))
          .catch(() => {});
      }
    } catch (err) {
      setPointsMsg(err instanceof ApiError ? err.message : "兑换失败，请稍后重试");
    } finally {
      setRedeeming(false);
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

  const quotaPct = summary?.quota
    ? Math.min(
        100,
        Math.round(
          (summary.quota.daily_ai_used / Math.max(1, summary.quota.daily_ai_limit)) * 100
        )
      )
    : 0;

  return (
    <AppShell
      title="👤 我的与学习档案"
      profile={summary?.profile}
      quota={summary?.quota}
      dueCount={(summary?.due_mistakes_count || 0) + (summary?.due_cards_count || 0)}
      subjectDueCounts={summary?.subject_due_counts}
    >
      <div className="max-w-3xl mx-auto space-y-5">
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

        {/* ⭐ 墨枢统一积分钱包与额度兑换 */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 md:p-6 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="font-bold text-sm text-slate-900">⭐ 积分钱包（墨枢统一账本）</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                在「奇幻算术塔」闯关赚取积分，每 50 积分可兑换今日 +1 次额外 AI 额度。
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={checkingIn || !points || Boolean(points.daily_checkin_claimed)}
                onClick={handleDailyCheckin}
                className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-60 text-emerald-700 text-xs font-semibold"
              >
                {points?.daily_checkin_claimed
                  ? "✓ 今日已签到"
                  : checkingIn
                    ? "签到中..."
                    : `📅 签到 +${points?.daily_checkin_bonus || 100} 分`}
              </button>
              <button
                type="button"
                onClick={handleToggleLedger}
                className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-600"
              >
                {showLedger ? "收起流水" : "查看流水"}
              </button>
              <button
                type="button"
                disabled={
                  redeeming ||
                  !points ||
                  points.balance < 50 ||
                  points.today_redeemed >= points.today_redeem_limit
                }
                onClick={handleRedeemQuota}
                className="px-3.5 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-slate-900 text-xs font-bold"
              >
                {redeeming ? "兑换中..." : "50 分兑换 +1 次 AI"}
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
                <div className="text-[11px] text-slate-500">今日已兑</div>
                <div className="text-xl font-extrabold text-slate-900">
                  {points.today_redeemed}
                  <span className="text-xs font-normal text-slate-400">
                    {" "}
                    / {points.today_redeem_limit}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-400">暂未获取到积分余额（请确认已登录并连接墨枢平台）。</div>
          )}

          {pointsMsg && (
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 font-medium">
              {pointsMsg}
            </div>
          )}

          {showLedger && (
            <div className="pt-2 border-t border-slate-100 space-y-1.5 max-h-52 overflow-y-auto">
              {ledger.length === 0 ? (
                <div className="text-xs text-slate-400 py-2">暂无积分流水记录。</div>
              ) : (
                ledger.map((item, idx) => (
                  <div
                    key={item.id || idx}
                    className="flex items-center justify-between text-xs py-1.5 border-b border-slate-50 last:border-0"
                  >
                    <span className="text-slate-700">
                      {item.event_type === "arcade_clear"
                        ? "🎮 奇幻算术塔通关奖励"
                        : item.event_type === "welcome_bonus"
                          ? "🎁 新用户注册礼"
                          : item.event_type === "daily_checkin"
                            ? "📅 每日登录签到"
                            : item.reward_type === "extra_ai_quota"
                              ? "⚡ 兑换今日 AI 额度"
                              : item.event_type || item.reward_type || "积分变动"}
                    </span>
                    <span
                      className={`font-bold ${
                        item.amount >= 0 ? "text-emerald-600" : "text-rose-600"
                      }`}
                    >
                      {item.amount >= 0 ? `+${item.amount}` : item.amount}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* 今日 AI 额度与账号操作 */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 md:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex-1 space-y-1.5">
            <div className="font-bold text-sm text-slate-900">⚡ 今日 AI 额度与账户</div>
            {summary?.quota && (
              <>
                <div className="text-xs text-slate-500">
                  已用 {summary.quota.daily_ai_used} / {summary.quota.daily_ai_limit} 次（每日 0
                  点自动刷新）
                </div>
                <div className="h-2 max-w-sm bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-brand-600 rounded-full transition-all"
                    style={{ width: `${quotaPct}%` }}
                  />
                </div>
              </>
            )}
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
