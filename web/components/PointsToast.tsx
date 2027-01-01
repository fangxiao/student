"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

interface PointsToastDetail {
  charged: number;
  balance: number | null;
}

export function PointsToast() {
  const [notice, setNotice] = useState<PointsToastDetail | null>(null);

  useEffect(() => {
    let timer: number | undefined;
    function onCharged(ev: Event) {
      const detail = (ev as CustomEvent<PointsToastDetail>).detail;
      if (!detail || !detail.charged) return;
      setNotice(detail);
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => setNotice(null), 4000);
    }
    window.addEventListener("zhixing:points-charged", onCharged);
    return () => {
      window.removeEventListener("zhixing:points-charged", onCharged);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  if (!notice) return null;

  return (
    <div className="no-print fixed bottom-20 md:bottom-6 right-4 z-50 animate-bounce-once">
      <Link
        href="/me#earn"
        onClick={() => setNotice(null)}
        className="flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-slate-900/95 text-white border border-amber-400/50 shadow-xl text-xs font-semibold hover:bg-slate-800 transition"
      >
        <span className="text-amber-300 text-sm">⚡</span>
        <span>
          本次消耗 <strong className="text-amber-300">-{notice.charged} 积分</strong>
          {notice.balance !== null && (
            <span className="text-slate-300 ml-1.5">· 剩余 {notice.balance} 分</span>
          )}
        </span>
      </Link>
    </div>
  );
}
