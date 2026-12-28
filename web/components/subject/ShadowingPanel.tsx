"use client";

import { useEffect, useRef, useState } from "react";
import { EnglishAccentToggle } from "@/components/EnglishAccentToggle";
import { MathMarkdown } from "@/components/MathMarkdown";
import {
  ApiError,
  evaluateShadowing,
  listAudioAttempts,
  listShadowingSamples,
  uploadMediaFile,
  type AudioAttemptItem,
  type ShadowingSample,
} from "@/lib/api";
import {
  getSavedEnglishAccent,
  saveEnglishAccent,
  speakEnglish,
  type EnglishAccent,
} from "@/lib/speech";

interface ShadowingPanelProps {
  onChanged?: () => void;
}

export function ShadowingPanel({ onChanged }: ShadowingPanelProps) {
  const [samples, setSamples] = useState<ShadowingSample[]>([]);
  const [attempts, setAttempts] = useState<AudioAttemptItem[]>([]);
  const [selectedSample, setSelectedSample] = useState<ShadowingSample | null>(null);
  const [accent, setAccent] = useState<EnglishAccent>("en-GB");
  const [customText, setCustomText] = useState("");
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [transcriptHint, setTranscriptHint] = useState("");
  const [evaluating, setEvaluating] = useState(false);
  const [result, setResult] = useState<AudioAttemptItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setAccent(getSavedEnglishAccent());
    listShadowingSamples({ subject: "英语" })
      .then((s) => {
        setSamples(s);
        if (s.length > 0) setSelectedSample(s[0]);
      })
      .catch(() => {});
    listAudioAttempts({ subject: "英语", mode: "shadowing" })
      .then(setAttempts)
      .catch(() => {});
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, [recordedUrl]);

  const activeReference = customText.trim() || selectedSample?.reference_text || "";

  async function startRecording() {
    setError(null);
    setResult(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("当前浏览器不支持麦克风录音，可使用下方文本核对模式。");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : "";
      const recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime })
        : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        setRecordedBlob(blob);
        if (recordedUrl) URL.revokeObjectURL(recordedUrl);
        setRecordedUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach((t) => t.stop());
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      setRecording(true);
      setRecordSec(0);
      timerRef.current = window.setInterval(() => setRecordSec((s) => s + 1), 1000);
    } catch {
      setError("无法访问麦克风，请检查浏览器录音权限。");
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
  }

  async function handleEvaluate() {
    if (!activeReference) return;
    if (!recordedBlob && !transcriptHint.trim()) {
      setError("请先录音跟读（或在下方输入文本）");
      return;
    }
    setEvaluating(true);
    setError(null);
    try {
      let audioUrl: string | null = null;
      if (recordedBlob) {
        const ext = recordedBlob.type.includes("mp4") ? "m4a" : "webm";
        const file = new File([recordedBlob], `shadowing.${ext}`, {
          type: recordedBlob.type || "audio/webm",
        });
        const uploaded = await uploadMediaFile(file);
        audioUrl = uploaded.url || uploaded.file_url || uploaded.id || null;
      }
      const res = await evaluateShadowing({
        subject: "英语",
        mode: "shadowing",
        reference_text: activeReference,
        audio_file_id: audioUrl,
        transcript_hint: transcriptHint.trim() || undefined,
      });
      setResult(res);
      setAttempts((prev) => [res, ...prev.slice(0, 14)]);
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "评测失败，请稍后重试");
    } finally {
      setEvaluating(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="space-y-3">
        <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
          <div className="font-bold text-xs text-slate-700">🎧 精选英语例句</div>
          {samples.map((s) => {
            const active = !customText.trim() && selectedSample?.id === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSelectedSample(s);
                  setCustomText("");
                  setResult(null);
                }}
                className={`w-full text-left p-2.5 rounded-xl border transition ${
                  active ? "border-brand-600 bg-brand-50/50" : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <div className="text-xs font-semibold text-slate-900">{s.title}</div>
                <div className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">
                  {s.reference_text}
                </div>
              </button>
            );
          })}
        </div>

        <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
          <div className="font-bold text-xs text-slate-700">📜 最近跟读记录</div>
          {attempts.length === 0 ? (
            <div className="text-xs text-slate-400 py-3 text-center">暂无记录</div>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {attempts.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setResult(a)}
                  className="w-full text-left p-2 rounded-lg border border-slate-200 hover:bg-slate-50 flex items-center justify-between gap-2"
                >
                  <span className="text-xs text-slate-700 truncate">{a.reference_text}</span>
                  <span className="px-2 py-0.5 rounded-full bg-brand-50 text-brand-700 text-[11px] font-bold shrink-0">
                    {a.overall_score}分
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="lg:col-span-2 space-y-4">
        <div className="rounded-xl border border-slate-200 p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <EnglishAccentToggle
              accent={accent}
              onChange={(next) => {
                setAccent(next);
                saveEnglishAccent(next);
              }}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => speakEnglish(activeReference, { accent, rate: 0.92 })}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
              >
                🔊 正常示范朗读
              </button>
              <button
                type="button"
                onClick={() => speakEnglish(activeReference, { accent, rate: 0.72 })}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
              >
                🐢 慢速示范
              </button>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
            <div className="text-base font-bold text-slate-900 leading-relaxed">
              {activeReference || "请选择例句或输入自定义英文句子"}
            </div>
            {selectedSample && !customText.trim() && (
              <>
                <div className="text-xs text-slate-500">{selectedSample.translation}</div>
                <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                  💡 发音要点：{selectedSample.focus_tip}
                </div>
              </>
            )}
          </div>

          <input
            type="text"
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            placeholder="或粘贴任意英文句子进行自定义跟读..."
            className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
          />

          {error && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            {!recording ? (
              <button
                type="button"
                onClick={startRecording}
                className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
              >
                🎙️ 开始录音跟读
              </button>
            ) : (
              <button
                type="button"
                onClick={stopRecording}
                className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-semibold animate-pulse"
              >
                ⏹️ 停止录音（{recordSec}s）
              </button>
            )}
            {recordedUrl && <audio controls src={recordedUrl} className="h-9 max-w-xs" />}
            <button
              type="button"
              disabled={evaluating || (!recordedBlob && !transcriptHint.trim())}
              onClick={handleEvaluate}
              className="ml-auto px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-40 text-white text-xs font-semibold"
            >
              {evaluating ? "AI 听音评测中..." : "✨ 提交 AI 听音打分"}
            </button>
          </div>

          <details className="text-xs text-slate-500">
            <summary className="cursor-pointer">无麦克风？输入跟读文本做快速核对</summary>
            <input
              type="text"
              value={transcriptHint}
              onChange={(e) => setTranscriptHint(e.target.value)}
              placeholder="输入你读出的英文..."
              className="mt-2 w-full px-3 py-2 rounded-xl border border-slate-200 text-sm text-slate-800"
            />
          </details>
        </div>

        {result && (
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-2xl font-extrabold text-brand-600">
                {result.overall_score}
                <span className="text-xs font-medium text-slate-400"> / 100</span>
              </div>
              <div className="flex gap-1.5 text-[11px]">
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700">准确</span>
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800">需加强</span>
                <span className="px-2 py-0.5 rounded bg-red-100 text-red-700">偏差</span>
              </div>
            </div>
            {result.word_scores.length > 0 && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap gap-1.5">
                {result.word_scores.map((ws, i) => (
                  <span
                    key={`${ws.word}-${i}`}
                    className={`px-2 py-0.5 rounded-lg text-sm font-semibold ${
                      ws.status === "good"
                        ? "bg-emerald-100 text-emerald-800"
                        : ws.status === "warn"
                          ? "bg-amber-100 text-amber-900"
                          : "bg-red-100 text-red-700 line-through"
                    }`}
                  >
                    {ws.word}
                  </span>
                ))}
              </div>
            )}
            <div className="p-3.5 rounded-xl bg-brand-50/50 border border-brand-200 space-y-1">
              <div className="text-xs font-bold text-brand-700">AI 纠音点评</div>
              <MathMarkdown content={result.ai_feedback_md} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
