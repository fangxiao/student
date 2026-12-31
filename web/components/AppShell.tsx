"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  getSubjectNavItems,
  resolveActiveSubject,
  saveActiveSubject,
  SUBJECT_ICONS,
} from "@/lib/active-subject";
import { identifyAnalyticsUser, trackAnalyticsEvent } from "@/lib/analytics";
import { type QuotaInfo, type StudentProfile } from "@/lib/api";
import { formatShortGradeBadge } from "@/lib/school-system";

export { SUBJECT_ICONS };

const STAGE_LABEL: Record<string, string> = {
  primary: "小学",
  middle: "初中",
  high: "高中",
};

interface AppShellProps {
  title: string;
  profile?: StudentProfile | null;
  quota?: QuotaInfo | null;
  dueCount?: number;
  activeSubject?: string;
  subjectDueCounts?: Record<string, number>;
  activeTab?: string;
  children: ReactNode;
}

export function AppShell({
  title,
  profile,
  quota,
  dueCount = 0,
  activeSubject: activeSubjectProp,
  subjectDueCounts,
  activeTab,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [currentSubject, setCurrentSubject] = useState<string>(activeSubjectProp || "数学");
  const switcherRef = useRef<HTMLDivElement | null>(null);

  const subjects =
    profile?.subjects && profile.subjects.length > 0
      ? profile.subjects
      : ["数学", "语文", "英语", "物理"];

  useEffect(() => {
    const uid = profile?.platform_user_id || profile?.id;
    if (uid) {
      identifyAnalyticsUser(uid);
    }
  }, [profile?.platform_user_id, profile?.id]);

  useEffect(() => {
    if (activeSubjectProp) {
      setCurrentSubject(activeSubjectProp);
    } else {
      setCurrentSubject(resolveActiveSubject(profile?.subjects));
    }
  }, [activeSubjectProp, profile?.subjects]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    }
    if (switcherOpen) {
      document.addEventListener("mousedown", handleOutside);
      return () => document.removeEventListener("mousedown", handleOutside);
    }
  }, [switcherOpen]);

  const navItems = getSubjectNavItems(currentSubject);
  const mobileBottomItems = [
    navItems[0], // 今日
    navItems[1], // 当前学科核心专项
    navItems.find((x) => x.id === "snap") || navItems[2],
    navItems.find((x) => x.id === "plans") || navItems[navItems.length - 1],
  ].filter(Boolean);

  function handleSelectSubject(nextSubj: string) {
    setSwitcherOpen(false);
    setCurrentSubject(nextSubj);
    saveActiveSubject(nextSubj);
    trackAnalyticsEvent("subject_switch", { subject: nextSubj });
    // 切换学科时，如果当前在单科页面则切到新学科首页，保持体验极简不迷路
    if (pathname.startsWith("/subjects/") || pathname.startsWith("/practice") || pathname.startsWith("/mistakes")) {
      router.push("/");
    }
  }

  function isItemActive(item: ReturnType<typeof getSubjectNavItems>[number]): boolean {
    if (item.matchTab) {
      return pathname.startsWith("/subjects/") && activeTab === item.matchTab;
    }
    if (item.matchPath === "/") return pathname === "/";
    return pathname.startsWith(item.matchPath);
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#F6F8FB] text-slate-900">
      {/* PC / iPad 侧边栏：顶部唯一学科切换器 + 当前学科专属菜单 */}
      <aside className="hidden md:flex md:w-56 lg:w-60 flex-col bg-white border-r border-slate-200 px-3.5 py-5 shrink-0">
        <Link href="/" className="flex items-center gap-2.5 px-2 pb-4">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-brand-600 to-brand-500 text-white font-bold grid place-items-center text-sm">
            学
          </div>
          <div>
            <div className="font-bold text-sm leading-tight">知行学伴</div>
            <div className="text-[11px] text-slate-400">单科专注工作台</div>
          </div>
        </Link>

        {/* 全站唯一的学科切换器 */}
        <div className="relative mb-4" ref={switcherRef}>
          <button
            type="button"
            onClick={() => setSwitcherOpen((v) => !v)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-brand-50 hover:bg-brand-100/80 border border-brand-200/80 text-brand-900 transition"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-lg leading-none">{SUBJECT_ICONS[currentSubject] || "📘"}</span>
              <div className="text-left min-w-0">
                <div className="text-[10px] text-brand-600 font-medium leading-none">当前学科</div>
                <div className="text-sm font-bold truncate mt-0.5">{currentSubject}</div>
              </div>
            </div>
            <span className="text-xs text-brand-600 font-semibold shrink-0">切换 ▾</span>
          </button>

          {switcherOpen && (
            <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white border border-slate-200 rounded-2xl shadow-xl p-1.5 space-y-0.5">
              <div className="px-2.5 py-1 text-[10px] font-semibold text-slate-400">
                切换学科（切换后全站仅展示该科内容）
              </div>
              {subjects.map((subj) => {
                const count = subjectDueCounts?.[subj] || 0;
                const active = subj === currentSubject;
                return (
                  <button
                    key={subj}
                    type="button"
                    onClick={() => handleSelectSubject(subj)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold transition ${
                      active
                        ? "bg-brand-600 text-white"
                        : "text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span>{SUBJECT_ICONS[subj] || "📘"}</span>
                      <span>{subj}</span>
                    </span>
                    {count > 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] ${
                          active ? "bg-white/25 text-white" : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {count} 待复习
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 当前学科专属菜单 */}
        <nav className="flex flex-col gap-1 flex-1 overflow-y-auto">
          {navItems.map((item) => {
            const active = isItemActive(item);
            return (
              <Link
                key={item.id}
                href={item.href}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                  active
                    ? "bg-brand-50 text-brand-600 font-semibold"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <span>{item.icon}</span>
                <span>{item.label}</span>
                {item.id === "home" && dueCount > 0 && (
                  <span className="ml-auto bg-red-600 text-white text-[11px] px-2 py-0.5 rounded-full">
                    {dueCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* 底部极简「我的」入口（档案/年级/学科/额度/退出全部收口到 /me） */}
        <div className="mt-4 pt-3 border-t border-slate-100 space-y-1">
          <Link
            href="/arcade"
            className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition ${
              pathname === "/arcade"
                ? "bg-brand-50 text-brand-600 font-semibold"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <span>🎮</span>
            <span>趣味闯关</span>
          </Link>
          <Link
            href="/insights"
            className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-medium transition ${
              pathname === "/insights"
                ? "bg-brand-50 text-brand-600 font-semibold"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <span>📊</span>
            <span>学情报告</span>
          </Link>
          <Link
            href="/me"
            className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
              pathname === "/me"
                ? "bg-brand-50 text-brand-600 font-semibold"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <span>👤</span>
            <div className="min-w-0 flex-1">
              <div className="leading-tight truncate">
                {profile ? `${profile.nickname} · 我的` : "我的"}
              </div>
              {profile && (
                <div className="text-[11px] text-slate-400 truncate mt-0.5">
                  {formatShortGradeBadge(profile.stage, profile.grade, profile.region)} ·{" "}
                  {profile.textbook_version}
                </div>
              )}
            </div>
          </Link>
        </div>
      </aside>

      {/* 主内容区域 */}
      <div className="flex-1 flex flex-col min-w-0 pb-16 md:pb-0">
        <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200 px-4 md:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* 手机端顶部唯一学科切换器 */}
            <select
              aria-label="切换当前学科"
              value={currentSubject}
              onChange={(e) => handleSelectSubject(e.target.value)}
              className="md:hidden px-2.5 py-1.5 rounded-xl bg-brand-50 border border-brand-200 text-brand-700 text-xs font-bold"
            >
              {subjects.map((s) => (
                <option key={s} value={s}>
                  {SUBJECT_ICONS[s] || "📘"} {s}
                  {(subjectDueCounts?.[s] || 0) > 0 ? ` (${subjectDueCounts?.[s]})` : ""}
                </option>
              ))}
            </select>
            <h1 className="text-base md:text-lg font-bold text-slate-900 truncate">{title}</h1>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/snap"
              className="inline-flex items-center gap-1.5 bg-brand-600 hover:bg-brand-700 text-white text-xs md:text-sm font-semibold px-3.5 py-2 rounded-xl transition min-h-[38px]"
            >
              <span>📷</span>
              <span>拍{currentSubject}题</span>
            </Link>
            <Link
              href="/me"
              aria-label="我的"
              className="md:hidden w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 grid place-items-center text-base"
            >
              👤
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 max-w-6xl w-full mx-auto">{children}</main>
      </div>

      {/* 手机竖屏底部 4-Tab（随当前学科动态定制第 2 个核心专项） */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 flex justify-around py-1.5 px-1">
        {mobileBottomItems.map((item) => {
          const active = isItemActive(item);
          return (
            <Link
              key={item.id}
              href={item.href}
              className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-[11px] ${
                active ? "text-brand-600 font-semibold" : "text-slate-500"
              }`}
            >
              <span className="text-base leading-none">{item.icon}</span>
              <span>{item.shortLabel}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
