'use client';

// VIORA — "request a callback" lead-capture page
//   /request-contact  -> reached from the "ابدأ الآن" button on /how-it-works
//                        for prospects who want the team to reach out instead
//                        of self-serve registering. Four fields, one submit
//                        ("طلب التواصل") -> POST /api/contact-requests.
//                        Reviewed on the admin "طلبات التواصل" page.
//
// Layout deliberately mirrors the existing (auth)/login page's dark-branded
// split panel (not the marketing-site MarketingShell chrome) — a standalone,
// focused page like /login and /register, not a page you browse away from.

import { useState } from 'react';
import Link from 'next/link';
import { Building2, User, Mail, Send, CheckCircle2 } from 'lucide-react';
import { useDirectionalIcons } from '@/components/ui/directional-icons';
import { VioraLogo } from '@/components/ui/VioraLogo';
import PhoneInput from '@/components/ui/PhoneInput';
import { cardTitleCls, metaCls, navCls, buttonCls, labelCls, bodyCls } from '@/components/ui/typography';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function RequestContactPage() {
  const { Back } = useDirectionalIcons();
  const [form, setForm] = useState({ companyName: '', fullName: '', email: '', phone: '' });
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!form.companyName.trim() || !form.fullName.trim() || !form.phone.trim() || !EMAIL_RE.test(form.email)) {
      setError('أكمل جميع الحقول ببيانات صالحة');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/contact-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setError('تعذّر إرسال الطلب. حاول مرة أخرى.');
        setSubmitting(false);
        return;
      }
      setSent(true);
    } catch {
      setError('حدث خطأ غير متوقع. حاول مرة أخرى.');
      setSubmitting(false);
    }
  }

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
          <p className={`${bodyCls} text-white/60`}>
            اترك بياناتك وسيتواصل معك فريقنا لعرض النظام وتجاوب على أسئلتك
            قبل أن تبدأ.
          </p>
        </div>
      </div>

      {/* Right side - Form */}
      <div className="flex-1 flex items-start lg:items-center justify-center p-6 pt-8 lg:p-8 bg-[#F7F4EF] overflow-y-auto">
        <div className="w-full max-w-md">
          <div className="flex justify-end mb-3">
            <Link href="/" className={`flex items-center gap-1.5 text-gray-500 hover:text-gray-700 ${navCls}`}>
              <Back size={16} /> العودة للرئيسية
            </Link>
          </div>

          <div className="lg:hidden text-center mb-4">
            <div className="w-14 h-14 flex items-center justify-center mx-auto mb-1">
              <VioraLogo size={52} />
            </div>
            <h1 className="[font-family:var(--font-display)] text-xl font-bold text-gray-900 tracking-[0.2em]">VIORA</h1>
            <p className="text-xs tracking-[0.3em] text-[#C49A6C]">SMART APARTMENT MANAGEMENT</p>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
            {sent ? (
              <div className="text-center py-4">
                <div className="w-12 h-12 bg-emerald-50 rounded-xl flex items-center justify-center mx-auto mb-3">
                  <CheckCircle2 className="text-emerald-500" size={24} />
                </div>
                <h2 className={`${cardTitleCls} text-gray-900`}>تم استلام طلبك</h2>
                <p className="text-sm text-gray-500 mt-1.5 leading-relaxed">
                  سيتواصل معك فريقنا قريباً على البيانات التي أدخلتها.
                </p>
                <Link
                  href="/"
                  className={`inline-block mt-5 px-4 py-2.5 bg-[var(--viora-primary)] text-white rounded-lg hover:bg-[var(--viora-primary-dark)] transition-colors ${buttonCls}`}
                >
                  العودة للرئيسية
                </Link>
              </div>
            ) : (
              <>
                <div className="text-center mb-5">
                  <h2 className={`${cardTitleCls} text-gray-900`}>اطلب التواصل معنا</h2>
                  <p className={`${metaCls} mt-1`}>سيتواصل معك فريقنا خلال وقت قصير</p>
                </div>

                <form onSubmit={submit} className="space-y-4">
                  <Field label="اسم الشركة" icon={Building2}>
                    <input
                      required
                      value={form.companyName}
                      onChange={(e) => setForm((f) => ({ ...f, companyName: e.target.value }))}
                      placeholder="اسم شركتك"
                      className={inputCls}
                    />
                  </Field>
                  <Field label="اسمك الكامل" icon={User}>
                    <input
                      required
                      value={form.fullName}
                      onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                      placeholder="الاسم الكامل"
                      className={inputCls}
                    />
                  </Field>
                  <Field label="البريد الإلكتروني" icon={Mail}>
                    <input
                      required
                      type="email"
                      dir="ltr"
                      value={form.email}
                      onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                      placeholder="name@company.com"
                      className={`${inputCls} text-end`}
                    />
                  </Field>
                  <Field label="رقم الهاتف">
                    <PhoneInput
                      required
                      value={form.phone}
                      onChange={(phone) => setForm((f) => ({ ...f, phone }))}
                      className={inputPlainCls}
                    />
                  </Field>

                  {error && (
                    <div className="p-2.5 bg-red-50 border border-red-200 rounded-xl text-sm text-red-600 text-center">
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className={`w-full py-2.5 bg-[var(--viora-primary)] text-white rounded-xl hover:bg-[var(--viora-primary-dark)] transition-colors disabled:opacity-50 flex items-center justify-center gap-2 ${buttonCls}`}
                  >
                    {submitting ? (
                      <>
                        <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>جارٍ الإرسال…</span>
                      </>
                    ) : (
                      <>
                        <Send size={18} />
                        <span>طلب التواصل</span>
                      </>
                    )}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const inputBaseCls =
  'w-full py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50 focus:border-[#C49A6C]';
/** Leaves room for the leading icon `Field` overlays on the input. */
const inputCls = `${inputBaseCls} ps-10 pe-4`;
/** For fields that carry their own leading control instead of an icon. */
const inputPlainCls = `${inputBaseCls} px-4`;

function Field({
  label,
  icon: Icon,
  children,
}: {
  label: string;
  /** Omitted by fields that supply their own leading control (e.g. a country picker). */
  icon?: React.ElementType;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className={`block ${labelCls} text-gray-700 mb-1.5`}>{label}</label>
      <div className="relative">
        {Icon && (
          <Icon className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" size={18} />
        )}
        {children}
      </div>
    </div>
  );
}
