'use client';

// Guest payment pages. These were the only screens with no translator mounted
// at all and a hardcoded `dir="rtl"`, so a guest who opened a payment link in
// English still got an Arabic, right-to-left page. The shared shell fixes both.

import AppShell from '@/components/layout/AppShell';

export default function PayLayout({ children }: { children: React.ReactNode }) {
  return <AppShell className="min-h-screen">{children}</AppShell>;
}
