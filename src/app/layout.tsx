import type { Metadata } from "next";
import { IBM_Plex_Sans_Arabic, IBM_Plex_Mono, Noto_Kufi_Arabic, Cairo } from "next/font/google";
import "./globals.css";
import { ThemeProvider, themeInitScript } from "@/components/theme/ThemeProvider";
import { SITE_URL } from "@/lib/site";

// Cairo (the tasks-module reference's own body font — design/Samples/Clean
// Sweep) is the Typography Reference for the whole site: `body` in
// globals.css puts it first everywhere (dashboard, marketing, auth). Kept
// first in the loader list since it's now the primary face, not a
// dashboard-only accent.
const cairo = Cairo({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-cairo",
  display: "swap",
});

// Fallback face while Cairo loads, and still the marketing site's body font
// pre-unification — kept loaded for the fallback chain in globals.css.
const plexArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["300", "400", "500", "600", "700"],
  variable: "--font-plex-arabic",
  display: "swap",
});

// Machine values — lock PINs, TTLock ids, unit codes, dates in the Smart
// Locks module's `.code-chip` (globals.css). A mono face with tabular figures
// keeps 4-digit codes and date pairs aligned column-to-column instead of
// jittering with Cairo's proportional numerals. Latin-only: the strings it
// renders are digits and IDs, never Arabic words.
const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-plex-mono",
  display: "swap",
});

// Brand-lockup exception: the "VIORA" wordmark on /login and /register
// reads `[font-family:var(--font-display)]` directly (see those pages) and
// keeps this distinct display face — it's a logotype, not body copy, so it
// sits outside the site-wide Cairo unification the same way the dashboard
// sidebar's `.viora-wordmark` does. No longer used for marketing headings
// (those inherit Cairo from `body` now, like everything else).
const kufiArabic = Noto_Kufi_Arabic({
  subsets: ["arabic", "latin"],
  weight: ["500", "600", "700"],
  variable: "--font-kufi-arabic",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "VIORA — نظام تشغيل ذكي لمضيفي بيوت العطلات",
  description:
    "أول منصة فاخرة لإدارة عقارات الإيجار قصير الأجل. زد إيراداتك، أتمت التشغيل، وأدر كل عقاراتك من مكانٍ واحد.",
  keywords: [
    "إدارة العقارات",
    "العقارات قصيرة الأجل",
    "الشقق المخدومة",
    "Channel Manager",
    "VIORA",
    "فيورا",
  ],
  alternates: {
    canonical: "/",
  },
  openGraph: {
    title: "VIORA — نظام تشغيل ذكي لبيوت العطلات",
    description:
      "منصة تشغيل متكاملة بتصميم فاخر لمضيفي العقارات قصيرة الأجل.",
    type: "website",
    locale: "ar_SA",
    siteName: "VIORA",
    url: SITE_URL,
    images: [
      {
        url: "/marketing/og-image.jpg",
        width: 1200,
        height: 630,
        alt: "VIORA — نظام تشغيل ذكي لمضيفي بيوت العطلات",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "VIORA — نظام تشغيل ذكي لبيوت العطلات",
    description:
      "منصة تشغيل متكاملة بتصميم فاخر لمضيفي العقارات قصيرة الأجل.",
    images: ["/marketing/og-image.jpg"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ar"
      dir="rtl"
      suppressHydrationWarning
      className={`${plexArabic.variable} ${kufiArabic.variable} ${cairo.variable} ${plexMono.variable}`}
    >
      <head>
        {/* Apply the persisted/system theme before paint to avoid a flash. */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="antialiased" suppressHydrationWarning>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
