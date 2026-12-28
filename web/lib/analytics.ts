/** 墨枢 AgentPlatform 统一用户行为分析 SDK 轻量封装（零依赖、容错静默）。 */

declare global {
  interface Window {
    apTrack?: {
      track?: (event: string, props?: Record<string, unknown>) => void;
      identify?: (userId: string) => void;
    };
  }
}

let lastIdentifiedUserId: string | null = null;

export function identifyAnalyticsUser(userId: string | null | undefined): void {
  if (typeof window === "undefined" || !userId) return;
  if (lastIdentifiedUserId === userId) return;
  try {
    if (window.apTrack?.identify) {
      window.apTrack.identify(userId);
      lastIdentifiedUserId = userId;
    }
  } catch {
    // 静默忽略埋点异常
  }
}

export function trackAnalyticsEvent(
  event: string,
  props?: Record<string, unknown>
): void {
  if (typeof window === "undefined") return;
  try {
    window.apTrack?.track?.(event, props);
  } catch {
    // 静默忽略埋点异常
  }
}
