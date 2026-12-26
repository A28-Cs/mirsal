import type { NextConfig } from "next";
import path from "node:path";
import { execSync } from "node:child_process";

// Best-effort short commit hash, inlined at build time so /api/health can
// answer "which build is actually running here" without an admin login —
// see that route's comment for why this exists. Falls back to null when not
// inside a git checkout (e.g. some deploy images strip .git) rather than
// failing the build.
function buildCommit(): string {
  try {
    return execSync("git rev-parse --short HEAD", { cwd: __dirname })
      .toString()
      .trim();
  } catch {
    return "";
  }
}

const nextConfig: NextConfig = {
  // Allow the sandbox preview host to access Next.js dev resources so
  // client-side hydration works correctly behind the proxied HTTPS URL.
  allowedDevOrigins: ['*.sandbox.novita.ai', '*.e2b.dev'],
  // Pin the workspace root: a stray lockfile above this project (e.g. in the
  // user's home directory) otherwise makes Turbopack infer the wrong root and
  // fail to resolve app/api routes (404s on every route).
  turbopack: {
    root: path.join(__dirname),
  },
  env: {
    NEXT_PUBLIC_BUILD_COMMIT: buildCommit(),
    NEXT_PUBLIC_BUILT_AT: new Date().toISOString(),
  },
};

export default nextConfig;
