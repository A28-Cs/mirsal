'use client';

import AppShell from '@/components/layout/AppShell';

export default function RequestContactLayout({ children }: { children: React.ReactNode }) {
  return <AppShell className="min-h-screen">{children}</AppShell>;
}
