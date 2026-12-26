import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// VIORA — Vitest configuration for unit tests.
//
// These tests exercise PURE logic modules (settings resolvers, message/lock
// providers, data mappers, unit-option builder, OTP helpers). They never touch
// the database or the network — Prisma and `fetch` are mocked per-test. The
// end-to-end HTTP surface is covered separately by the Playwright suite
// (tests/e2e) which runs against a live server.

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/unit/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reportsDirectory: './coverage',
      reporter: ['text', 'json-summary', 'html'],
      // Coverage target = the logic modules created/modified across the phases.
      // (React client components and Next route handlers are covered by the
      //  Playwright E2E suite against a live server, not by Vitest.)
      include: [
        'src/lib/settings/app-settings.ts',
        'src/lib/settings/registry.ts',
        'src/lib/settings/secret-box.ts',
        'src/lib/messages/providers/whatsapp.ts',
        'src/lib/messages/provider.ts',
        'src/lib/messages/send.ts',
        'src/lib/locks/provider.ts',
        'src/lib/locks/providers/ttlock.ts',
        'src/lib/locks/providers/ttlock-auth.ts',
        'src/lib/channel-manager/provider.ts',
        'src/lib/payments/provider.ts',
        'src/lib/payments/void.ts',
        'src/lib/payments/status.ts',
        'src/lib/unit-options.ts',
        'src/lib/auth/otp.ts',
        'src/lib/auth/secret.ts',
        'src/lib/route-permissions.ts',
      ],
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
