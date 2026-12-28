"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

interface VoiceInputButtonProps {
  /** 识别出的文字片段回调（追加到输入框） */
  onTranscript: (text: string) => void;
  /** 浏览器不支持 Web Speech API 时的录音上传兜底回调（用于直接走平台多模态 audios） */
  onAudioUploaded?: (audioUrl: string) => void;
  onError?: (msg: string) => void;
  lang?: "zh-CN" | "en-GB" | "en-US";
  disabled?: boolean;
  compact?: boolean;
  title?: string;
}

export function VoiceInputButton({
  onTranscript,
  onAudioUploaded,
  onError,
  lang = "zh-CN",
  disabled = false,
  compact = false,
  title = "点击语音输入，再点一次结束",
}: VoiceInputButtonProps) {
  const [listening, setListening] = useState(false);
  const [uploading, setUploading] = useState(false);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  function stopListening() {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
      setListening(false);
      return;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
  }

  async function startAudioFallbackRecording() {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      onError?.("当前设备不支持麦克风录音");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];
      const mimeType =
        typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        setListening(false);

        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size < 256) return;
        setUploading(true);
        try {
          const ext = blob.type.includes("mp4") || blob.type.includes("m4a") ? "m4a" : "webm";
          // 优先走平台统一 ASR（SenseVoiceSmall / Whisper 容灾），直接转文字回填任意输入框
          const asrForm = new FormData();
          asrForm.append("file", blob, `voice-query.${ext}`);
          asrForm.append("lang", lang.startsWith("en") ? "en" : "zh");
          try {
            const asr = await apiFetch<{ text: string }>("/api/audio/asr", {
              method: "POST",
              body: asrForm,
            });
            if (asr.text && asr.text.trim()) {
              onTranscript(asr.text.trim());
              return;
            }
          } catch {
            // ASR 暂不可用且调用方支持多模态音频直传时，降级上传原始音频
          }

          if (onAudioUploaded) {
            const upForm = new FormData();
            upForm.append("file", blob, `voice-query.${ext}`);
            const up = await apiFetch<{ url: string }>("/api/files/upload", {
              method: "POST",
              body: upForm,
            });
            onAudioUploaded(up.url);
          } else {
            onError?.("未识别到清晰语音，请靠近麦克风重试");
          }
        } catch {
          onError?.("语音识别失败，请重试");
        } finally {
          setUploading(false);
        }
      };

      recorder.start();
      setListening(true);
    } catch {
      onError?.("无法访问麦克风，请在浏览器中允许麦克风权限");
    }
  }

  function handleToggle() {
    if (disabled || uploading) return;
    if (listening) {
      stopListening();
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      void startAudioFallbackRecording();
      return;
    }

    try {
      const rec = new Ctor();
      rec.lang = lang;
      rec.continuous = true;
      rec.interimResults = false;

      rec.onresult = (event) => {
        let finalText = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          if (res?.isFinal && res[0]?.transcript) {
            finalText += res[0].transcript;
          }
        }
        const cleaned = finalText.trim();
        if (cleaned) {
          onTranscript(cleaned);
        }
      };

      rec.onerror = (ev) => {
        const code = ev?.error || "";
        recognitionRef.current = null;
        setListening(false);
        if (code === "not-allowed" || code === "service-not-allowed") {
          onError?.("未获得麦克风权限，请在浏览器地址栏允许麦克风访问");
        } else if (code === "no-speech") {
          // 没检测到说话，静默结束即可
        } else {
          void startAudioFallbackRecording();
        }
      };

      rec.onend = () => {
        recognitionRef.current = null;
        setListening(false);
      };

      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      void startAudioFallbackRecording();
    }
  }

  return (
    <button
      type="button"
      disabled={disabled || uploading}
      onClick={handleToggle}
      title={title}
      className={`inline-flex items-center justify-center gap-1 rounded-xl border text-xs font-medium transition shrink-0 ${
        compact ? "px-2.5 py-1.5" : "px-3 py-2"
      } ${
        listening
          ? "bg-red-50 border-red-400 text-red-700 animate-pulse"
          : "bg-white border-slate-200 text-slate-700 hover:bg-brand-50 hover:border-brand-300 hover:text-brand-700"
      } disabled:opacity-50`}
    >
      <span>{uploading ? "⏳" : listening ? "⏹" : "🎙️"}</span>
      <span>{uploading ? "上传中..." : listening ? "停止语音" : compact ? "语音" : "语音输入"}</span>
    </button>
  );
}
