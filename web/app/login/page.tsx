"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  ApiError,
  demoLoginAccount,
  getMyProfile,
  listDemoAccounts,
  loginAccount,
  registerAccount,
  type DemoAccount,
} from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [demoLoadingId, setDemoLoadingId] = useState<string | null>(null);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    listDemoAccounts()
      .then(setDemoAccounts)
      .catch(() => {});
  }, []);

  async function handleDemoLogin(accountId: string) {
    setError(null);
    setNotice(null);
    setDemoLoadingId(accountId);
    try {
      await demoLoginAccount(accountId);
      const profile = await getMyProfile();
      router.replace(profile ? "/" : "/onboarding");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "演示登录失败，请稍后重试");
    } finally {
      setDemoLoadingId(null);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const rawAccount = email.trim().toLowerCase();
      const normalizedEmail = rawAccount.includes("@") ? rawAccount : `${rawAccount}@163.com`;
      const cleanPassword = password.trim();
      if (mode === "register") {
        await registerAccount(normalizedEmail, cleanPassword, inviteCode.trim() || undefined);
        setNotice("注册成功！如平台开启邮箱验证，请先验证邮箱后再登录。");
        setMode("login");
      } else {
        await loginAccount(normalizedEmail, cleanPassword);
        const profile = await getMyProfile();
        router.replace(profile ? "/" : "/onboarding");
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("网络请求失败，请检查后端服务是否已启动");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#F6F8FB]">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 md:p-8 shadow-sm">
        <div className="flex items-center gap-3 mb-5">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-brand-600 to-brand-500 text-white font-bold grid place-items-center text-xl">
            学
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">知行学伴</h1>
            <p className="text-xs text-slate-500">K12 自主学习工作台 · 拍题讲题 / 错题本 / 举一反三</p>
          </div>
        </div>

        {/* 一键免密演示体验 */}
        {demoAccounts.length > 0 && (
          <div className="mb-5 p-3.5 rounded-2xl bg-brand-50/70 border border-brand-100">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-bold text-brand-700">⚡ 一键免密体验（先试用再注册）</span>
              <span className="text-[11px] text-brand-600/80">免输密码</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {demoAccounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  disabled={demoLoadingId !== null || loading}
                  onClick={() => handleDemoLogin(acc.id)}
                  className="px-2 py-2.5 rounded-xl bg-white hover:bg-brand-600 hover:text-white border border-brand-200/80 text-slate-800 transition flex flex-col items-center gap-0.5 disabled:opacity-60 shadow-sm"
                >
                  <span className="text-xs font-bold">
                    {demoLoadingId === acc.id ? "进入中..." : acc.label}
                  </span>
                  <span className="text-[10px] opacity-75">{acc.desc}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="relative flex items-center justify-center mb-4">
          <div className="border-t border-slate-200 w-full" />
          <span className="bg-white px-2.5 text-[11px] text-slate-400 shrink-0">
            或使用自己的账号登录 / 注册
          </span>
          <div className="border-t border-slate-200 w-full" />
        </div>

        <div className="flex bg-slate-100 p-1 rounded-xl mb-5 text-sm">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            className={`flex-1 py-2 rounded-lg font-semibold transition ${
              mode === "login" ? "bg-white text-brand-600 shadow-sm" : "text-slate-600"
            }`}
          >
            登录
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError(null);
            }}
            className={`flex-1 py-2 rounded-lg font-semibold transition ${
              mode === "register" ? "bg-white text-brand-600 shadow-sm" : "text-slate-600"
            }`}
          >
            注册账号
          </button>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs">
            {error}
          </div>
        )}
        {notice && (
          <div className="mb-4 p-3 rounded-xl bg-green-50 border border-green-200 text-green-700 text-xs">
            {notice}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              学号 / 邮箱
            </label>
            <input
              type="text"
              required
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="输入学号（如 stu01）或完整邮箱"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-brand-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">密码</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="请输入密码"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-brand-600"
            />
          </div>

          {mode === "register" && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                内测邀请码（如平台开启）
              </label>
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="选填"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-brand-600"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-semibold text-sm transition"
          >
            {loading ? "处理中..." : mode === "login" ? "进入学习工作台" : "创建账号"}
          </button>
        </form>

        <p className="mt-5 text-[11px] text-center text-slate-400">
          与 AgentPlatform 共享统一账号体系，不采集真实姓名或学校等敏感隐私。
        </p>
      </div>
    </div>
  );
}
