'use client';

// OrdersPanel — the Store's "الطلبات" tab. Admin sees every order (across
// every company) with confirm/reject/fulfill actions; everyone else sees
// their own company's orders with a cancel action while pending. No payment
// anywhere — this is a request queue an admin follows up on, mirroring the
// CompanyPartnership request/respond pages.

import { useEffect, useState } from 'react';
import { ClipboardList, Check, X, PackageCheck, Ban, Loader2 } from 'lucide-react';
import { api } from '@/lib/data/client';
import { useFormat } from '@/lib/time/useFormat';
import { confirmDialog } from '@/components/ui/confirm';
import { toast } from '@/lib/ui/toast-events';
import type { Order, OrderStatus } from '@/types';
import { cardTitleCls, metaCls } from '../ui/typography';
import { chipCls, chipToneCls, storeButtonSecondaryCls, storeIconButtonCls } from './store-ui';

const STATUS_LABEL: Record<OrderStatus, string> = {
  pending: 'قيد المراجعة',
  confirmed: 'تم التأكيد',
  rejected: 'مرفوض',
  fulfilled: 'تم التسليم',
  cancelled: 'ملغي',
};

const STATUS_TONE: Record<OrderStatus, keyof typeof chipToneCls> = {
  pending: 'warning',
  confirmed: 'success',
  rejected: 'danger',
  fulfilled: 'success',
  cancelled: 'neutral',
};

export default function OrdersPanel({
  isAdmin,
  currentUserId,
  refreshKey,
}: {
  isAdmin: boolean;
  currentUserId?: string;
  /** Bumped by the parent after a new order is submitted, to force a reload. */
  refreshKey: number;
}) {
  const fmt = useFormat();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setOrders(await api.getOrders());
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'تعذّر تحميل الطلبات');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Deferred a tick (matches the company-partnerships page's own load
    // effect) so the fetch's setState calls don't land synchronously inside
    // the effect body.
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [refreshKey]);

  const respond = async (order: Order, action: 'confirm' | 'reject' | 'fulfill' | 'cancel') => {
    if (action === 'reject' || action === 'cancel') {
      const ok = await confirmDialog({
        title: action === 'reject' ? 'رفض الطلب؟' : 'إلغاء الطلب؟',
        subject: `${order.items.length} صنف — ${fmt.number(order.totalAmount)} ريال`,
        confirmLabel: action === 'reject' ? 'رفض الطلب' : 'إلغاء الطلب',
        tone: 'destructive',
      });
      if (!ok) return;
    }
    setActingId(order.id);
    try {
      const updated = await api.respondToOrder(order.id, action);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      toast.success('تم تحديث حالة الطلب');
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      toast.error(msg === 'forbidden' ? 'ليست لديك صلاحية تنفيذ هذا الإجراء.' : msg || 'تعذّر تنفيذ الإجراء');
    } finally {
      setActingId(null);
    }
  };

  if (loading) {
    return <div className="surface-card p-10 text-center text-muted-foreground">جارٍ التحميل…</div>;
  }
  if (loadError) {
    return <div className="surface-card p-10 text-center text-destructive">{loadError}</div>;
  }
  if (orders.length === 0) {
    return (
      <div className="surface-card flex flex-col items-center gap-3 p-10 text-center text-muted-foreground">
        <ClipboardList size={32} className="text-muted-foreground/60" />
        لا توجد طلبات بعد.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {orders.map((order) => {
        const canCancel = order.status === 'pending' && (isAdmin || order.requestedById === currentUserId);
        const canReview = isAdmin && order.status === 'pending';
        const canFulfill = isAdmin && order.status === 'confirmed';
        const acting = actingId === order.id;

        return (
          <div key={order.id} className="surface-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`${chipCls} ${chipToneCls[STATUS_TONE[order.status]]}`}>
                    {STATUS_LABEL[order.status]}
                  </span>
                  <span className={metaCls}>{fmt.dateTime(order.createdAt)}</span>
                </div>
                <div className={`mt-1.5 ${cardTitleCls} text-foreground`}>
                  {order.items.length} صنف
                  {isAdmin && order.companyName ? ` — ${order.companyName}` : ''}
                  {isAdmin && order.requesterName ? ` (${order.requesterName})` : ''}
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                  {order.items.map((i) => (
                    <span key={i.id}>{i.nameAr} × {fmt.number(i.quantity)}</span>
                  ))}
                </div>
                {order.note && <div className="mt-1.5 text-sm text-muted-foreground">« {order.note} »</div>}
              </div>

              <div className="flex shrink-0 flex-col items-end gap-2">
                <div className="font-semibold tabular-nums text-primary">{fmt.number(order.totalAmount)} ريال</div>
                <div className="flex items-center gap-1.5">
                  {acting ? (
                    <Loader2 size={16} className="animate-spin text-muted-foreground" />
                  ) : (
                    <>
                      {canReview && (
                        <>
                          <button type="button" onClick={() => respond(order, 'confirm')} className={storeIconButtonCls} aria-label="تأكيد الطلب" title="تأكيد">
                            <Check size={16} />
                          </button>
                          <button type="button" onClick={() => respond(order, 'reject')} className={storeIconButtonCls} aria-label="رفض الطلب" title="رفض">
                            <X size={16} />
                          </button>
                        </>
                      )}
                      {canFulfill && (
                        <button type="button" onClick={() => respond(order, 'fulfill')} className={storeButtonSecondaryCls}>
                          <PackageCheck size={15} />
                          تم التسليم
                        </button>
                      )}
                      {canCancel && (
                        <button type="button" onClick={() => respond(order, 'cancel')} className={storeIconButtonCls} aria-label="إلغاء الطلب" title="إلغاء">
                          <Ban size={16} />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
