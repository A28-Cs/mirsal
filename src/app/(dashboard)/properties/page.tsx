'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import RouteGuard from '@/components/layout/RouteGuard';
import PageHero from '@/components/ui/PageHero';
import CreateModalShell, { FormSection, PreviewCard, PrimaryAction } from '@/components/ui/CreateModalShell';
import { useAppStore } from '@/store';
import { unitStatusConfig } from '@/lib/config';
import { useFormat } from '@/lib/time/useFormat';
import { Property, Unit, User } from '@/types';
import Pagination, { usePagination } from '@/components/ui/Pagination';
import UnitModal from '@/components/dashboard/UnitModal';
import PropertySyncAction from '@/components/channels/PropertySyncAction';
import { useChannelRequests } from '@/components/channels/useChannelRequests';
import { labelCls, cardTitleCls, badgeCls, emptyStateCls, metaCls, metricLabelCls, sectionTitleCls, badgeMicroCls } from '@/components/ui/typography';
import { confirmDialog } from '@/components/ui/confirm';
import { confirmDeleteUnit } from '@/components/ui/confirm-prompts';
import { toast } from '@/lib/ui/toast-events';
import {
  Building2,
  MapPin,
  UserRound,
  BedDouble,
  Bath,
  Lock,
  Plus,
  Trash2,
  Pencil,
  Search,
  ChevronDown,
} from 'lucide-react';

const GOLD = '#C49A6C';

function PropertiesPageContent() {
  const {
    properties,
    units,
    users,
    currentUser,
    addProperty,
    updateProperty,
    deleteProperty,
    addUnit,
    updateUnit,
    deleteUnit,
  } = useAppStore();
  const router = useRouter();
  const fmt = useFormat();
  useSearchParams(); // kept: Suspense boundary + backwards-compatible ?property= deep link
  const [showAddProperty, setShowAddProperty] = useState(false);
  const [editProperty, setEditProperty] = useState<Property | null>(null);
  const [addUnitFor, setAddUnitFor] = useState<string | null>(null);
  const [editUnit, setEditUnit] = useState<Unit | null>(null);
  const [query, setQuery] = useState('');
  // Which property's inline unit list is expanded on the card.
  const [selectedProperty, setSelectedProperty] = useState<string | null>(null);

  // Channel connection requests for the whole page — one fetch, indexed by
  // property, so each card can show its own «طلب المزامنة» state without N
  // round-trips. Owners don't request connections (an operating company does),
  // so the fetch is skipped for them entirely.
  const canRequestSync = currentUser?.role === 'admin' || currentUser?.role === 'operator';
  const {
    byProperty: requestByProperty,
    allByProperty: requestsByProperty,
    upsert: upsertRequest,
  } = useChannelRequests(canRequestSync);

  // Adding a NEW property/unit is available to admin, operator, and owners
  // (an owner adding their own — they pick an operating company instead of
  // an owner). DELETING a property or unit stays admin-only (per policy).
  const canManage = currentUser?.role === 'admin' || currentUser?.role === 'operator' || currentUser?.role === 'owner';
  const isOwnerSelf = currentUser?.role === 'owner';
  const canDelete = currentUser?.role === 'admin';

  // Managing an EXISTING property/unit (edit, add units to it, its
  // documents/media) is per-property: admin always; the property's own
  // owner always (this list is already owner-scoped server-side, see
  // propertyWhere() in lib/auth/scope.ts); the assigned operator too, UNLESS
  // the owner self-registered this property and picked the operator
  // themselves — that stays owner+admin-exclusive (the operator still sees
  // it, just can't mutate it). Mirrors assertCanManage() in
  // api/properties/[id]/route.ts and api/units/[id]/route.ts.
  const canManageProperty = (property: Property) => {
    if (currentUser?.role === 'admin') return true;
    if (currentUser?.role === 'owner') return true;
    return (
      !property.ownerSelfRegistered &&
      !!currentUser?.companyId &&
      currentUser.companyId === property.companyId
    );
  };
  const owners = useMemo(() => users.filter((u) => u.role === 'owner'), [users]);
  const ownerName = (id: string) => owners.find((o) => o.id === id)?.name ?? '—';
  const getPropertyUnits = (propertyId: string) => units.filter((u) => u.propertyId === propertyId);

  // A property can sit with no operating company at all — flag that, since
  // nothing else on the card shows it.
  const assignmentBadges = (property: Property) =>
    property.companyId ? [] : [{ text: 'غير مسند لشركة تشغيل', cls: 'lux-badge-gray' }];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return properties;
    return properties.filter(
      (p) =>
        p.nameAr.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.city.toLowerCase().includes(q) ||
        ownerName(p.ownerId).toLowerCase().includes(q),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [properties, query, owners]);

  const { page, setPage, totalPages, pageItems, total, rangeStart, rangeEnd } = usePagination(filtered, 6);

  async function handleDeleteProperty(e: React.MouseEvent, id: string, name: string) {
    e.stopPropagation();
    const ok = await confirmDialog({
      title: 'حذف العقار؟',
      subject: name,
      message: 'سيُحذف العقار وجميع وحداته نهائياً. لا يمكن التراجع.',
      confirmLabel: 'حذف العقار',
      tone: 'destructive',
    });
    if (ok) deleteProperty(id);
  }

  async function handleDeleteUnit(e: React.MouseEvent, unit: Unit) {
    e.stopPropagation();
    if (!(await confirmDeleteUnit(unit.unitNumber))) return;
    deleteUnit(unit.id);
  }

  return (
    <div className="p-4 lg:p-6 max-w-5xl mx-auto animate-fade-in">
      <div className="mb-6">
        <PageHero
          badge="محفظة العقارات"
          badgeIcon={Building2}
          title="إدارة العقارات"
          description="عرض وإدارة العقارات والوحدات السكنية"
        />
      </div>

      {/* Same shell as the «الملاك الشركاء» section
          (components/finance/CompanyOwnersSection.tsx, bordered): a lux-card
          with an icon-chip header + count chip + gold action button, then a
          2-column grid of tinted cards. Kept 1:1 so both pages read alike. */}
      <div className="lux-card p-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <span className="lux-icon-chip w-9 h-9">
              <Building2 size={18} />
            </span>
            <h2 className={`${sectionTitleCls} text-[#2B2B2B]`}>العقارات</h2>
            <span className={`${badgeMicroCls} text-[#9A9A9A] bg-[#F7F4EF] rounded-full px-2 py-0.5`}>
              {fmt.number(filtered.length)}
            </span>
          </div>
          {canManage && (
            <button
              onClick={() => setShowAddProperty(true)}
              className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 rounded-lg text-white"
              style={{ backgroundColor: GOLD }}
            >
              <Plus size={14} /> إضافة عقار
            </button>
          )}
        </div>

        {/* Search */}
        <div className="relative mb-4">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 text-[#C49A6C]" size={18} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث باسم العقار أو المدينة أو المالك…"
            className="lux-input w-full ps-10 pe-4"
          />
        </div>

        {/* Properties Grid */}
        {filtered.length === 0 ? (
          <p className={`${emptyStateCls} text-center py-6 border border-dashed border-[#F0EBE3] rounded-xl`}>
            لا توجد عقارات مطابقة
          </p>
        ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pageItems.map((property) => {
              const propertyUnits = getPropertyUnits(property.id);
              const occupiedCount = propertyUnits.filter((u) => u.status === 'occupied').length;
              const availableCount = propertyUnits.filter((u) => u.status === 'available').length;
              const occupancyPct = propertyUnits.length ? Math.round((occupiedCount / propertyUnits.length) * 100) : 0;
              const unitsOpen = selectedProperty === property.id;

              return (
                <div
                  key={property.id}
                  className="p-4 border border-[#F0EBE3] rounded-xl bg-[#FAF7F2] cursor-pointer hover:border-[#E5D5C0] transition-colors"
                  onClick={() => router.push(`/properties/${property.id}`)}
                  title="عرض صفحة العقار"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-10 h-10 rounded-full bg-white flex items-center justify-center shrink-0 ${badgeMicroCls}`}
                      style={{ color: GOLD }}
                    >
                      {property.nameAr.charAt(0)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className={`${cardTitleCls} text-[#2B2B2B] truncate`}>{property.nameAr}</p>
                      <p className={`${metaCls} truncate`} dir="ltr">{property.name}</p>
                    </div>
                    {canManageProperty(property) && (
                      <button
                        onClick={(e) => { e.stopPropagation(); setEditProperty(property); }}
                        className="p-1.5 rounded-lg text-[#9A9A9A] hover:bg-[#F3EADF] hover:text-[#2B2B2B] shrink-0"
                        title="تعديل العقار"
                        aria-label="تعديل العقار"
                      >
                        <Pencil size={14} />
                      </button>
                    )}
                    {canDelete && (
                      <button
                        onClick={(e) => handleDeleteProperty(e, property.id, property.nameAr)}
                        className="p-1.5 rounded-lg text-[#9A9A9A] hover:bg-[#F3EADF] hover:text-[#2B2B2B] shrink-0"
                        title="حذف العقار"
                        aria-label="حذف العقار"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                    <button
                      onClick={(e) => { e.stopPropagation(); setSelectedProperty(unitsOpen ? null : property.id); }}
                      className="flex items-center gap-1 text-xs font-medium px-3 py-1.5 rounded-lg text-white shrink-0"
                      style={{ backgroundColor: GOLD }}
                      title="عرض سريع للوحدات"
                    >
                      <ChevronDown size={13} className={`transition-transform ${unitsOpen ? 'rotate-180' : ''}`} /> الوحدات
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-2 mt-3 pt-3 border-t border-[#F0EBE3]">
                    <MiniStat label="الوحدات" value={fmt.number(propertyUnits.length)} />
                    <MiniStat label="متاحة" value={fmt.number(availableCount)} />
                    <MiniStat label="مشغولة" value={fmt.number(occupiedCount)} />
                    <MiniStat label="الإشغال" value={fmt.number(occupancyPct / 100, { style: 'percent' })} accent />
                  </div>
                  {/* One meta line (like the owner card's «عقار · وحدة» line); the
                      unassigned badge rides inline at its end instead of a 3rd row. */}
                  <div className={`${metaCls} mt-2 flex items-center gap-2 min-w-0`}>
                    <span className="truncate" title={`${property.address}، ${property.city}`}>
                      {property.address}، {property.city} · <span>المالك:</span> {ownerName(property.ownerId)}
                    </span>
                    {assignmentBadges(property).map((b) => (
                      <span key={b.text} className={`lux-badge ${b.cls} text-xs shrink-0`}>{b.text}</span>
                    ))}
                  </div>

                  {/* Distribution — ask the platform to connect this property
                      to an OTA. Channex needs the client's own hotel id (or
                      their Airbnb approval), which only they have, but the
                      Channex account is VIORA's — hence a request, not a
                      self-serve toggle. */}
                  {canRequestSync && (
                    <div className="mt-3 border-t border-[#F0EBE3] pt-3">
                      <PropertySyncAction
                        property={{
                          id: property.id,
                          name: property.nameAr || property.name,
                          unitCount: propertyUnits.length,
                        }}
                        request={requestByProperty.get(property.id)}
                        connected={(requestsByProperty.get(property.id) ?? []).filter(
                          (r) => r.status === 'connected',
                        )}
                        onCreated={upsertRequest}
                      />
                    </div>
                  )}

                  {/* Units list (expandable) */}
                  {unitsOpen && (
                    <div className="mt-3 border-t border-[#F0EBE3] pt-3 animate-slide-in">
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="text-sm font-semibold text-[#2B2B2B]">الوحدات</h4>
                        {canManageProperty(property) && (
                          <button
                            onClick={(e) => { e.stopPropagation(); setAddUnitFor(property.id); }}
                            className="flex items-center gap-1 text-xs font-medium text-[#2B2B2B] hover:text-[#C49A6C] transition-colors"
                          >
                            <Plus size={14} /> إضافة وحدة
                          </button>
                        )}
                      </div>
                      <div className="space-y-2">
                        {propertyUnits.length === 0 && (
                          <p className={`text-center py-3 ${emptyStateCls}`}>لا توجد وحدات بعد</p>
                        )}
                        {propertyUnits.map((unit) => {
                          const statusConf = unitStatusConfig[unit.status];
                          return (
                            <div key={unit.id} className="bg-[#FAF7F2] rounded-xl overflow-hidden">
                              <div className="flex items-center justify-between p-3">
                                <div className="flex items-center gap-3">
                                  <div className="flex items-center gap-2 text-sm flex-wrap">
                                    <span className="font-medium text-[#2B2B2B]">وحدة {unit.unitNumber}</span>
                                    <span className="text-[#DBB38A]">|</span>
                                    <span className="flex items-center gap-1 text-[#6E6E6E]">
                                      <BedDouble size={12} /> {unit.bedrooms}
                                    </span>
                                    <span className="flex items-center gap-1 text-[#6E6E6E]">
                                      <Bath size={12} /> {unit.bathrooms}
                                    </span>
                                    <span className="text-gray-400">|</span>
                                    <span className="text-gray-500">{fmt.money(unit.pricePerNight)}</span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2">
                                  {unit.smartLockId && <Lock size={14} className="text-[#C49A6C]" />}
                                  <span className={`px-2 py-1 rounded-full ${badgeCls} ${statusConf.bg} ${statusConf.color}`}>
                                    {statusConf.labelAr}
                                  </span>
                                  {canManageProperty(property) && (
                                    <button
                                      onClick={(e) => { e.stopPropagation(); setEditUnit(unit); }}
                                      className="p-1 text-gray-400 hover:text-[#C49A6C] transition-colors"
                                      title="تعديل الوحدة"
                                    >
                                      <Pencil size={14} />
                                    </button>
                                  )}
                                  {canDelete && (
                                    <button
                                      onClick={(e) => handleDeleteUnit(e, unit)}
                                      className="p-1 text-gray-400 hover:text-red-500 transition-colors"
                                      title="حذف الوحدة"
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <Pagination
            page={page}
            totalPages={totalPages}
            onChange={setPage}
            total={total}
            rangeStart={rangeStart}
            rangeEnd={rangeEnd}
          />
        </>
        )}
      </div>

      {/* Add property */}
      {showAddProperty && (
        <PropertyModal
          mode="add"
          owners={owners}
          defaultOwnerId={owners[0]?.id ?? currentUser?.id ?? 'u7'}
          operatorId={currentUser?.id ?? 'u2'}
          ownerSelfId={isOwnerSelf ? currentUser?.id : undefined}
          ownerSelfName={isOwnerSelf ? currentUser?.name : undefined}
          onClose={() => setShowAddProperty(false)}
          onSave={(p) => {
            addProperty(p);
            setShowAddProperty(false);
          }}
        />
      )}

      {/* Edit property */}
      {editProperty && (
        <PropertyModal
          mode="edit"
          property={editProperty}
          owners={owners}
          defaultOwnerId={editProperty.ownerId}
          operatorId={editProperty.operatorId}
          ownerSelfId={isOwnerSelf ? currentUser?.id : undefined}
          ownerSelfName={isOwnerSelf ? currentUser?.name : undefined}
          onClose={() => setEditProperty(null)}
          onSave={(p) => {
            updateProperty(editProperty.id, p);
            setEditProperty(null);
          }}
        />
      )}

      {/* Add unit */}
      {addUnitFor && (
        <UnitModal
          mode="add"
          propertyId={addUnitFor}
          onClose={() => setAddUnitFor(null)}
          onSave={(u) => { addUnit(u as Unit); setAddUnitFor(null); }}
        />
      )}

      {/* Edit unit */}
      {editUnit && (
        <UnitModal
          mode="edit"
          propertyId={editUnit.propertyId}
          unit={editUnit}
          onClose={() => setEditUnit(null)}
          onSave={(u) => { updateUnit(editUnit.id, u); setEditUnit(null); }}
        />
      )}
    </div>
  );
}

/* ===== Mini stat cell — the property-card counterpart of
   CompanyOwnersSection's FinMini, so both card families read the same. ===== */
function MiniStat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="text-center">
      <p className="text-xs font-bold" style={accent ? { color: GOLD } : undefined}>{value}</p>
      <p className={`${metricLabelCls} mt-0.5`}>{label}</p>
    </div>
  );
}

/* ===== Property Modal (add + edit, with owner selector) ===== */
function PropertyModal({
  mode,
  property,
  owners,
  defaultOwnerId,
  operatorId,
  ownerSelfId,
  ownerSelfName,
  onClose,
  onSave,
}: {
  mode: 'add' | 'edit';
  property?: Property;
  owners: User[];
  defaultOwnerId: string;
  operatorId?: string;
  /** Set when the caller IS the owner adding their own property: hides the
   * owner picker (they're implicitly the owner) and shows an operating-
   * company picker instead. */
  ownerSelfId?: string;
  ownerSelfName?: string;
  onClose: () => void;
  onSave: (p: Property) => void;
}) {
  const [nameAr, setNameAr] = useState(property?.nameAr ?? '');
  const [name, setName] = useState(property?.name ?? '');
  const [address, setAddress] = useState(property?.address ?? '');
  const [city, setCity] = useState(property?.city ?? 'الرياض');
  const [type, setType] = useState<Property['type']>(property?.type ?? 'apartment');
  const [ownerId, setOwnerId] = useState(property?.ownerId ?? defaultOwnerId);
  const [operatingCompanies, setOperatingCompanies] = useState<{ id: string; name: string }[]>([]);
  const [companyId, setCompanyId] = useState(property?.companyId ?? '');

  useEffect(() => {
    if (!ownerSelfId) return;
    fetch('/api/companies/operators')
      .then((r) => r.json())
      .then((body) => {
        if (!body.ok) return;
        const rows: { id: string; name: string }[] = body.data;
        setOperatingCompanies(rows);
        setCompanyId((c) => c || rows[0]?.id || '');
      });
  }, [ownerSelfId]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!nameAr.trim()) return;
    if (ownerSelfId) {
      if (!companyId) { toast.error('اختر شركة التشغيل'); return; }
    } else if (!ownerId) {
      toast.error('اختر المالك');
      return;
    }
    onSave({
      id: property?.id ?? `p${Date.now()}`,
      name: name.trim() || nameAr.trim(),
      nameAr: nameAr.trim(),
      address: address.trim(),
      city,
      type,
      ownerId: ownerSelfId ?? ownerId,
      operatorId,
      // Only an owner picks the operating company from this modal; for
      // everyone else the property keeps the company it already has.
      companyId: ownerSelfId ? companyId : property?.companyId,
      totalUnits: property?.totalUnits ?? 0,
      createdAt: property?.createdAt ?? new Date().toISOString().slice(0, 10),
    });
  }

  const ownerName = ownerSelfId
    ? ownerSelfName
    : owners.find((o) => o.id === ownerId)?.name;
  const typeLabels: Record<Property['type'], string> = { apartment: 'شقة', villa: 'فيلا', studio: 'استوديو', suite: 'جناح' };

  return (
    <CreateModalShell
      icon={<Building2 size={19} />}
      title={mode === 'add' ? 'إضافة عقار جديد' : 'تعديل العقار'}
      subtitle={mode === 'add' ? 'سجّل عقاراً جديداً واربطه بمالك' : 'حدّث بيانات العقار'}
      onClose={onClose}
      onSubmit={submit}
      maxWidth="max-w-3xl"
      actions={
        <PrimaryAction>
          <Building2 size={18} />
          <span>{mode === 'add' ? 'حفظ العقار' : 'حفظ التعديلات'}</span>
        </PrimaryAction>
      }
      preview={
        <PreviewCard>
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-[#F3E9DC] px-2.5 py-0.5 text-xs font-semibold text-[#A87F50]">{typeLabels[type]}</span>
            <span className="text-xs font-semibold text-[#9A9A9A]">{mode === 'add' ? 'عقار جديد' : 'تعديل'}</span>
          </div>
          <div className={`mt-3 truncate ${cardTitleCls} text-[#2B2B2B]`}>{nameAr.trim() || 'اسم العقار سيظهر هنا'}</div>
          {name.trim() && <div className="truncate text-xs text-[#6E6E6E]" dir="ltr">{name.trim()}</div>}
          <div className="mt-3 space-y-2 border-t border-[#F0EBE3] pt-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[#6E6E6E]"><UserRound size={14} className="text-[#C49A6C]" /> المالك</span>
              <span className="truncate font-medium text-[#2B2B2B]">{ownerName || '—'}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[#6E6E6E]"><MapPin size={14} className="text-[#C49A6C]" /> المدينة</span>
              <span className="truncate font-medium text-[#2B2B2B]">{city || '—'}</span>
            </div>
            {address.trim() && (
              <div className="flex items-start justify-between gap-2">
                <span className="shrink-0 text-[#6E6E6E]">العنوان</span>
                <span className="text-end font-medium text-[#2B2B2B] line-clamp-2">{address.trim()}</span>
              </div>
            )}
          </div>
        </PreviewCard>
      }
    >
          <FormSection n={1} title="بيانات العقار">
          <Field label="اسم العقار (عربي)" required>
            <input value={nameAr} onChange={(e) => setNameAr(e.target.value)} required placeholder="فيورا ريزيدنس" className={inputCls} />
          </Field>
          <Field label="اسم العقار (إنجليزي)">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="VIORA Residences" dir="ltr" className={inputCls} />
          </Field>
          {/* Owner link — the missing manual property→owner association */}
          {ownerSelfId ? (
            <Field label="الشركة المشغّلة" required>
              {operatingCompanies.length === 0 ? (
                <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  لا توجد شركات تشغيل مفعّلة حالياً — تواصل مع الدعم الفني.
                </p>
              ) : (
                <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} className={inputCls} required>
                  {operatingCompanies.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              )}
            </Field>
          ) : (
            <Field label="المالك" required>
              {owners.length === 0 ? (
                <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  لا يوجد ملاك مسجّلون بعد — أضف مالكاً من صفحة «الملاك والمستثمرون» أولاً.
                </p>
              ) : (
                <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className={inputCls} required>
                  {owners.map((o) => (
                    <option key={o.id} value={o.id}>{o.name}</option>
                  ))}
                </select>
              )}
            </Field>
          )}
          <Field label="العنوان">
            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="حي الملقا، طريق أنس بن مالك" className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="المدينة">
              <input value={city} onChange={(e) => setCity(e.target.value)} className={inputCls} />
            </Field>
            <Field label="النوع">
              <select value={type} onChange={(e) => setType(e.target.value as Property['type'])} className={inputCls}>
                <option value="apartment">شقة</option>
                <option value="villa">فيلا</option>
                <option value="studio">استوديو</option>
                <option value="suite">جناح</option>
              </select>
            </Field>
          </div>
          </FormSection>
    </CreateModalShell>
  );
}

/* ===== Unit Modal (add + edit) ===== */
const inputCls = 'lux-input w-full';

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <label className={`block ${labelCls} text-gray-700 mb-1.5`}>
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      {children}
    </div>
  );
}

// Page-level access gate (blocks direct-URL access by unauthorized roles).
// Suspense boundary is required because PropertiesPageContent reads the URL
// query string (?property=) via useSearchParams.
export default function PropertiesPage() {
  return (
    <RouteGuard>
      <Suspense fallback={null}>
        <PropertiesPageContent />
      </Suspense>
    </RouteGuard>
  );
}
