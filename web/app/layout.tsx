import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { PointsToast } from "@/components/PointsToast";
import "./globals.css";

export const metadata: Metadata = {
  title: "知行学伴 · 学生自主学习工作台",
  description: "面向全国小初高全学科的 AI 错题本、启发式讲题、举一反三与刻意练习工作台",
  manifest: "/manifest.json",
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#3B5BDB",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <head>
        <script
          src="https://ai-api.ailearning.top/api/analytics/sdk.js"
          data-app="student"
          defer
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  var isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (isLocal) {
    navigator.serviceWorker.getRegistrations().then(function (regs) { regs.forEach(function (r) { r.unregister(); }); });
    if (window.caches) { caches.keys().then(function (keys) { keys.forEach(function (k) { caches.delete(k); }); }); }
  } else {
    window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () {}); });
  }
}`,
          }}
        />
      </head>
      <body>
        {children}
        <PointsToast />
      </body>
    </html>
  );
}
