// VIORA — TTLock (Sciener) real provider
//
// Implements LockProviderClient against the TTLock Cloud API. All hardware
// effects (provision PIN, revoke PIN, remote unlock, read battery) are real
// once valid TTLOCK_* credentials are present in the environment.
//
// Endpoints used (https://euopen.ttlock.com/doc):
//   POST /v3/keyboardPwd/add      -> add a custom passcode (returns keyboardPwdId)
//   POST /v3/keyboardPwd/delete   -> delete a passcode
//   POST /v3/lock/unlock          -> remote unlock via gateway
//   GET  /v3/lock/detail          -> lock detail incl. electricQuantity (battery)
//
// IMPORTANT operational notes:
//   * Remote PIN add/delete require a TTLock Gateway (addType=2 / deleteType=2)
//     OR an NB-IoT lock. Without a gateway these calls cannot reach the device.
//   * Remote unlock requires "remote unlock" enabled in the Sciener app and a
//     gateway online.
//   * `lockExternalId` in our domain == TTLock's numeric `lockId`.

import crypto from 'crypto';
import type {
  LockProviderClient,
  ProvisionCodeInput,
  ProvisionCodeResult,
  LockStatusReading,
} from '@/lib/locks/types';
import { TtlockAuth, type TtlockConfig } from './ttlock-auth';

/** Cryptographically-random N-digit numeric PIN. */
function randomPin(length = 4): string {
  let pin = '';
  for (let i = 0; i < length; i++) pin += crypto.randomInt(0, 10).toString();
  return pin;
}

/** TTLock returns errors as a JSON body with a non-zero errcode. */
interface TtlockError {
  errcode?: number;
  errmsg?: string;
}

export class TtlockProvider implements LockProviderClient {
  readonly name = 'ttlock' as const;
  readonly live = true;
  private readonly auth: TtlockAuth;

  constructor(private readonly cfg: TtlockConfig) {
    this.auth = new TtlockAuth(cfg);
  }

  generateCode(length = 4): string {
    // TTLock V4 custom passcodes are 4–9 digits. We mint the PIN ourselves and
    // push it to the lock, so users get a predictable code we control.
    const len = Math.min(Math.max(length, 4), 9);
    return randomPin(len);
  }

  async provisionCode(input: ProvisionCodeInput): Promise<ProvisionCodeResult> {
    const lockId = this.requireLockId(input.lockExternalId);
    const params = await this.baseParams();
    params.set('lockId', String(lockId));
    params.set('keyboardPwd', input.code);
    params.set('keyboardPwdName', input.label.slice(0, 60));
    params.set('startDate', String(input.validFrom.getTime()));
    params.set('endDate', String(input.validTo.getTime()));
    params.set('addType', '2'); // 2 = via gateway (remote)

    const json = await this.post<{ keyboardPwdId?: number } & TtlockError>(
      '/v3/keyboardPwd/add',
      params,
    );
    this.throwIfError(json, 'provisionCode');
    return { externalCodeId: json.keyboardPwdId != null ? String(json.keyboardPwdId) : undefined };
  }

  async revokeCode(externalCodeId: string | undefined): Promise<void> {
    // We need the vendor's keyboardPwdId to delete remotely. If we don't have
    // it (e.g. code added out-of-band), there is nothing reliable to delete.
    if (!externalCodeId) return;
    const params = await this.baseParams();
    // keyboardPwd/delete needs the lockId too; it is encoded with the code id by
    // the caller when available. We accept "lockId:pwdId" or a bare pwdId.
    const [maybeLock, maybePwd] = externalCodeId.includes(':')
      ? externalCodeId.split(':')
      : [undefined, externalCodeId];
    if (maybeLock) params.set('lockId', maybeLock);
    params.set('keyboardPwdId', maybePwd);
    params.set('deleteType', '2'); // 2 = via gateway (remote)

    const json = await this.post<TtlockError>('/v3/keyboardPwd/delete', params);
    this.throwIfError(json, 'revokeCode');
  }

  async unlock(lockExternalId: string | undefined): Promise<{ ok: boolean }> {
    const lockId = this.requireLockId(lockExternalId);
    const params = await this.baseParams();
    params.set('lockId', String(lockId));
    const json = await this.post<TtlockError>('/v3/lock/unlock', params);
    return { ok: (json.errcode ?? 0) === 0 };
  }

  async readStatus(lockExternalId: string | undefined): Promise<LockStatusReading> {
    const lockId = this.requireLockId(lockExternalId);
    const token = await this.auth.getAccessToken();
    const qs = new URLSearchParams({
      clientId: this.cfg.clientId,
      accessToken: token,
      lockId: String(lockId),
      date: String(Date.now()),
    });
    const res = await fetch(`${this.cfg.apiBase}/v3/lock/detail?${qs.toString()}`, {
      method: 'GET',
    });
    const json = (await res.json().catch(() => null)) as
      | ({ electricQuantity?: number } & TtlockError)
      | null;

    // A successful detail call returns electricQuantity. If the device hasn't
    // reported recently, electricQuantity may be -1 -> treat as offline.
    const battery = json?.electricQuantity ?? -1;
    const online = battery >= 0 && (json?.errcode ?? 0) === 0;
    return { battery: online ? battery : 0, online };
  }

  // ---- internals --------------------------------------------------------

  private requireLockId(externalId: string | undefined): number {
    const id = Number(externalId);
    if (!externalId || Number.isNaN(id)) {
      throw new Error('ttlock_missing_lockId');
    }
    return id;
  }

  /** Shared form params: clientId, accessToken, current date (ms). */
  private async baseParams(): Promise<URLSearchParams> {
    const token = await this.auth.getAccessToken();
    return new URLSearchParams({
      clientId: this.cfg.clientId,
      accessToken: token,
      date: String(Date.now()),
    });
  }

  private async post<T>(path: string, body: URLSearchParams): Promise<T> {
    const res = await fetch(`${this.cfg.apiBase}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const json = (await res.json().catch(() => null)) as T | null;
    if (json == null) {
      throw new Error(`ttlock_bad_response:http_${res.status}`);
    }
    return json;
  }

  private throwIfError(json: TtlockError, op: string): void {
    if (json.errcode != null && json.errcode !== 0) {
      throw new Error(`ttlock_${op}_failed:${json.errcode}:${json.errmsg ?? ''}`);
    }
  }
}
