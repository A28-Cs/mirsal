import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Standalone CommonJS Node service (whatsapp-web.js gateway) — not part of
    // the Next.js app; it intentionally uses require() and runs separately.
    "whatsapp-service/**",
  ]),
  {
    // Native dialogs draw in browser chrome, so the AR→EN DOM translator
    // cannot reach them and they ignore the app's styling — a confirm() here
    // stays Arabic even for a user who chose English. Use `confirmDialog()`
    // (components/ui/confirm) and `toast` (lib/ui/toast-events) instead.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/components/ui/confirm.ts"], // holds the no-host fallback
    rules: { "no-alert": "error" },
  },
]);

export default eslintConfig;
