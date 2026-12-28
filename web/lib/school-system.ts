/** 学制与年级配置：同时支持「六三制（全国通用）」与「五四制（上海·含预备班 / 山东等）」。 */

export type SchoolStage = "primary" | "middle" | "high";

export interface RegionSystemOption {
  value: string;
  label: string;
  isFiveFour: boolean;
  defaultTextbook?: string;
}

export const REGION_SYSTEM_OPTIONS: RegionSystemOption[] = [
  { value: "全国通用", label: "全国通用（六三制：小学6年 + 初中3年）", isFiveFour: false },
  {
    value: "上海（五四制）",
    label: "上海（五四制：小学5年 + 初中4年含预备班）",
    isFiveFour: true,
    defaultTextbook: "沪教版",
  },
  {
    value: "五四制（其他地区）",
    label: "其他五四制地区（山东/黑龙江等：小学5年 + 初中4年）",
    isFiveFour: true,
  },
];

export function isFiveFourRegion(region?: string | null, schoolSystem?: string | null): boolean {
  if (schoolSystem === "5-4") return true;
  if (schoolSystem === "6-3") return false;
  if (!region) return false;
  return region.includes("五四") || region.includes("上海");
}

export function getGradesForStage(
  stage: SchoolStage,
  region?: string | null,
  schoolSystem?: string | null
): number[] {
  const fiveFour = isFiveFourRegion(region, schoolSystem);
  if (stage === "primary") {
    return fiveFour ? [1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6];
  }
  if (stage === "middle") {
    return fiveFour ? [6, 7, 8, 9] : [7, 8, 9];
  }
  return [10, 11, 12];
}

export function formatGradeLabel(
  stage: SchoolStage | string,
  grade: number,
  region?: string | null
): string {
  if (stage === "middle" && grade === 6) {
    return region?.includes("上海") ? "预备班（6年级）" : "六年级（初预）";
  }
  if (stage === "middle") {
    const map: Record<number, string> = { 7: "初一（7年级）", 8: "初二（8年级）", 9: "初三（9年级）" };
    return map[grade] || `${grade}年级`;
  }
  if (stage === "high") {
    const map: Record<number, string> = { 10: "高一", 11: "高二", 12: "高三" };
    return map[grade] || `${grade}年级`;
  }
  return `${grade}年级`;
}

export function formatShortGradeBadge(
  stage: SchoolStage | string,
  grade: number,
  region?: string | null
): string {
  if (stage === "middle" && grade === 6) {
    return region?.includes("上海") ? "初中 预备班" : "初中 6年级";
  }
  const stageMap: Record<string, string> = { primary: "小学", middle: "初中", high: "高中" };
  return `${stageMap[stage] || ""} ${grade}年级`.trim();
}

export function recommendedSubjectsForGrade(stage: SchoolStage, grade: number): string[] {
  if (stage === "primary") return ["语文", "数学", "英语"];
  if (stage === "middle") {
    if (grade <= 7) return ["语文", "数学", "英语", "历史", "地理", "政治", "生物"];
    if (grade === 8) return ["语文", "数学", "英语", "物理", "历史", "地理", "政治", "生物"];
    return ["语文", "数学", "英语", "物理", "化学", "历史", "政治"];
  }
  return ["语文", "数学", "英语", "物理", "化学", "生物"];
}
