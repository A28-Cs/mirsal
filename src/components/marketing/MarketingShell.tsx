'use client';

import { useState, useSyncExternalStore, type ReactNode } from 'react';
import Link from 'next/link';
import { VioraLogo } from '@/components/ui/VioraLogo';
import {
  MARKETING,
  type MarketingLocale,
  type MarketingContent,
} from '@/components/marketing/content';
import {
  ClipboardList, Lock, BarChart3, Users,
  MessageCircle, CreditCard, Globe, CheckCircle2,
  Layers, Languages, Sparkles, ArrowLeft, ArrowRight, Menu, X,
  Sun, Moon, Send, MapPin, Camera, Smartphone, Mail,
} from 'lucide-react';
import { useTheme } from '@/components/theme/ThemeProvider';
import SiteVisitTracker from '@/components/marketing/SiteVisitTracker';
import { usePreferences } from '@/components/prefs/PreferencesProvider';
import { badgeCls, bodyCls, buttonCls } from '@/components/ui/typography';

/* ----------------- shared marketing constants ----------------- */

/* Real booking-channel logos that ship in /public/logos — all local, transparent
   brand marks so they always load (no external CDN that can be blocked) AND can
   be recoloured for dark mode. The six channels the client asked for. */
export const CHANNEL_LOGOS = [
  { name: 'Airbnb', src: '/logos/airbnb.png' },
  { name: 'Booking.com', src: '/logos/booking.png' },
  /* Expedia's mark is split into two pre-cropped PNGs (see public/logos) so its
     yellow icon can stay full-colour in dark mode while only the "Expedia"
     wordmark takes the silver dark-mode treatment — a single flat image can't
     be filtered per-region with CSS alone. */
  { name: 'Expedia', src: '/logos/expedia.png', iconSrc: '/logos/expedia-icon.png', wordSrc: '/logos/expedia-word.png' },
  { name: 'Agoda', src: '/logos/agoda.png' },
  { name: 'Vrbo', src: '/logos/vrbo.svg' },
  { name: 'Trip.com', src: '/logos/trip.svg' },
];

export const FEATURE_ICONS = [Send, MapPin, Camera, CheckCircle2, ClipboardList, Users, BarChart3, Smartphone];
export const WHY_ICONS = [Layers, Languages, Sparkles, BarChart3];
export const INTEGRATION_ICONS = [Globe, CreditCard, MessageCircle, Lock];

export { CheckCircle2 };

/* "Are we mounted on the client?" — false during SSR and the first client
   render, true afterwards. Lets us defer to the persisted language without a
   hydration mismatch (no setState-in-effect). */
const emptySubscribe = () => () => {};
function useMounted() {
  return useSyncExternalStore(emptySubscribe, () => true, () => false);
}

/* Read the persisted user from localStorage (matches the zustand persist
   'viora-store' shape used by the dashboard layout). Lets the marketing nav
   show a single "Dashboard" CTA instead of Login/Get started when a session
   is already saved in this browser, without pulling in the whole app store. */
function hasPersistedUser() {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem('viora-store');
    if (!raw) return false;
    return Boolean(JSON.parse(raw)?.state?.currentUser);
  } catch {
    return false;
  }
}

/**
 * The locale-aware context handed to MarketingShell children. `t` is the
 * resolved content for the active locale, plus a few derived helpers so a
 * child section doesn't have to recompute direction / arrow per render.
 */
export type MarketingShellContext = {
  t: MarketingContent;
  locale: MarketingLocale;
  isRtl: boolean;
  Arrow: typeof ArrowLeft;
  /** True once a persisted session is found in this browser — lets a page
      hide "start your free trial" CTAs for visitors who already have an
      account instead of offering them a trial again. */
  isAuthed: boolean;
};

/**
 * Shared marketing chrome: fixed Nav (with language toggle + login/register
 * CTAs + mobile menu) and Footer. Used by the home page and every standalone
 * marketing page (/features, /integrations, /faq) so they all share identical
 * navigation and a synchronized language toggle.
 *
 * Language is the SINGLE global UI preference (`usePreferences`), the same one
 * the dashboard and login read. So toggling the language here persists it for
 * the whole app — the user picks the language once on the public site and it
 * carries into login and the dashboard without setting it again.
 *
 * SSR renders the default ('ar'); we only switch to the persisted language
 * after mount (`mounted`) so the server markup and first client render match
 * (no hydration mismatch), then it settles to the saved choice.
 */
export default function MarketingShell({
  content,
  children,
}: {
  content?: Record<MarketingLocale, MarketingContent>;
  children: (ctx: MarketingShellContext) => ReactNode;
}) {
  const bundle = content ?? MARKETING;
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const { language, setLanguage } = usePreferences();
  const mounted = useMounted();
  // Only trust localStorage after mount, so SSR markup (never logged in)
  // matches the first client render and there's no hydration flash.
  const isAuthed = mounted && hasPersistedUser();

  // Before mount, mirror the SSR default so hydration matches; after mount,
  // reflect the persisted global language.
  const locale: MarketingLocale = mounted ? language : 'ar';
  const t = bundle[locale];
  const dir = t.dir;
  const isRtl = dir === 'rtl';
  const Arrow = isRtl ? ArrowLeft : ArrowRight;

  /* Nav is a literal, pixel-exact copy of the reference's 8-item header
     (design/Samples/"Your Control Panel" — site-header.tsx): Home, About,
     Services, Features, App, Packages, FAQ, Contact — every item a
     dedicated route, no in-page anchors. */
  const navLinks = [
    { href: '/', label: t.nav.home },
    { href: '/about', label: t.nav.about },
    { href: '/services', label: t.nav.services },
    { href: '/features', label: t.nav.features },
    { href: '/app', label: t.nav.app },
    { href: '/packages', label: t.nav.packages },
    { href: '/faq', label: t.nav.faq },
    { href: '/contact', label: t.nav.contact },
  ];

  return (
    <div
      dir={dir}
      className="marketing min-h-screen bg-background text-foreground selection:bg-gold/25"
    >
      <SiteVisitTracker />
      {/* ------------------------- Nav ------------------------- */}
      <nav className="fixed top-0 inset-x-0 z-50 bg-background/85 backdrop-blur-md border-b border-border/60">
        <div className="max-w-6xl mx-auto px-5 sm:px-6 py-4 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5 shrink-0">
            <VioraLogo size={34} />
            <span className="mkt-display text-2xl font-semibold tracking-[0.12em] text-primary">VIORA</span>
          </Link>

          <div className="hidden md:flex items-center gap-8">
            {navLinks.map((l) => (
              <Link key={l.href} href={l.href} className="whitespace-nowrap text-sm text-muted-foreground hover:text-primary transition-colors">
                {l.label}
              </Link>
            ))}
          </div>

          <div className="hidden md:flex items-center gap-2.5">
            <button
              onClick={toggleTheme}
              className="inline-flex items-center justify-center w-9 h-9 text-muted-foreground hover:bg-secondary hover:text-primary rounded-full transition-colors"
              aria-label={theme === 'dark' ? (isRtl ? 'الوضع الفاتح' : 'Light mode') : (isRtl ? 'الوضع الداكن' : 'Dark mode')}
              title={theme === 'dark' ? (isRtl ? 'الوضع الفاتح' : 'Light mode') : (isRtl ? 'الوضع الداكن' : 'Dark mode')}
            >
              {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button
              onClick={() => setLanguage(locale === 'ar' ? 'en' : 'ar')}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-secondary hover:text-primary rounded-full transition-colors"
              aria-label="Switch language"
            >
              <Globe size={16} />
              <span>{locale === 'ar' ? 'EN' : 'ع'}</span>
            </button>
            {isAuthed ? (
              <Link
                href="/dashboard"
                className={`inline-flex items-center justify-center whitespace-nowrap rounded-full bg-primary px-5 py-2.5 ${buttonCls} text-primary-foreground shadow-sm transition-all hover:shadow-md hover:scale-[1.02]`}
              >
                {t.nav.dashboard}
              </Link>
            ) : (
              <>
                <Link href="/login" className="px-4 py-2 text-sm text-muted-foreground hover:text-primary transition-colors">
                  {t.nav.login}
                </Link>
                <Link
                  href="/register"
                  className={`inline-flex items-center justify-center whitespace-nowrap rounded-full bg-primary px-5 py-2.5 ${buttonCls} text-primary-foreground shadow-sm transition-all hover:shadow-md hover:scale-[1.02]`}
                >
                  {t.nav.cta}
                </Link>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 md:hidden">
            <button
              onClick={toggleTheme}
              className="inline-flex items-center justify-center w-9 h-9 border border-border rounded-full"
              aria-label={theme === 'dark' ? (isRtl ? 'الوضع الفاتح' : 'Light mode') : (isRtl ? 'الوضع الداكن' : 'Dark mode')}
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button
              onClick={() => setLanguage(locale === 'ar' ? 'en' : 'ar')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-sm font-medium border border-border rounded-full"
              aria-label="Switch language"
            >
              <Globe size={15} />
              <span>{locale === 'ar' ? 'EN' : 'ع'}</span>
            </button>
            <Link
              href={isAuthed ? '/dashboard' : '/login'}
              className="px-3 py-1.5 text-sm font-medium border border-border rounded-full"
            >
              {isAuthed ? t.nav.dashboard : t.nav.login}
            </Link>
            <button onClick={() => setMobileMenuOpen(!mobileMenuOpen)} className="p-2" aria-label="Menu">
              {mobileMenuOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden bg-background border-t border-border p-4 space-y-1">
            {navLinks.map((l) => (
              <Link key={l.href} href={l.href} onClick={() => setMobileMenuOpen(false)} className="block px-4 py-2.5 text-sm text-muted-foreground hover:bg-secondary hover:text-primary rounded-xl">
                {l.label}
              </Link>
            ))}
            <Link
              href={isAuthed ? '/dashboard' : '/register'}
              onClick={() => setMobileMenuOpen(false)}
              className={`block w-full text-center mt-2 px-4 py-2.5 bg-primary text-primary-foreground rounded-full shadow-sm ${buttonCls}`}
            >
              {isAuthed ? t.nav.dashboard : t.nav.cta}
            </Link>
          </div>
        )}
      </nav>

      {/* ------------------------- Page body ------------------------- */}
      {children({ t, locale, isRtl, Arrow, isAuthed })}

      {/* --------- Footer — deliberately NOT a literal port of the reference's
          SiteFooter: its single 4-column grid put a 10-link list next to a
          2-line contact block, badly unbalanced. Restructured into three
          columns instead (brand+contact | المنصة | الحساب), each a single
          coherent list, with a gold hairline + icon-chip contact rows and
          column dividers to match the rest of the marketing site's visual
          language — approved deviation, don't "fix" this back to match the
          sample. --------- */}
      <footer className="relative bg-card text-foreground">
        <div className="gold-divider" />
        <div className="mx-auto grid max-w-6xl gap-10 px-6 py-14 grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.2fr_1.5fr_0.8fr]">
          <div>
            <div className="flex items-center gap-2.5">
              <VioraLogo size={32} />
              <span className="mkt-display text-xl font-semibold tracking-[0.12em] text-primary">VIORA</span>
            </div>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-muted-foreground">{t.footer.tagline}</p>
            <div className="mt-6 space-y-3">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold/10 text-accent">
                  <MapPin size={16} />
                </span>
                <span className="text-sm text-muted-foreground">{t.footer.location}</span>
              </div>
              <a href={`mailto:${t.footer.email}`} className="group flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gold/10 text-accent">
                  <Mail size={16} />
                </span>
                <span dir="ltr" className="text-sm text-muted-foreground transition-colors group-hover:text-primary">
                  {t.footer.email}
                </span>
              </a>
            </div>
          </div>

          <div className="lg:border-x lg:border-border/60 lg:px-10">
            <FooterCol
              title={t.footer.platform}
              links={t.footer.platformLinks}
              hrefs={['/about', '/services', '/features', '/app', '/hosts-library', '/tutorials', '/shop', '/packages', '/faq', '/contact']}
              twoCol
            />
          </div>

          <FooterCol
            title={t.footer.account}
            links={isAuthed ? [t.nav.dashboard] : t.footer.accountLinks}
            hrefs={isAuthed ? ['/dashboard'] : ['/login', '/register']}
          />
        </div>
        <div className="border-t border-border/60">
          <div className="mx-auto flex max-w-6xl flex-col items-center gap-4 px-6 py-6 sm:flex-row sm:justify-between">
            <p className="text-xs text-muted-foreground">{t.footer.rights}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="ms-1 text-xs text-muted-foreground">{t.footer.paymentsLabel}</span>
              {['Visa', 'Mastercard', 'مدى', 'Apple Pay', 'Google Pay', 'STC Pay', 'PayPal', 'tabby', 'tamara'].map((name) => (
                <span
                  key={name}
                  className="flex h-8 min-w-[3rem] items-center justify-center rounded-full border border-border/70 bg-background px-3 text-xs font-semibold text-foreground shadow-sm transition-shadow hover:shadow-md"
                >
                  {name}
                </span>
              ))}
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

/* -- small presentational helpers (shared across marketing pages) -- */

export function SectionHeading({ eyebrow, title, subtitle }: { eyebrow: string; title: string; subtitle: string }) {
  return (
    <div className="mb-14 text-center">
      <span className={`inline-flex items-center gap-2 rounded-full border border-gold/30 bg-card px-4 py-1.5 text-accent shadow-sm ${badgeCls}`}>
        <span className="h-1.5 w-1.5 rounded-full bg-gold" />
        {eyebrow}
      </span>
      <h2 className="mkt-display mt-5 text-2xl font-semibold text-primary sm:text-3xl lg:text-4xl">{title}</h2>
      <p className={`mx-auto mt-4 max-w-xl text-muted-foreground ${bodyCls}`}>{subtitle}</p>
      <div className="gold-divider mx-auto mt-8 w-40" />
    </div>
  );
}

/**
 * Standalone-page hero — ports design/Samples/"Your Control Panel"'s
 * `PageHero` (page-shell.tsx) exactly: a centered kicker pill, a display
 * headline, an optional subtitle, and a centered gold hairline underneath.
 * Every inner marketing page (About, Contact, FAQ, Features, Integrations,
 * How it works) opens with this so they read as one system instead of each
 * page inventing its own header treatment.
 */
export function PageHero({
  kicker,
  title,
  subtitle,
}: {
  kicker: string;
  title: ReactNode;
  subtitle?: string;
}) {
  return (
    <section className="relative overflow-hidden border-b border-border pt-32">
      <div className="absolute -top-24 inset-x-1/2 -z-10 h-64 w-[40rem] -translate-x-1/2 rounded-full bg-gold/10 blur-3xl" />
      <div className="mx-auto max-w-4xl px-6 py-20 text-center">
        <span className={`inline-flex items-center gap-2 rounded-full border border-gold/30 bg-card px-4 py-1.5 text-accent shadow-sm ${badgeCls}`}>
          <span className="h-1.5 w-1.5 rounded-full bg-gold" />
          {kicker}
        </span>
        <h1 className="mkt-display mt-6 text-3xl font-semibold leading-[1.25] text-primary sm:text-4xl lg:text-5xl">
          {title}
        </h1>
        {subtitle ? (
          <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">
            {subtitle}
          </p>
        ) : null}
        <div className="gold-divider mx-auto mt-10 h-px w-40" />
      </div>
    </section>
  );
}

function FooterCol({
  title,
  titleClassName = 'mb-4 text-sm font-semibold text-primary',
  links,
  hrefs,
  twoCol = false,
}: {
  title: string;
  /** Override for the heading (e.g. `sr-only` for a second sub-column continuing the same list). */
  titleClassName?: string;
  links: string[];
  hrefs: string[];
  /** Lay the links out as a 2-column grid instead of one long vertical list. */
  twoCol?: boolean;
}) {
  return (
    <div>
      <h4 className={titleClassName}>{title}</h4>
      <ul className={twoCol ? 'grid grid-cols-2 gap-x-4 gap-y-2 text-sm text-muted-foreground' : 'space-y-2 text-sm text-muted-foreground'}>
        {links.map((l, i) => {
          const href = hrefs[i] ?? '#';
          const isRoute = href.startsWith('/');
          return (
            <li key={l}>
              {isRoute ? (
                <Link href={href} className="hover:text-primary transition-colors">{l}</Link>
              ) : (
                <a href={href} className="hover:text-primary transition-colors">{l}</a>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
