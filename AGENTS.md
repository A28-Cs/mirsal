<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# UI copy is bilingual by construction

English is produced by matching the **rendered Arabic string** against
`src/lib/i18n/ar-en-{a,b,c}.ts`, so **the dictionary key is the Arabic text itself**.
Changing a label without updating its key orphans the translation silently — English
falls back to Arabic with no build error.

Every UI copy change is therefore a paired edit: the string and its dictionary key, in the
same commit. Wording rules, the glossary, and the message templates live in
[docs/UX_WRITING.md](docs/UX_WRITING.md). Before committing copy:

```bash
npm run audit:i18n && npm run audit:copy
```

Never use `window.alert` / `window.confirm` (ESLint `no-alert` blocks them): they draw in
browser chrome, out of reach of both the translator and the app's styling. Use
`confirmDialog()` (`components/ui/confirm`) and `toast` (`lib/ui/toast-events`).
