'use client';

// VIORA — guest-facing payment success page
//   /pay/success?payment=<paymentId>
//
// Tap redirects here after the guest completes (or abandons) the
// hosted checkout. There is no session at this point (unlike the
// subscribe/renew callback at /register/trial/callback, which only ever
// renders for an already-authenticated company manager), so this polls the
// UNAUTHENTICATED GET /api/payments/[id]/public-status ({status} only)
// instead of assuming success just because the redirect happened — the
// webhook is the source of truth and may still be in flight.

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, Loader2, AlertCircle, Clock } from 'lucide-react';

const POLL_DELAY_MS = 2000;
const MAX_ATTEMPTS = 5;
const TERMINAL_FAILURE = ['failed', 'canceled', 'expired', 'voided'];

type Phase = 'checking' | 'paid' | 'failed' | 'pending_fallback';

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchStatus(paymentId: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/payments/${paymentId}/public-status`, { cache: 'no-store' });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; data?: { status?: string } } | null;
    if (!res.ok || !json?.ok) return null;
    return json.data?.status ?? null;
  } catch {
    return null; // transient network error — caller retries
  }
}

function SuccessInner() {
  const search = useSearchParams();
  const paymentId = search.get('payment');
  const [phase, setPhase] = useState<Phase>('checking');
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    if (!paymentId) {
      // No id on the URL (old link format, or opened directly) — nothing to
      // poll. Show the success copy as before rather than a dead-end error.
      setPhase('paid');
      return;
    }

    (async () => {
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const status = await fetchStatus(paymentId);
        if (status === 'paid') {
          setPhase('paid');
          return;
        }
        if (status && TERMINAL_FAILURE.includes(status)) {
          setPhase('failed');
          return;
        }
        await sleep(POLL_DELAY_MS);
      }
      // Still not confirmed after MAX_ATTEMPTS — the webhook may simply be
      // slow. Don't claim success; tell the guest it'll settle automatically.
      setPhase('pending_fallback');
    })();
  }, [paymentId]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-lg border border-gray-100 p-10 text-center">
        {phase === 'checking' && (
          <>
            <div className="w-14 h-14 rounded-full bg-gray-50 flex items-center justify-center mx-auto mb-4">
              <Loader2 className="animate-spin text-[#C49A6C]" size={28} />
            </div>
            <h1 className="text-xl font-bold text-[#2B2B2B] mb-2">جارٍ تأكيد الدفع…</h1>
            <p className="text-gray-500">لحظة من فضلك، نتحقق من عملية الدفع.</p>
          </>
        )}

        {phase === 'paid' && (
          <>
            <CheckCircle2 className="mx-auto text-green-500 mb-4" size={56} />
            <h1 className="text-2xl font-bold text-[#2B2B2B] mb-2">تم الدفع بنجاح</h1>
            <p className="text-gray-500">شكراً لك. تم استلام دفعتك بنجاح — VIORA</p>
          </>
        )}

        {phase === 'failed' && (
          <>
            <AlertCircle className="mx-auto text-red-500 mb-4" size={56} />
            <h1 className="text-2xl font-bold text-[#2B2B2B] mb-2">لم تكتمل عملية الدفع</h1>
            <p className="text-gray-500">لم يتم تأكيد الدفع. حاول مرة أخرى أو تواصل معنا إن استمرت المشكلة.</p>
          </>
        )}

        {phase === 'pending_fallback' && (
          <>
            <Clock className="mx-auto text-[#C49A6C] mb-4" size={56} />
            <h1 className="text-2xl font-bold text-[#2B2B2B] mb-2">جارٍ تأكيد الدفع</h1>
            <p className="text-gray-500">
              إذا خُصم المبلغ، سيتم تأكيده تلقائياً خلال دقائق دون أي إجراء إضافي منك.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

export default function PaymentSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-gray-50">
          <Loader2 className="animate-spin text-gray-400" size={28} />
        </div>
      }
    >
      <SuccessInner />
    </Suspense>
  );
}
