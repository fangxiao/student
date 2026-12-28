/** 统一语音朗读工具：优先调用 agentplatform 神经语音 TTS（英式/美式/中文 + 缓存），失败无缝降级浏览器 speechSynthesis。 */

import { getToken } from "@/lib/api";

export type EnglishAccent = "en-GB" | "en-US";
export type SpeechLang = "en-GB" | "en-US" | "zh-CN";

const ACCENT_STORAGE_KEY = "student_english_accent";
const audioBlobCache = new Map<string, string>();
let activeAudioEl: HTMLAudioElement | null = null;
let playSeq = 0;

export function getSavedEnglishAccent(): EnglishAccent {
  if (typeof window === "undefined") return "en-GB";
  const saved = window.localStorage.getItem(ACCENT_STORAGE_KEY);
  return saved === "en-US" ? "en-US" : "en-GB";
}

export function saveEnglishAccent(accent: EnglishAccent): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(ACCENT_STORAGE_KEY, accent);
}

function stopCurrentPlayback(): void {
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
    } catch {
      // ignore
    }
    activeAudioEl = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

function pickBrowserVoice(lang: string): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;
  const normalized = lang.toLowerCase();
  const exact = voices.find((v) => v.lang.toLowerCase() === normalized);
  if (exact) return exact;
  const underscore = normalized.replace("-", "_");
  const exactAlt = voices.find((v) => v.lang.toLowerCase() === underscore);
  if (exactAlt) return exactAlt;
  const prefix = normalized.split("-")[0];
  return voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) || null;
}

function speakWithBrowserFallback(text: string, lang: SpeechLang, rate: number): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = lang;
  utter.rate = rate;
  const voice = pickBrowserVoice(lang);
  if (voice) utter.voice = voice;
  window.speechSynthesis.speak(utter);
}

async function speakWithPlatformTts(text: string, lang: SpeechLang, speed: number): Promise<void> {
  if (typeof window === "undefined" || !text.trim()) return;
  const seq = ++playSeq;
  stopCurrentPlayback();

  const cleanText = text.trim();
  const clampedSpeed = Math.max(0.5, Math.min(2.0, Number(speed.toFixed(2))));
  const cacheKey = `${lang}|${clampedSpeed}|${cleanText}`;

  const cachedUrl = audioBlobCache.get(cacheKey);
  if (cachedUrl) {
    const audio = new Audio(cachedUrl);
    activeAudioEl = audio;
    audio.play().catch(() => speakWithBrowserFallback(cleanText, lang, clampedSpeed));
    return;
  }

  const token = getToken();
  if (!token) {
    speakWithBrowserFallback(cleanText, lang, clampedSpeed);
    return;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch("/api/audio/tts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      credentials: "include",
      body: JSON.stringify({ text: cleanText, lang, speed: clampedSpeed }),
      signal: controller.signal,
    });
    if (seq !== playSeq) return;
    if (!res.ok) {
      speakWithBrowserFallback(cleanText, lang, clampedSpeed);
      return;
    }
    const blob = await res.blob();
    if (seq !== playSeq) return;
    const blobUrl = URL.createObjectURL(blob);
    if (audioBlobCache.size > 120) {
      const oldestKey = audioBlobCache.keys().next().value;
      if (oldestKey) {
        const oldUrl = audioBlobCache.get(oldestKey);
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        audioBlobCache.delete(oldestKey);
      }
    }
    audioBlobCache.set(cacheKey, blobUrl);
    const audio = new Audio(blobUrl);
    activeAudioEl = audio;
    await audio.play();
  } catch {
    if (seq === playSeq) {
      speakWithBrowserFallback(cleanText, lang, clampedSpeed);
    }
  } finally {
    window.clearTimeout(timer);
  }
}

export function speakEnglish(
  text: string,
  options?: { accent?: EnglishAccent; rate?: number }
): void {
  const accent = options?.accent ?? getSavedEnglishAccent();
  const speed = options?.rate ?? 1.0;
  void speakWithPlatformTts(text, accent, speed);
}

export function speakChinese(text: string, rate = 0.95): void {
  void speakWithPlatformTts(text, "zh-CN", rate);
}

export function stopSpeech(): void {
  playSeq += 1;
  stopCurrentPlayback();
}

export function speakBySubject(
  text: string,
  subject: string,
  options?: { accent?: EnglishAccent; rate?: number }
): void {
  if (subject === "英语") {
    speakEnglish(text, options);
    return;
  }
  speakChinese(text, options?.rate ?? 0.95);
}
