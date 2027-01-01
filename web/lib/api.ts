/** Student Workbench 前端 API 客户端（复用 agentplatform 双令牌）。 */

const TOKEN_KEY = "student_access_token";

export interface StudentProfile {
  id: string;
  platform_user_id: string;
  nickname: string;
  stage: "primary" | "middle" | "high";
  grade: number;
  region: string;
  school_system?: "6-3" | "5-4" | string;
  textbook_version: string;
  subject_editions?: Record<string, string>;
  subjects: string[];
  personal_kb_id?: string | null;
  created_at: string;
}

export interface QuotaInfo {
  daily_ai_limit: number;
  daily_ai_used: number;
  remaining: number;
  reset_date: string;
  tier: string;
}

export interface DueMistakePreview {
  id: string;
  subject: string;
  sub_topic?: string | null;
  stem_preview: string;
  error_type: string;
  review_stage: number;
}

export interface TodayTaskPreview {
  id: string;
  plan_id: string;
  subject: string;
  task_type: string;
  target_href?: string;
  title: string;
  status: string;
}

export interface DueCardPreview {
  id: string;
  subject: string;
  card_type: string;
  unit_tag?: string | null;
  front_preview: string;
  review_stage: number;
}

export interface SubjectToolSpec {
  id: string;
  label: string;
  icon: string;
  href: string;
  description: string;
  available: boolean;
}

export interface SubjectCapability {
  subject: string;
  paradigm: string;
  snap_strategy: string;
  sub_error_tags: Record<string, string>;
  tools: SubjectToolSpec[];
}

export interface TodaySummary {
  profile: StudentProfile;
  quota: QuotaInfo;
  active_subject?: string | null;
  subject_due_counts?: Record<string, number>;
  due_mistakes_count: number;
  total_mistakes_count: number;
  due_cards_count: number;
  total_cards_count: number;
  today_tasks_total: number;
  today_tasks_done: number;
  due_mistakes: DueMistakePreview[];
  due_cards: DueCardPreview[];
  today_tasks: TodayTaskPreview[];
  subject_capabilities: SubjectCapability[];
}

export interface MemoryCardItem {
  id: string;
  student_profile_id: string;
  subject: string;
  card_type: "vocab" | "poem" | "dictation" | "formula" | "flashcard";
  knowledge_node_id?: string | null;
  unit_tag?: string | null;
  front_md: string;
  back_md: string;
  payload: Record<string, unknown>;
  source_type: string;
  mastery_level: number;
  review_stage: number;
  next_review_at?: string | null;
  is_due: boolean;
  created_at: string;
}

export interface PresetCardPack {
  pack_id: string;
  title: string;
  stage: string;
  subject: string;
  card_type: string;
  unit_tag: string;
  description: string;
  card_count: number;
}

export interface ImportCardsResult {
  imported_count: number;
  skipped_count: number;
  cards: MemoryCardItem[];
}

export interface CardReviewResult {
  card: MemoryCardItem;
  passed: boolean;
  expected_answer?: string | null;
  recognized_text?: string | null;
}

export interface WordScoreItem {
  word: string;
  status: "good" | "warn" | "miss";
  score: number;
}

export interface AudioAttemptItem {
  id: string;
  subject: string;
  mode: string;
  memory_card_id?: string | null;
  reference_text: string;
  audio_file_id?: string | null;
  transcript_text?: string | null;
  overall_score: number;
  word_scores: WordScoreItem[];
  ai_feedback_md: string;
  created_at: string;
}

export interface ShadowingSample {
  id: string;
  stage: string;
  subject: string;
  title: string;
  reference_text: string;
  translation: string;
  focus_tip: string;
}

export interface EssayAnnotation {
  quote: string;
  type: "grammar" | "wording" | "highlight";
  comment: string;
  suggestion: string;
}

export interface EssayExtractedCard {
  front_md: string;
  back_md: string;
  card_type: "vocab" | "flashcard";
}

export interface EssaySubmissionItem {
  id: string;
  subject: "语文" | "英语";
  title: string;
  prompt_text: string;
  content_text: string;
  draft_image_file_id?: string | null;
  score: number;
  max_score: number;
  rubric_scores: Record<string, number | string>;
  annotations: EssayAnnotation[];
  polished_md: string;
  extracted_cards: EssayExtractedCard[];
  kb_synced: boolean;
  created_at: string;
}

export interface MistakeItem {
  id: string;
  student_profile_id: string;
  subject: string;
  knowledge_node_id?: string | null;
  knowledge_name?: string | null;
  sub_topic?: string | null;
  source_type: string;
  image_file_id?: string | null;
  stem_md: string;
  analysis_md: string;
  summary_tip: string;
  error_type: string;
  difficulty: number;
  mastery_level: number;
  review_stage: number;
  next_review_at?: string | null;
  is_due: boolean;
  kb_synced: boolean;
  created_at: string;
}

export interface PracticeItem {
  id: string;
  question_id: string;
  origin_mistake_id?: string | null;
  subject: string;
  variant_type: string;
  question_type: string;
  stem_md: string;
  options?: { key: string; text: string }[] | null;
  verified: boolean;
  tip_reminder?: string | null;
  user_answer?: { answer_key?: string; answer_text?: string } | null;
  draft_image_file_id?: string | null;
  is_correct?: boolean | null;
  score?: number | null;
  error_step?: string | null;
  error_type?: string | null;
  ai_feedback_md?: string | null;
  solution_md?: string | null;
  saved_mistake_id?: string | null;
  reported_bad?: boolean;
  graded_at?: string | null;
}

export interface PracticeSession {
  id: string;
  mode: string;
  subject: string;
  status: string;
  total_count: number;
  correct_count: number;
  started_at: string;
  completed_at?: string | null;
  items: PracticeItem[];
}

export interface CompletePracticeResult {
  session_id: string;
  total_count: number;
  correct_count: number;
  accuracy: number;
  mistake_updates: {
    mistake_id: string;
    stem_preview: string;
    passed: boolean;
    new_stage: number;
    new_mastery: number;
    next_review_at?: string | null;
  }[];
}

export interface WeakPoint {
  knowledge_node_id?: string | null;
  subject: string;
  name: string;
  mistake_count: number;
  mastery_pct: number;
}

export interface PlanTask {
  id: string;
  plan_id: string;
  day_index: number;
  scheduled_date: string;
  knowledge_node_id?: string | null;
  task_type: string;
  target_href?: string;
  title: string;
  status: string;
  completed_at?: string | null;
}

export interface StudyPlan {
  id: string;
  subject: string;
  title: string;
  goal_desc: string;
  start_date: string;
  end_date: string;
  status: string;
  tasks: PlanTask[];
}

export interface KbDocument {
  id: string;
  title: string;
  status: string;
  created_at?: string | null;
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) {
    window.localStorage.setItem(TOKEN_KEY, token);
  } else {
    window.localStorage.removeItem(TOKEN_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let inflightRefresh: Promise<string | null> | null = null;

/** 单飞刷新访问令牌（30 天滑动 Cookie 续期，防并发刷新触发令牌族吊销）。 */
export async function tryRefreshToken(): Promise<string | null> {
  if (inflightRefresh) return inflightRefresh;
  inflightRefresh = (async () => {
    try {
      const res = await fetch("/api/auth/refresh", {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) return null;
      const data = await res.json();
      const token = data.access_token || data.token || null;
      if (token) setToken(token);
      return token;
    } catch {
      return null;
    } finally {
      inflightRefresh = null;
    }
  })();
  return inflightRefresh;
}

/** 页面初始化检查登录态：本地无 token 时自动尝试用 30 天 refresh cookie 静默恢复。 */
export async function ensureAuthenticated(): Promise<boolean> {
  if (getToken()) return true;
  const refreshed = await tryRefreshToken();
  return Boolean(refreshed);
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  retryOn401 = true
): Promise<T> {
  const token = getToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: "include",
  });

  if (typeof window !== "undefined") {
    const chargedRaw = res.headers.get("X-Points-Charged");
    const charged = chargedRaw ? Number(chargedRaw) : 0;
    if (Number.isFinite(charged) && charged > 0) {
      const balRaw = res.headers.get("X-Points-Balance");
      const balance = balRaw !== null && balRaw !== "" ? Number(balRaw) : null;
      window.dispatchEvent(
        new CustomEvent("zhixing:points-charged", {
          detail: { charged, balance: balance !== null && Number.isFinite(balance) ? balance : null },
        })
      );
    }
  }

  if (res.status === 401 && retryOn401) {
    const refreshed = await tryRefreshToken();
    if (refreshed) {
      return apiFetch<T>(path, options, false);
    }
    setToken(null);
  }

  if (!res.ok) {
    let code = "http_error";
    let message = `请求失败 (${res.status})`;
    try {
      const err = await res.json();
      code = err?.error?.code || err?.detail?.code || code;
      message = err?.error?.message || err?.detail?.message || err?.detail || message;
    } catch {
      // ignore json parse error
    }
    throw new ApiError(res.status, code, message);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export interface DemoAccount {
  id: string;
  label: string;
  desc: string;
}

export const listDemoAccounts = () =>
  apiFetch<DemoAccount[]>("/api/auth/demo-accounts", {}, false);

export async function demoLoginAccount(accountId: string): Promise<string> {
  const data = await apiFetch<{ token?: string; access_token?: string }>(
    "/api/auth/demo-login",
    {
      method: "POST",
      body: JSON.stringify({ account_id: accountId }),
    },
    false
  );
  const token = data.access_token || data.token;
  if (!token) throw new ApiError(500, "missing_token", "演示登录响应缺少访问令牌");
  setToken(token);
  return token;
}

export async function loginAccount(email: string, password: string): Promise<string> {
  const data = await apiFetch<{ token?: string; access_token?: string }>(
    "/api/auth/login",
    {
      method: "POST",
      body: JSON.stringify({ email, password }),
    },
    false
  );
  const token = data.access_token || data.token;
  if (!token) throw new ApiError(500, "missing_token", "登录响应缺少访问令牌");
  setToken(token);
  return token;
}

export async function registerAccount(
  email: string,
  password: string,
  inviteCode?: string
): Promise<void> {
  await apiFetch(
    "/api/auth/register",
    {
      method: "POST",
      body: JSON.stringify({
        email,
        password,
        ...(inviteCode ? { invite_code: inviteCode } : {}),
      }),
    },
    false
  );
}

export async function logoutAccount(): Promise<void> {
  try {
    await apiFetch("/api/auth/logout", { method: "POST" }, false);
  } catch {
    // ignore
  } finally {
    setToken(null);
    clearTodayDashboardCache();
  }
}

export const getMyProfile = () => apiFetch<StudentProfile | null>("/api/profile/me");
export const createProfile = (payload: {
  nickname: string;
  stage: "primary" | "middle" | "high";
  grade: number;
  region: string;
  school_system?: "6-3" | "5-4";
  textbook_version: string;
  subject_editions?: Record<string, string>;
  subjects: string[];
}) =>
  apiFetch<StudentProfile>("/api/profile", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const updateMyProfile = async (payload: {
  nickname?: string;
  stage?: "primary" | "middle" | "high";
  grade?: number;
  region?: string;
  school_system?: "6-3" | "5-4";
  textbook_version?: string;
  subject_editions?: Record<string, string>;
  subjects?: string[];
}) => {
  const res = await apiFetch<StudentProfile>("/api/profile/me", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  clearTodayDashboardCache();
  return res;
};

const DASH_CACHE_PREFIX = "student_dash_v1:";
const dashMemoryCache = new Map<string, TodaySummary>();

export function clearTodayDashboardCache(): void {
  dashMemoryCache.clear();
  if (typeof window === "undefined") return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(DASH_CACHE_PREFIX)) keys.push(k);
    }
    keys.forEach((k) => window.sessionStorage.removeItem(k));
  } catch {
    // ignore storage errors
  }
}

export function getCachedTodayDashboard(subject?: string): TodaySummary | null {
  const key = subject || "default";
  const mem = dashMemoryCache.get(key);
  if (mem) return mem;
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(`${DASH_CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TodaySummary;
    dashMemoryCache.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function setCachedTodayDashboard(subjectKey: string, data: TodaySummary): void {
  dashMemoryCache.set(subjectKey, data);
  if (data.active_subject) {
    dashMemoryCache.set(data.active_subject, data);
  }
  if (typeof window === "undefined") return;
  try {
    const serialized = JSON.stringify(data);
    window.sessionStorage.setItem(`${DASH_CACHE_PREFIX}${subjectKey}`, serialized);
    if (data.active_subject && data.active_subject !== subjectKey) {
      window.sessionStorage.setItem(`${DASH_CACHE_PREFIX}${data.active_subject}`, serialized);
    }
  } catch {
    // ignore quota errors
  }
}

export const getTodayDashboard = async (subject?: string): Promise<TodaySummary> => {
  const qs = subject ? `?subject=${encodeURIComponent(subject)}` : "";
  const data = await apiFetch<TodaySummary>(`/api/dashboard/today${qs}`);
  setCachedTodayDashboard(subject || "default", data);
  return data;
};

export const listMistakes = (params?: {
  subject?: string;
  due_only?: boolean;
  error_type?: string;
}) => {
  const qs = new URLSearchParams();
  if (params?.subject && params.subject !== "all") qs.set("subject", params.subject);
  if (params?.due_only) qs.set("due_only", "true");
  if (params?.error_type) qs.set("error_type", params.error_type);
  const query = qs.toString();
  return apiFetch<MistakeItem[]>(`/api/mistakes${query ? `?${query}` : ""}`);
};

export const extractAndSaveMistake = (payload: {
  subject: string;
  problem_text: string;
  explanation_text: string;
  image_file_id?: string | null;
  platform_session_id?: string | null;
}) =>
  apiFetch<MistakeItem>("/api/mistakes/extract-and-save", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const deleteMistake = (id: string) =>
  apiFetch<void>(`/api/mistakes/${id}`, { method: "DELETE" });

export const createPracticeSession = (
  payload: {
    mode: "variant" | "review" | "topic_drill" | "plan_task";
    subject?: string;
    mistake_id?: string;
    knowledge_node_id?: string;
    plan_task_id?: string;
    variant_type?: "same_pattern" | "new_context" | "advanced";
    count?: number;
  },
  signal?: AbortSignal
) =>
  apiFetch<PracticeSession>("/api/practice/sessions", {
    method: "POST",
    body: JSON.stringify(payload),
    signal,
  });

export const getPracticeSession = (sid: string) =>
  apiFetch<PracticeSession>(`/api/practice/sessions/${sid}`);

export const gradePracticeItem = (
  sid: string,
  itemId: string,
  payload: {
    answer_key?: string;
    answer_text?: string;
    draft_image_file_id?: string;
    time_spent_sec?: number;
  }
) =>
  apiFetch<PracticeItem>(`/api/practice/sessions/${sid}/items/${itemId}/grade`, {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const completePracticeSession = (sid: string) =>
  apiFetch<CompletePracticeResult>(`/api/practice/sessions/${sid}/complete`, {
    method: "POST",
  });

export const savePracticeItemToMistake = (sid: string, itemId: string) =>
  apiFetch<{ mistake_id: string; already_saved: boolean }>(
    `/api/practice/sessions/${sid}/items/${itemId}/save-mistake`,
    { method: "POST" }
  );

export const reportPracticeItemError = (sid: string, itemId: string, reason = "题目或标准答案有误") =>
  apiFetch<{ reported: boolean; question_id: string }>(
    `/api/practice/sessions/${sid}/items/${itemId}/report`,
    { method: "POST", body: JSON.stringify({ reason }) }
  );

export const getWeakPoints = () => apiFetch<WeakPoint[]>("/api/plans/weak-points");
export const listStudyPlans = () => apiFetch<StudyPlan[]>("/api/plans");
export const generateStudyPlan = (payload: { subject: string; goal: string; days: number }) =>
  apiFetch<StudyPlan>("/api/plans/generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
export const updatePlanTaskStatus = (taskId: string, status: "todo" | "done" | "skipped") =>
  apiFetch<PlanTask>(`/api/plans/tasks/${taskId}`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });

export const updateStudyPlan = (
  planId: string,
  payload: { title?: string; status?: "active" | "completed" | "archived" }
) =>
  apiFetch<StudyPlan>(`/api/plans/${planId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });

export const deleteStudyPlan = (planId: string) =>
  apiFetch<void>(`/api/plans/${planId}`, { method: "DELETE" });

export const deletePlanTask = (taskId: string) =>
  apiFetch<void>(`/api/plans/tasks/${taskId}`, { method: "DELETE" });

export const deleteKbDocument = (docId: string) =>
  apiFetch<void>(`/api/plans/kb/documents/${encodeURIComponent(docId)}`, {
    method: "DELETE",
  });
export const listKbDocuments = () => apiFetch<KbDocument[]>("/api/plans/kb/documents");
export const uploadKbDocument = (file: File) => {
  const form = new FormData();
  form.append("file", file);
  return apiFetch("/api/plans/kb/upload", { method: "POST", body: form });
};

export const uploadMediaFile = (file: File) => {
  const form = new FormData();
  form.append("file", file);
  return apiFetch<{ id?: string; url?: string; file_url?: string }>("/api/files/upload", {
    method: "POST",
    body: form,
  });
};

export const listMemoryCards = (params?: {
  subject?: string;
  card_type?: string;
  unit_tag?: string;
  due_only?: boolean;
  q?: string;
  mastery_filter?: "new" | "learning" | "mastered";
}) => {
  const qs = new URLSearchParams();
  if (params?.subject && params.subject !== "all") qs.set("subject", params.subject);
  if (params?.card_type && params.card_type !== "all") qs.set("card_type", params.card_type);
  if (params?.unit_tag) qs.set("unit_tag", params.unit_tag);
  if (params?.due_only) qs.set("due_only", "true");
  if (params?.q) qs.set("q", params.q);
  if (params?.mastery_filter) qs.set("mastery_filter", params.mastery_filter);
  const query = qs.toString();
  return apiFetch<MemoryCardItem[]>(`/api/cards${query ? `?${query}` : ""}`);
};

export const updateMemoryCard = (
  cardId: string,
  payload: { front_md?: string; back_md?: string; unit_tag?: string | null }
) =>
  apiFetch<MemoryCardItem>(`/api/cards/${cardId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });

export const createMemoryCard = (payload: {
  subject: string;
  card_type: MemoryCardItem["card_type"];
  unit_tag?: string;
  front_md: string;
  back_md: string;
  payload?: Record<string, unknown>;
}) =>
  apiFetch<MemoryCardItem>("/api/cards", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const listPresetCardPacks = (params?: { stage?: string; subject?: string }) => {
  const qs = new URLSearchParams();
  if (params?.stage) qs.set("stage", params.stage);
  if (params?.subject && params.subject !== "all") qs.set("subject", params.subject);
  const query = qs.toString();
  return apiFetch<PresetCardPack[]>(`/api/cards/presets${query ? `?${query}` : ""}`);
};

export const importPresetCardPack = (packId: string) =>
  apiFetch<ImportCardsResult>(`/api/cards/presets/${packId}/import`, { method: "POST" });

export const importCardsFromMedia = (payload: {
  subject: string;
  card_type: MemoryCardItem["card_type"];
  unit_tag?: string;
  source_text?: string;
  image_file_id?: string | null;
  max_cards?: number;
}) =>
  apiFetch<ImportCardsResult>("/api/cards/import-from-media", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const reviewMemoryCard = (
  cardId: string,
  payload: {
    result?: "remembered" | "fuzzy" | "forgot";
    typed_answer?: string;
    handwriting_image_url?: string;
  }
) =>
  apiFetch<CardReviewResult>(`/api/cards/${cardId}/review`, {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const deleteMemoryCard = (cardId: string) =>
  apiFetch<void>(`/api/cards/${cardId}`, { method: "DELETE" });

export const listShadowingSamples = (params?: { stage?: string; subject?: string }) => {
  const qs = new URLSearchParams();
  if (params?.stage) qs.set("stage", params.stage);
  if (params?.subject && params.subject !== "all") qs.set("subject", params.subject);
  const query = qs.toString();
  return apiFetch<ShadowingSample[]>(`/api/audio/samples${query ? `?${query}` : ""}`);
};

export const listAudioAttempts = (params?: { subject?: string; mode?: string }) => {
  const qs = new URLSearchParams();
  if (params?.subject && params.subject !== "all") qs.set("subject", params.subject);
  if (params?.mode && params.mode !== "all") qs.set("mode", params.mode);
  const query = qs.toString();
  return apiFetch<AudioAttemptItem[]>(`/api/audio/attempts${query ? `?${query}` : ""}`);
};

export const evaluateShadowing = (payload: {
  subject?: string;
  mode?: "shadowing" | "dictation" | "recitation";
  reference_text: string;
  audio_file_id?: string | null;
  memory_card_id?: string | null;
  transcript_hint?: string | null;
}) =>
  apiFetch<AudioAttemptItem>("/api/audio/shadowing/evaluate", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const listEssays = (subject?: string) => {
  const qs = subject && subject !== "all" ? `?subject=${encodeURIComponent(subject)}` : "";
  return apiFetch<EssaySubmissionItem[]>(`/api/essays${qs}`);
};

export const gradeEssay = (payload: {
  subject: "语文" | "英语";
  title: string;
  prompt_text?: string;
  content_text?: string;
  draft_image_file_id?: string | null;
  max_score?: number;
}) =>
  apiFetch<EssaySubmissionItem>("/api/essays/grade", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const collectEssayCards = (essayId: string) =>
  apiFetch<{ imported_count: number; skipped_count: number }>(
    `/api/essays/${essayId}/collect-cards`,
    { method: "POST" }
  );

export interface ExamItem {
  q_no: string;
  question_type: string;
  stem: string;
  options?: { key: string; text: string }[] | null;
  student_answer: string;
  draft_image_url?: string | null;
  standard_answer: string;
  solution_md?: string;
  status: "unanswered" | "correct" | "partial" | "wrong" | string;
  is_correct: boolean;
  score: number;
  max_score: number;
  comment: string;
  error_type?: string | null;
  verified_by_decide?: boolean;
  saved_mistake_id?: string | null;
}

export interface ExamKnowledgeNode {
  id: string;
  code: string;
  name: string;
  level: number;
  mistake_count: number;
  is_weak: boolean;
}

export interface ExamSubmissionItem {
  id: string;
  subject: string;
  title: string;
  image_urls: string[];
  total_score: number;
  max_score: number;
  correct_count: number;
  total_questions: number;
  items: ExamItem[];
  summary_md: string;
  created_at: string;
}

export interface ImportExamMistakesResult {
  imported_count: number;
  skipped_count: number;
  exam: ExamSubmissionItem;
}

export const listExams = (subject?: string) => {
  const qs = subject && subject !== "all" ? `?subject=${encodeURIComponent(subject)}` : "";
  return apiFetch<ExamSubmissionItem[]>(`/api/exams${qs}`);
};

export const gradeExam = (payload: {
  subject: string;
  title?: string;
  image_urls: string[];
}) =>
  apiFetch<ExamSubmissionItem>("/api/exams/grade", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const importExamMistakes = (examId: string, qNos: string[] = []) =>
  apiFetch<ImportExamMistakesResult>(`/api/exams/${examId}/import-mistakes`, {
    method: "POST",
    body: JSON.stringify({ q_nos: qNos }),
  });

export const listExamKnowledgeNodes = (subject: string) =>
  apiFetch<ExamKnowledgeNode[]>(
    `/api/exams/knowledge-nodes?subject=${encodeURIComponent(subject)}`
  );

export const generateMockExam = (payload: {
  subject: string;
  scope_mode: "semester" | "knowledge" | "mistakes";
  semester?: "first_term" | "second_term" | "midterm" | "final" | "unit";
  knowledge_node_ids?: string[];
  custom_topic?: string;
  difficulty?: "basic" | "standard" | "advanced";
  paper_size?: "quiz_5" | "unit_10";
}) =>
  apiFetch<ExamSubmissionItem>("/api/exams/generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const submitMockExam = (
  examId: string,
  answers: Array<{
    q_no: string;
    answer_key?: string;
    answer_text?: string;
    draft_image_url?: string;
  }>
) =>
  apiFetch<ExamSubmissionItem>(`/api/exams/${examId}/submit`, {
    method: "POST",
    body: JSON.stringify({ answers }),
  });

export const deleteExam = (examId: string) =>
  apiFetch<void>(`/api/exams/${examId}`, { method: "DELETE" });

export const deleteEssay = (essayId: string) =>
  apiFetch<void>(`/api/essays/${essayId}`, { method: "DELETE" });

export interface SnapHistoryItem {
  id: string;
  session_id: string;
  subject: string;
  title: string;
  image_urls: string[];
  messages: Array<{
    role: "user" | "assistant";
    content: string;
    mode?: string | null;
    images?: string[];
  }>;
  created_at: string;
  updated_at: string;
}

export const listSnapSessions = (subject?: string) => {
  const qs = subject && subject !== "all" ? `?subject=${encodeURIComponent(subject)}` : "";
  return apiFetch<SnapHistoryItem[]>(`/api/snap/sessions${qs}`);
};

export const getSnapSession = (sessionId: string) =>
  apiFetch<SnapHistoryItem>(`/api/snap/sessions/${encodeURIComponent(sessionId)}`);

export const saveSnapMessages = (
  sessionId: string,
  payload: {
    title?: string;
    image_urls?: string[];
    messages: Array<{
      role: "user" | "assistant";
      content: string;
      mode?: string | null;
      images?: string[];
    }>;
  }
) =>
  apiFetch<SnapHistoryItem>(`/api/snap/sessions/${encodeURIComponent(sessionId)}/messages`, {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const deleteSnapSession = (sessionId: string) =>
  apiFetch<void>(`/api/snap/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" });

export interface LearningInsights {
  streak_days: number;
  active_days_14d: number;
  total_mistakes: number;
  mastered_mistakes: number;
  total_cards: number;
  mastered_cards: number;
  total_practice_sessions: number;
  total_exams: number;
  total_essays: number;
  total_audio_attempts: number;
  error_type_breakdown: Record<string, number>;
  daily_trend: Array<{
    date: string;
    label: string;
    mistakes_added: number;
    practice_count: number;
    ai_calls: number;
  }>;
  subject_mastery: Array<{
    subject: string;
    total_mistakes: number;
    mastered_mistakes: number;
    due_mistakes: number;
    total_cards: number;
    mastered_cards: number;
    exam_count: number;
    avg_exam_score_pct?: number | null;
  }>;
  weak_nodes: Array<{
    knowledge_node_id?: string | null;
    subject: string;
    name: string;
    mistake_count: number;
    mastery_pct: number;
  }>;
}

export const getLearningInsights = (days = 14) =>
  apiFetch<LearningInsights>(`/api/dashboard/insights?days=${days}`);

export interface PointsBalance {
  app_id?: string;
  balance: number;
  lifetime_earned?: number;
  today_earned: number;
  today_earn_limit: number;
  today_redeemed: number;
  today_redeem_limit: number;
  daily_checkin_bonus?: number;
  daily_checkin_claimed?: boolean;
}

export interface PointsLedgerItem {
  id?: string;
  app_id?: string;
  direction?: string;
  event_type?: string;
  reward_type?: string;
  amount: number;
  balance_after?: number;
  created_at?: string;
  meta?: Record<string, unknown>;
}

export const getPointsBalance = () =>
  apiFetch<PointsBalance>("/api/points/balance");

export const claimDailyCheckin = () =>
  apiFetch<{
    balance: number;
    bonus?: number;
    daily_checkin_bonus?: number;
    already_claimed?: boolean;
    daily_checkin_claimed?: boolean;
  }>("/api/points/daily-checkin", { method: "POST" });

export interface PointsTaskItem {
  event_type: string;
  title: string;
  description?: string;
  reward: number;
  daily_limit?: number;
  done_count?: number;
  completed?: boolean;
  target_path?: string;
}

export const getPointsTasks = () =>
  apiFetch<PointsTaskItem[] | { tasks?: PointsTaskItem[]; items?: PointsTaskItem[] }>(
    "/api/points/tasks"
  );

export const getPointsLedger = (limit = 20, appOnly = true) =>
  apiFetch<PointsLedgerItem[] | { items?: PointsLedgerItem[] }>(
    `/api/points/ledger?limit=${limit}&app_only=${appOnly ? "true" : "false"}`
  );

export type ArcadeGameId =
  | "math_tower"
  | "hanzi_builder"
  | "word_builder"
  | "circuit_keeper"
  | "atom_balancer"
  | "gene_garden"
  | "history_order"
  | "climate_detective"
  | "law_court";

export const claimArcadeReward = (payload: {
  run_id: string;
  game?: ArcadeGameId;
  grade: number;
  level: number;
  stars: number;
  used_hint: boolean;
}) =>
  apiFetch<{ amount: number; balance?: number; idempotent?: boolean }>(
    "/api/arcade/reward",
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );

export const redeemExtraQuota = (payload?: {
  quantity?: number;
  source?: string;
  idempotency_key?: string;
}) =>
  apiFetch<{
    redeemed: number;
    cost: number;
    idempotent: boolean;
    balance?: number | null;
    quota: QuotaInfo;
  }>("/api/profile/redeem-quota", {
    method: "POST",
    body: JSON.stringify({
      quantity: payload?.quantity ?? 1,
      source: payload?.source ?? "arcade_result",
      idempotency_key: payload?.idempotency_key,
    }),
  });
