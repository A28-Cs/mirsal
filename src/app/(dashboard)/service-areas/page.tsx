'use client';

// VIORA — Service areas (مناطق الخدمة)
//   /service-areas
//
// Self-service: a cleaning/maintenance company's own supervisor declares
// which cities it works in, and — per city — which neighborhoods (empty =
// the whole city). Read by the operator-facing directory
// (/company-partnerships → قسم الدليل, GET /api/companies/directory) to
// filter/show which executor companies cover a given city/neighborhood.
//
// Self-contained: GET/PUT /api/companies/service-areas, both scoped
// server-side to the caller's own companyId.

import { useCallback, useEffect, useState } from 'react';
import { Loader2, MapPin, Plus, Trash2, Save } from 'lucide-react';
import RouteGuard from '@/components/layout/RouteGuard';
import PageHero from '@/components/ui/PageHero';
import ChipInput from '@/components/ui/ChipInput';
import { confirmDialog } from '@/components/ui/confirm';
import { toast } from '@/lib/ui/toast-events';
import { api } from '@/lib/data/client';
import { useAppStore } from '@/store';
import type { CompanyServiceArea } from '@/types';
import { cardTitleCls, buttonCls, emptyStateCls, pageSubtitleCls } from '@/components/ui/typography';

function ServiceAreasContent() {
  const currentUser = useAppStore((s) => s.currentUser);
  // Self-service only, for cleaning/maintenance supervisors. Root admin
  // always bypasses RouteGuard (see canAccessRoute), so a visiting admin has
  // no companyId to scope against — show a neutral notice instead of a
  // broken fetch/403.
  const isEligible =
    currentUser?.role === 'cleaning_supervisor' || currentUser?.role === 'maintenance_supervisor';

  const [areas, setAreas] = useState<CompanyServiceArea[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [newCity, setNewCity] = useState('');

  const load = useCallback(async () => {
    if (!isEligible) {
      setLoading(false);
      return;
    }
    try {
      const rows = await api.getCompanyServiceAreas();
      setAreas(rows);
      setDirty(false);
    } catch (e) {
      console.error('service areas load failed', e);
      toast.error('تعذّر تحميل مناطق الخدمة.');
    } finally {
      setLoading(false);
    }
  }, [isEligible]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  function addCity() {
    const city = newCity.trim();
    if (!city) return;
    if (areas.some((a) => a.city.toLowerCase() === city.toLowerCase())) {
      toast.error('هذه المدينة مضافة بالفعل.');
      return;
    }
    setAreas((prev) => [...prev, { city, neighborhoods: [] }]);
    setNewCity('');
    setDirty(true);
  }

  async function removeCity(city: string) {
    if (!(await confirmDialog({ title: 'حذف هذه المدينة من مناطق الخدمة؟', subject: city, confirmLabel: 'حذف' }))) return;
    setAreas((prev) => prev.filter((a) => a.city !== city));
    setDirty(true);
  }

  function setNeighborhoods(city: string, neighborhoods: string[]) {
    setAreas((prev) => prev.map((a) => (a.city === city ? { ...a, neighborhoods } : a)));
    setDirty(true);
  }

  async function save() {
    setSaving(true);
    try {
      const saved = await api.updateCompanyServiceAreas(areas);
      setAreas(saved);
      setDirty(false);
      toast.success('تم حفظ مناطق الخدمة.');
    } catch (e) {
      console.error('service areas save failed', e);
      toast.error('تعذّر حفظ مناطق الخدمة. حاول مرة أخرى.');
    } finally {
      setSaving(false);
    }
  }

  if (!currentUser) return null;

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHero
        badge="التغطية الجغرافية"
        badgeIcon={MapPin}
        title="مناطق الخدمة"
        description="حدد المدن التي تعمل بها شركتك، ولكل مدينة الأحياء التي تخدمها — اتركها فارغة لتغطية المدينة كاملة"
        actions={
          isEligible ? (
            <button
              onClick={() => void save()}
              disabled={!dirty || saving}
              className={`flex items-center gap-1.5 px-3.5 py-2 bg-[#C49A6C] text-white rounded-lg hover:bg-[#B08A5C] disabled:opacity-40 ${buttonCls}`}
            >
              {saving ? <Loader2 className="animate-spin" size={15} /> : <Save size={15} />} حفظ التغييرات
            </button>
          ) : undefined
        }
      />

      {!isEligible ? (
        <p className={`${emptyStateCls} py-10 text-center bg-white rounded-2xl border border-gray-100`}>
          هذه الصفحة مخصصة لمشرفي شركات التنظيف والصيانة فقط.
        </p>
      ) : loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="animate-spin text-gray-400" size={28} />
        </div>
      ) : (
        <>
          <div className="bg-white rounded-2xl border border-gray-100 p-4 flex flex-col sm:flex-row gap-2">
            <input
              value={newCity}
              onChange={(e) => setNewCity(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCity();
                }
              }}
              placeholder="اسم المدينة، مثل: الرياض"
              className="lux-input flex-1"
            />
            <button
              onClick={addCity}
              disabled={!newCity.trim()}
              className={`flex items-center justify-center gap-1.5 px-3.5 py-2 border border-[#C49A6C] text-[#C49A6C] rounded-lg hover:bg-[#C49A6C]/10 disabled:opacity-40 whitespace-nowrap ${buttonCls}`}
            >
              <Plus size={15} /> إضافة مدينة
            </button>
          </div>

          {areas.length === 0 ? (
            <p className={`${emptyStateCls} py-10 text-center bg-white rounded-2xl border border-gray-100`}>
              لم تحدد أي مدينة بعد — أضف مدينة لتظهر شركتك للمشغّلين فيها.
            </p>
          ) : (
            <div className="space-y-3">
              {areas.map((a) => (
                <div key={a.city} className="bg-white rounded-2xl border border-gray-100 p-4">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className={`flex items-center gap-1.5 ${cardTitleCls} text-gray-700`}>
                      <MapPin size={15} className="text-[#C49A6C]" /> {a.city}
                    </h3>
                    <button
                      onClick={() => void removeCity(a.city)}
                      className="text-gray-400 hover:text-red-600"
                      title="حذف المدينة"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                  <p className={`mb-2 ${pageSubtitleCls}`}>
                    الأحياء المخدومة — اتركها فارغة لتغطية المدينة كاملة
                  </p>
                  <ChipInput
                    values={a.neighborhoods}
                    onChange={(neighborhoods) => setNeighborhoods(a.city, neighborhoods)}
                    placeholder="اسم الحي، ثم Enter"
                  />
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function ServiceAreasPage() {
  return (
    <RouteGuard>
      <ServiceAreasContent />
    </RouteGuard>
  );
}
