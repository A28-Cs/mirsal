// Mobile responsive audit — visits every page at a phone viewport (390x844,
// iPhone-ish) and reports any horizontal overflow plus the offending elements.
import { chromium, devices } from 'playwright';

const BASE = 'http://localhost:3000';
const EMAIL = 'admin@viora.sa';

const PAGES = [
  '/', '/login', '/register',
  '/dashboard', '/clients', '/bookings', '/properties', '/owners',
  '/contracts', '/channels', '/tasks', '/maintenance', '/financial',
  '/reports', '/payments', '/locks', '/automations', '/users',
  '/plans', '/onboarding', '/support', '/settings',
];

async function login(context) {
  // Use the API to get a session cookie, then seed localStorage so the
  // dashboard layout treats us as authenticated.
  const api = await context.request;
  await api.post(`${BASE}/api/auth/request-otp`, { data: { email: EMAIL } });
  const res = await api.post(`${BASE}/api/auth/verify-otp`, {
    data: { email: EMAIL, code: '1234' },
  });
  const body = await res.json();
  if (!body.ok) throw new Error('login failed: ' + JSON.stringify(body));
  return body.user;
}

(async () => {
  const browser = await chromium.launch();
  const phone = devices['iPhone 13'];
  const context = await browser.newContext({ ...phone, locale: 'ar' });

  const user = await login(context);

  const results = [];
  for (const path of PAGES) {
    const page = await context.newPage();
    // Seed the persisted store so the dashboard layout authenticates.
    await page.addInitScript((u) => {
      try {
        localStorage.setItem(
          'viora-store',
          JSON.stringify({ state: { currentUser: u }, version: 0 }),
        );
      } catch {}
    }, user);

    let overflow = null;
    let offenders = [];
    try {
      await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(1200);
      const info = await page.evaluate(() => {
        const docW = document.documentElement.clientWidth;
        const scrollW = document.documentElement.scrollWidth;
        const bad = [];
        if (scrollW > docW + 1) {
          // Find elements wider than the viewport.
          const all = document.querySelectorAll('*');
          for (const el of all) {
            const r = el.getBoundingClientRect();
            if (r.right > docW + 2 && r.width > 40 && r.width <= scrollW + 50) {
              const cls = (el.className && typeof el.className === 'string')
                ? el.className.slice(0, 70) : '';
              bad.push({
                tag: el.tagName.toLowerCase(),
                w: Math.round(r.width),
                right: Math.round(r.right),
                cls,
              });
            }
          }
        }
        return { docW, scrollW, bad: bad.slice(0, 6) };
      });
      overflow = info.scrollW - info.docW;
      offenders = info.bad;
    } catch (e) {
      overflow = 'ERROR: ' + e.message.split('\n')[0];
    }
    const status = (typeof overflow === 'number' && overflow > 1)
      ? `❌ OVERFLOW +${overflow}px`
      : (typeof overflow === 'number' ? '✅ ok' : overflow);
    results.push({ path, status, offenders });
    await page.close();
  }

  console.log('\n========== MOBILE AUDIT (390px width) ==========\n');
  for (const r of results) {
    console.log(`${r.status.padEnd(22)} ${r.path}`);
    if (r.offenders && r.offenders.length) {
      for (const o of r.offenders) {
        console.log(`      └ <${o.tag}> w=${o.w} right=${o.right} "${o.cls}"`);
      }
    }
  }
  console.log('\n================================================\n');

  await browser.close();
})();
