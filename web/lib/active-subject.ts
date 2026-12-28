/** 全局单学科上下文：全站唯一学科切换状态 + 按学科动态生成专属导航菜单。 */

export const SUBJECT_ICONS: Record<string, string> = {
  数学: "📐",
  语文: "📜",
  英语: "🔤",
  物理: "⚡",
  化学: "🧪",
  生物: "🧬",
  历史: "🏛️",
  地理: "🌍",
  政治: "⚖️",
};

const ACTIVE_SUBJECT_KEY = "student_active_subject";
export const SUBJECT_CHANGE_EVENT = "student-active-subject-change";

export function getSavedActiveSubject(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(ACTIVE_SUBJECT_KEY);
}

export function saveActiveSubject(subject: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(ACTIVE_SUBJECT_KEY, subject);
  window.dispatchEvent(new CustomEvent(SUBJECT_CHANGE_EVENT, { detail: subject }));
}

export function resolveActiveSubject(profileSubjects?: string[] | null): string {
  const list = profileSubjects && profileSubjects.length > 0 ? profileSubjects : ["数学", "语文", "英语", "物理"];
  const saved = getSavedActiveSubject();
  if (saved && list.includes(saved)) return saved;
  return list[0];
}

export interface SubjectNavItem {
  id: string;
  label: string;
  shortLabel: string;
  icon: string;
  href: string;
  matchPath: string;
  matchTab?: string;
}

export function getSubjectNavItems(subject: string): SubjectNavItem[] {
  const base = `/subjects/${encodeURIComponent(subject)}`;

  if (subject === "英语") {
    return [
      { id: "home", label: "今日英语", shortLabel: "今日", icon: "🏠", href: "/", matchPath: "/" },
      { id: "vocab", label: "背单词", shortLabel: "单词", icon: "🔤", href: `${base}?tab=vocab`, matchPath: base, matchTab: "vocab" },
      { id: "shadowing", label: "跟读评测", shortLabel: "跟读", icon: "🎙️", href: `${base}?tab=shadowing`, matchPath: base, matchTab: "shadowing" },
      { id: "essay", label: "英语作文", shortLabel: "作文", icon: "📝", href: `${base}?tab=essay`, matchPath: base, matchTab: "essay" },
      { id: "snap", label: "拍题讲题", shortLabel: "拍题", icon: "📷", href: "/snap", matchPath: "/snap" },
      { id: "mistakes", label: "错题与词库", shortLabel: "词库", icon: "📒", href: `${base}?tab=mistakes`, matchPath: base, matchTab: "mistakes" },
      { id: "plans", label: "英语计划", shortLabel: "计划", icon: "🧭", href: "/plans", matchPath: "/plans" },
    ];
  }

  if (subject === "语文") {
    return [
      { id: "home", label: "今日语文", shortLabel: "今日", icon: "🏠", href: "/", matchPath: "/" },
      { id: "recite", label: "古诗文默写", shortLabel: "古诗", icon: "📜", href: `${base}?tab=recite`, matchPath: base, matchTab: "recite" },
      { id: "dictation", label: "字词听写", shortLabel: "听写", icon: "✍️", href: `${base}?tab=dictation`, matchPath: base, matchTab: "dictation" },
      { id: "essay", label: "语文作文", shortLabel: "作文", icon: "📝", href: `${base}?tab=essay`, matchPath: base, matchTab: "essay" },
      { id: "snap", label: "拍题讲题", shortLabel: "拍题", icon: "📷", href: "/snap", matchPath: "/snap" },
      { id: "mistakes", label: "错题与积累", shortLabel: "积累", icon: "📒", href: `${base}?tab=mistakes`, matchPath: base, matchTab: "mistakes" },
      { id: "plans", label: "语文计划", shortLabel: "计划", icon: "🧭", href: "/plans", matchPath: "/plans" },
    ];
  }

  if (subject === "化学") {
    return [
      { id: "home", label: "今日化学", shortLabel: "今日", icon: "🏠", href: "/", matchPath: "/" },
      { id: "equations", label: "方程式默写", shortLabel: "方程式", icon: "⚗️", href: `${base}?tab=equations`, matchPath: base, matchTab: "equations" },
      { id: "drill", label: "举一反三", shortLabel: "练习", icon: "🎯", href: `${base}?tab=drill`, matchPath: base, matchTab: "drill" },
      { id: "snap", label: "拍题讲题", shortLabel: "拍题", icon: "📷", href: "/snap", matchPath: "/snap" },
      { id: "mistakes", label: "化学错题本", shortLabel: "错题", icon: "📒", href: `${base}?tab=mistakes`, matchPath: base, matchTab: "mistakes" },
      { id: "plans", label: "化学计划", shortLabel: "计划", icon: "🧭", href: "/plans", matchPath: "/plans" },
    ];
  }

  if (subject === "历史") {
    return [
      { id: "home", label: "今日历史", shortLabel: "今日", icon: "🏠", href: "/", matchPath: "/" },
      { id: "timeline", label: "历史时间轴", shortLabel: "时间轴", icon: "⏳", href: `${base}?tab=timeline`, matchPath: base, matchTab: "timeline" },
      { id: "flashcards", label: "采分点闪卡", shortLabel: "闪卡", icon: "🃏", href: `${base}?tab=flashcards`, matchPath: base, matchTab: "flashcards" },
      { id: "drill", label: "大题采分练", shortLabel: "大题", icon: "🎯", href: `${base}?tab=drill`, matchPath: base, matchTab: "drill" },
      { id: "snap", label: "拍题讲题", shortLabel: "拍题", icon: "📷", href: "/snap", matchPath: "/snap" },
      { id: "mistakes", label: "历史错题本", shortLabel: "错题", icon: "📒", href: `${base}?tab=mistakes`, matchPath: base, matchTab: "mistakes" },
      { id: "plans", label: "历史计划", shortLabel: "计划", icon: "🧭", href: "/plans", matchPath: "/plans" },
    ];
  }

  if (["地理", "政治", "生物"].includes(subject)) {
    const cardLabel = subject === "地理" ? "气候与区域卡" : subject === "政治" ? "原理与模板卡" : "概念与实验卡";
    return [
      { id: "home", label: `今日${subject}`, shortLabel: "今日", icon: "🏠", href: "/", matchPath: "/" },
      { id: "flashcards", label: cardLabel, shortLabel: "闪卡", icon: "🃏", href: `${base}?tab=flashcards`, matchPath: base, matchTab: "flashcards" },
      { id: "drill", label: "大题采分练", shortLabel: "大题", icon: "🎯", href: `${base}?tab=drill`, matchPath: base, matchTab: "drill" },
      { id: "snap", label: "拍题讲题", shortLabel: "拍题", icon: "📷", href: "/snap", matchPath: "/snap" },
      { id: "mistakes", label: `${subject}错题本`, shortLabel: "错题", icon: "📒", href: `${base}?tab=mistakes`, matchPath: base, matchTab: "mistakes" },
      { id: "plans", label: `${subject}计划`, shortLabel: "计划", icon: "🧭", href: "/plans", matchPath: "/plans" },
    ];
  }

  // 数学 / 物理 等数理逻辑类
  const formulaLabel = subject === "物理" ? "实验与公式卡" : "公式与模型卡";
  return [
    { id: "home", label: `今日${subject}`, shortLabel: "今日", icon: "🏠", href: "/", matchPath: "/" },
    { id: "drill", label: "举一反三", shortLabel: "练习", icon: "🎯", href: `${base}?tab=drill`, matchPath: base, matchTab: "drill" },
    { id: "formulas", label: formulaLabel, shortLabel: "公式", icon: "📐", href: `${base}?tab=formulas`, matchPath: base, matchTab: "formulas" },
    { id: "snap", label: "拍题讲题", shortLabel: "拍题", icon: "📷", href: "/snap", matchPath: "/snap" },
    { id: "mistakes", label: `${subject}错题本`, shortLabel: "错题", icon: "📒", href: `${base}?tab=mistakes`, matchPath: base, matchTab: "mistakes" },
    { id: "plans", label: `${subject}计划`, shortLabel: "计划", icon: "🧭", href: "/plans", matchPath: "/plans" },
  ];
}
