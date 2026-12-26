// VIORA — phone numbers: one country table, one normalizer.
//
// Numbers arrive in every shape a human (or an OTA) can produce: 0501234567,
// 501234567, +966 50-123 4567, 00966…, ٠٥٠١٢٣٤٥٦٧. Providers accept exactly
// one: digits in international form. This module is the single place that
// bridges the two, replacing the four near-identical Saudi normalizers that
// used to live in the SMS / WhatsApp / Tap send paths.
//
// It normalizes, it does not validate: the DB holds years of free-text phone
// values and every column is a plain String, so rejecting "wrong" lengths here
// would only break sending for rows we can still make sense of.

export interface PhoneCountry {
  /** ISO 3166-1 alpha-2 — the picker's value, since dial codes are not unique (+1). */
  iso: string;
  nameAr: string;
  nameEn: string;
  /** Dial code digits, no '+'. */
  dial: string;
  flag: string;
}

/** Saudi Arabia — the default for a Saudi-market product. */
export const DEFAULT_DIAL = '966';

/**
 * Countries offered in the picker, in display order: Saudi first, then the
 * GCC, the wider Arab world, and the rest sorted by how likely a guest is to
 * carry that number.
 *
 * Deliberately curated rather than a full ISO dump: `normalizePhone` guesses a
 * missing '+' by longest-prefix matching against these dial codes, and codes
 * like +590 would swallow bare Saudi mobiles that start with 5. Adding a
 * country means checking it cannot shadow a local number.
 */
export const PHONE_COUNTRIES: PhoneCountry[] = [
  { iso: 'SA', nameAr: 'السعودية', nameEn: 'Saudi Arabia', dial: '966', flag: '🇸🇦' },
  { iso: 'AE', nameAr: 'الإمارات', nameEn: 'United Arab Emirates', dial: '971', flag: '🇦🇪' },
  { iso: 'KW', nameAr: 'الكويت', nameEn: 'Kuwait', dial: '965', flag: '🇰🇼' },
  { iso: 'BH', nameAr: 'البحرين', nameEn: 'Bahrain', dial: '973', flag: '🇧🇭' },
  { iso: 'QA', nameAr: 'قطر', nameEn: 'Qatar', dial: '974', flag: '🇶🇦' },
  { iso: 'OM', nameAr: 'عُمان', nameEn: 'Oman', dial: '968', flag: '🇴🇲' },
  { iso: 'YE', nameAr: 'اليمن', nameEn: 'Yemen', dial: '967', flag: '🇾🇪' },
  { iso: 'EG', nameAr: 'مصر', nameEn: 'Egypt', dial: '20', flag: '🇪🇬' },
  { iso: 'JO', nameAr: 'الأردن', nameEn: 'Jordan', dial: '962', flag: '🇯🇴' },
  { iso: 'LB', nameAr: 'لبنان', nameEn: 'Lebanon', dial: '961', flag: '🇱🇧' },
  { iso: 'SY', nameAr: 'سوريا', nameEn: 'Syria', dial: '963', flag: '🇸🇾' },
  { iso: 'IQ', nameAr: 'العراق', nameEn: 'Iraq', dial: '964', flag: '🇮🇶' },
  { iso: 'PS', nameAr: 'فلسطين', nameEn: 'Palestine', dial: '970', flag: '🇵🇸' },
  { iso: 'SD', nameAr: 'السودان', nameEn: 'Sudan', dial: '249', flag: '🇸🇩' },
  { iso: 'LY', nameAr: 'ليبيا', nameEn: 'Libya', dial: '218', flag: '🇱🇾' },
  { iso: 'TN', nameAr: 'تونس', nameEn: 'Tunisia', dial: '216', flag: '🇹🇳' },
  { iso: 'DZ', nameAr: 'الجزائر', nameEn: 'Algeria', dial: '213', flag: '🇩🇿' },
  { iso: 'MA', nameAr: 'المغرب', nameEn: 'Morocco', dial: '212', flag: '🇲🇦' },
  { iso: 'MR', nameAr: 'موريتانيا', nameEn: 'Mauritania', dial: '222', flag: '🇲🇷' },
  { iso: 'SO', nameAr: 'الصومال', nameEn: 'Somalia', dial: '252', flag: '🇸🇴' },
  { iso: 'DJ', nameAr: 'جيبوتي', nameEn: 'Djibouti', dial: '253', flag: '🇩🇯' },
  { iso: 'KM', nameAr: 'جزر القمر', nameEn: 'Comoros', dial: '269', flag: '🇰🇲' },
  { iso: 'TR', nameAr: 'تركيا', nameEn: 'Turkey', dial: '90', flag: '🇹🇷' },
  { iso: 'GB', nameAr: 'المملكة المتحدة', nameEn: 'United Kingdom', dial: '44', flag: '🇬🇧' },
  { iso: 'US', nameAr: 'الولايات المتحدة', nameEn: 'United States', dial: '1', flag: '🇺🇸' },
  { iso: 'FR', nameAr: 'فرنسا', nameEn: 'France', dial: '33', flag: '🇫🇷' },
  { iso: 'DE', nameAr: 'ألمانيا', nameEn: 'Germany', dial: '49', flag: '🇩🇪' },
  { iso: 'IT', nameAr: 'إيطاليا', nameEn: 'Italy', dial: '39', flag: '🇮🇹' },
  { iso: 'ES', nameAr: 'إسبانيا', nameEn: 'Spain', dial: '34', flag: '🇪🇸' },
  { iso: 'NL', nameAr: 'هولندا', nameEn: 'Netherlands', dial: '31', flag: '🇳🇱' },
  { iso: 'CH', nameAr: 'سويسرا', nameEn: 'Switzerland', dial: '41', flag: '🇨🇭' },
  { iso: 'SE', nameAr: 'السويد', nameEn: 'Sweden', dial: '46', flag: '🇸🇪' },
  { iso: 'RU', nameAr: 'روسيا', nameEn: 'Russia', dial: '7', flag: '🇷🇺' },
  { iso: 'IN', nameAr: 'الهند', nameEn: 'India', dial: '91', flag: '🇮🇳' },
  { iso: 'PK', nameAr: 'باكستان', nameEn: 'Pakistan', dial: '92', flag: '🇵🇰' },
  { iso: 'BD', nameAr: 'بنغلاديش', nameEn: 'Bangladesh', dial: '880', flag: '🇧🇩' },
  { iso: 'LK', nameAr: 'سريلانكا', nameEn: 'Sri Lanka', dial: '94', flag: '🇱🇰' },
  { iso: 'NP', nameAr: 'نيبال', nameEn: 'Nepal', dial: '977', flag: '🇳🇵' },
  { iso: 'PH', nameAr: 'الفلبين', nameEn: 'Philippines', dial: '63', flag: '🇵🇭' },
  { iso: 'ID', nameAr: 'إندونيسيا', nameEn: 'Indonesia', dial: '62', flag: '🇮🇩' },
  { iso: 'MY', nameAr: 'ماليزيا', nameEn: 'Malaysia', dial: '60', flag: '🇲🇾' },
  { iso: 'CN', nameAr: 'الصين', nameEn: 'China', dial: '86', flag: '🇨🇳' },
  { iso: 'ET', nameAr: 'إثيوبيا', nameEn: 'Ethiopia', dial: '251', flag: '🇪🇹' },
  { iso: 'KE', nameAr: 'كينيا', nameEn: 'Kenya', dial: '254', flag: '🇰🇪' },
  { iso: 'NG', nameAr: 'نيجيريا', nameEn: 'Nigeria', dial: '234', flag: '🇳🇬' },
  { iso: 'ZA', nameAr: 'جنوب أفريقيا', nameEn: 'South Africa', dial: '27', flag: '🇿🇦' },
  { iso: 'AU', nameAr: 'أستراليا', nameEn: 'Australia', dial: '61', flag: '🇦🇺' },
];

/** Dial codes longest-first, so '966' is tried before '96'/'9'. */
const DIALS_BY_LENGTH = PHONE_COUNTRIES.map((c) => c.dial).sort((a, b) => b.length - a.length);

/**
 * Arabic-Indic (٠-٩) and Persian (۰-۹) digits -> ASCII. The UI is Arabic, so a
 * number typed on an Arabic keyboard is a normal thing to receive, not an edge
 * case — and every downstream provider would reject it verbatim.
 */
export function toAsciiDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (ch) => {
    const code = ch.charCodeAt(0);
    const base = code >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(code - base);
  });
}

/** The longest dial code that `digits` starts with, or null. */
function matchDial(digits: string): string | null {
  return DIALS_BY_LENGTH.find((dial) => digits.startsWith(dial)) ?? null;
}

/**
 * Countries whose national numbers keep the leading trunk zero even in full
 * international (E.164) form — Italy is the textbook case: a Rome landline is
 * dialled internationally as +39 06 12345678, not +39 6 12345678. Everywhere
 * else in the table, the trunk zero is a local-dialling habit that has to be
 * dropped once a country code is added, so it's the default.
 */
const KEEPS_TRUNK_ZERO = new Set(['39']);

/** Drop the national trunk prefix ('0') some people keep after the dial code. */
function stripTrunkZero(national: string, dial: string): string {
  return KEEPS_TRUNK_ZERO.has(dial) ? national : national.replace(/^0+/, '');
}

/**
 * Canonicalise any phone input to `+<digits>`, or '' when there is no number.
 *
 * `defaultDial` is the country to assume when the input carries no country
 * code of its own — the picker's current selection on the web, or Saudi for
 * server-side calls normalising values typed before this existed.
 *
 * Never invents a number: empty in, empty out. Never validates length.
 */
export function normalizePhone(raw: string, defaultDial: string = DEFAULT_DIAL): string {
  if (!raw) return '';

  // Copy-pasting from RTL text drags along direction marks; they are invisible
  // and would otherwise survive as "non-digits" in a value that looks clean.
  const cleaned = toAsciiDigits(raw).replace(/[‎‏؜]/g, '').trim();
  const explicitlyInternational = cleaned.startsWith('+') || cleaned.startsWith('00');

  let digits = cleaned.replace(/\D/g, '');
  if (!digits) return '';

  if (cleaned.startsWith('00')) digits = digits.slice(2);
  if (!digits) return '';

  if (explicitlyInternational) {
    const dial = matchDial(digits);
    // '+9660501234567' — a full local number pasted behind its own country code.
    if (dial) return `+${dial}${stripTrunkZero(digits.slice(dial.length), dial)}`;
    return `+${digits}`;
  }

  // A leading zero means a national trunk prefix: '0501234567' is local.
  if (digits.startsWith('0')) return `+${defaultDial}${stripTrunkZero(digits, defaultDial)}`;

  // No '+', no leading 0: either a bare national number ('501234567') or an
  // international one that lost its '+' along the way ('966501234567'). Only
  // read it as international when what follows the dial code is still long
  // enough to be a real subscriber number.
  const dial = matchDial(digits);
  if (dial && digits.length > dial.length + 6) {
    return `+${dial}${stripTrunkZero(digits.slice(dial.length), dial)}`;
  }

  return `+${defaultDial}${digits}`;
}

/**
 * Build the canonical number from a country picker's selection plus whatever
 * was typed into the national field.
 *
 * Distinct from `normalizePhone` on purpose: that one has to GUESS a country
 * for a bare string with no '+' (a legacy DB value, an OTA payload), and its
 * longest-prefix guess is wrong the moment a national number happens to start
 * with some other country's dial code — an Egyptian mobile `1001234567` looks
 * like US `+1` followed by seven digits. Here the picker has already answered
 * the country question, so guessing again can only corrupt the number.
 *
 * The one ambiguity left is a user repeating their own country code inside the
 * number field ("+966" selected, "966501234567" typed), which is unambiguous
 * enough to strip.
 */
export function composeNationalNumber(nationalText: string, dialCode: string): string {
  const digits = toAsciiDigits(nationalText).replace(/\D/g, '');
  if (!digits) return '';

  const repeatsOwnDial = digits.startsWith(dialCode) && digits.length > dialCode.length + 6;
  const national = stripTrunkZero(repeatsOwnDial ? digits.slice(dialCode.length) : digits, dialCode);

  return national ? `+${dialCode}${national}` : '';
}

/**
 * Split any stored value into the parts a country picker needs. Falls back to
 * `fallbackDial` for an empty value or an international number whose country
 * is not in the table (the digits are kept whole rather than silently cut).
 */
export function splitPhoneValue(
  raw: string,
  fallbackDial: string = DEFAULT_DIAL,
): { dial: string; national: string } {
  const normalized = normalizePhone(raw, fallbackDial);
  if (!normalized) return { dial: fallbackDial, national: '' };

  const digits = normalized.slice(1);
  const dial = matchDial(digits);
  if (!dial) return { dial: fallbackDial, national: digits };
  return { dial, national: digits.slice(dial.length) };
}

/** Digits only, international form — what SMS/WhatsApp gateways expect. */
export function toDialingDigits(raw: string, defaultDial: string = DEFAULT_DIAL): string {
  return normalizePhone(raw, defaultDial).replace(/^\+/, '');
}

/** A real subscriber number's digit count, ITU E.164's own bound (max 15). */
function looksLikeAPhoneNumber(canonical: string): boolean {
  const digitCount = canonical.replace(/^\+/, '').length;
  return digitCount >= 7 && digitCount <= 15;
}

/**
 * Normalise a value being WRITTEN at a form/API boundary, where the column
 * may still hold years of pre-existing free text (a note, two numbers
 * separated by a slash, an extension) rather than something PhoneInput ever
 * produced. Unlike `normalizePhone`, this never destroys what it can't
 * confidently parse: a value with no digits, or with so many digits that two
 * numbers have clearly been fused into one, is kept as typed instead of being
 * collapsed to '' or written out as an undialable string. An intentionally
 * empty value still clears the field.
 *
 * Only use this at write sites for a field a human (or an untrusted client)
 * can submit arbitrary text into. A value that already came from PhoneInput /
 * VPhoneField is already phone-shaped — normalize it directly.
 */
export function normalizePhoneForStorage(raw: string, defaultDial: string = DEFAULT_DIAL): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  const canonical = normalizePhone(trimmed, defaultDial);
  return looksLikeAPhoneNumber(canonical) ? canonical : trimmed;
}

/**
 * Does a stored phone value match what someone typed into a search box?
 *
 * Normalising both sides is what keeps search working across formats: rows
 * saved as '+9665…' are still found by an operator typing '05…' (how they read
 * the number off a screen), and rows saved before normalisation existed are
 * still found by the canonical form.
 *
 * The query is normalised under the STORED row's own country first, not a
 * hardcoded Saudi default — a Jordanian guest's row typed as '0791234567'
 * only matches '+962791234567' if the '0' is read as Jordan's trunk prefix,
 * not Saudi's. Falls back to the product default so a Saudi-format query
 * still finds a legacy row saved with no country code at all.
 */
export function phoneMatches(stored: string, query: string): boolean {
  if (!query) return true;
  if (!stored) return false;
  if (stored.includes(query)) return true;
  const normalizedStored = normalizePhone(stored);
  if (!normalizedStored) return false;

  const storedDial = matchDial(normalizedStored.slice(1)) ?? DEFAULT_DIAL;
  const needleUnderStoredDial = normalizePhone(query, storedDial);
  if (needleUnderStoredDial && normalizedStored.includes(needleUnderStoredDial)) return true;

  const needleUnderDefaultDial = normalizePhone(query, DEFAULT_DIAL);
  return !!needleUnderDefaultDial && normalizedStored.includes(needleUnderDefaultDial);
}
