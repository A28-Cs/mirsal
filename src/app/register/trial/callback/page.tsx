'use client';

// VIORA — subscribe/renew payment callback
//   /register/trial/callback?payment=<paymentId>
//
// Tap redirects here after the payer completes (or abandons) the hosted
// checkout for a companies/[id]/subscribe charge. The caller is always an
// already-authenticated company manager (TrialExpiredScreen only renders
// inside the dashboard layout), so we can pull-refresh the payment's status
// with the normal authenticated client — same endpoint + settle path booking
// payments already use (GET /api/payments/[id] -> settlePaidPayment on the
// first transition to 'paid'). No public webhook dependency for the UI
// feedback loop; the webhook still settles it in the background regardless.

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Loader2, AlertCircle } from 'lucide-react';
import { api } from '@/lib/data/client';

const POLL_DELAY_MS = 2000;
const MAX_ATTEMPTS = 5;
const TERMINAL_FAILURE = ['failed', 'canceled', 'expired', 'voided'];

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function CallbackInner() {
  const search = useSearchParams();
  const router = useRouter();
  const paymentId = search.get('payment');
  const [error, setError] = useState<string | null>(null);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    if (!paymentId) {
      setError('رابط التأكيد غير مكتمل. حاول مرة أخرى من صفحة الدفع.');
      return;
    }

    (async () => {
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        try {
          const payment = await api.refreshPayment(paymentId);
          if (payment.status === 'paid') {
            router.replace('/dashboard');
            return;
          }
          if (TERMINAL_FAILURE.includes(payment.status)) {
            setError('لم تكتمل عملية الدفع. حاول مرة أخرى.');
            return;
          }
        } catch {
          // transient network/timeout — fall through and retry
        }
        await sleep(POLL_DELAY_MS);
      }
      setError('لم نتمكن من تأكيد الدفع بعد. إذا خُصم المبلغ سيُفعَّل حسابك تلقائياً خلال دقائق.');
    })();
  }, [paymentId, router]);

  return (
    <div className="min-h-screen bg-[#F7F4EF] flex items-center justify-center px-6">
      <div className="bg-white rounded-2xl border border-gray-100 p-10 max-w-md w-full text-center">
        {!error ? (
          <>
            <div className="w-16 h-16 rounded-full bg-gray-50 flex items-center justify-center mx-auto mb-5">
              <Loader2 className="animate-spin text-[#C49A6C]" size={30} />
            </div>
            <h1 className="text-xl font-bold text-[#2B2B2B] mb-2">جارٍ تأكيد الدفع…</h1>
            <p className="text-gray-500">لحظة من فضلك، نُفعّل اشتراكك.</p>
          </>
        ) : (
          <>
            <div className="w-16 h-16 rounded-full bg-red-50 flex items-center justify-center mx-auto mb-5">
              <AlertCircle className="text-red-500" size={32} />
            </div>
            <h1 className="text-xl font-bold text-[#2B2B2B] mb-3">تعذّر تأكيد الدفع</h1>
            <p className="text-gray-500 leading-relaxed mb-8">{error}</p>
            <Link
              href="/payment-logs"
              className="block w-full py-3 bg-[var(--viora-primary)] text-white rounded-xl font-medium hover:bg-[var(--viora-primary-dark)]"
            >
              العودة إلى المدفوعات
            </Link>
          </>
        )}
      </div>
    </div>
  );
}

export default function TrialCallbackPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#F7F4EF]">
          <Loader2 className="animate-spin text-gray-400" size={28} />
        </div>
      }
    >
      <CallbackInner />
    </Suspense>
  );
}

