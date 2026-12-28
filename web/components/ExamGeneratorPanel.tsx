"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { MathMarkdown } from "@/components/MathMarkdown";
import { ScratchpadCanvas, type ScratchpadCanvasHandle } from "@/components/ScratchpadCanvas";
import { VoiceInputButton } from "@/components/VoiceInputButton";
import {
  ApiError,
  apiFetch,
  deleteExam,
  generateMockExam,
  importExamMistakes,
  listExamKnowledgeNodes,
  listExams,
  submitMockExam,
  type ExamKnowledgeNode,
  type ExamSubmissionItem,
} from "@/lib/api";

const SEMESTER_OPTIONS = [
  { id: "first_term", label: "上学期" },
  { id: "second_term", label: "下学期" },
  { id: "midterm", label: "期中模拟" },
  { id: "final", label: "期末冲刺" },
  { id: "unit", label: "单元测试" },
] as const;

const DIFFICULTY_OPTIONS = [
  { id: "basic", label: "基础巩固" },
  { id: "standard", label: "同步提高" },
  { id: "advanced", label: "培优拔高" },
] as const;

const ERROR_TYPE_LABEL: Record<string, string> = {
  concept: "概念/公式薄弱",
  calculation: "计算/粗心失误",
  reading: "审题偏差",
  strategy: "思路/采分点缺失",
};

interface ExamGeneratorPanelProps {
  subject: string;
  onChanged?: () => void;
}

export function ExamGeneratorPanel({ subject, onChanged }: ExamGeneratorPanelProps) {
  const [scopeMode, setScopeMode] = useState<"semester" | "knowledge" | "mistakes">("semester");
  const [semester, setSemester] = useState<
    "first_term" | "second_term" | "midterm" | "final" | "unit"
  >("first_term");
  const [nodes, setNodes] = useState<ExamKnowledgeNode[]>([]);
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());
  const [customTopic, setCustomTopic] = useState("");
  const [difficulty, setDifficulty] = useState<"basic" | "standard" | "advanced">("standard");
  const [paperSize, setPaperSize] = useState<"quiz_5" | "unit_10">("quiz_5");

  const [generating, setGenerating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [history, setHistory] = useState<ExamSubmissionItem[]>([]);
  const [activeExam, setActiveExam] = useState<ExamSubmissionItem | null>(null);

  // 在线作答状态
  const [choiceAnswers, setChoiceAnswers] = useState<Record<string, string>>({});
  const [textAnswers, setTextAnswers] = useState<Record<string, string>>({});
  const [qInputModes, setQInputModes] = useState<Record<string, "text" | "canvas">>({});
  const canvasRefs = useRef<Record<string, ScratchpadCanvasHandle | null>>({});

  // 批改后勾选错题 & 打印选项
  const [selectedWrongQNos, setSelectedWrongQNos] = useState<Set<string>>(new Set());
  const [printWithAnswers, setPrintWithAnswers] = useState(false);
  // 模拟考试倒计时（秒）
  const [timerSec, setTimerSec] = useState<number | null>(null);
  const [timerRunning, setTimerRunning] = useState(false);

  const defaultInputMode: "text" | "canvas" = subject === "数学" ? "canvas" : "text";

  const loadSubjectData = useCallback(async () => {
    try {
      const [nodeList, examList] = await Promise.all([
        listExamKnowledgeNodes(subject),
        listExams(subject),
      ]);
      setNodes(nodeList);
      // 模拟卷历史（无拍照原图或包含待作答题目的试卷，也兼容查看全部本学科试卷）
      const mockExams = examList.filter((e) => e.image_urls.length === 0);
      setHistory(mockExams);
      setActiveExam((prev) => {
        if (prev && mockExams.some((x) => x.id === prev.id)) {
          return mockExams.find((x) => x.id === prev.id) || null;
        }
        return mockExams[0] || null;
      });
    } catch {
      // ignore initial load error
    }
  }, [subject]);

  useEffect(() => {
    setSelectedNodeIds(new Set());
    setActiveExam(null);
    setChoiceAnswers({});
    setTextAnswers({});
    setQInputModes({});
    setError(null);
    setToast(null);
    loadSubjectData();
  }, [loadSubjectData]);

  // 切换当前试卷时同步错题勾选状态
  useEffect(() => {
    if (!activeExam) {
      setSelectedWrongQNos(new Set());
      return;
    }
    const defaults = activeExam.items
      .filter((it) => (it.status === "wrong" || it.status === "partial") && !it.saved_mistake_id)
      .map((it) => it.q_no);
    setSelectedWrongQNos(new Set(defaults));
    setTimerRunning(false);
    setTimerSec(null);
    // 恢复本地未交卷草稿
    if (typeof window !== "undefined") {
      try {
        const raw = window.localStorage.getItem(`exam_draft_${activeExam.id}`);
        if (raw) {
          const parsed = JSON.parse(raw) as {
            choice?: Record<string, string>;
            text?: Record<string, string>;
          };
          if (parsed.choice) setChoiceAnswers(parsed.choice);
          if (parsed.text) setTextAnswers(parsed.text);
        }
      } catch {
        // ignore corrupt draft
      }
    }
  }, [activeExam]);

  // 自动暂存未交卷作答草稿到本地（防刷新丢失）
  useEffect(() => {
    if (!activeExam || typeof window === "undefined") return;
    const isAlreadyGraded = activeExam.items.some(
      (it) => it.status === "correct" || it.status === "partial" || it.status === "wrong"
    );
    if (isAlreadyGraded) return;
    if (Object.keys(choiceAnswers).length === 0 && Object.keys(textAnswers).length === 0) return;
    try {
      window.localStorage.setItem(
        `exam_draft_${activeExam.id}`,
        JSON.stringify({ choice: choiceAnswers, text: textAnswers })
      );
    } catch {
      // ignore quota exceeded
    }
  }, [activeExam, choiceAnswers, textAnswers]);

  // 模拟考试倒计时
  useEffect(() => {
    if (!timerRunning || timerSec === null) return;
    if (timerSec <= 0) {
      setTimerRunning(false);
      setToast("⏰ 模拟考试时间到！请尽快核对并交卷。");
      return;
    }
    const id = window.setInterval(() => {
      setTimerSec((prev) => (prev !== null && prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, timerSec]);

  function toggleNode(id: string) {
    setSelectedNodeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < 6) next.add(id);
      return next;
    });
  }

  function selectWeakNodes() {
    const weakIds = nodes.filter((n) => n.is_weak).map((n) => n.id);
    if (weakIds.length === 0) {
      setToast("本学科暂无错题薄弱点记录，可手动勾选你想强化的知识点");
      return;
    }
    setScopeMode("knowledge");
    setSelectedNodeIds(new Set(weakIds.slice(0, 6)));
    setToast(`已自动勾选 ${Math.min(weakIds.length, 6)} 个高频错题薄弱知识点`);
  }

  async function handleGenerate() {
    if (generating) return;
    if (scopeMode === "knowledge" && selectedNodeIds.size === 0 && !customTopic.trim()) {
      setError("请至少勾选 1 个知识点，或输入/语音说出你想考察的专题");
      return;
    }
    setGenerating(true);
    setError(null);
    setToast(null);
    try {
      const created = await generateMockExam({
        subject,
        scope_mode: scopeMode,
        semester,
        knowledge_node_ids: Array.from(selectedNodeIds),
        custom_topic: customTopic.trim() || undefined,
        difficulty,
        paper_size: paperSize,
      });
      setActiveExam(created);
      setHistory((prev) => [created, ...prev.filter((x) => x.id !== created.id)]);
      setChoiceAnswers({});
      setTextAnswers({});
      setQInputModes({});
      setToast(`已生成《${created.title}》（共 ${created.total_questions} 题，满分 ${created.max_score} 分），可直接在线作答或一键打印！`);
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "AI 组卷失败，请稍后重试");
    } finally {
      setGenerating(false);
    }
  }

  async function handleSubmitExam() {
    if (!activeExam || submitting) return;
    setSubmitting(true);
    setError(null);
    setToast(null);
    try {
      const answersPayload: Array<{
        q_no: string;
        answer_key?: string;
        answer_text?: string;
        draft_image_url?: string;
      }> = [];

      for (const it of activeExam.items) {
        if (it.question_type === "single_choice") {
          answersPayload.push({
            q_no: it.q_no,
            answer_key: choiceAnswers[it.q_no] || undefined,
          });
        } else {
          let uploadedUrl: string | undefined;
          const pad = canvasRefs.current[it.q_no];
          if (pad && pad.hasStrokes()) {
            const blob = await pad.exportPngBlob();
            if (blob) {
              const form = new FormData();
              form.append("file", blob, `exam-q${it.q_no}.png`);
              const up = await apiFetch<{ url: string }>("/api/files/upload", {
                method: "POST",
                body: form,
              });
              uploadedUrl = up.url;
            }
          }
          answersPayload.push({
            q_no: it.q_no,
            answer_text: (textAnswers[it.q_no] || "").trim() || undefined,
            draft_image_url: uploadedUrl,
          });
        }
      }

      const graded = await submitMockExam(activeExam.id, answersPayload);
      setActiveExam(graded);
      setHistory((prev) => prev.map((x) => (x.id === graded.id ? graded : x)));
      setToast(`交卷判分完成！得分 ${graded.total_score} / ${graded.max_score} 分`);
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "交卷判分失败，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleImportMistakes() {
    if (!activeExam || importing || selectedWrongQNos.size === 0) return;
    setImporting(true);
    setError(null);
    try {
      const res = await importExamMistakes(activeExam.id, Array.from(selectedWrongQNos));
      setActiveExam(res.exam);
      setHistory((prev) => prev.map((x) => (x.id === res.exam.id ? res.exam : x)));
      setToast(`已将 ${res.imported_count} 道模拟卷错题收入错题本，并同步个人知识库！`);
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "收入错题本失败");
    } finally {
      setImporting(false);
    }
  }

  async function handleDelete(examId: string) {
    if (!window.confirm("确定删除这份模拟卷记录吗？")) return;
    await deleteExam(examId);
    const next = history.filter((x) => x.id !== examId);
    setHistory(next);
    if (activeExam?.id === examId) setActiveExam(next[0] || null);
  }

  function triggerPrint(withAnswers: boolean) {
    setPrintWithAnswers(withAnswers);
    window.setTimeout(() => window.print(), 80);
  }

  const isGraded = Boolean(
    activeExam && activeExam.items.length > 0 && activeExam.items.every((it) => it.status !== "unanswered")
  );
  const wrongOrPartialCount = activeExam
    ? activeExam.items.filter((it) => it.status === "wrong" || it.status === "partial").length
    : 0;
  const accuracy =
    activeExam && activeExam.total_questions > 0
      ? Math.round((activeExam.correct_count / activeExam.total_questions) * 100)
      : 0;

  return (
    <div className="space-y-5">
      {/* 组卷配置卡（打印时自动隐藏） */}
      <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-4 md:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="font-bold text-sm md:text-base text-slate-900">
              📝 {subject} AI 智能组卷（按学期 / 按知识点）
            </h2>
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs">
              <button
                type="button"
                onClick={() => setScopeMode("semester")}
                className={`px-3 py-1 rounded-lg font-semibold transition ${
                  scopeMode === "semester"
                    ? "bg-white text-brand-600 shadow-xs"
                    : "text-slate-600"
                }`}
              >
                📅 按学期/阶段
              </button>
              <button
                type="button"
                onClick={() => setScopeMode("knowledge")}
                className={`px-3 py-1 rounded-lg font-semibold transition ${
                  scopeMode === "knowledge"
                    ? "bg-white text-brand-600 shadow-xs"
                    : "text-slate-600"
                }`}
              >
                🎯 按知识点勾选
              </button>
              <button
                type="button"
                onClick={() => setScopeMode("mistakes")}
                className={`px-3 py-1 rounded-lg font-semibold transition ${
                  scopeMode === "mistakes"
                    ? "bg-white text-brand-600 shadow-xs"
                    : "text-slate-600"
                }`}
              >
                🔁 错题巩固卷
              </button>
            </div>
          </div>

          {scopeMode === "mistakes" ? (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              AI 将自动读取你「{subject}」近期未攻克的错题，生成一套针对性的<strong>同型变式与易错陷阱巩固卷</strong>，帮你彻底扫清盲区。
            </div>
          ) : scopeMode === "semester" ? (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-600">选择时间段 / 考试阶段</div>
              <div className="flex gap-2 flex-wrap">
                {SEMESTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSemester(opt.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition ${
                      semester === opt.id
                        ? "bg-brand-600 text-white border-brand-600"
                        : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-semibold text-slate-600">
                  勾选 {subject} 知识点（已选 {selectedNodeIds.size}/6）
                </span>
                <button
                  type="button"
                  onClick={selectWeakNodes}
                  className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-semibold"
                >
                  ⚡ 一键勾选薄弱错题点
                </button>
              </div>
              {nodes.length > 0 ? (
                <div className="flex gap-2 flex-wrap max-h-36 overflow-y-auto p-2 rounded-xl bg-slate-50 border border-slate-200">
                  {nodes.map((n) => {
                    const active = selectedNodeIds.has(n.id);
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => toggleNode(n.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs border transition flex items-center gap-1 ${
                          active
                            ? "bg-brand-600 text-white border-brand-600 font-semibold"
                            : "bg-white text-slate-700 border-slate-200 hover:border-brand-400"
                        }`}
                      >
                        <span>{n.name}</span>
                        {n.is_weak && (
                          <span
                            className={`text-[10px] px-1 rounded ${
                              active ? "bg-white/20 text-white" : "bg-red-50 text-red-600"
                            }`}
                          >
                            {n.mistake_count}错
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="text-xs text-slate-400">
                  当前学段暂无预置知识点标签，可直接在下方文字或语音输入想考的专题。
                </div>
              )}
            </div>
          )}

          {/* 补充专题（支持语音输入） */}
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={customTopic}
              disabled={generating}
              onChange={(e) => setCustomTopic(e.target.value)}
              placeholder={
                scopeMode === "semester"
                  ? "补充侧重章节/专题（可选，如：函数与导数、牛顿第二定律）..."
                  : "或直接文字/语音补充自定义考点（如：二次函数图像平移与最值）..."
              }
              className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs md:text-sm focus:outline-none focus:border-brand-600"
            />
            <VoiceInputButton
              compact
              lang="zh-CN"
              disabled={generating}
              onTranscript={(txt) => setCustomTopic((prev) => (prev ? `${prev} ${txt}` : txt))}
              onError={setError}
            />
          </div>

          {/* 难度 + 题量规格 + 一键组卷 */}
          <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs">
                {DIFFICULTY_OPTIONS.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setDifficulty(d.id)}
                    className={`px-2.5 py-1 rounded-lg font-medium transition ${
                      difficulty === d.id ? "bg-white text-brand-600 shadow-xs" : "text-slate-600"
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
              <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setPaperSize("quiz_5")}
                  className={`px-2.5 py-1 rounded-lg font-medium transition ${
                    paperSize === "quiz_5" ? "bg-white text-brand-600 shadow-xs" : "text-slate-600"
                  }`}
                >
                  5 题小测 (30分)
                </button>
                <button
                  type="button"
                  onClick={() => setPaperSize("unit_10")}
                  className={`px-2.5 py-1 rounded-lg font-medium transition ${
                    paperSize === "unit_10" ? "bg-white text-brand-600 shadow-xs" : "text-slate-600"
                  }`}
                >
                  10 题单元卷 (100分)
                </button>
              </div>
            </div>

            <button
              type="button"
              disabled={generating}
              onClick={handleGenerate}
              className="px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-xs md:text-sm font-semibold transition"
            >
              {generating ? "AI 正在并发命题与验算..." : "✨ 生成模拟试卷"}
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
              {error}
            </div>
          )}
          {toast && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium">
              {toast}
            </div>
          )}
        </div>

        {/* 历史模拟卷列表 */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
          <div className="text-xs font-bold text-slate-700">
            📚 {subject}已生成的模拟卷（{history.length}）
          </div>
          {history.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">
              还没有生成过{subject}模拟卷，选好学期或知识点一键出卷吧！
            </div>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {history.map((ex) => {
                const done = ex.items.every((it) => it.status !== "unanswered");
                return (
                  <div
                    key={ex.id}
                    onClick={() => {
                      setActiveExam(ex);
                      setChoiceAnswers({});
                      setTextAnswers({});
                    }}
                    className={`p-2.5 rounded-xl border cursor-pointer flex items-center justify-between gap-2 text-xs transition ${
                      activeExam?.id === ex.id
                        ? "bg-brand-50/70 border-brand-400"
                        : "bg-slate-50/50 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">{ex.title}</div>
                      <div className="text-[11px] text-slate-500">
                        {done
                          ? `已交卷 · ${ex.total_score}/${ex.max_score} 分`
                          : `待作答 · ${ex.total_questions} 题 · 满分 ${ex.max_score} 分`}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(ex.id);
                      }}
                      className="px-2 py-1 rounded-lg text-[11px] text-slate-400 hover:text-red-600 hover:bg-red-50"
                    >
                      删除
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 试卷主体区（同时兼容在线作答 / 成绩报告 / A4 纸质打印） */}
      {activeExam && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 md:p-6 space-y-5">
          {/* 打印专用试卷卷头 */}
          <div className="hidden print-only border-b-2 border-slate-900 pb-3 mb-4 text-center space-y-1.5">
            <h1 className="text-xl font-bold text-slate-900">{activeExam.title}</h1>
            <div className="text-xs text-slate-600">
              学科：{activeExam.subject}　｜　共 {activeExam.total_questions} 题　｜　满分：{activeExam.max_score} 分
            </div>
            <div className="text-xs text-slate-700 pt-1">
              姓名：____________　　日期：____________　　得分：________
            </div>
          </div>

          {/* 屏幕卷头与操作条 */}
          <div className="no-print flex items-start justify-between gap-3 flex-wrap pb-4 border-b border-slate-100">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full bg-brand-50 text-brand-700 text-xs font-semibold">
                  {activeExam.subject}
                </span>
                <span className="text-xs text-slate-500">
                  共 {activeExam.total_questions} 题 · 满分 {activeExam.max_score} 分
                </span>
                {isGraded && (
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold">
                    得分：{activeExam.total_score} / {activeExam.max_score}（正确率 {accuracy}%）
                  </span>
                )}
              </div>
              <h3 className="text-base md:text-lg font-bold text-slate-900">{activeExam.title}</h3>
              {activeExam.summary_md && (
                <div className="text-xs text-slate-600">
                  <MathMarkdown content={activeExam.summary_md} />
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {!isGraded && (
                <button
                  type="button"
                  onClick={() => {
                    if (timerRunning) {
                      setTimerRunning(false);
                    } else {
                      if (timerSec === null || timerSec <= 0) {
                        setTimerSec(activeExam.total_questions >= 10 ? 45 * 60 : 20 * 60);
                      }
                      setTimerRunning(true);
                    }
                  }}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-semibold ${
                    timerRunning
                      ? "bg-amber-50 border-amber-300 text-amber-800"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  ⏱️{" "}
                  {timerSec !== null
                    ? `${Math.floor(timerSec / 60)}:${String(timerSec % 60).padStart(2, "0")}${timerRunning ? " 暂停" : " 继续"}`
                    : "模拟计时"}
                </button>
              )}
              <button
                type="button"
                onClick={() => triggerPrint(false)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold"
              >
                🖨️ 打印空白卷
              </button>
              <button
                type="button"
                onClick={() => triggerPrint(true)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold"
              >
                🖨️ 打印含答案卷
              </button>
              {isGraded && wrongOrPartialCount > 0 && (
                <button
                  type="button"
                  disabled={importing || selectedWrongQNos.size === 0}
                  onClick={handleImportMistakes}
                  className="px-3.5 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white text-xs font-semibold"
                >
                  {importing
                    ? "收入错题本中..."
                    : `📒 收入选中错题（${selectedWrongQNos.size}）`}
                </button>
              )}
            </div>
          </div>

          {/* 逐题列表 */}
          <div className="space-y-4">
            {activeExam.items.map((it) => {
              const isUnanswered = it.status === "unanswered";
              const isCorrect = it.status === "correct";
              const isPartial = it.status === "partial";
              const qMode = qInputModes[it.q_no] ?? defaultInputMode;
              const qTypeLabel =
                it.question_type === "single_choice"
                  ? "单选题"
                  : it.question_type === "fill_blank"
                    ? "填空题"
                    : "解答题";

              return (
                <div
                  key={`${activeExam.id}-q-${it.q_no}`}
                  className={`print-avoid-break p-4 rounded-2xl border space-y-3 ${
                    isUnanswered
                      ? "bg-slate-50/40 border-slate-200"
                      : isCorrect
                        ? "bg-emerald-50/40 border-emerald-200"
                        : isPartial
                          ? "bg-amber-50/40 border-amber-200"
                          : "bg-red-50/40 border-red-200"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      {!isUnanswered && !isCorrect && !it.saved_mistake_id && (
                        <input
                          type="checkbox"
                          checked={selectedWrongQNos.has(it.q_no)}
                          onChange={() =>
                            setSelectedWrongQNos((prev) => {
                              const next = new Set(prev);
                              if (next.has(it.q_no)) next.delete(it.q_no);
                              else next.add(it.q_no);
                              return next;
                            })
                          }
                          className="no-print w-4 h-4 rounded accent-brand-600"
                        />
                      )}
                      <span className="font-bold text-sm text-slate-900">
                        第 {it.q_no} 题（{qTypeLabel} · {it.max_score} 分）
                      </span>
                      {it.verified_by_decide && (
                        <span className="no-print px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                          ✓ {isUnanswered ? "已通过验算校验" : "决策模型复核"}
                        </span>
                      )}
                      {!isUnanswered && (
                        <span
                          className={`no-print px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            isCorrect
                              ? "bg-emerald-100 text-emerald-800"
                              : isPartial
                                ? "bg-amber-100 text-amber-800"
                                : "bg-red-100 text-red-700"
                          }`}
                        >
                          {isCorrect ? "✅ 正确" : isPartial ? "⚠️ 半对" : "❌ 需订正"}（得 {it.score} 分）
                        </span>
                      )}
                      {!isUnanswered && it.error_type && ERROR_TYPE_LABEL[it.error_type] && (
                        <span className="no-print px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600 text-[11px]">
                          {ERROR_TYPE_LABEL[it.error_type]}
                        </span>
                      )}
                    </div>

                    {it.saved_mistake_id && (
                      <div className="no-print flex items-center gap-2">
                        <span className="text-[11px] font-semibold text-emerald-700">✓ 已入错题本</span>
                        <Link
                          href={`/practice?mistake_id=${it.saved_mistake_id}`}
                          className="px-2.5 py-1 rounded-lg bg-brand-600 text-white text-[11px] font-semibold"
                        >
                          🔁 举一反三
                        </Link>
                      </div>
                    )}
                  </div>

                  {/* 题干 */}
                  <div className="text-sm text-slate-900">
                    <MathMarkdown content={it.stem} />
                  </div>

                  {/* 选择题选项 */}
                  {it.question_type === "single_choice" && it.options && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {it.options.map((opt) => {
                        const chosen = isUnanswered
                          ? choiceAnswers[it.q_no] === opt.key
                          : it.student_answer === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            disabled={!isUnanswered}
                            onClick={() =>
                              setChoiceAnswers((prev) => ({ ...prev, [it.q_no]: opt.key }))
                            }
                            className={`p-3 rounded-xl border text-left text-xs md:text-sm transition flex items-start gap-2 ${
                              chosen
                                ? isUnanswered
                                  ? "bg-brand-50 border-brand-600 text-brand-900 font-semibold"
                                  : isCorrect
                                    ? "bg-emerald-100 border-emerald-500 text-emerald-900 font-semibold"
                                    : "bg-red-100 border-red-400 text-red-900 font-semibold"
                                : "bg-white border-slate-200 hover:border-brand-400 text-slate-800"
                            }`}
                          >
                            <strong className="shrink-0">{opt.key}.</strong>
                            <span className="flex-1">
                              <MathMarkdown content={opt.text} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* 非选择题：打印时留白作答区；屏幕上支持文字/语音 + 手写画板 */}
                  {it.question_type !== "single_choice" && (
                    <>
                      <div
                        className={`hidden print-only border border-dashed border-slate-300 rounded-lg ${
                          it.question_type === "subjective" ? "h-36" : "h-12"
                        }`}
                      />
                      {isUnanswered && (
                        <div className="no-print space-y-2.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs">
                              <button
                                type="button"
                                onClick={() =>
                                  setQInputModes((prev) => ({ ...prev, [it.q_no]: "text" }))
                                }
                                className={`px-2.5 py-1 rounded-lg font-medium transition ${
                                  qMode === "text"
                                    ? "bg-white text-brand-600 shadow-xs"
                                    : "text-slate-600"
                                }`}
                              >
                                ⌨️ 文字/语音
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setQInputModes((prev) => ({ ...prev, [it.q_no]: "canvas" }))
                                }
                                className={`px-2.5 py-1 rounded-lg font-medium transition ${
                                  qMode === "canvas"
                                    ? "bg-white text-brand-600 shadow-xs"
                                    : "text-slate-600"
                                }`}
                              >
                                ✏️ 手写画板
                              </button>
                            </div>
                            {qMode === "text" && (
                              <VoiceInputButton
                                compact
                                lang={subject === "英语" ? "en-GB" : "zh-CN"}
                                onTranscript={(txt) =>
                                  setTextAnswers((prev) => ({
                                    ...prev,
                                    [it.q_no]: prev[it.q_no] ? `${prev[it.q_no]} ${txt}` : txt,
                                  }))
                                }
                                onError={setError}
                              />
                            )}
                          </div>

                          <div className={qMode === "text" ? "block" : "hidden"}>
                            <textarea
                              rows={it.question_type === "fill_blank" ? 2 : 4}
                              value={textAnswers[it.q_no] || ""}
                              onChange={(e) =>
                                setTextAnswers((prev) => ({
                                  ...prev,
                                  [it.q_no]: e.target.value,
                                }))
                              }
                              placeholder={
                                it.question_type === "fill_blank"
                                  ? "输入或语音说出填空答案..."
                                  : "输入或语音口述关键解答步骤与最终答案..."
                              }
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs md:text-sm"
                            />
                          </div>

                          <div className={qMode === "canvas" ? "block" : "hidden"}>
                            <ScratchpadCanvas
                              ref={(el) => {
                                canvasRefs.current[it.q_no] = el;
                              }}
                              storageKey={`mock-${activeExam.id}-q-${it.q_no}`}
                              defaultPaper="grid"
                              placeholderHint="在此手写演算步骤与最终答案，交卷时自动上传识图批改"
                            />
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  {/* 交卷后的判分点评与标准解析 */}
                  {!isUnanswered && (
                    <div className="no-print space-y-2 pt-2 border-t border-slate-200/70 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="p-2 rounded-lg bg-white/80 border border-slate-200/80">
                          <span className="text-slate-400">我的作答：</span>
                          <span className="font-medium text-slate-800">{it.student_answer}</span>
                        </div>
                        <div className="p-2 rounded-lg bg-white/80 border border-slate-200/80">
                          <span className="text-slate-400">参考答案：</span>
                          <span className="font-medium text-emerald-800">{it.standard_answer}</span>
                        </div>
                      </div>
                      {it.comment && (
                        <div className="text-slate-700">
                          <MathMarkdown content={it.comment} />
                        </div>
                      )}
                      {it.solution_md && (
                        <details className="pt-1">
                          <summary className="cursor-pointer font-semibold text-brand-600">
                            查看完整标准解析
                          </summary>
                          <div className="mt-1.5 p-2.5 rounded-xl bg-white border border-slate-200 text-slate-700">
                            <MathMarkdown content={it.solution_md} />
                          </div>
                        </details>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* 底部交卷按钮 */}
          {!isGraded && (
            <div className="no-print pt-2 flex items-center justify-between gap-3 flex-wrap">
              <span className="text-xs text-slate-500">
                也可点上方「打印空白卷」纸面作答，做完后再切到「📄 整卷拍照改卷」拍照判分！
              </span>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmitExam}
                className="px-6 py-3 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-semibold"
              >
                {submitting ? "正在交卷判分中..." : "📬 交卷并 AI 整卷判分"}
              </button>
            </div>
          )}

          {/* 打印专用：参考答案与解析页（仅选「打印含答案卷」时出现） */}
          {printWithAnswers && (
            <div className="hidden print-only print-break-before pt-4 space-y-3">
              <h2 className="text-base font-bold text-slate-900 border-b border-slate-300 pb-2">
                《{activeExam.title}》参考答案与解析
              </h2>
              {activeExam.items.map((it) => (
                <div key={`ans-${it.q_no}`} className="text-xs space-y-1 print-avoid-break">
                  <div className="font-bold text-slate-900">
                    第 {it.q_no} 题答案：{it.standard_answer}
                  </div>
                  {it.solution_md && (
                    <div className="text-slate-700">
                      <MathMarkdown content={it.solution_md} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
