'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAppStore } from '@/store';
import { roleConfig } from '@/lib/config';
import { ROUTE_ORDER, canAccessRoute, routeLabel } from '@/lib/route-permissions';
import { usePreferences } from '@/components/prefs/PreferencesProvider';
import { pickLabel } from '@/lib/i18n/dictionary';
import { VioraLogo } from '@/components/ui/VioraLogo';
import { navCls } from '@/components/ui/typography';
import {
  LayoutDashboard,
  CalendarDays,
  CalendarCheck,
  Building2,
  LayoutGrid,
  ClipboardList,
  DollarSign,
  Scale,
  CreditCard,
  Users,
  RefreshCw,
  Lock,
  Zap,
  Package,
  ShoppingBag,
  LayoutTemplate,
  History,
  UserPlus,
  Briefcase,
  UsersRound,
  BarChart3,
  Settings,
  LifeBuoy,
  Menu,
  X,
  LogOut,
  Home,
  Mail,
  Handshake,
  MapPin,
  ShieldCheck,
} from 'lucide-react';

// Icons per route — the labels/roles themselves live in the shared
// route-permissions map so the sidebar and the RouteGuard never drift apart.
const navIcons: Record<string, React.ElementType> = {
  '/dashboard': LayoutDashboard,
  '/clients': Briefcase,
  '/bookings': CalendarDays,
  '/properties': Building2,
  '/company-partnerships': Handshake,
  '/service-areas': MapPin,
  '/units': LayoutGrid,
  '/owners': UsersRound,
  '/company-owners': UsersRound,
  '/channels': RefreshCw,
  '/tasks': ClipboardList,
  '/calendar': CalendarCheck,
  '/financial': DollarSign,
  '/party-accounts': Scale,
  '/reports': BarChart3,
  '/payments': CreditCard,
  '/payment-logs': CreditCard,
  '/locks': Lock,
  '/automations': Zap,
  '/store': ShoppingBag,
  '/users': Users,
  '/plans': Package,
  '/landing-cms': LayoutTemplate,
  '/changelog': History,
  '/onboarding': UserPlus,
  '/contact-requests': Mail,
  '/support': LifeBuoy,
  '/settings': Settings,
  '/admin-roles': ShieldCheck,
};

/**
 * The client's dashboard reference groups the nav under quiet, uppercase
 * section labels instead of one long list. Grouping is purely presentational —
 * membership and ordering still come from ROUTE_ORDER + canAccessRoute, and any
 * route we forget to place lands in the last group, so nothing can disappear.
 */
const NAV_GROUPS: { ar: string; en: string; routes: string[] }[] = [
  { ar: 'الإدارة', en: 'Management', routes: ['/dashboard', '/clients', '/bookings', '/properties', '/units', '/owners'] },
  { ar: 'التشغيل', en: 'Operations', routes: ['/channels', '/tasks', '/calendar', '/locks', '/automations'] },
  { ar: 'المالية', en: 'Finance', routes: ['/financial', '/party-accounts', '/reports', '/company-owners', '/store', '/plans'] },
  { ar: 'الإعدادات', en: 'Settings', routes: ['/users', '/landing-cms', '/onboarding', '/contact-requests', '/support', '/settings'] },
];

/* /changelog moved into Settings (2026-08-24) to declutter this sidebar,
   so it is excluded from the grouped list above entirely. */
const CHANGELOG = '/changelog';

export default function Sidebar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  const currentUser = useAppStore((s) => s.currentUser);
  const logout = useAppStore((s) => s.logout);
  // Nav labels, the role chip and the sign-out button all follow the language
  // chosen in Settings.
  const { language, t } = usePreferences();

  const handleLogout = () => {
    logout(); // Clears currentUser from both memory AND localStorage
    window.location.href = '/login';
  };

  // adminRole + moduleAccess are passed so an admin-team member's sidebar
  // matches the pages the RBAC matrix actually lets them open (same fix as
  // RouteGuard) using the session's live snapshot when available.
  const allowed = ROUTE_ORDER.filter(
    (href) =>
      href !== CHANGELOG &&
      canAccessRoute(currentUser?.role, href, currentUser?.adminRole ?? null, currentUser?.moduleAccess) &&
      // '/units' is now a supervisor-only workspace (see route-permissions.ts);
      // admin's blanket route-access bypass would otherwise still surface it,
      // so it's excluded from the nav explicitly here.
      !(href === '/units' && currentUser?.role === 'admin') &&
      // '/service-areas' is a cleaning/maintenance company's own self-service
      // profile data (scope.companyId) — admin has no company of its own to
      // manage there, so the same admin-bypass exclusion applies.
      !(href === '/service-areas' && currentUser?.role === 'admin')
  );
  const placed = new Set(NAV_GROUPS.flatMap((g) => g.routes));
  const groups = NAV_GROUPS.map((group, i) => ({
    label: language === 'en' ? group.en : group.ar,
    items: allowed.filter(
      (href) =>
        group.routes.includes(href) ||
        // anything not listed in any group joins the final group
        (i === NAV_GROUPS.length - 1 && !placed.has(href))
    ),
  })).filter((group) => group.items.length > 0);

  return (
    <>
      {/* Mobile menu button - fixed top start */}
      {!mobileOpen && (
        <button
          onClick={() => setMobileOpen(true)}
          className="fixed top-4 start-4 z-[60] lg:hidden p-2.5 bg-viora-gold text-viora-ivory rounded-xl shadow-lg"
        >
          <Menu size={22} />
        </button>
      )}

      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-viora-ink/50 backdrop-blur-sm z-[70] lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={`dashboard-sidebar fixed top-0 start-0 h-full border-e border-border z-[80] transition-transform duration-300 w-72 flex flex-col
        ${mobileOpen ? 'translate-x-0' : 'max-lg:rtl:translate-x-full max-lg:ltr:-translate-x-full'}`}>

        {/* Brand block — stacked mark + wide-tracked wordmark (reference) */}
        <div className="flex items-center justify-between px-5 py-5 border-b border-border">
          <Link href="/dashboard" className="flex items-center gap-3">
            <div className="w-11 h-11 flex items-center justify-center rounded-2xl bg-viora-gold-soft/40 border border-viora-gold/25">
              <VioraLogo size={30} />
            </div>
            <div>
              <h1 className="viora-wordmark text-lg leading-none">VIORA</h1>
              <p className="mt-1 text-xs uppercase tracking-[0.35em] text-muted-foreground">
                {language === 'en' ? 'Smart Living' : t('app.tagline')}
              </p>
            </div>
          </Link>
          {/* Close button - mobile only */}
          <button
            onClick={() => setMobileOpen(false)}
            className="p-2 hover:bg-secondary rounded-lg lg:hidden"
          >
            <X size={20} />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto py-4 space-y-6">
          {groups.map((group) => (
            <div key={group.label}>
              <h3 className="mb-2 px-5 text-xs font-bold text-muted-foreground/70">
                {group.label}
              </h3>
              <ul className="space-y-1 px-3">
                {group.items.map((href) => {
                  const Icon = navIcons[href] ?? LayoutDashboard;
                  const isActive = pathname === href;
                  return (
                    <li key={href}>
                      <Link
                        href={href}
                        onClick={() => setMobileOpen(false)}
                        className={`group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors
                          ${isActive
                            ? 'bg-viora-gold text-viora-ivory shadow-[0_6px_16px_-8px_var(--viora-gold)]'
                            : 'text-foreground/75 hover:bg-secondary hover:text-foreground'}`}
                      >
                        <Icon
                          size={18}
                          className={`shrink-0 transition-colors ${isActive ? 'text-viora-ivory' : 'text-viora-gold'}`}
                        />
                        <span className={navCls}>{routeLabel(href, language, currentUser?.role)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* User + logout — /changelog moved into Settings to declutter this footer */}
        <div className="p-4 border-t border-border">
          {currentUser && (
            <>
              <div className="mb-3 flex items-center gap-3 rounded-lg bg-secondary/60 p-3">
                <div className="w-9 h-9 rounded-full flex items-center justify-center text-viora-ivory text-sm font-bold shrink-0 bg-viora-gold">
                  {currentUser.name.charAt(0)}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{currentUser.name}</p>
                  <p className="text-xs text-muted-foreground truncate">
                    {pickLabel(roleConfig[currentUser.role], language)}
                  </p>
                </div>
              </div>
              <Link
                href="/"
                onClick={() => setMobileOpen(false)}
                className="mb-1 w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <Home size={16} />
                <span className={navCls}>{t('common.backHome')}</span>
              </Link>
              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                <LogOut size={16} />
                <span className={navCls}>{t('common.logout')}</span>
              </button>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
