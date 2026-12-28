"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { MathMarkdown } from "@/components/MathMarkdown";
import {
  ApiError,
  getTodayDashboard,
  getToken,
  importPresetCardPack,
  listMemoryCards,
  listPresetCardPacks,
  reviewMemoryCard,
  type MemoryCardItem,
  type PresetCardPack,
  type TodaySummary,
} from "@/lib/api";

export default function FlashcardsPracticePage() {
  const router = useRouter();
  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [cards, setCards] = useState<MemoryCardItem[]>([]);
  const [presets, setPresets] = useState<PresetCardPack[]>([]);
  const [subject, setSubject] = useState("all");
  const [cardType, setCardType] = useState<"all" | "formula" | "flashcard">("all");
  const [loading, setLoading] = useState(true);
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [stats, setStats] = useState({ done: 0, remembered: 0 });

  const loadCards = useCallback(async (subj: string, ctype: "all" | "formula" | "flashcard") => {
    setLoading(true);
    try {
      const all = await listMemoryCards({
        subject: subj,
        card_type: ctype === "all" ? undefined : ctype,
      });
      const filtered =
        ctype === "all"
          ? all.filter((c) => c.card_type === "formula" || c.card_type === "flashcard")
          : all;
      setCards(filtered);
      setIdx(0);
      setFlipped(false);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    let initSubj = "all";
    let initType: "all" | "formula" | "flashcard" = "all";
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get("subject")) initSubj = sp.get("subject") || "all";
      const ct = sp.get("card_type");
      if (ct === "formula" || ct === "flashcard") initType = ct;
    }
    setSubject(initSubj);
    setCardType(initType);
    getTodayDashboard()
      .then(setSummary)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace("/login");
      });
    listPresetCardPacks()
      .then((all) =>
        setPresets(all.filter((p) => p.card_type === "formula" || p.card_type === "flashcard"))
      )
      .catch(() => {});
    loadCards(initSubj, initType);
  }, [router, loadCards]);

  async function handleImport(packId: string) {
    setImportingId(packId);
    try {
      await importPresetCardPack(packId);
      await loadCards(subject, cardType);
      getTodayDashboard().then(setSummary).catch(() => {});
    } finally {
      setImportingId(null);
    }
  }

  const current = cards[idx] || null;
  const finished = !loading && cards.length > 0 && idx >= cards.length;

  async function handleRate(result: "remembered" | "fuzzy" | "forgot") {
    if (!current || busy) return;
    setBusy(true);
    try {
      await reviewMemoryCard(current.id, { result });
      setStats((s) => ({
        done: s.done + 1,
        remembered: s.remembered + (result === "remembered" ? 1 : 0),
      }));
      getTodayDashboard().then(setSummary).catch(() => {});
      if (idx + 1 < cards.length) {
        setIdx((i) => i + 1);
        setFlipped(false);
      } else {
        setIdx(cards.length);
      }
    } finally {
      setBusy(false);
    }
  }

  const subjectChips = [
    "all",
    ...(summary?.profile.subjects || ["数学", "物理", "化学", "历史", "生物", "地理", "政治"]),
  ];

  return (
    <AppShell
      title="公式与知识点闪卡"
      profile={summary?.profile}
      quota={summary?.quota}
      dueCount={(summary?.due_mistakes_count || 0) + (summary?.due_cards_count || 0)}
    >
      <div className="space-y-4">
        {/* 筛选栏 */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5 items-center">
            {subjectChips.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setSubject(s);
                  loadCards(s, cardType);
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                  subject === s
                    ? "bg-brand-600 text-white border-brand-600"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {s === "all" ? "全部学科" : s}
              </button>
            ))}
            <span className="w-px h-4 bg-slate-200 mx-1" />
            {(
              [
                ["all", "全部"],
                ["formula", "📐 公式卡"],
                ["flashcard", "🃏 概念/采分点卡"],
              ] as const
            ).map(([t, label]) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setCardType(t);
                  loadCards(subject, t);
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                  cardType === t
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <Link
            href="/mistakes?tab=cards"
            className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-600 hover:bg-slate-50"
          >
            管理全部卡片 →
          </Link>
        </div>

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-xs text-slate-400">
            正在加载闪卡...
          </div>
        ) : cards.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 space-y-5">
            <div className="text-center space-y-2">
              <div className="text-4xl">🃏</div>
              <h2 className="text-base font-bold text-slate-900">
                当前筛选下还没有公式/知识点闪卡
              </h2>
              <p className="text-xs text-slate-500">
                可一键导入以下精选学科公式与政史地生采分点闪卡包，立即开始艾宾浩斯速记：
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-3xl mx-auto">
              {presets.map((p) => (
                <div
                  key={p.pack_id}
                  className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900">{p.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {p.subject} · 共 {p.card_count} 张
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={importingId === p.pack_id}
                    onClick={() => handleImport(p.pack_id)}
                    className="px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-xs font-semibold shrink-0"
                  >
                    {importingId === p.pack_id ? "导入中..." : "一键导入"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : finished ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4">
            <div className="text-4xl">🎉</div>
            <h2 className="text-lg font-bold text-slate-900">本轮闪卡速记完成！</h2>
            <p className="text-sm text-slate-600">
              共复习 <strong>{stats.done}</strong> 张，熟练掌握 <strong>{stats.remembered}</strong>{" "}
              张（已更新艾宾浩斯计划）。
            </p>
            <button
              type="button"
              onClick={() => {
                setStats({ done: 0, remembered: 0 });
                loadCards(subject, cardType);
              }}
              className="px-5 py-2.5 rounded-xl bg-brand-600 text-white text-sm font-semibold"
            >
              再刷一轮
            </button>
          </div>
        ) : (
          current && (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 md:p-8 max-w-2xl mx-auto space-y-5">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="flex items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded-full bg-brand-50 text-brand-600 font-semibold">
                    {current.subject}
                  </span>
                  <span>{current.unit_tag || "知识点闪卡"}</span>
                </span>
                <span>
                  {idx + 1} / {cards.length}
                </span>
              </div>

              <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 min-h-[140px] flex flex-col justify-center">
                <div className="text-xs font-semibold text-slate-400 mb-2">
                  {current.card_type === "formula" ? "📐 公式 / 定理名称" : "🃏 核心考点提问"}
                </div>
                <div className="text-lg font-bold text-slate-900">
                  <MathMarkdown content={current.front_md} />
                </div>
              </div>

              {flipped ? (
                <div className="space-y-3">
                  <div className="p-5 rounded-2xl bg-brand-50/50 border border-brand-200 space-y-2">
                    <div className="text-xs font-bold text-brand-700">标准结论 / 采分要点</div>
                    <MathMarkdown content={current.back_md} />
                  </div>

                  {typeof current.payload?.pitfall === "string" && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                      <strong>⚠️ 易错适用条件：</strong>
                      {current.payload.pitfall}
                    </div>
                  )}

                  {Array.isArray(current.payload?.keywords) &&
                    current.payload.keywords.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-slate-500">核心采分关键词：</span>
                        {(current.payload.keywords as string[]).map((kw) => (
                          <span
                            key={kw}
                            className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold"
                          >
                            ✓ {kw}
                          </span>
                        ))}
                      </div>
                    )}

                  <div className="grid grid-cols-3 gap-2.5 pt-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRate("forgot")}
                      className="py-3 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold"
                    >
                      没记住（明日重背）
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRate("fuzzy")}
                      className="py-3 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold"
                    >
                      漏了部分要点
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRate("remembered")}
                      className="py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                    >
                      全记住 ✓
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setFlipped(true)}
                  className="w-full py-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold"
                >
                  先在脑中复述，再点击翻卡核对
                </button>
              )}
            </div>
          )
        )}
      </div>
    </AppShell>
  );
}
