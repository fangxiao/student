"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { SubjectEditionsPicker } from "@/components/SubjectEditionsPicker";
import { ApiError, createProfile } from "@/lib/api";
import {
  formatGradeLabel,
  getGradesForStage,
  recommendedSubjectsForGrade,
  type SchoolStage,
} from "@/lib/school-system";
import {
  formatRegion,
  getRecommendedPreset,
  type SchoolSystem,
} from "@/lib/textbook-editions";

const STAGE_OPTIONS = [
  { value: "primary", label: "小学" },
  { value: "middle", label: "初中" },
  { value: "high", label: "高中" },
] as const;

const ALL_SUBJECTS = ["数学", "语文", "英语", "物理", "化学", "生物", "历史", "地理", "政治"];

export default function OnboardingPage() {
  const router = useRouter();
  const [nickname, setNickname] = useState("");
  const [province, setProvince] = useState("全国通用");
  const [city, setCity] = useState("");
  const [schoolSystem, setSchoolSystem] = useState<SchoolSystem>("6-3");
  const [stage, setStage] = useState<SchoolStage>("middle");
  const [grade, setGrade] = useState<number>(8);
  const [subjects, setSubjects] = useState<string[]>(["数学", "语文", "英语", "物理"]);
  const [subjectEditions, setSubjectEditions] = useState<Record<string, string>>(
    () =>
      getRecommendedPreset({
        province: "全国通用",
        city: "",
        stage: "middle",
        subjects: ["数学", "语文", "英语", "物理"],
      }).editions
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    const nextGrade = nextGrades[0];
    const nextSubjs = recommendedSubjectsForGrade(next, nextGrade);
    setGrade(nextGrade);
    setSubjects(nextSubjs);
    const rec = getRecommendedPreset({
      province,
      city,
      stage: next,
      subjects: nextSubjs,
    });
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

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const primaryEdition =
        subjectEditions["数学"] || subjectEditions["英语"] || Object.values(subjectEditions)[0] || "人教版";
      await createProfile({
        nickname: nickname.trim() || "同学",
        stage,
        grade,
        region: regionStr,
        school_system: schoolSystem,
        textbook_version: primaryEdition,
        subject_editions: subjectEditions,
        subjects,
      });
      router.replace("/");
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          router.replace("/login");
          return;
        }
        setError(err.message);
      } else {
        setError("保存失败，请稍后重试");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#F6F8FB]">
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl p-6 md:p-8 shadow-sm">
        <div className="mb-6">
          <span className="inline-block px-2.5 py-1 rounded-full bg-brand-50 text-brand-600 text-xs font-semibold mb-2">
            20 秒快速建档
          </span>
          <h1 className="text-xl font-bold text-slate-900">定制你的专属学习工作台</h1>
          <p className="text-xs text-slate-500 mt-1">
            选好所在省市与年级，自动匹配各科教材版本（语文/历史/政治全国统编，其余单科可微调）。
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              怎么称呼你？（仅用昵称，无需真实姓名）
            </label>
            <input
              type="text"
              required
              maxLength={24}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="比如：小明、星辰"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-brand-600"
            />
          </div>

          <div className="space-y-3">
            <label className="block text-xs font-semibold text-slate-700">学段与年级</label>
            <div className="grid grid-cols-3 gap-2">
              {STAGE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleStageChange(opt.value)}
                  className={`py-2.5 rounded-xl border text-sm font-semibold transition ${
                    stage === opt.value
                      ? "bg-brand-600 text-white border-brand-600"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {availableGrades.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => {
                    setGrade(g);
                    const nextSubjs = recommendedSubjectsForGrade(stage, g);
                    setSubjects(nextSubjs);
                    const rec = getRecommendedPreset({ province, city, stage, subjects: nextSubjs });
                    setSubjectEditions((old) => ({ ...rec.editions, ...old }));
                  }}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-semibold transition ${
                    grade === g
                      ? "bg-brand-50 text-brand-600 border-brand-600"
                      : "bg-white text-slate-600 border-slate-200"
                  }`}
                >
                  {formatGradeLabel(stage, g, regionStr)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              重点学科（可多选，随时可改）
            </label>
            <div className="flex flex-wrap gap-2">
              {ALL_SUBJECTS.map((sub) => (
                <button
                  key={sub}
                  type="button"
                  onClick={() => toggleSubject(sub)}
                  className={`px-3 py-1.5 rounded-full border text-xs font-medium transition ${
                    subjects.includes(sub)
                      ? "bg-brand-50 text-brand-600 border-brand-600 font-semibold"
                      : "bg-white text-slate-600 border-slate-200"
                  }`}
                >
                  {sub}
                </button>
              ))}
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

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-semibold text-sm transition"
          >
            {saving ? "正在初始化个人知识库..." : "开启我的学习工作台 →"}
          </button>
        </form>
      </div>
    </div>
  );
}
