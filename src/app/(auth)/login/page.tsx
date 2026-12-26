'use client';

import { Suspense, useState, useRef, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Mail, LogIn, ShieldCheck, RefreshCw } from 'lucide-react';
import { useDirectionalIcons } from '@/components/ui/directional-icons';
import { useAppStore } from '@/store';
import { VioraLogo } from '@/components/ui/VioraLogo';
import { landingRouteForRole } from '@/lib/route-permissions';
import type { User } from '@/types';

type Step = 'email' | 'code';

function LoginForm() {
  const { Back } = useDirectionalIcons();
  const router = useRouter();
  const searchParams = useSearchParams();
  const setCurrentUser = useAppStore((s) => s.setCurrentUser);

  // Pre-fill email when arriving from the users page (?email=...)
  const emailParam = searchParams.get('email');

  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState(emailParam ?? '');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [loadingAccount, setLoadingAccount] = useState('');
  // null = unknown (fail closed: panel hidden until we confirm dev mode is on).
  const [devMode, setDevMode] = useState<boolean | null>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);

  // Probe dev mode once on mount to decide whether the quick-demo panel shows.
  useEffect(() => {
    let alive = true;
    fetch('/api/auth/dev-mode')
      .then((r) => r.json())
      .then((d) => { if (alive) setDevMode(Boolean(d?.data?.devMode)); })
      .catch(() => { if (alive) setDevMode(false); });
    return () => { alive = false; };
  }, []);

  // Focus the code field automatically when we advance to it.
  useEffect(() => {
    if (step === 'code') {
      const t = setTimeout(() => codeInputRef.current?.focus(), 50);
      return () => clearTimeout(t);
    }
  }, [step]);

  /** Normalise the API user (which may carry nulls) into the store's User shape.
   *  adminRole/moduleAccess are carried through as-is (undefined for every
   *  non-admin role) — a prior version of this whitelist dropped them, which
   *  silently defeated the client-side RBAC gating in Sidebar/RouteGuard for
   *  every admin-team member (they'd always read as root-admin-unrestricted). */
  function toUser(raw: Record<string, unknown>): User {
    return {
      id: String(raw.id),
      name: String(raw.name),
      email: String(raw.email),
      phone: String(raw.phone ?? ''),
      role: raw.role as User['role'],
      adminRole: (raw.adminRole as User['adminRole']) ?? undefined,
      moduleAccess: (raw.moduleAccess as User['moduleAccess']) ?? undefined,
      avatar: (raw.avatar as string) ?? undefined,
      companyId: (raw.companyId as string) ?? undefined,
      createdAt: String(raw.createdAt),
      isActive: Boolean(raw.isActive),
    };
  }

  /** Step 1 — request an OTP for the entered email. */
  async function requestOtp(targetEmail: string) {
    const cleaned = targetEmail.trim().toLowerCase();
    if (!cleaned || loading) return;
    setLoading(true);
    setError('');
    setInfo('');
    setDevCode(null);
    try {
      const res = await fetch('/api/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleaned }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        if (data?.error === 'email_not_found') {
          setError('هذا البريد الإلكتروني غير مسجل في النظام');
        } else if (data?.error === 'email_not_configured') {
          setError('خدمة البريد غير مُهيّأة على الخادم — راجع إعدادات البريد في لوحة التحكم');
        } else if (data?.error === 'email_send_failed') {
          setError('تعذّر إرسال رمز التحقق عبر البريد. تحقّق من إعدادات خادم البريد ثم حاول مرة أخرى');
        } else {
          setError('تعذّر إرسال رمز التحقق، حاول مرة أخرى');
        }
        return;
      }
      setEmail(cleaned);
      setStep('code');
      setCode('');
      if (data.devMode) {
        // Dev mode: the feature is built but "inactive" — the code is fixed.
        const dc = String(data.devCode ?? '1234');
        setDevCode(dc);
        setInfo(`وضع التجربة: استخدم الرمز الثابت ${dc}`);
      } else {
        setInfo(`تم إرسال رمز التحقق إلى ${cleaned}`);
      }
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setLoading(false);
      setLoadingAccount('');
    }
  }

  /** Step 2 — verify the OTP and establish the session. */
  async function verifyOtp(targetEmail: string, otp: string) {
    const cleaned = targetEmail.trim().toLowerCase();
    const otpClean = otp.trim();
    if (!cleaned || !otpClean || loading) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleaned, code: otpClean }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        const map: Record<string, string> = {
          invalid_code: 'الرمز غير صالح',
          no_active_code: 'لا يوجد رمز فعّال، أعد الطلب',
          code_expired: 'انتهت صلاحية الرمز، أعد الطلب',
          too_many_attempts: 'محاولات كثيرة، أعد طلب رمز جديد',
          user_unavailable: 'الحساب غير متاح',
        };
        setError(map[data?.error as string] ?? 'تعذّر التحقق من الرمز');
        return;
      }
      // Success — sync the Zustand store then navigate to the role's home page.
      // A real OTP login always starts a fresh session, so drop any stale
      // "return to admin" stash left over from a previous impersonation.
      const authedUser = toUser(data.user);
      useAppStore.setState({ impersonatorAdmin: null });
      setCurrentUser(authedUser);
      router.push(landingRouteForRole(authedUser.role, authedUser.adminRole ?? null, authedUser.moduleAccess));
    } catch {
      setError('تعذّر الاتصال بالخادم');
    } finally {
      setLoading(false);
    }
  }

  function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    requestOtp(email);
  }

  function handleCodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    verifyOtp(email, code);
  }

  function handleDemoClick(demoEmail: string) {
    setLoadingAccount(demoEmail);
    setEmail(demoEmail);
    requestOtp(demoEmail);
  }

  function backToEmail() {
    setStep('email');
    setCode('');
    setError('');
    setInfo('');
    setDevCode(null);
  }

  const demoAccounts = [
    { email: 'admin@viora.sa', role: 'الإدارة الرئيسية', icon: '👑' },
    { email: 'operator@viora.sa', role: 'شركة التشغيل', icon: '⚙️' },
    { email: 'owner@viora.sa', role: 'المالك', icon: '🏠' },
    { email: 'cleaning.sup@viora.sa', role: 'مشرف النظافة', icon: '📋' },
    { email: 'tech@viora.sa', role: 'فني الصيانة', icon: '🔧' },
  ];

  return (
    <div className="min-h-screen flex">
      {/* Left side - Branding (desktop only) */}
      <div className="hidden lg:flex flex-1 bg-gradient-to-bl from-[var(--viora-primary)] to-[#1A1A1A] items-center justify-center p-12">
        <div className="max-w-md text-center">
          <div className="w-24 h-24 flex items-center justify-center mx-auto mb-6">
            <VioraLogo size={88} />
          </div>
          <h1 className="[font-family:var(--font-display)] text-4xl font-bold text-white tracking-[0.2em] mb-1">VIORA</h1>
          <p className="text-xs tracking-[0.35em] text-[#C49A6C] mb-5">SMART APARTMENT MANAGEMENT</p>
          <p className="text-xl text-white/80 mb-2">نظام إدارة العقارات</p>
          <p className="text-white/60 leading-relaxed">
            نظام رقمي متكامل لإدارة وتشغيل العقارات قصيرة الأجل والشقق المخدومة
          </p>
          <div className="grid grid-cols-2 gap-4 mt-12">
            <div className="bg-white/10 backdrop-blur rounded-xl p-4">
              <p className="text-2xl font-bold text-[#C49A6C]">١٢</p>
              <p className="text-sm text-white/70">خطوة تشغيلية</p>
            </div>
            <div className="bg-white/10 backdrop-blur rounded-xl p-4">
              <p className="text-2xl font-bold text-[#C49A6C]">٧</p>
              <p className="text-sm text-white/70">أدوار مختلفة</p>
            </div>
            <div className="bg-white/10 backdrop-blur rounded-xl p-4">
              <p className="text-2xl font-bold text-[#C49A6C]">٥</p>
              <p className="text-sm text-white/70">حالات للمهام</p>
            </div>
            <div className="bg-white/10 backdrop-blur rounded-xl p-4">
              <p className="text-2xl font-bold text-[#C49A6C]">٤</p>
              <p className="text-sm text-white/70">شركاء تشغيل</p>
            </div>
          </div>
        </div>
      </div>

      {/* Right side - Login Form */}
      <div className="flex-1 flex items-start lg:items-center justify-center p-6 pt-8 lg:p-8 bg-[#F7F4EF] overflow-y-auto">
        <div className="w-full max-w-md">
          {/* Back to homepage */}
          <div className="flex justify-end mb-3">
            <Link href="/" className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700">
              <Back size={16} /> العودة للرئيسية
            </Link>
          </div>

          {/* Mobile logo - compact */}
          <div className="lg:hidden text-center mb-4">
            <div className="w-14 h-14 flex items-center justify-center mx-auto mb-1">
              <VioraLogo size={52} />
            </div>
            <h1 className="[font-family:var(--font-display)] text-xl font-bold text-gray-900 tracking-[0.2em]">VIORA</h1>
            <p className="text-xs tracking-[0.3em] text-[#C49A6C]">SMART APARTMENT MANAGEMENT</p>
          </div>

          {/* ===== DEMO ACCOUNTS - quick sign-in (dev mode only) ===== */}
          {devMode === true && (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 mb-4">
            <p className="text-sm font-bold text-gray-800 text-center mb-1">دخول سريع</p>
            <p className="text-xs text-gray-400 text-center mb-3">اضغط على أي حساب لإرسال رمز التحقق</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {demoAccounts.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemoClick(account.email)}
                  className={`relative p-3 rounded-xl cursor-pointer transition-all text-center select-none border-2 border-gray-100 hover:border-[#C49A6C] active:scale-95 disabled:opacity-50 ${
                    loadingAccount === account.email ? 'bg-[var(--viora-primary)] text-white border-[var(--viora-primary)]' : 'bg-gray-50 hover:bg-gray-100'
                  }`}
                >
                  {loadingAccount === account.email ? (
                    <div className="flex flex-col items-center gap-1">
                      <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span className="text-xs">جارٍ الإرسال…</span>
                    </div>
                  ) : (
                    <>
                      <span className="text-2xl block mb-1">{account.icon}</span>
                      <span className="font-bold text-xs block text-gray-800">{account.role}</span>
                      <span className="text-xs text-gray-400 mt-0.5 block" dir="ltr">{account.email}</span>
                    </>
                  )}
                </button>
              ))}
            </div>
          </div>
          )}

          {/* ===== OTP LOGIN FORM ===== */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
            {step === 'email' ? (
              <>
                <div className="text-center mb-5">
                  <h2 className="text-base font-bold text-gray-900">تسجيل الدخول</h2>
                  <p className="text-xs text-gray-400 mt-1">أدخل بريدك الإلكتروني لإرسال رمز التحقق</p>
                </div>

                <form onSubmit={handleEmailSubmit} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">البريد الإلكتروني</label>
                    <div className="relative">
                      <Mail className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={18} />
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="admin@viora.sa"
                        dir="ltr"
                        className="w-full ps-10 pe-4 py-2.5 border border-gray-200 rounded-xl text-sm text-end focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50 focus:border-[#C49A6C]"
                      />
                    </div>
                  </div>

                  {error && (
                    <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 text-center">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 bg-[var(--viora-primary)] text-white rounded-xl font-medium hover:bg-[var(--viora-primary-dark)] transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {loading && !loadingAccount ? (
                      <>
                        <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>جارٍ الإرسال…</span>
                      </>
                    ) : (
                      <>
                        <Mail size={18} />
                        <span>إرسال رمز التحقق</span>
                      </>
                    )}
                  </button>
                </form>
              </>
            ) : (
              <>
                <div className="text-center mb-5">
                  <div className="w-12 h-12 bg-[#C49A6C]/15 rounded-xl flex items-center justify-center mx-auto mb-2">
                    <ShieldCheck className="text-[#C49A6C]" size={24} />
                  </div>
                  <h2 className="text-base font-bold text-gray-900">أدخل رمز التحقق</h2>
                  <p className="text-xs text-gray-400 mt-1">
                    أُرسل الرمز إلى <span dir="ltr" className="font-medium text-gray-600">{email}</span>
                  </p>
                </div>

                {info && (
                  <div className="mb-4 p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-700 text-center">
                    {info}
                  </div>
                )}

                <form onSubmit={handleCodeSubmit} className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1.5">رمز التحقق</label>
                    <input
                      ref={codeInputRef}
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder={devCode ?? '••••'}
                      dir="ltr"
                      className="w-full px-4 py-3 border border-gray-200 rounded-xl text-center text-2xl font-bold tracking-[0.5em] focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50 focus:border-[#C49A6C]"
                    />
                  </div>

                  {devCode && (
                    <button
                      type="button"
                      onClick={() => setCode(devCode)}
                      className="w-full py-2 text-xs text-[#C49A6C] hover:text-[#A87F50] font-medium"
                    >
                      تعبئة رمز التجربة ({devCode}) تلقائياً
                    </button>
                  )}

                  {error && (
                    <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 text-center">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={loading || code.length < 4}
                    className="w-full py-2.5 bg-[var(--viora-primary)] text-white rounded-xl font-medium hover:bg-[var(--viora-primary-dark)] transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {loading ? (
                      <>
                        <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>جارٍ التحقق…</span>
                      </>
                    ) : (
                      <>
                        <LogIn size={18} />
                        <span>تسجيل الدخول</span>
                      </>
                    )}
                  </button>

                  <div className="flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={backToEmail}
                      disabled={loading}
                      className="flex items-center gap-1 text-gray-500 hover:text-gray-700 disabled:opacity-50"
                    >
                      <Back size={14} />
                      <span>تغيير البريد</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => requestOtp(email)}
                      disabled={loading}
                      className="flex items-center gap-1 text-[#C49A6C] hover:text-[#A87F50] disabled:opacity-50"
                    >
                      <RefreshCw size={14} />
                      <span>إعادة إرسال الرمز</span>
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-[#F7F4EF]" />}>
      <LoginForm />
    </Suspense>
  );
}
