"use client";

import type { SchoolStage } from "@/lib/school-system";
import {
  PROVINCE_LIST,
  PROVINCE_PRESETS,
  SUBJECT_EDITION_OPTIONS,
  UNIFIED_TONGBIAN_SUBJECTS,
  type SchoolSystem,
} from "@/lib/textbook-editions";

interface SubjectEditionsPickerProps {
  province: string;
  city: string;
  schoolSystem: SchoolSystem;
  stage: SchoolStage;
  subjects: string[];
  subjectEditions: Record<string, string>;
  onProvinceChange: (province: string) => void;
  onCityChange: (city: string) => void;
  onSchoolSystemChange: (sys: SchoolSystem) => void;
  onEditionChange: (subject: string, edition: string) => void;
}

export function SubjectEditionsPicker({
  province,
  city,
  schoolSystem,
  subjects,
  subjectEditions,
  onProvinceChange,
  onCityChange,
  onSchoolSystemChange,
  onEditionChange,
}: SubjectEditionsPickerProps) {
  const cityList = PROVINCE_PRESETS[province]?.cities || [];

  return (
    <div className="space-y-4">
      {/* 省市两级联动 + 学制 */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1.5">
            所在省 / 直辖市
          </label>
          <select
            value={province}
            onChange={(e) => onProvinceChange(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs md:text-sm font-medium"
          >
            {PROVINCE_LIST.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1.5">
            城市（可选，自动匹配地市差异）
          </label>
          {cityList.length > 0 ? (
            <select
              value={city}
              onChange={(e) => onCityChange(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs md:text-sm font-medium"
            >
              <option value="">全省默认</option>
              {cityList.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          ) : (
            <div className="px-3 py-2 rounded-xl border border-slate-100 bg-slate-50 text-xs text-slate-400">
              {province === "上海" ? "全市统一沪教五四制" : "按省级默认推荐，下方单科可微调"}
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1.5">学制</label>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onSchoolSystemChange("6-3")}
              className={`py-2 rounded-xl border text-xs font-semibold transition ${
                schoolSystem === "6-3"
                  ? "bg-brand-600 text-white border-brand-600"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              六三制
            </button>
            <button
              type="button"
              onClick={() => onSchoolSystemChange("5-4")}
              className={`py-2 rounded-xl border text-xs font-semibold transition ${
                schoolSystem === "5-4"
                  ? "bg-brand-600 text-white border-brand-600"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              五四制
            </button>
          </div>
        </div>
      </div>

      {/* 分学科教材版本（语文/历史/政治自动锁定统编版，其余单科独立可改） */}
      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-bold text-slate-800">📚 分学科教材版本（已按省市自动预填）</span>
          <span className="text-[11px] text-slate-500">
            语文/历史/政治全国统编免选，其余学科支持单独微调
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {subjects.map((subj) => {
            const isUnified = UNIFIED_TONGBIAN_SUBJECTS.has(subj);
            const currentVal = isUnified ? "统编版" : subjectEditions[subj] || "人教版";
            const opts = SUBJECT_EDITION_OPTIONS[subj] || ["人教版", "北师大版", "苏教版", "沪教版", "外研版"];
            const allOpts = opts.includes(currentVal) ? opts : [currentVal, ...opts];

            return (
              <div
                key={subj}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200"
              >
                <span className="text-xs font-semibold text-slate-800 shrink-0">{subj}</span>
                {isUnified ? (
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-500 text-[11px] font-medium">
                    统编版（全国统一）
                  </span>
                ) : (
                  <select
                    value={currentVal}
                    onChange={(e) => onEditionChange(subj, e.target.value)}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-brand-700 focus:outline-none focus:border-brand-600"
                  >
                    {allOpts.map((ed) => (
                      <option key={ed} value={ed}>
                        {ed}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
