// VIORA — brand square for a Channex channel code.
//
// The platform list is Channex's, not ours, so this is presentation only:
// a colour + initial for codes we recognise, and a neutral derived square for
// everything else. A platform we've never heard of still renders correctly —
// the catalogue must never be gated on VIORA knowing a brand colour.

/** Known Channex adapter codes → brand colour + square initial. */
const KNOWN: Record<string, { color: string; initial: string }> = {
  booking: { color: '#003580', initial: 'B.' },
  bookingcom: { color: '#003580', initial: 'B.' },
  airbnb: { color: '#FF385C', initial: 'A' },
  agoda: { color: '#EA580C', initial: 'Ag' },
  expedia: { color: '#FFC72C', initial: 'Ex' },
  homeaway: { color: '#0EA5A4', initial: 'V' },
  vrbo: { color: '#0EA5A4', initial: 'V' },
  hotelbeds: { color: '#0F766E', initial: 'Hb' },
  klook: { color: '#FF5722', initial: 'Kl' },
  google: { color: '#4285F4', initial: 'G' },
  tripadvisor: { color: '#34E0A1', initial: 'Tr' },
  despegar: { color: '#4A90D9', initial: 'De' },
  ctrip: { color: '#2577E3', initial: 'Ct' },
  trip: { color: '#2577E3', initial: 'Tp' },
  hostelworld: { color: '#F05A28', initial: 'Hw' },
};

/** Neutral palette for platforms with no brand entry — stable per code. */
const FALLBACK_COLORS = ['#6E6E6E', '#7C3AED', '#0891B2', '#B45309', '#4D7C0F', '#BE185D'];

function hashCode(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(hash);
}

/**
 * A colour + one-or-two-letter square for a channel.
 *
 * `title` is used for the fallback initial so an unknown platform still shows
 * something readable ("Hotelbeds" → "Ho") rather than a question mark.
 */
export function platformBrand(code: string, title?: string): { color: string; initial: string } {
  const key = code.toLowerCase().replace(/[^a-z]/g, '');
  const known = KNOWN[key];
  if (known) return known;

  const label = (title || code).trim();
  return {
    color: FALLBACK_COLORS[hashCode(key || label) % FALLBACK_COLORS.length],
    initial: label.slice(0, 2) || '؟',
  };
}
