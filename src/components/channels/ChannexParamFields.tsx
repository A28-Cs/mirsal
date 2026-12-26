'use client';

// VIORA — dynamic renderer for a Channex platform's connection fields.
//
// Every OTA asks for something different: Booking.com wants a Hotel ID, Vrbo a
// Hotel Code, some channels a username/password pair, some a dropdown of
// account modes. VIORA does not know — and must not guess — which. Channex
// declares the exact field list per platform (`GET /channels/list` → adapter
// `params`), and this component turns that declaration into a form.
//
// The payoff: when Channex adds a platform or changes what one requires, the
// request form is already correct, with no VIORA release.
//
// Control mapping, checked against the live catalogue (121 adapters, 2026-08-22):
//   string / password / number / integer / slug → text input (password masked)
//   boolean                                     → on/off toggle
//   switch                                      → two-option segmented control
//                                                 (Channex's `switch` ALWAYS
//                                                 ships options — it is not a
//                                                 boolean, despite the name)
//   select                                      → dropdown
//   hidden                                      → not rendered at all (Channex
//                                                 fills it, e.g. Airbnb's OAuth
//                                                 `code`)
//
// Shared by the operator's request popup and the admin's review drawer, so both
// render the same field for the same param — the admin is looking at exactly
// what the operator filled in.

import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { labelCls } from '@/components/ui/typography';
import { channexTitleAr, channexOptionAr } from './channex-ar';
import type { ChannelAdapterParam } from '@/types';

export const channexInputCls =
  'w-full rounded-xl border border-[#E7DFD3] bg-white px-3 py-2.5 text-sm text-[#2B2B2B] ' +
  'transition-colors focus:border-[#C49A6C] focus:outline-none focus:ring-2 focus:ring-[#C49A6C]/40 ' +
  'disabled:cursor-not-allowed disabled:bg-[#FAF7F2] disabled:text-[#9A9A9A]';

const fieldLabelCls = `block ${labelCls} mb-1.5 text-[#2B2B2B]`;

/** Param types whose value is a credential (masked input, sealed at rest). */
export function isSecretParam(param: ChannelAdapterParam): boolean {
  return param.type === 'password' || param.type === 'secret';
}

/**
 * A param's effective value: what the operator set, else the adapter's own
 * default. Booleans normalise to 'true' / 'false' so a toggle and the submitted
 * payload always agree.
 */
export function paramValue(
  param: ChannelAdapterParam,
  values: Record<string, string>,
): string {
  const raw = values[param.key] ?? param.default ?? '';
  if (param.type === 'boolean') return raw === 'true' || raw === '1' ? 'true' : 'false';
  return raw;
}

/**
 * Is this field currently visible?
 *
 * Channex ships exactly one conditional rule — "hide while <field> equals
 * <value>" — used by every adapter's `email`, which only appears once the
 * notification toggle is on. Asking for an email nobody will use is the kind of
 * dead field that makes an operator abandon the form.
 */
export function isParamVisible(
  param: ChannelAdapterParam,
  values: Record<string, string>,
  params: ChannelAdapterParam[],
): boolean {
  if (param.hidden) return false;
  if (!param.hideWhen) return true;
  const influencer = params.find((p) => p.key === param.hideWhen!.field);
  if (!influencer) return true;
  return paramValue(influencer, values) !== param.hideWhen.equals;
}

/** The params the operator must actually fill in, given the current values. */
export function missingRequiredParams(
  params: ChannelAdapterParam[],
  values: Record<string, string>,
): ChannelAdapterParam[] {
  return params.filter(
    (p) => p.required && isParamVisible(p, values, params) && !paramValue(p, values).trim(),
  );
}

function SecretInput({
  param,
  value,
  disabled,
  onChange,
}: {
  param: ChannelAdapterParam;
  value: string;
  disabled?: boolean;
  onChange: (next: string) => void;
}) {
  const [revealed, setRevealed] = useState(false);
  return (
    <div className="relative">
      <input
        id={`channex-${param.key}`}
        type={revealed ? 'text' : 'password'}
        dir="ltr"
        autoComplete="off"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={`${channexInputCls} pe-10 text-start`}
      />
      <button
        type="button"
        // Not a control to tab through — the value is typed, not read.
        tabIndex={-1}
        onClick={() => setRevealed((v) => !v)}
        aria-label={revealed ? 'إخفاء القيمة' : 'إظهار القيمة'}
        className="absolute end-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[#9A9A9A] transition-colors hover:text-[#6E6E6E]"
      >
        {revealed ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  );
}

function BooleanField({
  param,
  value,
  disabled,
  onChange,
}: {
  param: ChannelAdapterParam;
  value: string;
  disabled?: boolean;
  onChange: (next: string) => void;
}) {
  const on = value === 'true';
  const title = channexTitleAr(param.title);
  return (
    <div className="flex items-center justify-between rounded-xl border border-[#F0EBE3] px-3 py-2.5">
      <span className="text-sm text-[#2B2B2B]">{title}</span>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={title}
        disabled={disabled}
        onClick={() => onChange(on ? 'false' : 'true')}
        className="relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50"
        style={{ backgroundColor: on ? '#C49A6C' : '#D1D5DB' }}
      >
        <span
          className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all"
          style={{ right: on ? '2px' : '22px' }}
        />
      </button>
    </div>
  );
}

/**
 * Channex's `switch` — a choice between two named options (e.g. Airbnb's Min
 * Stay Type: Arrival / Through), NOT an on/off toggle. Rendered as a segmented
 * control so both option names stay readable.
 */
function SegmentedField({
  param,
  value,
  disabled,
  onChange,
}: {
  param: ChannelAdapterParam;
  value: string;
  disabled?: boolean;
  onChange: (next: string) => void;
}) {
  const options = param.options ?? [];
  return (
    <div
      className="grid gap-1.5"
      style={{ gridTemplateColumns: `repeat(${Math.max(options.length, 1)}, minmax(0, 1fr))` }}
      role="group"
      aria-label={channexTitleAr(param.title)}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`rounded-lg border py-2 text-xs font-medium transition-colors disabled:opacity-50 ${
              active
                ? 'border-[#C49A6C] bg-[#C49A6C]/10 text-[#8a6a42]'
                : 'border-[#E7DFD3] text-[#6E6E6E] hover:bg-[#FAF7F2]'
            }`}
          >
            {channexOptionAr(opt.label)}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Render one platform's whole param list.
 *
 * An unrecognised `type` falls back to a text input rather than being skipped:
 * dropping a field VIORA doesn't recognise would silently submit an incomplete
 * connection that only fails much later, in the admin's hands.
 */
export default function ChannexParamFields({
  params,
  values,
  onChange,
  disabled,
  maskedKeys,
}: {
  params: ChannelAdapterParam[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  disabled?: boolean;
  /** Keys whose displayed value is a server-side mask, not the real secret. */
  maskedKeys?: string[];
}) {
  const masked = new Set(maskedKeys ?? []);
  const visible = params.filter((p) => isParamVisible(p, values, params));

  if (visible.length === 0) {
    return (
      <p className="rounded-xl bg-[#FAF7F2] px-3 py-4 text-center text-sm text-[#6E6E6E]">
        لا تطلب هذه المنصة أي بيانات إضافية.
      </p>
    );
  }

  return (
    <>
      {visible.map((param) => {
        const value = paramValue(param, values);

        if (param.type === 'boolean') {
          return (
            <BooleanField
              key={param.key}
              param={param}
              value={value}
              disabled={disabled}
              onChange={(next) => onChange(param.key, next)}
            />
          );
        }

        return (
          <div key={param.key}>
            <label htmlFor={`channex-${param.key}`} className={fieldLabelCls}>
              {channexTitleAr(param.title)}
              {param.required && <span className="text-[#C49A6C]"> *</span>}
            </label>

            {param.type === 'switch' && param.options?.length ? (
              <SegmentedField
                param={param}
                value={value}
                disabled={disabled}
                onChange={(next) => onChange(param.key, next)}
              />
            ) : param.type === 'select' && param.options?.length ? (
              <select
                id={`channex-${param.key}`}
                value={value}
                disabled={disabled}
                onChange={(e) => onChange(param.key, e.target.value)}
                className={channexInputCls}
              >
                <option value="">اختر…</option>
                {param.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {channexOptionAr(opt.label)}
                  </option>
                ))}
              </select>
            ) : isSecretParam(param) ? (
              <SecretInput
                param={param}
                value={value}
                disabled={disabled}
                onChange={(next) => onChange(param.key, next)}
              />
            ) : (
              <input
                id={`channex-${param.key}`}
                type="text"
                // OTA identifiers are Latin/numeric — force LTR so a hotel id
                // isn't visually reordered by the surrounding RTL layout.
                dir="ltr"
                value={value}
                disabled={disabled}
                onChange={(e) => onChange(param.key, e.target.value)}
                className={`${channexInputCls} text-start`}
              />
            )}

            {masked.has(param.key) && (
              <p className="mt-1 text-xs text-[#9A9A9A]">
                القيمة محفوظة ومشفّرة — تظهر مخفية.
              </p>
            )}
          </div>
        );
      })}
    </>
  );
}
