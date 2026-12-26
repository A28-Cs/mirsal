import { describe, it, expect } from 'vitest';
import { translateString } from '@/lib/i18n/auto-translate';
import { AR_EN_A } from '@/lib/i18n/ar-en-a';
import { AR_EN_B } from '@/lib/i18n/ar-en-b';
import { AR_EN_C } from '@/lib/i18n/ar-en-c';

describe('translateString', () => {
  it('translates an exact dictionary hit', () => {
    expect(translateString('الحجوزات')).toBe('Bookings');
    expect(translateString('حفظ التعديلات')).toBe('Save changes');
  });

  it('ignores surrounding whitespace', () => {
    expect(translateString('  الإعدادات  ')).toBe('Settings');
  });

  it('leaves untranslated Arabic alone (user data is never mangled)', () => {
    // A guest name is not in the dictionary — it must stay as-is.
    expect(translateString('تركي الشمري')).toBeNull();
    expect(translateString('شركة أركان العقارية')).toBeNull();
  });

  it('leaves non-Arabic text alone', () => {
    expect(translateString('Booking.com')).toBeNull();
    expect(translateString('SAR 1,500')).toBeNull();
    expect(translateString('')).toBeNull();
  });

  it('fills numbers back into pattern entries', () => {
    expect(translateString('5 ليلة')).toBe('5 nights');
    expect(translateString('19 وحدة')).toBe('19 units');
    expect(translateString('تم توليد الرمز 9156')).toBe('Code 9156 generated');
  });

  it('converts Arabic-Indic digits inside patterns', () => {
    expect(translateString('٧ أيام')).toBe('7 days');
  });

  it('keeps multiple placeholders in order', () => {
    expect(translateString('حجز • 2026-06-30 → 2026-07-05')).toBe(
      'Booking • 2026-06-30 → 2026-07-05',
    );
    expect(translateString('محتسب تلقائياً: 5 ليلة × 1500 ر.س')).toBe(
      'Auto-calculated: 5 nights × 1500 SAR',
    );
  });
});

describe('dictionary integrity', () => {
  const all = { ...AR_EN_A, ...AR_EN_B, ...AR_EN_C };

  it('has no empty translations', () => {
    for (const [ar, en] of Object.entries(all)) {
      expect(en, ar).toBeTruthy();
    }
  });

  it('keeps the placeholder count balanced on both sides', () => {
    for (const [ar, en] of Object.entries(all)) {
      const arHashes = (ar.match(/#/g) ?? []).length;
      const enHashes = (en.match(/#/g) ?? []).length;
      expect(enHashes, `${ar} → ${en}`).toBe(arHashes);
    }
  });

  it('never maps an Arabic key to Arabic output', () => {
    const arabic = /[؀-ۿ]/;
    for (const [ar, en] of Object.entries(all)) {
      expect(arabic.test(en), `${ar} → ${en}`).toBe(false);
    }
  });

  it('covers the shared chrome the dashboard always shows', () => {
    for (const key of ['لوحة التحكم', 'الإعدادات', 'تسجيل الخروج', 'حفظ', 'إلغاء', 'حذف']) {
      expect(all[key], key).toBeTruthy();
    }
  });
});
