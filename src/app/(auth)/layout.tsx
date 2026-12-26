'use client';

// Auth pages share the dashboard's `viora-app` scope so the dark theme,
// direction and English auto-translation apply on the login screen too.

import AppShell from '@/components/layout/AppShell';

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AppShell className="min-h-screen">{children}</AppShell>;
}
