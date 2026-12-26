import { chromium } from 'playwright';
const BASE = 'http://localhost:3000';
const PAGES = ['/', '/login', '/register', '/dashboard', '/clients', '/bookings', '/properties', '/owners', '/contracts', '/channels', '/tasks', '/maintenance', '/financial', '/reports', '/payments', '/locks', '/automations', '/users', '/plans', '/onboarding', '/support', '/settings'];
(async () => {
  const browser = await chromium.launch();
  // 320px = smallest common phone (iPhone SE 1st gen / old Android)
  const ctx = await browser.newContext({ viewport: { width: 320, height: 700 }, locale: 'ar', isMobile: true, hasTouch: true });
  const api = ctx.request;
  await api.post(`${BASE}/api/auth/request-otp`, { data: { email: 'admin@viora.sa' } });
  const r = await api.post(`${BASE}/api/auth/verify-otp`, { data: { email: 'admin@viora.sa', code: '1234' } });
  const user = (await r.json()).user;
  console.log('\n===== MOBILE AUDIT @ 320px =====\n');
  for (const path of PAGES) {
    const page = await ctx.newPage();
    await page.addInitScript((u) => localStorage.setItem('viora-store', JSON.stringify({ state: { currentUser: u }, version: 0 })), user);
    try {
      await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle', timeout: 30000 });
      await page.waitForTimeout(1000);
      const info = await page.evaluate(() => ({ docW: document.documentElement.clientWidth, scrollW: document.documentElement.scrollWidth }));
      const ov = info.scrollW - info.docW;
      console.log(`${ov > 1 ? '❌ +' + ov + 'px' : '✅ ok'}`.padEnd(14) + path);
    } catch (e) { console.log('ERROR'.padEnd(14) + path + ' ' + e.message.split('\n')[0]); }
    await page.close();
  }
  await browser.close();
})();
