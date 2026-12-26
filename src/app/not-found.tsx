import Link from 'next/link';
import { VioraLogo } from '@/components/ui/VioraLogo';
import { ArrowLeft } from 'lucide-react';

export const metadata = {
  title: 'الصفحة غير موجودة | VIORA',
};

/**
 * Branded 404 page. Standalone (no CMS fetch) so it renders reliably for any
 * unmatched route, styled to match the marketing look (warm luxury) and RTL.
 */
export default function NotFound() {
  return (
    <main className="marketing min-h-screen flex items-center justify-center px-5 bg-[var(--mkt-sand-50)] text-[var(--mkt-olive-900)]">
      <div className="max-w-md w-full text-center">
        <Link href="/" className="inline-flex items-center gap-2.5 mb-10">
          <VioraLogo size={40} />
          <span className="text-xl font-bold tracking-[0.18em]">VIORA</span>
        </Link>

        <p className="text-7xl sm:text-8xl font-bold text-[var(--mkt-brass-500)] leading-none">404</p>
        <h1 className="mt-6 text-2xl font-bold">الصفحة غير موجودة</h1>
        <p className="mt-3 text-[var(--mkt-olive-900)]/60 leading-relaxed">
          يبدو أن الرابط الذي تبحث عنه غير صالح أو أن الصفحة نُقلت. تأكد من العنوان أو ارجع للصفحة الرئيسية.
        </p>

        <div className="mt-8 flex items-center justify-center gap-3 flex-wrap">
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-[var(--mkt-olive-900)] text-[var(--mkt-sand-50)] rounded-xl font-semibold hover:bg-[var(--mkt-brass-600)] transition-colors"
          >
            <span>العودة للرئيسية</span>
            <ArrowLeft size={18} className="rtl:rotate-180" />
          </Link>
          <Link
            href="/contact"
            className="inline-flex items-center justify-center gap-2 px-6 py-3 border border-[var(--mkt-sand-200)] rounded-xl font-medium hover:bg-[var(--mkt-sand-100)] transition-colors"
          >
            تواصل معنا
          </Link>
        </div>
      </div>
    </main>
  );
}
