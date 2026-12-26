'use client';

// VIORA — registration success / pending confirmation
//   /register/success            -> paid successfully (admin will activate)
//   /register/success?free=1      -> free plan, request submitted for review
//   /register/success?pending=1   -> payment couldn't start; request recorded

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, Clock, Mail, Loader2, Sparkles } from 'lucide-react';

const VARIANTS = {
  trial: {
    title: 'تجربتك المجانية بدأت 🎉',
    message:
      'حسابك مفعّل الآن ويمكنك استخدام النظام بالكامل فوراً — بدون بطاقة ائتمان. لديك 14 يوماً كاملة، وبعدها يمكنك الاشتراك في إحدى الباقات أو طلب تمديد الفترة التجريبية. سجّل الدخول ببريدك الإلكتروني لتبدأ.',
    Icon: Sparkles,
    iconColor: 'text-[#C49A6C]',
  },
  pending: {
    title: 'تم استلام طلبك',
    message: 'سجّلنا طلب اشتراكك وسنتواصل معك لإتمام الدفع والتعاقد.',
    Icon: Clock,
    iconColor: 'text-amber-500',
  },
  free: {
    title: 'تم إرسال طلبك',
    message: 'سجّلنا طلبك على الباقة المجانية. سيراجعه فريقنا ويفعّل حسابك قريباً.',
    Icon: Mail,
    iconColor: 'text-[#C49A6C]',
  },
  paid: {
    title: 'تم استلام الدفع بنجاح',
    message:
      'شكراً لاشتراكك في فيورا. سيراجع فريقنا التعاقد ويفتح لك النظام، وستصلك بيانات الدخول على بريدك.',
    Icon: CheckCircle2,
    iconColor: 'text-emerald-500',
  },
} as const;

function SuccessInner() {
  const search = useSearchParams();
  const isTrial = search.get('trial') === '1';
  const key = isTrial
    ? 'trial'
    : search.get('pending') === '1'
      ? 'pending'
      : search.get('free') === '1'
        ? 'free'
        : 'paid';
  const { title, message, Icon, iconColor } = VARIANTS[key];
  const email = search.get('email') ?? '';

  return (
    <div className="min-h-screen bg-[#F7F4EF] flex items-center justify-center px-6">
      <div className="bg-white rounded-2xl border border-gray-100 p-10 max-w-md w-full text-center">
        <div className="w-16 h-16 rounded-full bg-gray-50 flex items-center justify-center mx-auto mb-5">
          <Icon className={iconColor} size={34} />
        </div>
        <h1 className="text-2xl font-bold text-[#2B2B2B] mb-3">{title}</h1>
        <p className="text-gray-500 leading-relaxed mb-8">{message}</p>
        <div className="flex flex-col gap-3">
          {isTrial && (
            <Link
              href={`/login${email ? `?email=${encodeURIComponent(email)}` : ''}`}
              className="block w-full py-3 bg-[var(--viora-primary)] text-white rounded-xl font-medium hover:bg-[var(--viora-primary-dark)]"
            >
              تسجيل الدخول
            </Link>
          )}
          <Link
            href="/"
            className={
              isTrial
                ? 'block w-full py-3 text-[#2B2B2B] hover:bg-gray-50 rounded-xl font-medium border border-gray-200'
                : 'block w-full py-3 bg-[var(--viora-primary)] text-white rounded-xl font-medium hover:bg-[var(--viora-primary-dark)]'
            }
          >
            العودة للرئيسية
          </Link>
        </div>
        <p className="text-xs text-gray-400 mt-6">
          لأي استفسار تواصل معنا عبر البريد أو الجوال المسجّل لدينا.
        </p>
      </div>
    </div>
  );
}

export default function RegisterSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#F7F4EF]">
          <Loader2 className="animate-spin text-gray-400" size={28} />
        </div>
      }
    >
      <SuccessInner />
    </Suspense>
  );
}
