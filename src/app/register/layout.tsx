'use client';

// Registration flow — same shell as the dashboard and login, so the theme,
// direction and English auto-translation apply here too. The result pages
// (success / back / trial callback) used to pin themselves to RTL, which left
// them Arabic-shaped for a visitor who had chosen English.

import AppShell from '@/components/layout/AppShell';

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return <AppShell className="min-h-screen bg-background text-foreground">{children}</AppShell>;
}
