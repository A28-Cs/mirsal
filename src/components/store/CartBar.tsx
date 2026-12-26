'use client';

// CartBar — the Store's staged-order summary. Appears as a sticky bottom bar
// once at least one product has a quantity staged (see ProductCard's
// add-to-order stepper); tapping it opens a review modal (line items + a
// note + submit) that posts the whole cart as one `Order` via
// api.createOrder. There is no payment step — this is a request, not a
// checkout — so the modal's only real job is letting the buyer double-check
// quantities before it goes to the admin queue.

import { useState } from 'react';
import { Loader2, Minus, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import CreateModalShell, { FormSection, PrimaryAction } from '@/components/ui/CreateModalShell';
import { api } from '@/lib/data/client';
import { useFormat } from '@/lib/time/useFormat';
import { toast } from '@/lib/ui/toast-events';
import type { Order, Product } from '@/types';
import { cardTitleCls, labelCls, metaCls } from '../ui/typography';
import { storeButtonCls, storeIconButtonCls, storeIconButtonDangerCls } from './store-ui';

export interface CartLine {
  product: Product;
  qty: number;
}

export default function CartBar({
  lines,
  onQtyChange,
  onSubmitted,
}: {
  lines: CartLine[];
  onQtyChange: (productId: string, qty: number) => void;
  onSubmitted: (order: Order) => void;
}) {
  const fmt = useFormat();
  const [reviewing, setReviewing] = useState(false);

  if (lines.length === 0) return null;

  const itemCount = lines.reduce((sum, l) => sum + l.qty, 0);
  const total = lines.reduce((sum, l) => sum + l.qty * l.product.price, 0);

  return (
    <>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border/60 bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-2 text-sm">
            <ShoppingCart size={18} className="text-primary" />
            <span className="font-medium text-foreground">{fmt.number(itemCount)} صنف</span>
            <span className={metaCls}>—</span>
            <span className="font-semibold tabular-nums text-primary">{fmt.number(total)} ريال</span>
          </div>
          <button type="button" onClick={() => setReviewing(true)} className={storeButtonCls}>
            مراجعة وإرسال الطلب
          </button>
        </div>
      </div>

      {reviewing && (
        <CartReviewModal
          lines={lines}
          onQtyChange={onQtyChange}
          onClose={() => setReviewing(false)}
          onSubmitted={(order) => {
            setReviewing(false);
            onSubmitted(order);
          }}
        />
      )}
    </>
  );
}

function CartReviewModal({
  lines,
  onQtyChange,
  onClose,
  onSubmitted,
}: {
  lines: CartLine[];
  onQtyChange: (productId: string, qty: number) => void;
  onClose: () => void;
  onSubmitted: (order: Order) => void;
}) {
  const fmt = useFormat();
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const total = lines.reduce((sum, l) => sum + l.qty * l.product.price, 0);

  const submit = async () => {
    if (lines.length === 0) {
      setError('السلة فارغة');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const order = await api.createOrder({
        items: lines.map((l) => ({ productId: l.product.id, quantity: l.qty })),
        note: note.trim() || undefined,
      });
      toast.success('تم إرسال الطلب بنجاح');
      onSubmitted(order);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      setError(msg === 'forbidden' ? 'ليست لديك صلاحية إرسال طلب.' : msg || 'تعذّر إرسال الطلب');
    } finally {
      setSaving(false);
    }
  };

  return (
    <CreateModalShell
      icon={<ShoppingCart size={19} />}
      title="مراجعة الطلب"
      subtitle="طلب بدون دفع إلكتروني — يُسجَّل ويُتابَع من الإدارة"
      onClose={onClose}
      onSubmit={(e) => { e.preventDefault(); submit(); }}
      actions={
        <PrimaryAction disabled={saving || lines.length === 0}>
          {saving ? <Loader2 size={18} className="animate-spin" /> : <ShoppingCart size={18} />}
          <span>إرسال الطلب</span>
        </PrimaryAction>
      }
    >
      <FormSection n={1} title="الأصناف">
        <div className="space-y-2">
          {lines.map((l) => (
            <div key={l.product.id} className="flex items-center gap-3 rounded-xl border border-[#EAE3D8] p-2.5">
              <div className="min-w-0 flex-1">
                <div className={`truncate ${cardTitleCls} text-[#2B2B2B]`}>{l.product.nameAr}</div>
                <div className="text-xs text-[#9A9A9A]">{fmt.number(l.product.price)} ريال / {l.product.unit}</div>
              </div>
              <div className="flex items-center gap-1 rounded-full border border-[#EAE3D8] px-1 py-1">
                <button type="button" onClick={() => onQtyChange(l.product.id, l.qty - 1)} className={storeIconButtonCls} aria-label="إنقاص الكمية">
                  <Minus size={14} />
                </button>
                <span className="min-w-7 text-center text-sm font-semibold tabular-nums">{fmt.number(l.qty)}</span>
                <button type="button" onClick={() => onQtyChange(l.product.id, l.qty + 1)} className={storeIconButtonCls} aria-label="زيادة الكمية">
                  <Plus size={14} />
                </button>
              </div>
              <button
                type="button"
                onClick={() => onQtyChange(l.product.id, 0)}
                className={storeIconButtonDangerCls}
                aria-label="إزالة من الطلب"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between border-t border-[#F0EBE3] pt-3 text-sm">
          <span className="text-[#6E6E6E]">الإجمالي</span>
          <span className="font-semibold tabular-nums text-[#2B2B2B]">{fmt.number(total)} ريال</span>
        </div>

        <div>
          <label className={`mb-1.5 block text-[#2B2B2B] ${labelCls}`}>ملاحظة (اختياري)</label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="مثال: يُرجى التسليم قبل نهاية الأسبوع…"
            className="lux-input w-full resize-none px-3.5 py-2.5"
          />
        </div>

        {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</div>}
      </FormSection>
    </CreateModalShell>
  );
}
