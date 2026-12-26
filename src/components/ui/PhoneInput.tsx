'use client';

// Phone field with a country picker.
//
// Operators type Saudi numbers the way they say them out loud — 0501234567 —
// while every gateway wants +966501234567. Rather than asking people to change
// habits (and silently failing to deliver when they don't), the field accepts
// any of it: the picker sets the country, and whatever is typed is normalized
// into the canonical value the parent stores. Paste a full international
// number and the picker follows it.
//
// The value handed to `onChange` is always '' or '+<digits>' — see lib/phone.

import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import {
  PHONE_COUNTRIES,
  DEFAULT_DIAL,
  composeNationalNumber,
  splitPhoneValue,
} from '@/lib/phone';

interface Props {
  /** Canonical '+966…', a legacy '05…' value, or ''. */
  value: string;
  /** Receives the normalized value ('' or '+<digits>'). */
  onChange: (value: string) => void;
  id?: string;
  required?: boolean;
  disabled?: boolean;
  /** Styling for the number field, e.g. 'lux-input w-full' — call sites differ. */
  className?: string;
  placeholder?: string;
  /** Country assumed when the value carries no code of its own. */
  defaultDial?: string;
}

const COUNTRY_OPTIONS: SearchableOption[] = PHONE_COUNTRIES.map((c) => ({
  value: c.iso,
  // Name first — the closed control no longer shows this label, only the
  // dropdown list does, so it reads as a country list, not a dial-code list.
  // (On Windows the flag emoji falls back to the ISO letters, which still
  // works as a compact country marker.)
  label: `${c.flag} ${c.nameAr}`,
  // LRM so '+966' keeps its '+' on the left inside the RTL list row.
  hint: `‎+${c.dial}`,
  keywords: `${c.nameEn} ${c.dial} ${c.iso}`,
}));

const isoForDial = (dial: string) =>
  PHONE_COUNTRIES.find((c) => c.dial === dial)?.iso ?? PHONE_COUNTRIES[0].iso;
const dialForIso = (iso: string) =>
  PHONE_COUNTRIES.find((c) => c.iso === iso)?.dial ?? DEFAULT_DIAL;

export default function PhoneInput({
  value,
  onChange,
  id,
  required = false,
  disabled = false,
  className = 'lux-input w-full',
  placeholder = '5xxxxxxxx',
  defaultDial = DEFAULT_DIAL,
}: Props) {
  const initial = splitPhoneValue(value, defaultDial);
  const [dial, setDial] = useState(initial.dial);
  const [national, setNational] = useState(initial.national);
  // Mirrors the last `value` this component has reconciled with. A prop that
  // differs from it is a real external change (a reset, an async load) worth
  // re-parsing; the echo of our own onChange is not, and re-parsing that would
  // fight the typist — '05' would collapse to '5' mid-keystroke.
  const [seenValue, setSeenValue] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);
  // The country panel spans the WHOLE field, not just the narrow '+966'
  // segment that opens it — SearchableSelect measures this box.
  const fieldRef = useRef<HTMLDivElement>(null);

  if (value !== seenValue) {
    setSeenValue(value);
    if (composeNationalNumber(national, dial) !== value) {
      const next = splitPhoneValue(value, defaultDial);
      setDial(next.dial);
      setNational(next.national);
    }
  }

  function emit(nextNational: string, nextDial: string) {
    const composed = composeNationalNumber(nextNational, nextDial);
    setSeenValue(composed);
    onChange(composed);
  }

  function handleNationalChange(text: string) {
    // A pasted international number carries its own country — follow it rather
    // than gluing the selected code onto the front of it.
    const looksInternational = /^\s*(\+|00)/.test(text);
    const parsed = splitPhoneValue(text, dial);
    if (looksInternational && parsed.national) {
      setDial(parsed.dial);
      setNational(parsed.national);
      emit(parsed.national, parsed.dial);
      return;
    }
    setNational(text);
    emit(text, dial);
  }

  function handleDialChange(iso: string) {
    const nextDial = dialForIso(iso);
    setDial(nextDial);
    emit(national, nextDial);
  }

  // On blur, show the number the way it is stored (no trunk zero, no spacing,
  // ASCII digits) — the same value `emit` just sent up, split back apart.
  function handleBlur() {
    if (!national.trim()) return;
    setNational(splitPhoneValue(composeNationalNumber(national, dial), dial).national);
  }

  // `required` alone only stops a genuinely EMPTY field — it does not stop
  // "لا يوجد" or "-", text that fills the box but composes to no digits at
  // all, so `onChange` would silently hand the parent '' while the native
  // input looks satisfied. Express that through the input's own validity so
  // every call site's `required` means what it says, without each one having
  // to separately check the emitted value.
  useEffect(() => {
    if (!required) return;
    const el = inputRef.current;
    if (!el) return;
    const filledButComposesEmpty = national.trim() !== '' && composeNationalNumber(national, dial) === '';
    el.setCustomValidity(filledButComposesEmpty ? 'أدخل رقم جوال صالح' : '');
  }, [national, dial, required]);

  // Clicking the field's empty space (padding, divider) should focus the
  // number input — the whole thing reads as ONE field, so it should act like
  // one. Buttons (the country segment, panel rows) and the panel's own search
  // box keep their clicks.
  function handleContainerClick(e: React.MouseEvent) {
    const t = e.target as HTMLElement;
    if (t.closest('button') || t.tagName === 'INPUT') return;
    inputRef.current?.focus();
  }

  // ONE bordered field, not a picker-box beside an input-box: the call site's
  // input styling (border/padding/radius — lux-input and friends) moves onto
  // this container, the country segment sits inside it behind an inset
  // divider, and the number input is naked. `focus-within` replays the focus
  // ring the call-site class would have put on a bare <input>, since a div
  // never receives :focus itself. The closed segment shows only '+966' — the
  // country NAME lives in the dropdown, so nothing truncates, and no flag
  // emoji in the closed state (Windows renders those as bare ISO letters).
  return (
    <div
      ref={fieldRef}
      dir="ltr"
      onClick={handleContainerClick}
      className={`relative flex items-center focus-within:border-[#C49A6C] focus-within:shadow-[0_0_0_3px_rgba(196,154,108,0.15)] ${className}`}
    >
      <div dir="rtl" className="contents">
        <SearchableSelect
          options={COUNTRY_OPTIONS}
          value={isoForDial(dial)}
          onChange={handleDialChange}
          disabled={disabled}
          searchPlaceholder="ابحث عن دولة…"
          className="contents"
          anchorRef={fieldRef}
          trigger={({ open, toggle, onKeyDown }) => (
            <button
              type="button"
              dir="ltr"
              disabled={disabled}
              onClick={toggle}
              onKeyDown={onKeyDown}
              title="تغيير الدولة"
              className={`flex shrink-0 items-center gap-1 text-sm font-semibold tabular-nums transition-colors ${
                disabled
                  ? 'cursor-not-allowed text-gray-400'
                  : 'cursor-pointer text-[#A87F50] hover:text-[#8A6335]'
              }`}
            >
              <ChevronDown
                size={14}
                className={`text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`}
              />
              <span>+{dial}</span>
            </button>
          )}
        />
      </div>
      <span aria-hidden className="mx-2.5 h-5 w-px shrink-0 bg-[var(--viora-border)]" />
      <input
        ref={inputRef}
        id={id}
        type="tel"
        inputMode="tel"
        dir="ltr"
        required={required}
        disabled={disabled}
        value={national}
        onChange={(e) => handleNationalChange(e.target.value)}
        onBlur={handleBlur}
        placeholder={placeholder}
        className="min-w-0 flex-1 border-0 bg-transparent p-0 text-sm text-inherit outline-none placeholder:text-gray-400"
      />
    </div>
  );
}
