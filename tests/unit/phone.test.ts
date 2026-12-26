// VIORA — phone normalization.
//
// Every shape an operator or a guest can type has to land on the same
// international value, because that value is what the SMS/WhatsApp/Tap
// gateways are handed verbatim. The WhatsApp senders used to strip non-digits
// and nothing else, so a stored '05…' became an invalid recipient id and the
// message silently never arrived — the regression at the bottom pins that.

import { describe, it, expect } from 'vitest';
import {
  normalizePhone,
  splitPhoneValue,
  composeNationalNumber,
  normalizePhoneForStorage,
  phoneMatches,
  toAsciiDigits,
  toDialingDigits,
  PHONE_COUNTRIES,
  DEFAULT_DIAL,
} from '@/lib/phone';

const SAUDI = '+966501234567';

describe('toAsciiDigits', () => {
  it('converts Arabic-Indic and Persian digits', () => {
    expect(toAsciiDigits('٠٥٠١٢٣٤٥٦٧')).toBe('0501234567');
    expect(toAsciiDigits('۰۵۰۱۲۳۴۵۶۷')).toBe('0501234567');
  });

  it('leaves ASCII digits and other characters alone', () => {
    expect(toAsciiDigits('+966 50')).toBe('+966 50');
  });
});

describe('normalizePhone', () => {
  it('keeps an already-canonical number canonical', () => {
    expect(normalizePhone(SAUDI)).toBe(SAUDI);
  });

  it('accepts every way of writing the same Saudi mobile', () => {
    for (const input of [
      '00966501234567',
      '+966 50-123 4567',
      '966501234567',
      '+9660501234567', // country code AND a trunk zero
      '0501234567',
      '501234567',
      '٠٥٠١٢٣٤٥٦٧',
      '(050) 123 4567',
    ]) {
      expect(normalizePhone(input)).toBe(SAUDI);
    }
  });

  it('strips invisible direction marks that ride along on RTL copy-paste', () => {
    expect(normalizePhone('‏0501234567‎')).toBe(SAUDI);
  });

  it('prepends the selected country to a bare national number', () => {
    expect(normalizePhone('501234567', '971')).toBe('+971501234567');
    expect(normalizePhone('01001234567', '20')).toBe('+201001234567');
  });

  it('respects an explicit country code over the selected one', () => {
    expect(normalizePhone('+201001234567', '966')).toBe('+201001234567');
  });

  it('keeps an unknown country code as given', () => {
    expect(normalizePhone('+35812345678')).toBe('+35812345678');
  });

  it('returns empty for input with no number in it', () => {
    expect(normalizePhone('')).toBe('');
    expect(normalizePhone('   ')).toBe('');
    expect(normalizePhone('abc')).toBe('');
    expect(normalizePhone('+')).toBe('');
  });

  it('does not mistake a short bare number for an international one', () => {
    // '20…' is Egypt's dial code, but 7 digits is too short to be a full
    // Egyptian number — it is a local number in the selected country.
    expect(normalizePhone('2012345', '966')).toBe('+9662012345');
  });

  it('keeps the trunk zero for a country that dials it internationally', () => {
    // Italy: a Rome landline is +39 06 12345678, not +39 6 12345678 — unlike
    // every other country in the table, the leading 0 is not a local-only
    // habit to strip once a country code is added.
    expect(normalizePhone('+390612345678')).toBe('+390612345678');
  });
});

describe('splitPhoneValue', () => {
  it('splits a canonical number into picker + national parts', () => {
    expect(splitPhoneValue(SAUDI)).toEqual({ dial: '966', national: '501234567' });
  });

  it('parses a legacy local value stored before normalization existed', () => {
    expect(splitPhoneValue('0501234567')).toEqual({ dial: '966', national: '501234567' });
  });

  it('falls back to the given default for an empty value', () => {
    expect(splitPhoneValue('', '971')).toEqual({ dial: '971', national: '' });
  });

  it('keeps an unknown country number whole rather than cutting it', () => {
    expect(splitPhoneValue('+35812345678')).toEqual({ dial: DEFAULT_DIAL, national: '35812345678' });
  });

});

describe('composeNationalNumber', () => {
  // What PhoneInput saves. normalizePhone must NOT be used here: its
  // guess-the-country heuristic silently rewrote national numbers that happen
  // to start with another country's dial code.
  it('keeps the number in the country the picker selected', () => {
    // Egypt's own mobile prefix starts with 1 — US's whole dial code.
    expect(composeNationalNumber('1001234567', '20')).toBe('+201001234567');
    // Russia is '7', so a Saudi number starting with 7 used to become Russian.
    expect(composeNationalNumber('7012345678', '966')).toBe('+9667012345678');
    // '20' is Egypt; a Saudi number starting with 20 used to become Egyptian.
    expect(composeNationalNumber('2012345678', '966')).toBe('+9662012345678');
  });

  it('strips a trunk zero and converts Arabic-Indic digits', () => {
    expect(composeNationalNumber('0501234567', '966')).toBe('+966501234567');
    expect(composeNationalNumber('٠٥٠١٢٣٤٥٦٧', '966')).toBe('+966501234567');
    expect(composeNationalNumber('50 123 4567', '966')).toBe('+966501234567');
  });

  it('strips the country code when the user repeats it in the number field', () => {
    expect(composeNationalNumber('966501234567', '966')).toBe('+966501234567');
  });

  it('is empty for input with no number in it', () => {
    expect(composeNationalNumber('', '966')).toBe('');
    expect(composeNationalNumber('abc', '966')).toBe('');
    expect(composeNationalNumber('0', '966')).toBe('');
  });

  it('round-trips through splitPhoneValue for every country in the table', () => {
    for (const c of PHONE_COUNTRIES) {
      const composed = composeNationalNumber('501234567', c.dial);
      expect(composed).toBe(`+${c.dial}501234567`);
      expect(splitPhoneValue(composed, c.dial)).toEqual({ dial: c.dial, national: '501234567' });
    }
  });

  it('keeps the trunk zero when the selected country dials it internationally', () => {
    expect(composeNationalNumber('0612345678', '39')).toBe('+390612345678');
  });
});

describe('toDialingDigits', () => {
  it('produces the digits-only form gateways expect', () => {
    // The WhatsApp bug: '05…' used to be passed through untouched.
    expect(toDialingDigits('0501234567')).toBe('966501234567');
    expect(toDialingDigits(SAUDI)).toBe('966501234567');
    expect(toDialingDigits('')).toBe('');
  });
});

describe('phoneMatches', () => {
  it('finds a canonical row from what an operator reads off a screen', () => {
    expect(phoneMatches(SAUDI, '0501234567')).toBe(true);
    expect(phoneMatches('0501234567', SAUDI)).toBe(true);
    expect(phoneMatches(SAUDI, '')).toBe(true);
    expect(phoneMatches(SAUDI, '0509999999')).toBe(false);
    expect(phoneMatches('', '05')).toBe(false);
  });

  // The bug: normalising the query under a hardcoded Saudi default meant a
  // non-Saudi guest's national-format number could never match their own
  // canonical row — only Saudi/Egypt passed, and only by coincidence.
  it('finds a guest by the national-format number of their OWN country', () => {
    expect(phoneMatches('+962791234567', '0791234567')).toBe(true); // Jordan
    expect(phoneMatches('+447911123456', '07911123456')).toBe(true); // UK
    expect(phoneMatches('+201001234567', '01001234567')).toBe(true); // Egypt
  });

  it('does not match a different guest in the same country', () => {
    expect(phoneMatches('+962791234567', '0797777777')).toBe(false);
  });
});

describe('normalizePhoneForStorage', () => {
  // The write-path guard: PATCH routes call this on every save, and the
  // column may still hold years of pre-existing free text, not something
  // PhoneInput ever produced.
  it('normalizes a real phone number the same as normalizePhone', () => {
    expect(normalizePhoneForStorage('0501234567')).toBe(SAUDI);
  });

  it('clears the field for an intentionally empty value', () => {
    expect(normalizePhoneForStorage('')).toBe('');
    expect(normalizePhoneForStorage('   ')).toBe('');
  });

  // Regression: normalizePhone alone would silently turn this into '',
  // erasing a stored number because a PATCH touched an unrelated field.
  it('keeps free text with no digits instead of erasing it', () => {
    expect(normalizePhoneForStorage('سيتم التأكيد')).toBe('سيتم التأكيد');
  });

  // Regression: normalizePhone alone would fuse two numbers into one
  // undialable 20-digit string.
  it('keeps two numbers separated by a slash instead of fusing them', () => {
    const legacy = '0501234567 / 0555555555';
    expect(normalizePhoneForStorage(legacy)).toBe(legacy);
  });
});

describe('PHONE_COUNTRIES', () => {
  it('leads with Saudi Arabia, the product default', () => {
    expect(PHONE_COUNTRIES[0].iso).toBe('SA');
    expect(PHONE_COUNTRIES[0].dial).toBe(DEFAULT_DIAL);
  });

  it('has no duplicate ISO codes', () => {
    const isos = PHONE_COUNTRIES.map((c) => c.iso);
    expect(new Set(isos).size).toBe(isos.length);
  });

  it('carries no dial code that would shadow a bare Saudi mobile', () => {
    // A bare '5xxxxxxxx' must never be read as some other country's number.
    const shadowing = PHONE_COUNTRIES.filter((c) => c.dial.startsWith('5'));
    expect(shadowing).toEqual([]);
  });
});
