'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Images,
  FileText,
  FileImage,
  Download,
  Trash2,
  UploadCloud,
  Loader2,
  X,
  Save,
  Plus,
  KeyRound,
  Clock,
} from 'lucide-react';
import { useAppStore } from '@/store';
import { api } from '@/lib/data/client';
import PhotoUpload from '@/components/tasks/PhotoUpload';
import type { Unit, UnitDocument, UnitDocumentCategory } from '@/types';
import { cardTitleCls, labelCls, badgeCls, metaCls, emptyStateCls, modalTitleCls, buttonCls } from '@/components/ui/typography';
import { confirmDeleteDocument } from '@/components/ui/confirm-prompts';

const CATEGORY_LABELS: Record<UnitDocumentCategory, string> = {
  inventory: 'قائمة جرد',
  manual: 'دليل/تشغيل',
  insurance: 'تأمين',
  inspection: 'تقرير فحص',
  floor_plan: 'مخطط الوحدة',
  other: 'أخرى',
};

const CATEGORY_STYLE: Record<UnitDocumentCategory, string> = {
  inventory: 'bg-amber-100 text-amber-700',
  manual: 'bg-blue-100 text-blue-700',
  insurance: 'bg-emerald-100 text-emerald-700',
  inspection: 'bg-purple-100 text-purple-700',
  floor_plan: 'bg-cyan-100 text-cyan-700',
  other: 'bg-gray-100 text-gray-600',
};

function formatBytes(n: number): string {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Unit profile media & configuration: photo gallery, a unit-scoped documents
 * cabinet, entry/access instructions, and per-unit default check-in/out times.
 * Rendered inside the expandable unit row on the property detail page.
 */
export default function UnitMediaPanel({
  unit,
  canManage,
}: {
  unit: Unit;
  canManage: boolean;
}) {
  const { updateUnit } = useAppStore();

  // ----- Image gallery ----------------------------------------------------
  const [gallery, setGallery] = useState<string[]>(unit.images ?? []);
  const [savingImages, setSavingImages] = useState(false);
  const imagesDirty = JSON.stringify(gallery) !== JSON.stringify(unit.images ?? []);

  useEffect(() => {
    setGallery(unit.images ?? []);
  }, [unit.images]);

  const saveGallery = async () => {
    setSavingImages(true);
    try {
      await api.updateUnit(unit.id, { images: gallery });
      updateUnit(unit.id, { images: gallery });
    } finally {
      setSavingImages(false);
    }
  };

  // ----- Access instructions + default check-in/out -----------------------
  const [access, setAccess] = useState(unit.accessInstructions ?? '');
  const [checkIn, setCheckIn] = useState(unit.defaultCheckIn ?? '15:00');
  const [checkOut, setCheckOut] = useState(unit.defaultCheckOut ?? '12:00');
  const [savingConfig, setSavingConfig] = useState(false);
  const configDirty =
    access !== (unit.accessInstructions ?? '') ||
    checkIn !== (unit.defaultCheckIn ?? '15:00') ||
    checkOut !== (unit.defaultCheckOut ?? '12:00');

  useEffect(() => {
    setAccess(unit.accessInstructions ?? '');
    setCheckIn(unit.defaultCheckIn ?? '15:00');
    setCheckOut(unit.defaultCheckOut ?? '12:00');
  }, [unit.accessInstructions, unit.defaultCheckIn, unit.defaultCheckOut]);

  const saveConfig = async () => {
    setSavingConfig(true);
    const patch = {
      accessInstructions: access,
      defaultCheckIn: checkIn,
      defaultCheckOut: checkOut,
    };
    try {
      await api.updateUnit(unit.id, patch);
      updateUnit(unit.id, patch);
    } finally {
      setSavingConfig(false);
    }
  };

  // ----- Documents --------------------------------------------------------
  const [docs, setDocs] = useState<UnitDocument[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [showUpload, setShowUpload] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoadingDocs(true);
    api
      .getUnitDocuments(unit.id)
      .then((rows) => alive && setDocs(rows))
      .catch(() => alive && setDocs([]))
      .finally(() => alive && setLoadingDocs(false));
    return () => {
      alive = false;
    };
  }, [unit.id]);

  const handleUploaded = (doc: UnitDocument) => {
    setDocs((prev) => [doc, ...prev]);
    setShowUpload(false);
  };

  const deleteDoc = async (doc: UnitDocument) => {
    if (!(await confirmDeleteDocument(doc.title))) return;
    setDocs((prev) => prev.filter((d) => d.id !== doc.id));
    try {
      await api.deleteUnitDocument(unit.id, doc.id);
    } catch {
      api.getUnitDocuments(unit.id).then(setDocs).catch(() => {});
    }
  };

  const openDoc = (doc: UnitDocument) => {
    const w = window.open('', '_blank');
    if (!w) return;
    if (doc.fileType.startsWith('image/')) {
      w.document.write(`<img src="${doc.fileData}" style="max-width:100%" alt="${doc.title}" />`);
    } else {
      w.document.write(`<iframe src="${doc.fileData}" style="border:0;width:100%;height:100vh"></iframe>`);
    }
  };

  const downloadDoc = (doc: UnitDocument) => {
    const a = document.createElement('a');
    a.href = doc.fileData;
    a.download = doc.fileName || doc.title;
    a.click();
  };

  return (
    <div className="space-y-4 pt-1">
      {/* ===== IMAGE GALLERY ===== */}
      <div className="bg-white rounded-xl border border-[#F0EBE3] p-4">
        <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Images size={16} className="text-[#C49A6C]" />
            <h4 className={`${cardTitleCls} text-[#2B2B2B]`}>صور الوحدة ({gallery.length})</h4>
          </div>
          {canManage && imagesDirty && (
            <button
              onClick={saveGallery}
              disabled={savingImages}
              className="flex items-center gap-1.5 text-xs font-medium text-white bg-[var(--viora-primary)] hover:bg-[var(--viora-primary-dark)] rounded-lg px-3 py-1.5 transition-colors disabled:opacity-50"
            >
              {savingImages ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              حفظ الصور
            </button>
          )}
        </div>
        {canManage ? (
          <PhotoUpload value={gallery} onChange={setGallery} max={12} compact />
        ) : gallery.length === 0 ? (
          <p className={`${emptyStateCls} text-center py-4`}>لا توجد صور لهذه الوحدة</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {gallery.map((src, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={src} alt={`صورة ${i + 1}`} className="w-20 h-20 object-cover rounded-lg border border-gray-200" />
            ))}
          </div>
        )}
      </div>

      {/* ===== ACCESS INSTRUCTIONS + DEFAULT CHECK-IN/OUT ===== */}
      <div className="bg-white rounded-xl border border-[#F0EBE3] p-4">
        <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
          <div className="flex items-center gap-2">
            <KeyRound size={16} className="text-[#C49A6C]" />
            <h4 className={`${cardTitleCls} text-[#2B2B2B]`}>تعليمات الدخول والإعدادات الافتراضية</h4>
          </div>
          {canManage && configDirty && (
            <button
              onClick={saveConfig}
              disabled={savingConfig}
              className="flex items-center gap-1.5 text-xs font-medium text-white bg-[var(--viora-primary)] hover:bg-[var(--viora-primary-dark)] rounded-lg px-3 py-1.5 transition-colors disabled:opacity-50"
            >
              {savingConfig ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              حفظ الإعدادات
            </button>
          )}
        </div>

        <label className={`block ${labelCls} text-gray-600 mb-1`}>تعليمات الدخول</label>
        {canManage ? (
          <textarea
            value={access}
            onChange={(e) => setAccess(e.target.value)}
            rows={3}
            placeholder="مثال: مكان صندوق المفاتيح، رمز البوابة، موقف السيارة، ملاحظات المصعد…"
            className="lux-input w-full text-sm"
          />
        ) : (
          <p className="text-sm text-gray-600 whitespace-pre-wrap min-h-[1.5rem]">
            {access || <span className="text-gray-400">لا توجد تعليمات دخول</span>}
          </p>
        )}

        <div className="grid grid-cols-2 gap-3 mt-3">
          <div>
            <label className={`flex items-center gap-1 ${labelCls} text-gray-600 mb-1`}>
              <Clock size={12} /> تسجيل الدخول الافتراضي
            </label>
            {canManage ? (
              <input type="time" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} className="lux-input w-full text-sm" />
            ) : (
              <p className="text-sm text-gray-700">{checkIn}</p>
            )}
          </div>
          <div>
            <label className={`flex items-center gap-1 ${labelCls} text-gray-600 mb-1`}>
              <Clock size={12} /> تسجيل الخروج الافتراضي
            </label>
            {canManage ? (
              <input type="time" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} className="lux-input w-full text-sm" />
            ) : (
              <p className="text-sm text-gray-700">{checkOut}</p>
            )}
          </div>
        </div>
      </div>

      {/* ===== UNIT DOCUMENTS ===== */}
      <div className="bg-white rounded-xl border border-[#F0EBE3] p-4">
        <div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
          <div className="flex items-center gap-2">
            <FileText size={16} className="text-[#C49A6C]" />
            <h4 className={`${cardTitleCls} text-[#2B2B2B]`}>مستندات الوحدة ({docs.length})</h4>
          </div>
          {canManage && (
            <button
              onClick={() => setShowUpload(true)}
              className="flex items-center gap-1.5 text-xs font-medium text-white bg-[var(--viora-primary)] hover:bg-[var(--viora-primary-dark)] rounded-lg px-3 py-1.5 transition-colors"
            >
              <Plus size={14} /> إضافة مستند
            </button>
          )}
        </div>
        <p className={`${metaCls} mb-3`}>مستندات خاصة بالوحدة (جرد، أدلة أجهزة، فحص، تأمين، مخطط).</p>

        {loadingDocs ? (
          <div className="flex items-center justify-center py-6 text-gray-400">
            <Loader2 size={18} className="animate-spin" />
          </div>
        ) : docs.length === 0 ? (
          <p className={`${emptyStateCls} text-center py-4`}>لا توجد مستندات لهذه الوحدة بعد</p>
        ) : (
          <div className="space-y-2">
            {docs.map((doc) => {
              const isImage = doc.fileType.startsWith('image/');
              return (
                <div key={doc.id} className="flex items-center gap-3 p-2.5 rounded-lg border border-gray-100 hover:bg-gray-50 transition-colors">
                  <div className="p-2 rounded-lg bg-orange-50 shrink-0">
                    {isImage ? <FileImage size={16} className="text-orange-600" /> : <FileText size={16} className="text-orange-600" />}
                  </div>
                  <button type="button" onClick={() => openDoc(doc)} className="flex-1 min-w-0 text-start">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium text-gray-900 truncate">{doc.title}</span>
                      <span className={`px-2 py-0.5 rounded-full ${badgeCls} ${CATEGORY_STYLE[doc.category] ?? CATEGORY_STYLE.other}`}>
                        {CATEGORY_LABELS[doc.category] ?? CATEGORY_LABELS.other}
                      </span>
                    </div>
                    <p className={`${metaCls} truncate`}>
                      {doc.fileName}
                      {doc.fileSize ? ` · ${formatBytes(doc.fileSize)}` : ''}
                      {doc.uploaderName ? ` · ${doc.uploaderName}` : ''}
                    </p>
                    {doc.notes && <p className={`${metaCls} mt-0.5 truncate`}>{doc.notes}</p>}
                  </button>
                  <button onClick={() => downloadDoc(doc)} title="تنزيل" className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 shrink-0">
                    <Download size={15} />
                  </button>
                  {canManage && (
                    <button onClick={() => deleteDoc(doc)} title="حذف" className="p-2 rounded-lg text-red-500 hover:bg-red-50 shrink-0">
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {showUpload && (
        <UploadUnitDocumentModal unitId={unit.id} onClose={() => setShowUpload(false)} onUploaded={handleUploaded} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Upload dialog
// ---------------------------------------------------------------------------
function UploadUnitDocumentModal({
  unitId,
  onClose,
  onUploaded,
}: {
  unitId: string;
  onClose: () => void;
  onUploaded: (doc: UnitDocument) => void;
}) {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [category, setCategory] = useState<UnitDocumentCategory>('other');
  const [fileData, setFileData] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState(0);
  const [fileType, setFileType] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const pickFile = (file: File | null) => {
    if (!file) return;
    const okType = file.type === 'application/pdf' || file.type.startsWith('image/');
    if (!okType) {
      setError('يُسمح فقط بملفات PDF أو الصور');
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      setFileData(reader.result as string);
      setFileName(file.name);
      setFileSize(file.size);
      setFileType(file.type);
      if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ''));
    };
    reader.readAsDataURL(file);
  };

  const submit = async () => {
    if (!title.trim() || !fileData) {
      setError('العنوان والملف مطلوبان');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const doc = await api.uploadUnitDocument(unitId, {
        title: title.trim(),
        notes: notes.trim() || undefined,
        category,
        fileData,
        fileName,
        fileSize,
        fileType,
      });
      onUploaded(doc);
    } catch {
      setError('تعذّر حفظ المستند. تأكد من حجم الملف ثم أعد المحاولة.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-[#2B2B2B]/40 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl w-full max-w-lg p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className={`${modalTitleCls} text-gray-900`}>إضافة مستند للوحدة</h3>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-600">
            <X size={20} />
          </button>
        </div>

        <div>
          <label className={`block ${labelCls} text-gray-700 mb-1`}>العنوان *</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className="lux-input w-full" placeholder="مثال: قائمة جرد الأثاث" />
        </div>

        <div>
          <label className={`block ${labelCls} text-gray-700 mb-1`}>التصنيف</label>
          <select value={category} onChange={(e) => setCategory(e.target.value as UnitDocumentCategory)} className="lux-input w-full">
            {(Object.keys(CATEGORY_LABELS) as UnitDocumentCategory[]).map((c) => (
              <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
            ))}
          </select>
        </div>

        <div>
          <label className={`block ${labelCls} text-gray-700 mb-1`}>ملاحظات</label>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="lux-input w-full" placeholder="اختياري" />
        </div>

        <div>
          <label className={`block ${labelCls} text-gray-700 mb-1`}>الملف * (PDF أو صورة)</label>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="w-full border-2 border-dashed border-gray-200 rounded-xl p-4 text-gray-500 hover:border-[#C49A6C] hover:text-[#C49A6C] transition-colors flex items-center justify-center gap-2"
          >
            <UploadCloud size={18} />
            {fileName ? fileName : 'اختر ملفاً'}
          </button>
          <input ref={inputRef} type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => pickFile(e.target.files?.[0] ?? null)} />
          {fileSize > 0 && <p className={`${metaCls} mt-1`}>{formatBytes(fileSize)}</p>}
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button onClick={onClose} className={`px-4 py-2 ${buttonCls} text-gray-600 hover:bg-gray-100 rounded-lg`}>إلغاء</button>
          <button
            onClick={submit}
            disabled={busy}
            className={`flex items-center gap-1.5 px-4 py-2 ${buttonCls} text-white bg-[var(--viora-primary)] hover:bg-[var(--viora-primary-dark)] rounded-lg disabled:opacity-50`}
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            حفظ
          </button>
        </div>
      </div>
    </div>
  );
}
