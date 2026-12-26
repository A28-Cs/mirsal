// VIORA — Firebase Cloud Messaging push provider
//
// Real push delivery via firebase-admin. Credentials come from a single env
// var, FIREBASE_SERVICE_ACCOUNT_JSON, holding the service-account JSON as a
// string (Project Settings → Service Accounts → "Generate new private key" in
// the Firebase console) — mirrors how other provider configs are read
// (readSmtpConfig, readOurSmsConfig, ...): return null on anything incomplete
// or malformed so the caller can fall back to mock instead of crashing.

import type { PushProvider, SendPushInput, SendPushResult } from '../types';

export interface FcmConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export function readFcmConfig(): FcmConfig | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const projectId = parsed.project_id;
    const clientEmail = parsed.client_email;
    // The private key is stored with literal "\n" sequences in the env var;
    // JSON.parse already un-escapes those back into real newlines.
    const privateKey = parsed.private_key;
    if (!projectId || !clientEmail || !privateKey) return null;
    return { projectId, clientEmail, privateKey };
  } catch {
    return null;
  }
}

export class FcmPushProvider implements PushProvider {
  readonly name = 'fcm';
  readonly live = true;

  private appPromise: Promise<import('firebase-admin/messaging').Messaging> | null = null;

  constructor(private readonly config: FcmConfig) {}

  /** Lazily initialise the Admin SDK app — avoids the cost when push is unused. */
  private async messaging() {
    if (!this.appPromise) {
      this.appPromise = (async () => {
        const { initializeApp, cert, getApps } = await import('firebase-admin/app');
        const { getMessaging } = await import('firebase-admin/messaging');
        const existing = getApps()[0];
        const app =
          existing ??
          initializeApp({
            credential: cert({
              projectId: this.config.projectId,
              clientEmail: this.config.clientEmail,
              privateKey: this.config.privateKey,
            }),
          });
        return getMessaging(app);
      })();
    }
    return this.appPromise;
  }

  async send(input: SendPushInput): Promise<SendPushResult> {
    try {
      const messaging = await this.messaging();
      await messaging.send({
        token: input.token,
        notification: { title: input.title, body: input.body },
        data: input.data,
        android: {
          notification: {
            channelId: 'viora_tasks',
            defaultSound: true,
          },
        },
      });
      return { ok: true };
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      // 'not-registered'/'invalid-registration-token' cover a token that WAS
      // valid and expired or was revoked; 'invalid-argument' covers a token
      // that was never well-formed to begin with (e.g. malformed input) —
      // both mean this token will never succeed, so prune it either way.
      const tokenInvalid =
        code === 'messaging/registration-token-not-registered' ||
        code === 'messaging/invalid-registration-token' ||
        code === 'messaging/invalid-argument';
      return {
        ok: false,
        tokenInvalid,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
