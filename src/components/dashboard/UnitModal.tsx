'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import type { Unit } from '@/types';

const inputCls =
  'w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/50 focus:border-[#C49A6C]';

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1.5">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      {children}
    </div>
  );
}

/**
 * Shared add/edit-unit modal, used by both the Properties list page and the
 * per-property detail page. In `add` mode it returns a full `Unit`; in `edit`
 * mode it returns only the changed fields (`Partial<Unit>`).
 */
export default function UnitModal({
  mode,
  propertyId,
  unit,
  onClose,
  onSave,
}: {
  mode: 'add' | 'edit';
  propertyId: string;
  unit?: Unit;
  onClose: () => void;
  onSave: (u: Unit | Partial<Unit>) => void;
}) {
  const [unitNumber, setUnitNumber] = useState(unit?.unitNumber ?? '');
  const [floor, setFloor] = useState(String(unit?.floor ?? 1));
  const [bedrooms, setBedrooms] = useState(String(unit?.bedrooms ?? 1));
  const [bathrooms, setBathrooms] = useState(String(unit?.bathrooms ?? 1));
  const [pricePerNight, setPricePerNight] = useState(String(unit?.pricePerNight ?? 500));
  const [status, setStatus] = useState<Unit['status']>(unit?.status ?? 'available');
  const [accessInstructions, setAccessInstructions] = useState(unit?.accessInstructions ?? '');
  const [defaultCheckIn, setDefaultCheckIn] = useState(unit?.defaultCheckIn ?? '15:00');
  const [defaultCheckOut, setDefaultCheckOut] = useState(unit?.defaultCheckOut ?? '12:00');

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!unitNumber.trim()) return;
    if (mode === 'edit') {
      onSave({
        unitNumber: unitNumber.trim(),
        floor: Number(floor) || 1,
        bedrooms: Number(bedrooms) || 1,
        bathrooms: Number(bathrooms) || 1,
        pricePerNight: Number(pricePerNight) || 0,
        status,
        accessInstructions,
        defaultCheckIn,
        defaultCheckOut,
      });
    } else {
      onSave({
        id: `unit${Date.now()}`,
        propertyId,
        unitNumber: unitNumber.trim(),
        floor: Number(floor) || 1,
        bedrooms: Number(bedrooms) || 1,
        bathrooms: Number(bathrooms) || 1,
        status,
        pricePerNight: Number(pricePerNight) || 0,
        images: [],
        accessInstructions,
        defaultCheckIn,
        defaultCheckOut,
      });
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.45)' }} onClick={onClose}>
      <form onSubmit={submit} className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-5 border-b sticky top-0 bg-white">
          <h2 className="text-lg font-bold text-gray-900">{mode === 'add' ? 'إضافة وحدة جديدة' : `تعديل الوحدة ${unit?.unitNumber}`}</h2>
          <button type="button" onClick={onClose} className="p-2 hover:bg-gray-100 rounded-lg"><X size={20} /></button>
        </div>
        <div className="p-5 space-y-4">
          <Field label="رقم الوحدة" required>
            <input value={unitNumber} onChange={(e) => setUnitNumber(e.target.value)} required placeholder="101" className={inputCls} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="الطابق">
              <input type="number" min={0} value={floor} onChange={(e) => setFloor(e.target.value)} className={inputCls} />
            </Field>
            <Field label="السعر/الليلة (ر.س)">
              <input type="number" min={0} value={pricePerNight} onChange={(e) => setPricePerNight(e.target.value)} className={inputCls} />
            </Field>
            <Field label="غرف النوم">
              <input type="number" min={0} value={bedrooms} onChange={(e) => setBedrooms(e.target.value)} className={inputCls} />
            </Field>
            <Field label="الحمامات">
              <input type="number" min={0} value={bathrooms} onChange={(e) => setBathrooms(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="الحالة">
            <select value={status} onChange={(e) => setStatus(e.target.value as Unit['status'])} className={inputCls}>
              <option value="available">متاحة</option>
              <option value="occupied">مشغولة</option>
              <option value="reserved">محجوزة</option>
              <option value="cleaning">تنظيف</option>
              <option value="maintenance">صيانة</option>
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="تسجيل الدخول الافتراضي">
              <input type="time" value={defaultCheckIn} onChange={(e) => setDefaultCheckIn(e.target.value)} className={inputCls} />
            </Field>
            <Field label="تسجيل الخروج الافتراضي">
              <input type="time" value={defaultCheckOut} onChange={(e) => setDefaultCheckOut(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="تعليمات الدخول">
            <textarea
              value={accessInstructions}
              onChange={(e) => setAccessInstructions(e.target.value)}
              rows={3}
              placeholder="مكان صندوق المفاتيح، رمز البوابة، موقف السيارة…"
              className={inputCls}
            />
          </Field>
        </div>
        <div className="p-5 border-t flex gap-2 sticky bottom-0 bg-white">
          <button type="submit" className="flex-1 py-2.5 bg-[var(--viora-primary)] text-white rounded-xl font-bold hover:bg-[var(--viora-primary-dark)] transition-colors">
            {mode === 'add' ? 'حفظ الوحدة' : 'حفظ التعديلات'}
          </button>
          <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200">إلغاء</button>
        </div>
      </form>
    </div>
  );
}
