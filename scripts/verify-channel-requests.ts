// VIORA — live verification for «طلب المزامنة»: the operator → admin → Channex
// channel connection request flow (2026-08-22, rewritten 2026-08-23 for the
// MANUAL fulfilment — VIORA no longer creates or activates channels itself).
//
// What it proves against a RUNNING dev server + the local DB:
//   A. the platform catalogue is Channex's own, with each platform's real field
//      schema — not a VIORA hardcoding;
//   B. an operator can submit a request for its OWN property, the required
//      fields are enforced server-side, and secrets land ENCRYPTED in the DB;
//   C. tenant isolation: another company's operator can neither see nor act on
//      it, and cannot submit against a property it does not operate;
//   D. duplicate guard: one live request per (property, platform), while a
//      terminal one frees the slot again;
//   E. only an admin may check/link/connect/reject; an operator may only cancel,
//      and the retired automated actions are gone rather than merely hidden;
//   F. the manual OAuth path: the admin pastes the link they minted in the
//      Channex console, it reaches the client, and NO callback token is minted
//      any more;
//   G. rejection carries a mandatory reason through to the requester;
//   H. the property layer behind «ربط» + «مزامنة كاملة», and the detection that
//      turns a request «متصل» on its own — including its honest "not yet".
//
// The Channex-facing half (A, H) runs against the LIVE Channex account the
// dashboard is configured with. It creates a throwaway property, pushes ARI for
// it, and reads the channel list back — it never creates or activates a channel,
// so it cannot put a real property on a real OTA. That step is a human decision
// taken in the Channex console, which is the whole point of this rewrite.
//
// Self-cleaning: everything it creates is prefixed `chreq-` and deleted in a
// `finally`, sessions and the Channex property included.
//
// Usage:  npx tsx --env-file=.env scripts/verify-channel-requests.ts
//         (VERIFY_BASE_URL overrides the default http://localhost:3000)

import { createHmac, randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const BASE = process.env.VERIFY_BASE_URL || 'http://localhost:3000';
const PREFIX = 'chreq-';

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(
    `${ok ? '✅' : '❌'} ${name}${ok || extra === undefined ? '' : ` — ${JSON.stringify(extra)}`}`,
  );
}

function sign(token: string): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error('AUTH_SECRET not set');
  return createHmac('sha256', secret).update(token).digest('hex');
}

async function mintCookie(userId: string): Promise<string> {
  const token = `${PREFIX}${randomBytes(16).toString('hex')}`;
  await prisma.session.create({
    data: { token, userId, expiresAt: new Date(Date.now() + 3600_000) },
  });
  return `viora_session=${token}.${sign(token)}`;
}

async function call(method: string, path: string, cookie: string | null, data?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    redirect: 'manual',
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text.slice(0, 200);
  }
  return { status: res.status, body: body as never, location: res.headers.get('location') };
}

/**
 * Remove from Channex any property the run provisioned there.
 *
 * Reads `channexPropertyId` back off the VIORA rows before they are deleted —
 * that column is the only record of what was created remotely.
 */
async function deleteChannexProperties(vioraPropertyIds: string[]): Promise<void> {
  if (vioraPropertyIds.length === 0) return;
  const rows = await prisma.property.findMany({
    where: { id: { in: vioraPropertyIds }, channexPropertyId: { not: null } },
    select: { channexPropertyId: true },
  });
  if (rows.length === 0) return;

  const { resolveChannexConfig } = await import('../src/lib/settings/app-settings');
  const cfg = await resolveChannexConfig();
  if (!cfg.baseUrl || !cfg.apiKey) return;

  for (const row of rows) {
    const res = await fetch(`${cfg.baseUrl}/properties/${row.channexPropertyId}`, {
      method: 'DELETE',
      headers: { 'user-api-key': cfg.apiKey, 'Content-Type': 'application/json' },
    });
    console.log(`   cleanup: DELETE channex property ${row.channexPropertyId} -> ${res.status}`);
  }
}

const REQ_API = '/api/channel-manager/channex/connection-requests';

async function main() {
  const stamp = Date.now();
  const created: { users: string[]; companies: string[]; properties: string[]; units: string[] } = {
    users: [],
    companies: [],
    properties: [],
    units: [],
  };

  try {
    // ---- fixtures --------------------------------------------------------
    const coA = await prisma.company.create({
      data: {
        name: `${PREFIX}Op A ${stamp}`,
        type: 'operator',
        status: 'active',
        contactName: 'A',
        contactEmail: `${PREFIX}a-${stamp}@example.com`,
        contactPhone: '+966500000101',
      },
    });
    const coB = await prisma.company.create({
      data: {
        name: `${PREFIX}Op B ${stamp}`,
        type: 'operator',
        status: 'active',
        contactName: 'B',
        contactEmail: `${PREFIX}b-${stamp}@example.com`,
        contactPhone: '+966500000102',
      },
    });
    created.companies.push(coA.id, coB.id);

    const opA = await prisma.user.create({
      data: {
        name: `${PREFIX}opA`,
        email: `${PREFIX}opa-${stamp}@example.com`,
        phone: '+966500000103',
        role: 'operator',
        companyId: coA.id,
        isActive: true,
      },
    });
    const opB = await prisma.user.create({
      data: {
        name: `${PREFIX}opB`,
        email: `${PREFIX}opb-${stamp}@example.com`,
        phone: '+966500000104',
        role: 'operator',
        companyId: coB.id,
        isActive: true,
      },
    });
    const ownerA = await prisma.user.create({
      data: {
        name: `${PREFIX}ownerA`,
        email: `${PREFIX}owner-${stamp}@example.com`,
        phone: '+966500000105',
        role: 'owner',
        isActive: true,
      },
    });
    const adminUser = await prisma.user.findFirst({ where: { role: 'admin', isActive: true } });
    if (!adminUser) throw new Error('no active admin in this database — seed one first');
    created.users.push(opA.id, opB.id, ownerA.id);

    const propA = await prisma.property.create({
      data: {
        name: `${PREFIX}Prop A`,
        nameAr: `${PREFIX}عقار أ`,
        address: 'Test st',
        city: 'Riyadh',
        type: 'apartment',
        ownerId: ownerA.id,
        operatorId: opA.id,
        companyId: coA.id,
      },
    });
    created.properties.push(propA.id);
    const unitA = await prisma.unit.create({
      data: {
        propertyId: propA.id,
        unitNumber: `${stamp}`.slice(-4),
        floor: 1,
        bedrooms: 1,
        bathrooms: 1,
        pricePerNight: 400,
        status: 'available',
      },
    });
    created.units.push(unitA.id);

    const cookieA = await mintCookie(opA.id);
    const cookieB = await mintCookie(opB.id);
    const cookieAdmin = await mintCookie(adminUser.id);

    // ---- A. the catalogue is Channex's, with real field schemas ----------
    const cat = await call('GET', '/api/channel-manager/channex/adapters', cookieA);
    const adapters: Array<{
      code: string;
      title: string;
      oauth: boolean;
      params: Array<{ key: string; type: string; required: boolean; hidden: boolean }>;
    }> = cat.body?.data?.adapters ?? [];
    const stale = Boolean(cat.body?.data?.stale);
    check('A1 operator can read the platform catalogue → 200', cat.status === 200, cat.status);
    check('A2 catalogue is non-empty', adapters.length > 0, adapters.length);
    check(
      'A3 catalogue comes from Channex live, not the fallback',
      !stale && adapters.length > 20,
      { stale, count: adapters.length },
    );
    const withHotelId = adapters.filter((a) => a.params.some((p) => p.key === 'hotel_id'));
    const withHotelCode = adapters.filter((a) => a.params.some((p) => p.key === 'hotel_code'));
    check(
      'A4 per-platform field schemas differ (hotel_id vs hotel_code platforms both exist)',
      withHotelId.length > 0 && withHotelCode.length > 0,
      { hotelId: withHotelId.length, hotelCode: withHotelCode.length },
    );
    const oauthAdapters = adapters.filter((a) => a.oauth);
    check('A5 at least one OAuth platform is detected', oauthAdapters.length > 0, oauthAdapters.map((a) => a.code));
    check(
      'A6 hidden params are never marked required',
      adapters.every((a) => a.params.every((p) => !(p.hidden && p.required))),
    );

    const credAdapter = withHotelId[0];
    const oauthAdapter = oauthAdapters[0];
    if (!credAdapter || !oauthAdapter) throw new Error('catalogue lacks the adapters this test needs');

    // ---- B. submit, validation, encryption at rest -----------------------
    const missingFields = await call('POST', REQ_API, cookieA, {
      propertyId: propA.id,
      channelCode: credAdapter.code,
      settings: {},
    });
    check('B1 submit with no fields → 400 missing_required_fields', missingFields.status === 400 && missingFields.body?.error === 'missing_required_fields', missingFields.body);

    const unknown = await call('POST', REQ_API, cookieA, {
      propertyId: propA.id,
      channelCode: 'NotARealChannel',
      settings: { hotel_id: '1' },
    });
    check('B2 submit against an unknown platform → 400', unknown.status === 400 && unknown.body?.error === 'unknown_channel', unknown.body);

    // Fill every required field this adapter declares.
    const settings: Record<string, string> = {};
    for (const p of credAdapter.params) {
      if (p.hidden || !p.required) continue;
      settings[p.key] = p.key === 'email' ? `${PREFIX}${stamp}@example.com` : `${PREFIX}${p.key}-${stamp}`;
    }
    const submitted = await call('POST', REQ_API, cookieA, {
      propertyId: propA.id,
      channelCode: credAdapter.code,
      settings,
    });
    const reqId: string = submitted.body?.data?.id;
    check('B3 operator submits for its own property → 201', submitted.status === 201, submitted.body);
    check('B4 a credentials platform starts as `pending`', submitted.body?.data?.status === 'pending', submitted.body?.data?.status);
    check('B5 the request is scoped to the operator company', submitted.body?.data?.companyId === coA.id);

    const row = await prisma.channelConnectionRequest.findUnique({ where: { id: reqId } });
    const storedSettings = (row?.settings ?? {}) as Record<string, string>;
    const firstKey = Object.keys(settings)[0];
    check(
      'B6 non-secret values persist verbatim',
      storedSettings[firstKey] === settings[firstKey],
      { stored: storedSettings[firstKey] },
    );
    // Any password-typed param must be sealed, never plaintext.
    const secretParam = credAdapter.params.find((p) => p.type === 'password' && !p.hidden);
    if (secretParam) {
      check(
        'B7 password-typed values are encrypted at rest (v1: envelope, not plaintext)',
        typeof storedSettings[secretParam.key] === 'string' &&
          storedSettings[secretParam.key].startsWith('v1:') &&
          storedSettings[secretParam.key] !== settings[secretParam.key],
        { stored: storedSettings[secretParam.key]?.slice(0, 12) },
      );
    } else {
      check('B7 (skipped — this adapter declares no password field)', true);
    }
    check(
      'B8 the API never returns a secret in the clear',
      Object.entries(submitted.body?.data?.settings ?? {}).every(
        ([k, v]) => !(submitted.body?.data?.maskedKeys ?? []).includes(k) || v === '••••••••',
      ),
    );

    // ---- C. tenant isolation ---------------------------------------------
    const listB = await call('GET', REQ_API, cookieB);
    const idsB = new Set(((listB.body?.data ?? []) as Array<{ id: string }>).map((r) => r.id));
    check('C1 another company\'s operator does not see the request', !idsB.has(reqId));
    const getB = await call('GET', `${REQ_API}/${reqId}`, cookieB);
    check('C2 …and reading it directly is a 404, not a 403 (no existence probe)', getB.status === 404, getB.status);
    const cancelB = await call('PATCH', `${REQ_API}/${reqId}`, cookieB, { action: 'cancel' });
    check('C3 …and cannot cancel it', cancelB.status === 404, cancelB.status);
    const submitForeign = await call('POST', REQ_API, cookieB, {
      propertyId: propA.id,
      channelCode: credAdapter.code,
      settings,
    });
    check('C4 operator B cannot submit against A\'s property → 404', submitForeign.status === 404, submitForeign.body);
    const listA = await call('GET', REQ_API, cookieA);
    check('C5 operator A sees its own request', ((listA.body?.data ?? []) as Array<{ id: string }>).some((r) => r.id === reqId));
    const listAdmin = await call('GET', REQ_API, cookieAdmin);
    check('C6 the admin sees it in the console queue', ((listAdmin.body?.data ?? []) as Array<{ id: string }>).some((r) => r.id === reqId));

    // ---- D. one live request per (property, platform) ---------------------
    const dup = await call('POST', REQ_API, cookieA, {
      propertyId: propA.id,
      channelCode: credAdapter.code,
      settings,
    });
    check('D1 a second request for the same platform → 409', dup.status === 409 && dup.body?.error === 'request_already_open', dup.body);

    // ---- E. who may do what ----------------------------------------------
    const checkAsOperator = await call('PATCH', `${REQ_API}/${reqId}`, cookieA, { action: 'check' });
    check('E1 an operator cannot run an admin action -> 403', checkAsOperator.status === 403, checkAsOperator.body);
    const rejectNoReason = await call('PATCH', `${REQ_API}/${reqId}`, cookieAdmin, { action: 'reject' });
    check('E2 admin reject without a reason -> 400 reason_required', rejectNoReason.status === 400 && rejectNoReason.body?.error === 'reason_required', rejectNoReason.body);
    const bogus = await call('PATCH', `${REQ_API}/${reqId}`, cookieAdmin, { action: 'not_an_action' });
    check('E3 an unknown action is rejected -> 400', bogus.status === 400, bogus.body);
    // The automated pipeline is GONE, not hidden behind a disabled button: an
    // old client (or a curious caller) asking for it must be refused outright.
    const retiredExecute = await call('PATCH', `${REQ_API}/${reqId}`, cookieAdmin, { action: 'execute' });
    check('E4 the retired `execute` action no longer exists -> 400 unknown_action', retiredExecute.status === 400 && retiredExecute.body?.error === 'unknown_action', retiredExecute.body);
    const retiredGenerate = await call('PATCH', `${REQ_API}/${reqId}`, cookieAdmin, { action: 'generate_link' });
    check('E5 ...and so does `generate_link`', retiredGenerate.status === 400 && retiredGenerate.body?.error === 'unknown_action', retiredGenerate.body);
    // 403, not 404: `api-permissions.ts` fails closed BEFORE routing, so a path
    // with no permission entry is refused rather than reported as missing. What
    // matters is that the public OAuth redirect no longer exists as a way in.
    const deadCallback = await call('GET', '/api/channel-manager/channex/airbnb-callback?success=true&channel_id=x&token=y', null);
    check(
      'E6 the OAuth callback route is gone with it -> refused, not redirected',
      deadCallback.status >= 400 && deadCallback.status !== 302,
      deadCallback.status,
    );

    // ---- F. the manual OAuth path ----------------------------------------
    const oauthSettings: Record<string, string> = {};
    for (const p of oauthAdapter.params) {
      if (p.hidden || !p.required) continue;
      oauthSettings[p.key] = p.key === 'email' ? `${PREFIX}${stamp}@example.com` : `${PREFIX}${p.key}`;
    }
    const oauthReq = await call('POST', REQ_API, cookieA, {
      propertyId: propA.id,
      channelCode: oauthAdapter.code,
      settings: oauthSettings,
    });
    const oauthId: string = oauthReq.body?.data?.id;
    check('F1 an OAuth platform request is accepted -> 201', oauthReq.status === 201, oauthReq.body);
    check('F2 ...and starts as `awaiting_link`, not `pending`', oauthReq.body?.data?.status === 'awaiting_link', oauthReq.body?.data?.status);

    const badLink = await call('PATCH', `${REQ_API}/${oauthId}`, cookieAdmin, {
      action: 'set_link',
      authUrl: 'javascript:alert(1)',
    });
    check('F3 a non-http link is refused -> 400 invalid_url', badLink.status === 400 && badLink.body?.error === 'invalid_url', badLink.body);

    const pastedLink = `https://app.channex.io/connect/${PREFIX}${stamp}`;
    const setLink = await call('PATCH', `${REQ_API}/${oauthId}`, cookieAdmin, {
      action: 'set_link',
      authUrl: pastedLink,
    });
    const linked = setLink.body?.data?.request;
    check('F4 the admin pastes the link minted in the Channex console -> 200', setLink.status === 200, { status: setLink.status, error: setLink.body?.error });
    check('F5 ...the client gets exactly that link', linked?.authUrl === pastedLink, linked?.authUrl);
    check('F6 ...and the status flips to `link_sent`', linked?.status === 'link_sent', linked?.status);
    const linkNotified = await prisma.notification.count({
      where: { type: 'channel_request_link_ready', userId: opA.id },
    });
    check('F7 ...the requester is told the link is ready', linkNotified === 1, linkNotified);
    const afterLink = await prisma.channelConnectionRequest.findUnique({ where: { id: oauthId } });
    check(
      'F8 no callback token is minted any more - the redirect belongs to Channex, not to us',
      afterLink?.authToken === null && afterLink?.authUrlExpiresAt === null,
      { token: afterLink?.authToken, expires: afterLink?.authUrlExpiresAt },
    );

    // ---- H. the property layer + automatic detection ----------------------
    const beforeConnect = await call('GET', `${REQ_API}/${reqId}`, cookieAdmin);
    check(
      'H1 a request starts with no Channex property behind it (drawer step 1 says «not created»)',
      !beforeConnect.body?.data?.request?.channexPropertyId,
      beforeConnect.body?.data?.request?.channexPropertyId,
    );

    const connectProperty = await call('POST', '/api/channel-manager/channex/properties', cookieAdmin, {
      propertyId: propA.id,
    });
    check('H2 «ربط» creates the property in the live Channex account -> 200', connectProperty.status === 200 && Boolean(connectProperty.body?.data?.channexPropertyId), connectProperty.body);
    const afterConnect = await call('GET', `${REQ_API}/${reqId}`, cookieAdmin);
    const channexPropertyId: string | undefined = afterConnect.body?.data?.request?.channexPropertyId;
    check('H3 ...and the request now reports it, so step 2 can deep-link', Boolean(channexPropertyId), channexPropertyId);

    const fullSync = await call('POST', '/api/channel-manager/channex/full-sync', cookieAdmin, {
      propertyId: propA.id,
    });
    check(
      'H4 «مزامنة كاملة» pushes real ARI and returns both Channex task ids',
      fullSync.status === 200 &&
        fullSync.body?.data?.ok === true &&
        Boolean(fullSync.body?.data?.availability?.taskId) &&
        Boolean(fullSync.body?.data?.restrictions?.taskId),
      { status: fullSync.status, body: fullSync.body?.data ?? fullSync.body },
    );
    check(
      'H5 ...with every unit provisioned — an empty push is not a sync',
      (fullSync.body?.data?.unmappedUnitIds ?? []).length === 0,
      fullSync.body?.data?.unmappedUnitIds,
    );

    // Detection has to be HONEST: nobody has created a channel in Channex, so a
    // check must leave the request exactly where it was rather than declaring a
    // connection that does not exist.
    const checkNoChannel = await call('PATCH', `${REQ_API}/${reqId}`, cookieAdmin, { action: 'check' });
    check('H6 «تحقّق الآن» reaches Channex -> 200', checkNoChannel.status === 200, { status: checkNoChannel.status, error: checkNoChannel.body?.error });
    check(
      'H7 ...and with no channel created there, the request stays `pending`',
      checkNoChannel.body?.data?.request?.status === 'pending' &&
        !checkNoChannel.body?.data?.request?.channexChannelId,
      checkNoChannel.body?.data?.request?.status,
    );

    // The override an admin uses for what detection cannot see.
    const manualChannelId = `${PREFIX}channel-${stamp}`;
    const markConnected = await call('PATCH', `${REQ_API}/${oauthId}`, cookieAdmin, {
      action: 'mark_connected',
      channexChannelId: manualChannelId,
    });
    check('H8 «تعليم كمتصل» settles a request by hand -> 200', markConnected.status === 200, markConnected.body);
    check(
      'H9 ...status is `connected` and the channel id is stored',
      markConnected.body?.data?.request?.status === 'connected' &&
        markConnected.body?.data?.request?.channexChannelId === manualChannelId,
      markConnected.body?.data?.request,
    );
    const connectedNotified = await prisma.notification.count({
      where: { type: 'channel_request_connected', userId: opA.id },
    });
    check('H10 ...and the requester is told the channel is live', connectedNotified === 1, connectedNotified);
    const settledCheck = await call('PATCH', `${REQ_API}/${oauthId}`, cookieAdmin, { action: 'check' });
    check('H11 a settled request is no longer actionable -> 409', settledCheck.status === 409, settledCheck.status);

    // ---- G. rejection + the slot frees up ---------------------------------
    const reject = await call('PATCH', `${REQ_API}/${reqId}`, cookieAdmin, {
      action: 'reject',
      adminNote: 'معرّف الفندق غير صحيح',
    });
    check('G1 admin rejects with a reason → 200', reject.status === 200, reject.status);
    check('G2 …status is `rejected` and the reason is carried', reject.body?.data?.request?.status === 'rejected' && reject.body?.data?.request?.adminNote === 'معرّف الفندق غير صحيح', reject.body?.data?.request);
    const notified = await prisma.notification.count({
      where: { type: 'channel_request_rejected', userId: opA.id },
    });
    check('G3 …and the requester was notified personally', notified === 1, notified);

    const resubmit = await call('POST', REQ_API, cookieA, {
      propertyId: propA.id,
      channelCode: credAdapter.code,
      settings,
    });
    const resubmitId: string = resubmit.body?.data?.id;
    check('G4 a rejected request frees the slot for a fresh one → 201', resubmit.status === 201, resubmit.body);

    const cancel = await call('PATCH', `${REQ_API}/${resubmitId}`, cookieA, { action: 'cancel' });
    check('G5 the operator can withdraw its own pending request', cancel.status === 200 && cancel.body?.data?.request?.status === 'cancelled', cancel.body?.data?.request?.status);
    const actOnCancelled = await call('PATCH', `${REQ_API}/${resubmitId}`, cookieAdmin, { action: 'check' });
    check('G6 …and a cancelled request is no longer actionable → 409', actOnCancelled.status === 409, actOnCancelled.body);
  } finally {
    // Provisioning is real: ensureChannexProperty() creates an actual property
    // in the live Channex account. Leaving it behind would litter a production
    // integration with one test property per run.
    await deleteChannexProperties(created.properties);
    await prisma.session.deleteMany({ where: { token: { startsWith: PREFIX } } });
    await prisma.channelConnectionRequest.deleteMany({
      where: { propertyId: { in: created.properties } },
    });
    await prisma.notification.deleteMany({ where: { userId: { in: created.users } } });
    await prisma.channexRoomMapping.deleteMany({ where: { unitId: { in: created.units } } });
    await prisma.channexSyncTask.deleteMany({ where: { unitId: { in: created.units } } });
    await prisma.unit.deleteMany({ where: { id: { in: created.units } } });
    await prisma.property.deleteMany({ where: { id: { in: created.properties } } });
    await prisma.user.deleteMany({ where: { id: { in: created.users } } });
    await prisma.company.deleteMany({ where: { id: { in: created.companies } } });
    await prisma.$disconnect();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
