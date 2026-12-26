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
} from 'lucide-react';
import { useAppStore } from '@/store';
import { api } from '@/lib/data/client';
import PhotoUpload from '@/components/tasks/PhotoUpload';
import type { Property, PropertyDocument, PropertyDocumentCategory } from '@/types';
import { sectionTitleCls, labelCls, badgeCls, metaCls, emptyStateCls, modalTitleCls, buttonCls } from '@/components/ui/typography';
import { confirmDeleteDocument } from '@/components/ui/confirm-prompts';

const CATEGORY_LABELS: Record<PropertyDocumentCategory, string> = {
  deed: 'صك ملكية',
  permit: 'رخصة/تصريح',
  insurance: 'تأمين',
  inspection: 'تقرير فحص',
  floor_plan: 'مخطط',
  other: 'أخرى',
};

const CATEGORY_STYLE: Record<PropertyDocumentCategory, string> = {
  deed: 'bg-amber-100 text-amber-700',
  permit: 'bg-blue-100 text-blue-700',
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
 * Property profile media: a photo gallery (persisted on property.images) and a
 * property-scoped documents cabinet (title deeds, permits, insurance, ...).
 */
export default function PropertyMediaPanel({
  property,
  canManage,
}: {
  property: Property;
  canManage: boolean;
}) {
  const { updateProperty } = useAppStore();

  // ----- Image gallery ----------------------------------------------------
  const [gallery, setGallery] = useState<string[]>(property.images ?? []);
  const [savingImages, setSavingImages] = useState(false);
  const dirty =
    JSON.stringify(gallery) !== JSON.stringify(property.images ?? []);

  // Keep local state in sync if the property prop changes (e.g. re-hydrate).
  useEffect(() => {
    setGallery(property.images ?? []);
  }, [property.images]);

  const saveGallery = async () => {
    setSavingImages(true);
    try {
      await api.updateProperty(property.id, { images: gallery });
      // Reflect in the global store so other screens see the update.
      updateProperty(property.id, { images: gallery });
    } finally {
      setSavingImages(false);
    }
  };

  // ----- Documents --------------------------------------------------------
  const [docs, setDocs] = useState<PropertyDocument[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [showUpload, setShowUpload] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoadingDocs(true);
    api
      .getPropertyDocuments(property.id)
      .then((rows) => alive && setDocs(rows))
      .catch(() => alive && setDocs([]))
      .finally(() => alive && setLoadingDocs(false));
    return () => {
      alive = false;
    };
  }, [property.id]);

  const handleUploaded = (doc: PropertyDocument) => {
    setDocs((prev) => [doc, ...prev]);
    setShowUpload(false);
  };

  const deleteDoc = async (doc: PropertyDocument) => {
    if (!(await confirmDeleteDocument(doc.title))) return;
    setDocs((prev) => prev.filter((d) => d.id !== doc.id));
    try {
      await api.deletePropertyDocument(property.id, doc.id);
    } catch {
      // On failure, refetch to restore accurate state.
      api.getPropertyDocuments(property.id).then(setDocs).catch(() => {});
    }
  };

  const openDoc = (doc: PropertyDocument) => {
    const w = window.open('', '_blank');
    if (!w) return;
    if (doc.fileType.startsWith('image/')) {
      w.document.write(
        `<img src="${doc.fileData}" style="max-width:100%" alt="${doc.title}" />`,
      );
    } else {
      w.document.write(
        `<iframe src="${doc.fileData}" style="border:0;width:100%;height:100vh"></iframe>`,
      );
    }
  };

  const downloadDoc = (doc: PropertyDocument) => {
    const a = document.createElement('a');
    a.href = doc.fileData;
    a.download = doc.fileName || doc.title;
    a.click();
  };

  return (
    <>
      {/* ===== IMAGE GALLERY ===== */}
      <section className="lux-card p-5">
        <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
          <div className="flex items-center gap-2">
            <Images size={18} className="text-[#C49A6C]" />
            <h2 className={`${sectionTitleCls} text-[#2B2B2B]`}>
              صور العقار ({gallery.length})
            </h2>
          </div>
          {canManage && dirty && (
            <button
              onClick={saveGallery}
              disabled={savingImages}
              className={`flex items-center gap-1.5 ${buttonCls} text-white bg-[var(--viora-primary)] hover:bg-[var(--viora-primary-dark)] rounded-xl px-3 py-2 transition-colors disabled:opacity-50`}
            >
              {savingImages ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              حفظ الصور
            </button>
          )}
        </div>

        {canManage ? (
          <PhotoUpload value={gallery} onChange={setGallery} max={12} />
        ) : gallery.length === 0 ? (
          <p className={`${emptyStateCls} text-center py-6`}>لا توجد صور لهذا العقار</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {gallery.map((src, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={i}
                src={src}
                alt={`صورة ${i + 1}`}
                className="w-24 h-24 object-cover rounded-lg border border-gray-200"
              />
            ))}
          </div>
        )}
      </section>

      {/* ===== PROPERTY DOCUMENTS ===== */}
      <section className="lux-card p-5">
        <div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
          <div className="flex items-center gap-2">
            <FileText size={18} className="text-[#C49A6C]" />
            <h2 className={`${sectionTitleCls} text-[#2B2B2B]`}>
              مستندات العقار ({docs.length})
            </h2>
          </div>
          {canManage && (
            <button
              onClick={() => setShowUpload(true)}
              className={`flex items-center gap-1.5 ${buttonCls} text-white bg-[var(--viora-primary)] hover:bg-[var(--viora-primary-dark)] rounded-xl px-3 py-2 transition-colors`}
            >
              <Plus size={16} /> إضافة مستند
            </button>
          )}
        </div>
        <p className={`${metaCls} mb-4`}>
          مستندات مرتبطة مباشرةً بالعقار (صكوك، رخص، تأمين، تقارير فحص).
        </p>

        {loadingDocs ? (
          <div className="flex items-center justify-center py-8 text-gray-400">
            <Loader2 size={20} className="animate-spin" />
          </div>
        ) : docs.length === 0 ? (
          <div className="text-center py-8">
            <FileText className="mx-auto text-[#C49A6C]/50 mb-3" size={36} />
            <p className={emptyStateCls}>لا توجد مستندات لهذا العقار بعد</p>
          </div>
        ) : (
          <div className="space-y-2">
            {docs.map((doc) => {
              const isImage = doc.fileType.startsWith('image/');
              return (
                <div
                  key={doc.id}
                  className="flex items-center gap-3 p-3 rounded-xl border border-gray-100 hover:bg-gray-50 transition-colors"
                >
                  <div className="p-2 rounded-lg bg-orange-50 shrink-0">
                    {isImage ? (
                      <FileImage size={18} className="text-orange-600" />
                    ) : (
                      <FileText size={18} className="text-orange-600" />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => openDoc(doc)}
                    className="flex-1 min-w-0 text-start"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-gray-900 truncate">{doc.title}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full ${badgeCls} ${CATEGORY_STYLE[doc.category] ?? CATEGORY_STYLE.other}`}
                      >
                        {CATEGORY_LABELS[doc.category] ?? CATEGORY_LABELS.other}
                      </span>
                    </div>
                    <p className={`${metaCls} truncate`}>
                      {doc.fileName}
                      {doc.fileSize ? ` · ${formatBytes(doc.fileSize)}` : ''}
                      {doc.uploaderName ? ` · ${doc.uploaderName}` : ''}
                    </p>
                    {doc.notes && (
                      <p className={`${metaCls} mt-0.5 truncate`}>{doc.notes}</p>
                    )}
                  </button>
                  <button
                    onClick={() => downloadDoc(doc)}
                    title="تنزيل"
                    className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 shrink-0"
                  >
                    <Download size={16} />
                  </button>
                  {canManage && (
                    <button
                      onClick={() => deleteDoc(doc)}
                      title="حذف"
                      className="p-2 rounded-lg text-red-500 hover:bg-red-50 shrink-0"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {showUpload && (
        <UploadDocumentModal
          propertyId={property.id}
          onClose={() => setShowUpload(false)}
          onUploaded={handleUploaded}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Upload dialog
// ---------------------------------------------------------------------------
function UploadDocumentModal({
  propertyId,
  onClose,
  onUploaded,
}: {
  propertyId: string;
  onClose: () => void;
  onUploaded: (doc: PropertyDocument) => void;
}) {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [category, setCategory] = useState<PropertyDocumentCategory>('other');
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
      const doc = await api.uploadPropertyDocument(propertyId, {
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
          <h3 className={`${modalTitleCls} text-gray-900`}>إضافة مستند للعقار</h3>
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-gray-600">
            <X size={20} />
          </button>
        </div>

        <div>
          <label className={`block ${labelCls} text-gray-700 mb-1`}>العنوان *</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="lux-input w-full"
            placeholder="مثال: صك الملكية"
          />
        </div>

        <div>
          <label className={`block ${labelCls} text-gray-700 mb-1`}>التصنيف</label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as PropertyDocumentCategory)}
            className="lux-input w-full"
          >
            {(Object.keys(CATEGORY_LABELS) as PropertyDocumentCategory[]).map((c) => (
              <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
            ))}
          </select>
        </div>

        <div>
          <label className={`block ${labelCls} text-gray-700 mb-1`}>ملاحظات</label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="lux-input w-full"
            placeholder="اختياري"
          />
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
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,image/*"
            className="hidden"
            onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
          />
          {fileSize > 0 && (
            <p className={`${metaCls} mt-1`}>{formatBytes(fileSize)}</p>
          )}
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button onClick={onClose} className={`px-4 py-2 ${buttonCls} text-gray-600 hover:bg-gray-100 rounded-lg`}>
            إلغاء
          </button>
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
