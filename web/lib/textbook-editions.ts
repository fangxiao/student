/** 全国 31 省市 + 重点差异/五四制城市 K12 分学科教材版本推荐字典（两级回退 + 三科全国统编锁定）。 */

import type { SchoolStage } from "@/lib/school-system";

export type SchoolSystem = "6-3" | "5-4";

export const UNIFIED_TONGBIAN_SUBJECTS = new Set(["语文", "历史", "政治"]);

export const SUBJECT_EDITION_OPTIONS: Record<string, string[]> = {
  语文: ["统编版"],
  历史: ["统编版"],
  政治: ["统编版"],
  数学: [
    "人教版",
    "人教A版",
    "人教B版",
    "北师大版",
    "苏教版",
    "苏科版",
    "青岛版",
    "鲁教版",
    "浙教版",
    "沪教版",
    "华师大版",
    "湘教版",
    "冀教版",
    "西师大版",
    "北京版",
  ],
  英语: [
    "人教版",
    "人教PEP",
    "外研版",
    "译林版",
    "鲁教版",
    "沪教牛津版",
    "北师大版",
    "冀教版",
    "仁爱版",
    "科普版",
    "闽教版",
    "广州教科版",
    "人教精通",
    "湘少版",
    "陕旅版",
    "重大版",
    "北京版",
  ],
  物理: ["人教版", "沪科版", "苏科版", "北师大版", "鲁科版", "教科版", "沪教版", "粤沪版", "浙教科学"],
  化学: ["人教版", "鲁教版", "鲁科版", "苏教版", "沪教版", "科粤版", "北京版", "浙教科学"],
  生物: ["人教版", "北师大版", "苏教版", "苏科版", "济南版", "浙科版", "沪教版"],
  地理: ["人教版", "湘教版", "中图版", "鲁教版", "商务星球版", "沪教版"],
};

type StageKey = "primary" | "middle" | "high";
type EditionTable = Partial<Record<string, Partial<Record<StageKey, string>>>>;

interface RegionPreset {
  defaultSystem: SchoolSystem;
  cities?: string[];
  editions: EditionTable;
}

const DEFAULT_EDITIONS: EditionTable = {
  数学: { primary: "人教版", middle: "人教版", high: "人教A版" },
  英语: { primary: "人教PEP", middle: "人教版", high: "人教版" },
  物理: { middle: "人教版", high: "人教版" },
  化学: { middle: "人教版", high: "人教版" },
  生物: { middle: "人教版", high: "人教版" },
  地理: { middle: "人教版", high: "人教版" },
};

export const PROVINCE_PRESETS: Record<string, RegionPreset> = {
  全国通用: { defaultSystem: "6-3", editions: DEFAULT_EDITIONS },
  山东: {
    defaultSystem: "6-3",
    cities: ["济南", "青岛", "烟台(五四制)", "威海(五四制)", "淄博(五四制)", "东营(五四制)", "其他地市"],
    editions: {
      数学: { primary: "青岛版", middle: "人教版", high: "人教B版" },
      英语: { primary: "外研版", middle: "人教版", high: "外研版" },
      物理: { middle: "人教版", high: "鲁科版" },
      化学: { middle: "人教版", high: "鲁科版" },
      生物: { middle: "济南版", high: "人教版" },
      地理: { middle: "商务星球版", high: "鲁教版" },
    },
  },
  上海: {
    defaultSystem: "5-4",
    editions: {
      数学: { primary: "沪教版", middle: "沪教版", high: "沪教版" },
      英语: { primary: "沪教牛津版", middle: "沪教牛津版", high: "沪教牛津版" },
      物理: { middle: "沪教版", high: "沪科版" },
      化学: { middle: "沪教版", high: "沪教版" },
      生物: { middle: "沪教版", high: "沪教版" },
      地理: { middle: "沪教版", high: "沪教版" },
    },
  },
  北京: {
    defaultSystem: "6-3",
    editions: {
      数学: { primary: "北京版", middle: "人教版", high: "人教A版" },
      英语: { primary: "北京版", middle: "外研版", high: "北师大版" },
      物理: { middle: "北师大版", high: "人教版" },
      化学: { middle: "北京版", high: "人教版" },
      生物: { middle: "北京版", high: "人教版" },
      地理: { middle: "中图版", high: "人教版" },
    },
  },
  江苏: {
    defaultSystem: "6-3",
    cities: ["南京", "苏州", "无锡", "其他地市"],
    editions: {
      数学: { primary: "苏教版", middle: "苏科版", high: "苏教版" },
      英语: { primary: "译林版", middle: "译林版", high: "译林版" },
      物理: { middle: "苏科版", high: "人教版" },
      化学: { middle: "沪教版", high: "苏教版" },
      生物: { middle: "苏科版", high: "苏教版" },
      地理: { middle: "人教版", high: "人教版" },
    },
  },
  浙江: {
    defaultSystem: "6-3",
    cities: ["杭州", "宁波", "温州", "其他地市"],
    editions: {
      数学: { primary: "人教版", middle: "浙教版", high: "人教A版" },
      英语: { primary: "人教PEP", middle: "人教版", high: "人教版" },
      物理: { middle: "浙教科学", high: "人教版" },
      化学: { middle: "浙教科学", high: "苏教版" },
      生物: { middle: "浙教科学", high: "浙科版" },
      地理: { middle: "人教版", high: "湘教版" },
    },
  },
  广东: {
    defaultSystem: "6-3",
    cities: ["广州", "深圳", "佛山/东莞", "其他地市"],
    editions: {
      数学: { primary: "人教版", middle: "人教版", high: "人教A版" },
      英语: { primary: "人教PEP", middle: "人教版", high: "人教版" },
      物理: { middle: "粤沪版", high: "人教版" },
      化学: { middle: "科粤版", high: "人教版" },
      生物: { middle: "人教版", high: "人教版" },
      地理: { middle: "人教版", high: "人教版" },
    },
  },
  河南: {
    defaultSystem: "6-3",
    cities: ["郑州", "洛阳", "其他地市"],
    editions: {
      数学: { primary: "人教版", middle: "人教版", high: "人教A版" },
      英语: { primary: "科普版", middle: "仁爱版", high: "人教版" },
      物理: { middle: "人教版", high: "人教版" },
      化学: { middle: "人教版", high: "人教版" },
      生物: { middle: "人教版", high: "人教版" },
      地理: { middle: "人教版", high: "人教版" },
    },
  },
  河北: {
    defaultSystem: "6-3",
    editions: {
      数学: { primary: "冀教版", middle: "冀教版", high: "人教A版" },
      英语: { primary: "冀教版", middle: "冀教版", high: "人教版" },
      物理: { middle: "人教版", high: "人教版" },
      化学: { middle: "人教版", high: "人教版" },
      生物: { middle: "冀教版", high: "人教版" },
      地理: { middle: "人教版", high: "人教版" },
    },
  },
  天津: {
    defaultSystem: "6-3",
    editions: {
      数学: { primary: "人教版", middle: "人教版", high: "人教A版" },
      英语: { primary: "人教精通", middle: "外研版", high: "外研版" },
      物理: { middle: "人教版", high: "人教版" },
      化学: { middle: "人教版", high: "人教版" },
    },
  },
  四川: {
    defaultSystem: "6-3",
    cities: ["成都", "绵阳", "其他地市"],
    editions: {
      数学: { primary: "北师大版", middle: "北师大版", high: "人教A版" },
      英语: { primary: "外研版", middle: "人教版", high: "外研版" },
      物理: { middle: "教科版", high: "人教版" },
      化学: { middle: "人教版", high: "人教版" },
    },
  },
  湖北: { defaultSystem: "6-3", editions: DEFAULT_EDITIONS },
  湖南: {
    defaultSystem: "6-3",
    editions: {
      数学: { primary: "人教版", middle: "湘教版", high: "湘教版" },
      英语: { primary: "湘少版", middle: "人教版", high: "译林版" },
      物理: { middle: "人教版", high: "人教版" },
      化学: { middle: "人教版", high: "人教版" },
      地理: { middle: "湘教版", high: "湘教版" },
    },
  },
  福建: {
    defaultSystem: "6-3",
    editions: {
      数学: { primary: "人教版", middle: "华师大版", high: "人教A版" },
      英语: { primary: "闽教版", middle: "仁爱版", high: "人教版" },
      物理: { middle: "沪科版", high: "鲁科版" },
      化学: { middle: "人教版", high: "鲁科版" },
    },
  },
  辽宁: {
    defaultSystem: "6-3",
    editions: {
      数学: { primary: "北师大版", middle: "北师大版", high: "人教B版" },
      英语: { primary: "外研版", middle: "沪教牛津版", high: "外研版" },
      物理: { middle: "北师大版", high: "人教版" },
      化学: { middle: "人教版", high: "人教版" },
    },
  },
  陕西: {
    defaultSystem: "6-3",
    editions: {
      数学: { primary: "北师大版", middle: "北师大版", high: "北师大版" },
      英语: { primary: "陕旅版", middle: "人教版", high: "人教版" },
      物理: { middle: "苏科版", high: "人教版" },
      化学: { middle: "人教版", high: "人教版" },
    },
  },
  广西: {
    defaultSystem: "6-3",
    editions: {
      数学: { primary: "人教版", middle: "人教版", high: "人教A版" },
      英语: { primary: "外研版", middle: "外研版", high: "外研版" },
      物理: { middle: "人教版", high: "人教版" },
      化学: { middle: "人教版", high: "人教版" },
    },
  },
  重庆: {
    defaultSystem: "6-3",
    editions: {
      数学: { primary: "西师大版", middle: "人教版", high: "人教A版" },
      英语: { primary: "重大版", middle: "人教版", high: "人教版" },
      物理: { middle: "人教版", high: "人教版" },
      化学: { middle: "人教版", high: "人教版" },
    },
  },
  安徽: { defaultSystem: "6-3", editions: { ...DEFAULT_EDITIONS, 数学: { primary: "苏教版", middle: "沪科版", high: "人教A版" }, 物理: { middle: "沪科版", high: "人教版" } } },
  江西: { defaultSystem: "6-3", editions: DEFAULT_EDITIONS },
  山西: { defaultSystem: "6-3", editions: { ...DEFAULT_EDITIONS, 数学: { primary: "人教版", middle: "华师大版", high: "人教A版" } } },
  黑龙江: { defaultSystem: "5-4", cities: ["哈尔滨(五四制)", "大庆(五四制)", "其他地市"], editions: DEFAULT_EDITIONS },
  吉林: { defaultSystem: "6-3", editions: DEFAULT_EDITIONS },
  云南: { defaultSystem: "6-3", editions: DEFAULT_EDITIONS },
  贵州: { defaultSystem: "6-3", editions: DEFAULT_EDITIONS },
  甘肃: { defaultSystem: "6-3", editions: DEFAULT_EDITIONS },
  内蒙古: { defaultSystem: "6-3", editions: DEFAULT_EDITIONS },
  新疆: { defaultSystem: "6-3", editions: DEFAULT_EDITIONS },
  海南: { defaultSystem: "6-3", editions: DEFAULT_EDITIONS },
  宁夏: { defaultSystem: "6-3", editions: DEFAULT_EDITIONS },
  青海: { defaultSystem: "6-3", editions: DEFAULT_EDITIONS },
  西藏: { defaultSystem: "6-3", editions: DEFAULT_EDITIONS },
};

// 重点差异 / 五四制城市二级覆盖表（命中市级优先，未命中回退省级）
const CITY_OVERRIDES: Record<string, { defaultSystem?: SchoolSystem; editions: EditionTable }> = {
  "山东·青岛": {
    defaultSystem: "6-3",
    editions: {
      数学: { primary: "青岛版", middle: "青岛版", high: "人教B版" },
      英语: { primary: "外研版", middle: "人教版", high: "外研版" },
    },
  },
  "山东·烟台(五四制)": {
    defaultSystem: "5-4",
    editions: {
      数学: { primary: "青岛版", middle: "鲁教版", high: "人教B版" },
      英语: { primary: "鲁教版", middle: "鲁教版", high: "外研版" },
      物理: { middle: "鲁科版", high: "鲁科版" },
      化学: { middle: "鲁教版", high: "鲁科版" },
    },
  },
  "山东·威海(五四制)": {
    defaultSystem: "5-4",
    editions: {
      数学: { primary: "青岛版", middle: "鲁教版", high: "人教B版" },
      英语: { primary: "鲁教版", middle: "鲁教版", high: "外研版" },
      物理: { middle: "鲁科版", high: "鲁科版" },
      化学: { middle: "鲁教版", high: "鲁科版" },
    },
  },
  "山东·淄博(五四制)": {
    defaultSystem: "5-4",
    editions: {
      数学: { primary: "青岛版", middle: "鲁教版", high: "人教B版" },
      英语: { primary: "鲁教版", middle: "鲁教版", high: "外研版" },
      物理: { middle: "鲁科版", high: "鲁科版" },
      化学: { middle: "鲁教版", high: "鲁科版" },
    },
  },
  "山东·东营(五四制)": {
    defaultSystem: "5-4",
    editions: {
      数学: { primary: "青岛版", middle: "鲁教版", high: "人教B版" },
      英语: { primary: "鲁教版", middle: "鲁教版", high: "外研版" },
      物理: { middle: "鲁科版", high: "鲁科版" },
      化学: { middle: "鲁教版", high: "鲁科版" },
    },
  },
  "广东·广州": {
    defaultSystem: "6-3",
    editions: {
      英语: { primary: "广州教科版", middle: "沪教牛津版", high: "人教版" },
    },
  },
  "广东·深圳": {
    defaultSystem: "6-3",
    editions: {
      数学: { primary: "北师大版", middle: "北师大版", high: "人教A版" },
      英语: { primary: "沪教牛津版", middle: "沪教牛津版", high: "外研版" },
    },
  },
  "四川·成都": {
    defaultSystem: "6-3",
    editions: {
      数学: { primary: "北师大版", middle: "北师大版", high: "人教A版" },
      英语: { primary: "人教PEP", middle: "人教版", high: "外研版" },
    },
  },
};

export const PROVINCE_LIST = Object.keys(PROVINCE_PRESETS);

export function parseRegion(region?: string | null): { province: string; city: string } {
  if (!region || region === "全国通用") return { province: "全国通用", city: "" };
  if (region.includes("上海")) return { province: "上海", city: "" };
  const parts = region.split("·");
  const prov = parts[0]?.trim() || "全国通用";
  if (PROVINCE_PRESETS[prov]) {
    return { province: prov, city: parts[1]?.trim() || "" };
  }
  return { province: "全国通用", city: "" };
}

export function formatRegion(province: string, city: string): string {
  if (!province || province === "全国通用") return "全国通用";
  if (!city || city === "其他地市") return province;
  return `${province}·${city}`;
}

export function getRecommendedPreset(params: {
  province: string;
  city: string;
  stage: SchoolStage;
  subjects: string[];
}): { schoolSystem: SchoolSystem; editions: Record<string, string> } {
  const { province, city, stage, subjects } = params;
  const provPreset = PROVINCE_PRESETS[province] || PROVINCE_PRESETS["全国通用"];
  const cityKey = city ? `${province}·${city}` : "";
  const cityOverride = cityKey ? CITY_OVERRIDES[cityKey] : undefined;

  const schoolSystem: SchoolSystem =
    cityOverride?.defaultSystem || provPreset.defaultSystem || "6-3";

  const editions: Record<string, string> = {};
  for (const subj of subjects) {
    if (UNIFIED_TONGBIAN_SUBJECTS.has(subj)) {
      editions[subj] = "统编版";
      continue;
    }
    const cityVal = cityOverride?.editions?.[subj]?.[stage];
    const provVal = provPreset.editions?.[subj]?.[stage];
    const defVal = DEFAULT_EDITIONS[subj]?.[stage];
    editions[subj] = cityVal || provVal || defVal || "人教版";
  }
  return { schoolSystem, editions };
}
