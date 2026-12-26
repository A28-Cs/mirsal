'use client';

// VIORA — mock hosted checkout page (DEV / mock payment provider)
//
// This is the page the mock provider points its `url` at. It mimics a hosted
// payment page so the guest flow can be demoed without a real gateway. When
// the real provider (Tap) is active, guests are sent to Tap's own hosted
// page instead and this route is unused.

import { useEffect, useState, use } from 'react';
import { CreditCard, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';

type PayState = 'loading' | 'ready' | 'paying' | 'paid' | 'error';

export default function MockCheckoutPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [state, setState] = useState<PayState>('loading');
  const [amount, setAmount] = useState<string>('');
  const [desc, setDesc] = useState<string>('');

  useEffect(() => {
    // Find the payment by its provider id (mock-inv-...) via the public-ish
    // list endpoint; matches on providerId === id.
    fetch('/api/payments')
      .then((r) => r.json())
      .then((j) => {
        const list = (j?.data ?? []) as Array<{
          id: string;
          providerId?: string;
          amount: number;
          currency: string;
          description: string;
          status: string;
        }>;
        const p = list.find((x) => x.providerId === id);
        if (!p) {
          setState('error');
          return;
        }
        setAmount(`${(p.amount / 100).toFixed(2)} ${p.currency}`);
        setDesc(p.description);
        setState(p.status === 'paid' ? 'paid' : 'ready');
        // stash the internal id for the simulate call
        (window as unknown as { __payInternalId?: string }).__payInternalId = p.id;
      })
      .catch(() => setState('error'));
  }, [id]);

  async function pay() {
    const internalId = (window as unknown as { __payInternalId?: string }).__payInternalId;
    if (!internalId) return;
    setState('paying');
    try {
      const res = await fetch(`/api/payments/${internalId}/simulate`, { method: 'POST' });
      const j = await res.json();
      setState(j?.ok ? 'paid' : 'error');
    } catch {
      setState('error');
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-lg border border-gray-100 p-8">
        <div className="flex items-center justify-center mb-6">
          <div className="w-14 h-14 rounded-2xl bg-[var(--viora-primary)] flex items-center justify-center text-white">
            <CreditCard size={26} />
          </div>
        </div>
        <h1 className="text-center text-xl font-bold text-[#2B2B2B] mb-1">صفحة الدفع — VIORA</h1>
        <p className="text-center text-xs text-gray-400 mb-6">صفحة محاكاة (وضع التطوير)</p>

        {state === 'loading' && (
          <div className="flex justify-center py-8 text-gray-400"><Loader2 className="animate-spin" /></div>
        )}

        {state === 'error' && (
          <p className="text-center text-red-600 py-8">تعذّر العثور على هذه الفاتورة.</p>
        )}

        {(state === 'ready' || state === 'paying') && (
          <>
            <div className="bg-gray-50 rounded-xl p-5 text-center mb-5">
              <p className="text-xs text-gray-500 mb-1">المبلغ المستحق</p>
              <p className="text-3xl font-bold text-[#2B2B2B]">{amount}</p>
              <p className="text-sm text-gray-500 mt-2">{desc}</p>
            </div>
            <button
              onClick={pay}
              disabled={state === 'paying'}
              className="w-full flex items-center justify-center gap-2 bg-[#C49A6C] text-[#2B2B2B] font-bold py-3.5 rounded-xl hover:brightness-105 disabled:opacity-60 transition"
            >
              {state === 'paying' ? <Loader2 className="animate-spin" size={18} /> : <ShieldCheck size={18} />}
              ادفع الآن (محاكاة)
            </button>
          </>
        )}

        {state === 'paid' && (
          <div className="text-center py-6">
            <CheckCircle2 className="mx-auto text-green-500 mb-3" size={48} />
            <p className="text-lg font-bold text-gray-900 mb-1">تم الدفع بنجاح</p>
            <p className="text-sm text-gray-500">{amount}{desc ? ` — ${desc}` : ''}</p>
          </div>
        )}
      </div>
    </div>
  );
}
