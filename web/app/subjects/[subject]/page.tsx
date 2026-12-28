"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AppShell, SUBJECT_ICONS } from "@/components/AppShell";
import { ExamGeneratorPanel } from "@/components/ExamGeneratorPanel";
import { MemoryCardsPanel } from "@/components/MemoryCardsPanel";
import { ChemEquationsPanel } from "@/components/subject/ChemEquationsPanel";
import { HistoryTimelinePanel } from "@/components/subject/HistoryTimelinePanel";
import { RecitePanel } from "@/components/subject/RecitePanel";
import { ShadowingPanel } from "@/components/subject/ShadowingPanel";
import { SubjectDrillPanel } from "@/components/subject/SubjectDrillPanel";
import { SubjectEssayPanel } from "@/components/subject/SubjectEssayPanel";
import { SubjectFlashcardsPanel } from "@/components/subject/SubjectFlashcardsPanel";
import { SubjectMistakesPanel } from "@/components/subject/SubjectMistakesPanel";
import { VocabPanel } from "@/components/subject/VocabPanel";
import { saveActiveSubject } from "@/lib/active-subject";
import {
  ApiError,
  getCachedTodayDashboard,
  getTodayDashboard,
  getToken,
  type TodaySummary,
} from "@/lib/api";

interface TabDef {
  id: string;
  label: string;
  icon: string;
}

function getTabsForSubject(subject: string): TabDef[] {
  const examTab: TabDef = { id: "exam", label: "模拟组卷", icon: "📝" };
  if (subject === "英语") {
    return [
      { id: "vocab", label: "背单词", icon: "🔤" },
      { id: "shadowing", label: "跟读评测", icon: "🎙️" },
      { id: "essay", label: "英语作文", icon: "✍️" },
      examTab,
      { id: "mistakes", label: "错题与词库", icon: "📒" },
    ];
  }
  if (subject === "语文") {
    return [
      { id: "recite", label: "古诗文默写", icon: "📜" },
      { id: "dictation", label: "字词听写", icon: "✍️" },
      { id: "essay", label: "语文作文", icon: "📖" },
      examTab,
      { id: "mistakes", label: "错题与积累", icon: "📒" },
    ];
  }
  if (subject === "化学") {
    return [
      { id: "equations", label: "方程式默写", icon: "⚗️" },
      { id: "drill", label: "举一反三", icon: "🎯" },
      examTab,
      { id: "mistakes", label: "化学错题本", icon: "📒" },
    ];
  }
  if (subject === "历史") {
    return [
      { id: "timeline", label: "历史时间轴", icon: "⏳" },
      { id: "flashcards", label: "采分点闪卡", icon: "🃏" },
      { id: "drill", label: "大题采分练", icon: "🎯" },
      examTab,
      { id: "mistakes", label: "历史错题本", icon: "📒" },
    ];
  }
  if (["地理", "政治", "生物"].includes(subject)) {
    const cardLabel =
      subject === "地理" ? "气候与区域卡" : subject === "政治" ? "原理与模板卡" : "概念与实验卡";
    return [
      { id: "flashcards", label: cardLabel, icon: "🃏" },
      { id: "drill", label: "大题采分练", icon: "🎯" },
      examTab,
      { id: "mistakes", label: `${subject}错题本`, icon: "📒" },
    ];
  }
  return [
    { id: "drill", label: "举一反三", icon: "🎯" },
    { id: "formulas", label: subject === "物理" ? "实验与公式卡" : "公式与模型卡", icon: "📐" },
    examTab,
    { id: "mistakes", label: `${subject}错题本`, icon: "📒" },
  ];
}

export default function SubjectWorkspacePage() {
  const params = useParams<{ subject: string }>();
  const router = useRouter();
  const subject = useMemo(
    () => decodeURIComponent(params?.subject || "数学"),
    [params?.subject]
  );
  const tabs = useMemo(() => getTabsForSubject(subject), [subject]);

  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [activeTab, setActiveTab] = useState<string>(tabs[0].id);
  const [drillMistakeId, setDrillMistakeId] = useState<string | undefined>(undefined);
  const [drillPlanTaskId, setDrillPlanTaskId] = useState<string | undefined>(undefined);
  const [mistakesSubView, setMistakesSubView] = useState<"mistakes" | "cards">("mistakes");

  useEffect(() => {
    saveActiveSubject(subject);
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    const cached = getCachedTodayDashboard(subject);
    if (cached) setSummary(cached);
    getTodayDashboard(subject)
      .then(setSummary)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
        if (err instanceof ApiError && err.code === "profile_not_found") {
          router.replace("/onboarding");
        }
      });
  }, [router, subject]);

  useEffect(() => {
    let nextTab = tabs[0].id;
    let nextMistake: string | undefined;
    let nextTask: string | undefined;
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const qTab = sp.get("tab");
      if (qTab && tabs.some((t) => t.id === qTab)) {
        nextTab = qTab;
      }
      if (sp.get("mistake_id")) nextMistake = sp.get("mistake_id") || undefined;
      if (sp.get("plan_task_id")) nextTask = sp.get("plan_task_id") || undefined;
    }
    setActiveTab(nextTab);
    setDrillMistakeId(nextMistake);
    setDrillPlanTaskId(nextTask);
    setMistakesSubView("mistakes");
  }, [subject, tabs]);

  const refreshDashboard = () => {
    getTodayDashboard(subject).then(setSummary).catch(() => {});
  };

  const icon = SUBJECT_ICONS[subject] || "📘";
  const currentTabMeta = tabs.find((t) => t.id === activeTab) || tabs[0];

  return (
    <AppShell
      title={`${icon} ${subject} · ${currentTabMeta.label}`}
      profile={summary?.profile}
      quota={summary?.quota}
      dueCount={(summary?.due_mistakes_count || 0) + (summary?.due_cards_count || 0)}
      activeSubject={subject}
      subjectDueCounts={summary?.subject_due_counts}
      activeTab={activeTab}
    >
      <div className="bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-5">
        {/* 当前学科内部子功能 Tab（不含任何其他学科） */}
        <div className="flex flex-wrap gap-1.5 border-b border-slate-100 pb-3.5">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                if (tab.id !== "drill") {
                  setDrillMistakeId(undefined);
                  setDrillPlanTaskId(undefined);
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs md:text-sm font-semibold transition ${
                activeTab === tab.id
                  ? "bg-brand-600 text-white shadow-sm"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              <span>{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* 学科专属内容 */}
        {activeTab === "vocab" && subject === "英语" && (
          <VocabPanel
            stage={summary?.profile.stage}
            onGoShadowing={() => setActiveTab("shadowing")}
            onChanged={refreshDashboard}
          />
        )}

        {activeTab === "shadowing" && subject === "英语" && (
          <ShadowingPanel onChanged={refreshDashboard} />
        )}

        {activeTab === "recite" && subject === "语文" && (
          <RecitePanel mode="poem" onChanged={refreshDashboard} />
        )}

        {activeTab === "dictation" && subject === "语文" && (
          <RecitePanel mode="dictation" onChanged={refreshDashboard} />
        )}

        {activeTab === "essay" && (subject === "英语" || subject === "语文") && (
          <SubjectEssayPanel subject={subject} onChanged={refreshDashboard} />
        )}

        {activeTab === "equations" && subject === "化学" && (
          <ChemEquationsPanel onChanged={refreshDashboard} />
        )}

        {activeTab === "timeline" && subject === "历史" && (
          <HistoryTimelinePanel onChanged={refreshDashboard} />
        )}

        {activeTab === "formulas" && (
          <SubjectFlashcardsPanel
            subject={subject}
            cardType="formula"
            onChanged={refreshDashboard}
          />
        )}

        {activeTab === "flashcards" && (
          <SubjectFlashcardsPanel
            subject={subject}
            cardType="flashcard"
            onChanged={refreshDashboard}
          />
        )}

        {activeTab === "drill" && (
          <SubjectDrillPanel
            subject={subject}
            mistakeId={drillMistakeId}
            planTaskId={drillPlanTaskId}
            onChanged={refreshDashboard}
          />
        )}

        {activeTab === "exam" && (
          <ExamGeneratorPanel subject={subject} onChanged={refreshDashboard} />
        )}

        {activeTab === "mistakes" && (
          <div className="space-y-4">
            {(subject === "英语" || subject === "语文") && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setMistakesSubView("mistakes")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    mistakesSubView === "mistakes"
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  📒 {subject}错题本
                </button>
                <button
                  type="button"
                  onClick={() => setMistakesSubView("cards")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    mistakesSubView === "cards"
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  🃏 {subject === "英语" ? "英语单词/词卡管理" : "语文古诗/字词/好句库"}
                </button>
              </div>
            )}

            {mistakesSubView === "cards" && (subject === "英语" || subject === "语文") ? (
              <MemoryCardsPanel
                subjects={[subject]}
                lockedSubject={subject}
                stage={summary?.profile.stage}
                onChanged={refreshDashboard}
              />
            ) : (
              <SubjectMistakesPanel
                subject={subject}
                onPracticeMistake={(mid) => {
                  if (subject === "英语" || subject === "语文") {
                    router.push(`/practice?mistake_id=${mid}`);
                  } else {
                    setDrillMistakeId(mid);
                    setActiveTab("drill");
                  }
                }}
                onChanged={refreshDashboard}
              />
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
