// VIORA — TTLock OAuth token manager
//
// TTLock (Sciener) uses OAuth2 "Resource Owner Password" grant. We exchange a
// TTLock *app user* account (username + md5 password) for an access token that
// is valid ~90 days, and refresh it with the refresh_token before it expires.
//
// Docs: https://euopen.ttlock.com/doc/oauth2
//
// Credentials come from env (never hard-coded):
//   TTLOCK_CLIENT_ID, TTLOCK_CLIENT_SECRET   — your TTLock application
//   TTLOCK_USERNAME,  TTLOCK_PASSWORD        — the TTLock APP user that owns the locks
//   TTLOCK_API_BASE                          — defaults to https://euapi.ttlock.com
//
// NOTE: TTLOCK_PASSWORD may be supplied either as a plain password (we md5 it)
// or already md5-hashed (32 lowercase hex chars) — we detect and pass it through.

import crypto from 'crypto';

const DEFAULT_BASE = 'https://euapi.ttlock.com';

export interface TtlockConfig {
  clientId: string;
  clientSecret: string;
  username: string;
  /** md5-hashed (32 lowercase hex) password. */
  passwordMd5: string;
  apiBase: string;
}

interface TokenState {
  accessToken: string;
  refreshToken: string;
  /** Epoch ms when the access token expires. */
  expiresAt: number;
}

/** md5-lowercase, unless the value already looks md5-hashed. */
export function toMd5(value: string): string {
  if (/^[a-f0-9]{32}$/.test(value)) return value; // already hashed
  return crypto.createHash('md5').update(value).digest('hex');
}

/**
 * Read TTLock credentials from the environment. Returns null when any required
 * value is missing, which lets the caller fall back to the mock provider
 * instead of crashing.
 */
export function readTtlockConfig(): TtlockConfig | null {
  const clientId = process.env.TTLOCK_CLIENT_ID?.trim();
  const clientSecret = process.env.TTLOCK_CLIENT_SECRET?.trim();
  const username = process.env.TTLOCK_USERNAME?.trim();
  const password = process.env.TTLOCK_PASSWORD?.trim();
  if (!clientId || !clientSecret || !username || !password) return null;
  return {
    clientId,
    clientSecret,
    username,
    passwordMd5: toMd5(password),
    apiBase: (process.env.TTLOCK_API_BASE?.trim() || DEFAULT_BASE).replace(/\/$/, ''),
  };
}

/**
 * Manages a single TTLock OAuth session: fetches the token on first use,
 * caches it in-process, and refreshes it shortly before expiry.
 */
export class TtlockAuth {
  private state: TokenState | null = null;
  private inflight: Promise<string> | null = null;
  /** Refresh this many ms before the real expiry, as a safety margin. */
  private readonly skewMs = 60 * 60 * 1000; // 1 hour

  constructor(private readonly cfg: TtlockConfig) {}

  /** Return a valid access token, fetching/refreshing as needed. */
  async getAccessToken(): Promise<string> {
    if (this.state && Date.now() < this.state.expiresAt - this.skewMs) {
      return this.state.accessToken;
    }
    // De-duplicate concurrent refreshes.
    if (this.inflight) return this.inflight;
    this.inflight = (this.state
      ? this.refresh().catch(() => this.passwordGrant())
      : this.passwordGrant()
    ).finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async passwordGrant(): Promise<string> {
    const body = new URLSearchParams({
      client_id: this.cfg.clientId,
      client_secret: this.cfg.clientSecret,
      username: this.cfg.username,
      password: this.cfg.passwordMd5,
    });
    return this.tokenRequest('/oauth2/token', body);
  }

  private async refresh(): Promise<string> {
    if (!this.state?.refreshToken) return this.passwordGrant();
    const body = new URLSearchParams({
      client_id: this.cfg.clientId,
      client_secret: this.cfg.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: this.state.refreshToken,
    });
    return this.tokenRequest('/oauth2/token', body);
  }

  private async tokenRequest(path: string, body: URLSearchParams): Promise<string> {
    const res = await fetch(`${this.cfg.apiBase}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const json = (await res.json().catch(() => null)) as
      | {
          access_token?: string;
          refresh_token?: string;
          expires_in?: number;
          errcode?: number;
          errmsg?: string;
        }
      | null;

    if (!json?.access_token) {
      const reason = json?.errmsg || `http_${res.status}`;
      throw new Error(`ttlock_auth_failed:${reason}`);
    }

    this.state = {
      accessToken: json.access_token,
      refreshToken: json.refresh_token ?? this.state?.refreshToken ?? '',
      expiresAt: Date.now() + (json.expires_in ?? 7776000) * 1000,
    };
    return this.state.accessToken;
  }
}
