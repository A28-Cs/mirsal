'use client';

import { useState } from 'react';
import {
  type MarketingLocale,
  type MarketingContent,
} from '@/components/marketing/content';
import MarketingShell, { PageHero } from '@/components/marketing/MarketingShell';
import { Mail, Phone, MapPin, MessageCircle, Loader2, CheckCircle2, AlertCircle, Send } from 'lucide-react';
import PhoneInput from '@/components/ui/PhoneInput';
import { metaCls, labelCls, buttonCls } from '@/components/ui/typography';

type Status = 'idle' | 'sending' | 'success' | 'error';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Standalone /contact page — a real contact form. Submissions POST to
 * /api/contact, which emails the VIORA inbox via the configured provider
 * (real SMTP in production). CMS-driven via the `contact` content section.
 */
export default function ContactClient({
  content,
}: {
  content?: Record<MarketingLocale, MarketingContent>;
} = {}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  return (
    <MarketingShell content={content}>
      {({ t }) => {
        const c = t.contact;
        const channels = [
          { icon: Phone, label: c.channels.phoneLabel, value: c.channels.phone },
          { icon: Mail, label: c.channels.emailLabel, value: c.channels.email },
          { icon: MessageCircle, label: c.channels.whatsappLabel, value: c.channels.whatsapp },
          { icon: MapPin, label: c.channels.addressLabel, value: c.channels.address },
        ];

        const onSubmit = async (e: React.FormEvent) => {
          e.preventDefault();
          if (status === 'sending') return;
          // Client-side guard mirrors the server validation.
          if (name.trim().length < 2 || !EMAIL_RE.test(email.trim()) || message.trim().length < 5) {
            setStatus('error');
            setErrorMsg(c.errorValidation);
            return;
          }
          setStatus('sending');
          setErrorMsg(null);
          try {
            const res = await fetch('/api/contact', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ name, email, phone, message }),
            });
            const json = await res.json().catch(() => null);
            if (res.ok && json?.ok) {
              setStatus('success');
              setName(''); setEmail(''); setPhone(''); setMessage('');
            } else {
              setStatus('error');
              setErrorMsg(json?.error === 'invalid_input' ? c.errorValidation : c.errorGeneric);
            }
          } catch {
            setStatus('error');
            setErrorMsg(c.errorGeneric);
          }
        };

        const inputClass =
          'w-full rounded-xl border border-border bg-background px-4 py-3 text-primary outline-none transition-colors focus:border-accent';
        const labelClass = `mb-2 block text-muted-foreground ${labelCls}`;

        return (
          <>
            <PageHero kicker={c.eyebrow} title={c.title} subtitle={c.subtitle} />

            {/* Form + channels */}
            <section className="mx-auto max-w-6xl px-6 py-20">
              <div className="grid gap-12 lg:grid-cols-2">
                <div className="space-y-6">
                  {channels.map((ch) => (
                    <div key={ch.label} className="flex items-start gap-4 rounded-2xl border border-border/60 bg-card p-6">
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gold/10 text-accent">
                        <ch.icon size={20} />
                      </div>
                      <div>
                        <p className={metaCls}>{ch.label}</p>
                        <p dir="ltr" className="mkt-display mt-1 text-lg text-primary">{ch.value}</p>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Form */}
                <form onSubmit={onSubmit} className="luxe-card space-y-5 rounded-3xl border border-border/60 bg-card p-8">
                  {status === 'success' ? (
                    <div className="flex items-start gap-3 rounded-xl border border-green-200 bg-green-50 p-4 text-green-800">
                      <CheckCircle2 size={20} className="mt-0.5 shrink-0" />
                      <p className="text-sm leading-relaxed">{c.success}</p>
                    </div>
                  ) : null}

                  {status === 'error' && errorMsg ? (
                    <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">
                      <AlertCircle size={20} className="mt-0.5 shrink-0" />
                      <p className="text-sm leading-relaxed">{errorMsg}</p>
                    </div>
                  ) : null}

                  <div>
                    <label className={labelClass} htmlFor="c-name">{c.form.name}</label>
                    <input id="c-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="c-email">{c.form.email}</label>
                    <input id="c-email" type="email" className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} required dir="ltr" />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="c-phone">{c.form.phone}</label>
                    <PhoneInput id="c-phone" className={inputClass} value={phone} onChange={setPhone} />
                  </div>
                  <div>
                    <label className={labelClass} htmlFor="c-message">{c.form.message}</label>
                    <textarea id="c-message" className={`${inputClass} min-h-[130px] resize-y`} value={message} onChange={(e) => setMessage(e.target.value)} required maxLength={5000} />
                  </div>

                  <button
                    type="submit"
                    disabled={status === 'sending'}
                    className={`flex w-full items-center justify-center gap-2 rounded-full bg-primary py-3 text-primary-foreground transition-transform hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-60 ${buttonCls}`}
                  >
                    {status === 'sending' ? (
                      <><Loader2 size={18} className="animate-spin" /><span>{c.form.sending}</span></>
                    ) : (
                      <><Send size={18} /><span>{c.form.submit}</span></>
                    )}
                  </button>
                </form>
              </div>
            </section>
          </>
        );
      }}
    </MarketingShell>
  );
}
