'use client';

// VIORA — public free-trial signup
//   /register  -> pick an account type, enter contact details, start
//                 instantly. No plan or payment step: a 14-day free trial
//                 begins the moment the company is created (see
//                 POST /api/companies). Monetization is deferred entirely to
//                 the post-trial upsell screen shown once the trial lapses
//                 (src/components/dashboard/TrialExpiredScreen.tsx).
//
// Flow:
//   1) choose account type (operator / cleaning / maintenance). Individual
//      OWNERS cannot self-serve register (2026-08-20 permission model): an
//      owner account is created — and thereby linked to — the operating
//      company that manages them, so the wizard points owners at their
//      operating company instead. The supplier role was removed platform-
//      wide 2026-08-24, so it is no longer offered here either.
//   2) enter contact details
//   3) submit -> POST /api/companies (creates + activates the company,
//      starts the trial) -> /register/success?trial=1

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Loader2, Building2, Sparkles, Home, Wrench } from 'lucide-react';
import { useDirectionalIcons } from '@/components/ui/directional-icons';
import type { CompanyType } from '@/types';
import { VioraLogo } from '@/components/ui/VioraLogo';
import PhoneInput from '@/components/ui/PhoneInput';

const COMPANY_TYPES: { value: CompanyType; labelAr: string; descAr: string; icon: React.ElementType }[] = [
  { value: 'operator', labelAr: 'شركة تشغيل', descAr: 'تدير العقارات والحجوزات بالكامل', icon: Building2 },
  { value: 'cleaning', labelAr: 'شركة نظافة', descAr: 'تستقبل مهام التنظيف وتنفّذها', icon: Sparkles },
  { value: 'maintenance', labelAr: 'شركة صيانة', descAr: 'تستقبل مهام الصيانة وتنفّذها', icon: Wrench },
];

function RegisterInner() {
  const { Back } = useDirectionalIcons();
  const router = useRouter();
  const searchParams = useSearchParams();
  // Carries the audience picked on /packages (?type=maintenance, etc.) into
  // the wizard so the plan choice isn't lost before the trial even starts.
  const initialType = COMPANY_TYPES.find((t) => t.value === searchParams.get('type'))?.value;

  const [step, setStep] = useState<1 | 2>(1);
  const [companyType, setCompanyType] = useState<CompanyType>(initialType ?? 'operator');

  const [form, setForm] = useState({
    name: '',
    contactName: '',
    contactEmail: '',
    contactPhone: '',
    crNumber: '',
    vatNumber: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const errorMessages: Record<string, string> = {
    missing_name: 'اسم الشركة مطلوب',
    missing_contact_name: 'اسمك الكامل مطلوب',
    invalid_email: 'البريد الإلكتروني غير صالح',
    missing_phone: 'رقم الجوال مطلوب',
    invalid_type: 'نوع الحساب غير صالح',
    email_already_registered: 'هذا البريد مسجّل مسبقاً. تواصل معنا.',
  };

  async function submit() {
    setError(null);
    if (
      !form.name.trim() ||
      !form.contactName.trim() ||
      !form.contactEmail.trim() ||
      !form.contactPhone.trim()
    ) {
      setError('أكمل الحقول المطلوبة');
      return;
    }
    setSubmitting(true);
    try {
      const cRes = await fetch('/api/companies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name || undefined,
          type: companyType,
          contactName: form.contactName,
          contactEmail: form.contactEmail,
          contactPhone: form.contactPhone,
          crNumber: form.crNumber || undefined,
          vatNumber: form.vatNumber || undefined,
        }),
      });
      const cJson = await cRes.json();
      if (!cRes.ok || !cJson?.ok) {
        setError(errorMessages[cJson?.error] || 'تعذّر إكمال التسجيل');
        setSubmitting(false);
        return;
      }
      router.push(`/register/success?trial=1&email=${encodeURIComponent(form.contactEmail.trim())}`);
    } catch {
      setError('حدث خطأ غير متوقع. حاول مرة أخرى.');
      setSubmitting(false);
    }
  }

  return (
    // Theme scope, direction and auto-translation come from the route's
    // AppShell (src/app/register/layout.tsx).
    <>
      <header className="bg-card border-b border-border">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-3">
            <div className="w-10 h-10 flex items-center justify-center">
              <VioraLogo size={38} />
            </div>
            <span className="[font-family:var(--font-display)] text-xl font-bold text-foreground tracking-[0.2em]">VIORA</span>
          </Link>
          <Link href="/" className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <Back size={16} /> العودة للرئيسية
          </Link>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-10">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-foreground mb-2">ابدأ تجربتك المجانية</h1>
          <p className="text-muted-foreground">14 يوماً كاملة، بدون بطاقة ائتمان — يبدأ حسابك فوراً.</p>
        </div>

        <div className="flex items-center justify-center gap-3 mb-8 text-sm">
          <span className={`px-3 py-1 rounded-full ${step === 1 ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground'}`}>١ · نوع الحساب</span>
          <span className="text-muted-foreground">———</span>
          <span className={`px-3 py-1 rounded-full ${step === 2 ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground'}`}>٢ · بيانات التواصل</span>
        </div>

        {step === 1 && (
          <div className="space-y-8">
            <section>
              <h2 className="text-lg font-bold text-foreground mb-3">اختر نوع الحساب</h2>
              <div className="grid md:grid-cols-3 gap-4">
                {COMPANY_TYPES.map((t) => {
                  const Icon = t.icon;
                  const active = companyType === t.value;
                  return (
                    <button
                      key={t.value}
                      onClick={() => setCompanyType(t.value)}
                      className={`text-start rounded-2xl border p-5 transition-all ${active ? 'border-accent ring-2 ring-accent/20 bg-card' : 'border-border bg-card hover:border-accent/40'}`}
                    >
                      <Icon className={active ? 'text-accent' : 'text-muted-foreground'} size={26} />
                      <h3 className="font-bold text-foreground mt-2">{t.labelAr}</h3>
                      <p className="text-sm text-muted-foreground mt-1">{t.descAr}</p>
                    </button>
                  );
                })}
              </div>
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-border bg-secondary/60 p-3 text-sm text-muted-foreground">
                <Home size={16} className="mt-0.5 shrink-0" />
                <p>مالك عقار؟ حساب المالك يُنشأ عبر شركة التشغيل التي تدير عقارك — تواصل معها لإضافتك.</p>
              </div>
            </section>

            <div className="flex justify-end">
              <button
                onClick={() => setStep(2)}
                className="px-8 py-3 bg-primary text-primary-foreground rounded-xl font-medium hover:bg-primary/90"
              >
                التالي
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="max-w-xl mx-auto bg-card rounded-2xl border border-border p-6">
            <div className="mb-5 p-4 rounded-xl bg-secondary flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground">نوع الحساب</p>
                <p className="font-bold text-foreground">{COMPANY_TYPES.find((t) => t.value === companyType)?.labelAr}</p>
              </div>
            </div>

            <div className="space-y-4">
              <Field label="اسم الشركة" required>
                <input className={inputCls} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="مثال: شركة الإسناد للتشغيل" />
              </Field>
              {/* Stacks on phones — a half-width cell is too tight for the
                  country-code + number composite field to breathe. */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="اسمك الكامل" required>
                  <input className={inputCls} value={form.contactName} onChange={(e) => setForm((f) => ({ ...f, contactName: e.target.value }))} />
                </Field>
                <Field label="رقم الجوال" required>
                  <PhoneInput className={inputCls} value={form.contactPhone} onChange={(contactPhone) => setForm((f) => ({ ...f, contactPhone }))} />
                </Field>
              </div>
              <Field label="البريد الإلكتروني" required>
                <input className={inputCls} type="email" value={form.contactEmail} onChange={(e) => setForm((f) => ({ ...f, contactEmail: e.target.value }))} placeholder="name@company.com" dir="ltr" />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="السجل التجاري (اختياري)">
                  <input className={inputCls} value={form.crNumber} onChange={(e) => setForm((f) => ({ ...f, crNumber: e.target.value }))} dir="ltr" />
                </Field>
                <Field label="الرقم الضريبي (اختياري)">
                  <input className={inputCls} value={form.vatNumber} onChange={(e) => setForm((f) => ({ ...f, vatNumber: e.target.value }))} dir="ltr" />
                </Field>
              </div>
            </div>

            {error && <p className="text-sm text-red-500 mt-4">{error}</p>}

            <p className="text-xs text-muted-foreground mt-4 leading-relaxed">
              لن يُطلب منك أي بطاقة ائتمان الآن. حسابك يُفتح فوراً لمدة 14 يوماً
              كاملة، وبعدها يمكنك الاشتراك في إحدى الباقات أو طلب تمديد الفترة
              التجريبية.
            </p>

            <div className="flex items-center justify-between mt-6">
              <button onClick={() => setStep(1)} className="px-5 py-2.5 text-sm text-muted-foreground hover:bg-secondary rounded-xl">رجوع</button>
              <button
                onClick={submit}
                disabled={submitting}
                className="flex items-center gap-2 px-8 py-3 bg-primary text-primary-foreground rounded-xl font-medium hover:bg-primary/90 disabled:opacity-60"
              >
                {submitting && <Loader2 className="animate-spin" size={18} />}
                ابدأ التجربة المجانية
              </button>
            </div>
          </div>
        )}
      </main>
    </>
  );
}

const inputCls =
  'w-full px-3 py-2.5 bg-background border border-border rounded-lg text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent/50';

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-medium text-muted-foreground mb-1.5">
        {label}
        {/* Rendered as its own node (not baked into the label string) so the
            Arabic label text is an exact dictionary match for translation —
            "اسم الشركة *" has no dictionary entry, but "اسم الشركة" does. */}
        {required && <span className="text-red-500"> *</span>}
      </label>
      {children}
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-background">
          <Loader2 className="animate-spin text-muted-foreground" size={28} />
        </div>
      }
    >
      <RegisterInner />
    </Suspense>
  );
}
