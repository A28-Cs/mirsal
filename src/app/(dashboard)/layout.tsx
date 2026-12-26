'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useAppStore } from '@/store';
import Sidebar from '@/components/layout/Sidebar';
import Header from '@/components/layout/Header';
import ImpersonationBanner from '@/components/layout/ImpersonationBanner';
import AppShell from '@/components/layout/AppShell';
import { VioraLogo } from '@/components/ui/VioraLogo';
import { api, type MyCompany } from '@/lib/data/client';
import TrialExpiredScreen from '@/components/dashboard/TrialExpiredScreen';

// useSyncExternalStore returns false during SSR and true on the client,
// giving us a lint-clean "are we mounted on the client?" signal without
// calling setState inside an effect.
const emptySubscribe = () => () => {};
function useIsMounted() {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

// Read the persisted user from localStorage (matches the zustand
// persist 'viora-store' shape). Returns null on the server or if absent.
function readPersistedUser() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem('viora-store');
    if (!raw) return null;
    return JSON.parse(raw)?.state?.currentUser ?? null;
  } catch {
    return null;
  }
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const currentUser = useAppStore((s) => s.currentUser);
  const setCurrentUser = useAppStore((s) => s.setCurrentUser);
  const hydrate = useAppStore((s) => s.hydrate);
  const hydrated = useAppStore((s) => s.hydrated);

  // Track client-side mount so SSR markup matches the first client render.
  const mounted = useIsMounted();

  // Effective user: prefer the in-memory store (client-side navigation),
  // otherwise fall back to the persisted user from localStorage (full reload).
  const authedUser = currentUser ?? (mounted ? readPersistedUser() : null);

  // If we recovered the user from localStorage, sync it back into the store.
  useEffect(() => {
    if (!currentUser && authedUser) {
      setCurrentUser(authedUser);
    }
  }, [currentUser, authedUser, setCurrentUser]);

  // Once mounted, if there is no user at all → go to login.
  useEffect(() => {
    if (mounted && !authedUser) {
      window.location.href = '/login';
    }
  }, [mounted, authedUser]);

  // Load all domain data from the database once the user is authenticated.
  // hydrate() is idempotent (no-op if already hydrated / in-flight).
  useEffect(() => {
    if (mounted && authedUser) {
      hydrate();
    }
  }, [mounted, authedUser, hydrate]);

  // The caller's own company's trial/suspension state — decides whether the
  // normal dashboard shell or the post-trial upsell screen renders.
  // `undefined` = not fetched yet (kept on the loading screen so a trial-
  // expired user never flashes the real dashboard before the redirect).
  const [myCompany, setMyCompany] = useState<MyCompany | null | undefined>(undefined);
  useEffect(() => {
    if (!mounted || !authedUser) return;
    let cancelled = false;
    api
      .getMyCompany()
      .then((c) => {
        if (!cancelled) setMyCompany(c);
      })
      .catch(() => {
        if (!cancelled) setMyCompany(null);
      });
    return () => {
      cancelled = true;
    };
  }, [mounted, authedUser]);

  // Show the loading screen until the user is resolved, the data cache has
  // been hydrated from the database, AND the company trial/suspension check
  // has resolved, so pages never flash empty (or wrongly-normal) content.
  if (!mounted || !authedUser || !hydrated || myCompany === undefined) {
    return (
      <div className="viora-app dashboard-shell min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="w-12 h-12 flex items-center justify-center mx-auto mb-3">
            <VioraLogo size={44} />
          </div>
          <p className="text-sm text-gray-500">جارٍ التحميل…</p>
        </div>
      </div>
    );
  }

  if (
    // Belt-and-braces (2026-08-24): an owner is never billed and should never
    // hit this screen. In practice this is already guaranteed — an owner's
    // companyId is permanently null, so `myCompany` is null and the check
    // below short-circuits — but a legacy row or a future regression must
    // never be able to trap an owner behind a payment wall, so the role is
    // excluded explicitly too.
    authedUser.role !== 'owner' &&
    myCompany &&
    myCompany.status === 'suspended' &&
    (myCompany.suspensionReason === 'trial_expired' || myCompany.suspensionReason === 'payment_due')
  ) {
    return (
      <AppShell className="dashboard-shell min-h-screen">
        <TrialExpiredScreen company={myCompany} />
      </AppShell>
    );
  }

  return (
    <AppShell className="dashboard-shell min-h-screen">
      <ImpersonationBanner />
      <Sidebar />
      <div className="lg:ms-72 transition-all duration-300">
        <Header />
        <main className="p-4 lg:p-6">
          {children}
        </main>
      </div>
    </AppShell>
  );
}
