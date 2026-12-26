// VIORA — Channex Channel Manager provider (real aggregator, opt-in).
//
// Channex.io is an OTA aggregator with ready-made connectivity to Booking.com,
// Expedia, Airbnb, Agoda, Vrbo and more. VIORA pushes a single listing payload
// and Channex distributes it to the mapped channels. This provider is selected
// when CHANNEL_MANAGER_PROVIDER=channex and CHANNEX_API_URL + CHANNEX_API_KEY
// are set; otherwise the registry falls back to the mock provider.
//
// NOTE: Going live also requires a Channex account + per-OTA channel mapping
// configured in the Channex dashboard. The HTTP shapes below follow Channex's
// REST API conventions and are isolated here so adapting to a different
// aggregator (NextPax / Rentals United) means writing one more provider file.

import type { ChannelPlatform } from '@/types';
import type {
  ChannelManagerProvider,
  ChannelStatus,
  PublishInput,
  PublishResult,
} from '../types';

export interface ChannexConfig {
  baseUrl: string;
  apiKey: string;
  /** Channex property id that VIORA listings are created under. */
  propertyId?: string;
}

/** Read Channex config from env; null when not fully configured. */
export function readChannexConfig(): ChannexConfig | null {
  const baseUrl = process.env.CHANNEX_API_URL;
  const apiKey = process.env.CHANNEX_API_KEY;
  if (!baseUrl || !apiKey) return null;
  return {
    baseUrl: baseUrl.replace(/\/+$/, ''),
    apiKey,
    propertyId: process.env.CHANNEX_PROPERTY_ID,
  };
}

// Map our platform enum to Channex channel codes (as configured in Channex).
const PLATFORM_CODE: Partial<Record<ChannelPlatform, string>> = {
  booking_com: 'BookingCom',
  expedia: 'Expedia',
  airbnb: 'AirBNB',
  agoda: 'Agoda',
  vrbo: 'HomeAway',
};

export class ChannexChannelManagerProvider implements ChannelManagerProvider {
  readonly name = 'channex';
  readonly live = true;
  private cfg: ChannexConfig;

  constructor(cfg: ChannexConfig) {
    this.cfg = cfg;
  }

  private async req<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.cfg.baseUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        'user-api-key': this.cfg.apiKey,
        ...(init?.headers ?? {}),
      },
      signal: AbortSignal.timeout(20000),
      cache: 'no-store',
    });
    const json = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) {
      const errObj = (json as { errors?: { detail?: string; title?: string; code?: string } })
        ?.errors;
      const msg = errObj?.detail || errObj?.title || `channex_http_${res.status}`;
      const err = new Error(msg) as Error & { code?: 'rate_limited' | 'server_error' | 'client_error' };
      err.code = res.status === 429 ? 'rate_limited' : res.status >= 500 ? 'server_error' : 'client_error';
      throw err;
    }
    return json as T;
  }

  async channels(): Promise<ChannelStatus[]> {
    // Channex exposes connected channels per property; we surface the platforms
    // we know how to map. A failure bubbles up to the registry caller.
    try {
      const data = await this.req<{ data?: { attributes?: { channel?: string } }[] }>(
        '/channels',
      );
      const connected = new Set(
        (data.data ?? []).map((c) => c.attributes?.channel).filter(Boolean) as string[],
      );
      return Object.entries(PLATFORM_CODE).map(([platform, code]) => ({
        platform: platform as ChannelPlatform,
        connected: connected.has(code),
      }));
    } catch {
      // If the listing endpoint is unreachable, report all known platforms as
      // not connected rather than throwing — the UI shows "غير متصل".
      return Object.keys(PLATFORM_CODE).map((platform) => ({
        platform: platform as ChannelPlatform,
        connected: false,
      }));
    }
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    try {
      const c = input.content;
      // Create or update a room type / listing under the configured property.
      const body = {
        room_type: {
          property_id: this.cfg.propertyId,
          title: c.title,
          count_of_rooms: 1,
          occ_adults: Math.max(2, c.bedrooms * 2),
          default_occupancy: Math.max(2, c.bedrooms * 2),
        },
      };
      const path = input.externalId
        ? `/room_types/${input.externalId}`
        : '/room_types';
      const method = input.externalId ? 'PUT' : 'POST';
      const data = await this.req<{ data?: { id?: string } }>(path, {
        method,
        body: JSON.stringify(body),
      });
      const externalId = data.data?.id ?? input.externalId;
      // Push the initial rate alongside creation.
      if (externalId) await this.pushRate(externalId, c.ratePerNight);
      return { ok: true, externalId, pending: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'publish_failed' };
    }
  }

  async pushRate(externalId: string, ratePerNight: number): Promise<PublishResult> {
    try {
      // Channex ARI restrictions / rates update (simplified).
      await this.req('/restrictions', {
        method: 'POST',
        body: JSON.stringify({
          values: [{ room_type_id: externalId, rate: ratePerNight }],
        }),
      });
      return { ok: true, externalId };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'rate_failed' };
    }
  }

  async unpublish(externalId: string): Promise<PublishResult> {
    try {
      await this.req(`/room_types/${externalId}`, { method: 'DELETE' });
      return { ok: true, externalId };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'unpublish_failed' };
    }
  }

  // -------------------------------------------------------------------------
  // Real ARI sync — room/rate-plan provisioning + batched availability/rate push.
  // See src/lib/channel-manager/channex-sync.ts for the outbox/queue that
  // drives these (rate limiting, retry/backoff, and the full-sync entry point
  // all live there — this class only knows how to talk to the Channex API).
  // -------------------------------------------------------------------------

  /**
   * Create a new Channex property for a VIORA property. Called once during
   * the "Connect to OTAs" flow — the returned property_id is stored on the
   * VIORA Property row so every subsequent ARI sync uses it automatically.
   */
  async createProperty(input: {
    title: string;
    currency?: string;
    timezone?: string;
    countryCode?: string;
    address?: string;
    city?: string;
  }): Promise<{ ok: true; propertyId: string } | { ok: false; error: string }> {
    try {
      const data = await this.req<{ data?: { id?: string } }>('/properties', {
        method: 'POST',
        body: JSON.stringify({
          property: {
            title: input.title,
            currency: input.currency ?? 'SAR',
            timezone: input.timezone ?? 'Asia/Riyadh',
            country_code: input.countryCode ?? 'SA',
            address: input.address ?? '',
            city: input.city ?? '',
            email: 'ops@vioraops.vip',
          },
        }),
      });
      const propertyId = data.data?.id;
      if (!propertyId) return { ok: false, error: 'no_property_id' };
      return { ok: true, propertyId };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'create_property_failed' };
    }
  }

  /**
   * Create a room type + a single "Best Available Rate" rate plan for a unit
   * under the configured property. One-time provisioning; the resulting ids
   * are persisted by the caller (ChannexRoomMapping) and reused afterwards.
   */
  async provisionUnit(input: {
    title: string;
    occAdults: number;
    currency: string;
  }): Promise<{ ok: true; roomTypeId: string; ratePlanId: string } | { ok: false; error: string }> {
    if (!this.cfg.propertyId) return { ok: false, error: 'missing_property_id' };
    try {
      const roomType = await this.req<{ data?: { id?: string } }>('/room_types', {
        method: 'POST',
        body: JSON.stringify({
          room_type: {
            property_id: this.cfg.propertyId,
            title: input.title,
            count_of_rooms: 1,
            occ_adults: Math.max(1, input.occAdults),
            occ_children: 0,
            occ_infants: 0,
            default_occupancy: Math.max(1, input.occAdults),
          },
        }),
      });
      const roomTypeId = roomType.data?.id;
      if (!roomTypeId) return { ok: false, error: 'no_room_type_id' };

      const ratePlan = await this.req<{ data?: { id?: string } }>('/rate_plans', {
        method: 'POST',
        body: JSON.stringify({
          rate_plan: {
            title: 'Best Available Rate',
            property_id: this.cfg.propertyId,
            room_type_id: roomTypeId,
            currency: input.currency,
            sell_mode: 'per_room',
            rate_mode: 'manual',
            options: [{ occupancy: Math.max(1, input.occAdults), is_primary: true, rate: '0.00' }],
          },
        }),
      });
      const ratePlanId = ratePlan.data?.id;
      if (!ratePlanId) return { ok: false, error: 'no_rate_plan_id' };

      return { ok: true, roomTypeId, ratePlanId };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'provision_failed' };
    }
  }

  /** POST /availability — one or more {room_type_id, date/date_from-date_to, availability} entries. */
  async pushAvailability(
    values: Array<
      { room_type_id: string; availability: number } & (
        | { date: string }
        | { date_from: string; date_to: string }
      )
    >,
  ): Promise<{ ok: true; taskId?: string } | { ok: false; error: string; code?: string }> {
    if (!this.cfg.propertyId) return { ok: false, error: 'missing_property_id' };
    try {
      const data = await this.req<{ data?: Array<{ id?: string }> }>('/availability', {
        method: 'POST',
        body: JSON.stringify({
          values: values.map((v) => ({ property_id: this.cfg.propertyId, ...v })),
        }),
      });
      return { ok: true, taskId: data.data?.[0]?.id };
    } catch (err) {
      const e = err as Error & { code?: string };
      return { ok: false, error: e.message || 'availability_push_failed', code: e.code };
    }
  }

  /** POST /restrictions — one or more {rate_plan_id, date/date_from-date_to, rate, ...} entries. */
  async pushRestrictions(
    values: Array<
      { rate_plan_id: string; rate?: string } & (
        | { date: string }
        | { date_from: string; date_to: string }
      )
    >,
  ): Promise<{ ok: true; taskId?: string } | { ok: false; error: string; code?: string }> {
    if (!this.cfg.propertyId) return { ok: false, error: 'missing_property_id' };
    try {
      const data = await this.req<{ data?: Array<{ id?: string }> }>('/restrictions', {
        method: 'POST',
        body: JSON.stringify({
          values: values.map((v) => ({ property_id: this.cfg.propertyId, ...v })),
        }),
      });
      return { ok: true, taskId: data.data?.[0]?.id };
    } catch (err) {
      const e = err as Error & { code?: string };
      return { ok: false, error: e.message || 'restrictions_push_failed', code: e.code };
    }
  }

  // -------------------------------------------------------------------------
  // Booking receiving — GET /booking_revisions/:id + POST /booking_revisions/:id/ack
  // See src/lib/channel-manager/channex-inbound.ts for the code that turns a
  // revision into a VIORA booking. Deliberately NOT using GET /bookings —
  // Channex's own docs say that returns collapsed current state with no
  // event/ack semantics, while /booking_revisions is the actual event queue.
  // -------------------------------------------------------------------------

  async getBookingRevision(
    revisionId: string,
  ): Promise<{ ok: true; revision: ChannexBookingRevision } | { ok: false; error: string }> {
    try {
      const data = await this.req<{ data?: { attributes?: ChannexBookingRevision } }>(
        `/booking_revisions/${revisionId}`,
      );
      const revision = data.data?.attributes;
      if (!revision) return { ok: false, error: 'no_revision_data' };
      return { ok: true, revision };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'get_revision_failed' };
    }
  }

  /** Required for certification + to stop Channex re-delivering the same revision. */
  async ackBookingRevision(revisionId: string): Promise<{ ok: boolean; error?: string }> {
    try {
      await this.req(`/booking_revisions/${revisionId}/ack`, { method: 'POST' });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'ack_failed' };
    }
  }

  // -------------------------------------------------------------------------
  // Channel API — connecting a property to an actual OTA.
  //
  // Everything above distributes ARI to channels that ALREADY exist. This block
  // is how a channel comes into existence in the first place, and it is the
  // reason ChannelConnectionRequest exists: Channex cannot discover a client's
  // Booking.com/Expedia listing on its own — somebody has to hand it that
  // client's `hotel_id`, and for Airbnb the host has to approve an OAuth link.
  //
  // Docs: https://docs.channex.io/api-v.1-documentation/channel-api
  // -------------------------------------------------------------------------

  /**
   * `GET /channels/list` — every channel adapter Channex supports, each with the
   * `params` schema describing the exact fields THAT platform requires (hotel
   * id, hotel code, account credentials...). This is what the operator's request
   * form renders; nothing about the field list is hardcoded in VIORA.
   */
  async listChannelAdapters(): Promise<ChannexAdapter[]> {
    const data = await this.req<{ data?: unknown }>('/channels/list');
    return normalizeAdapters(data.data);
  }

  /**
   * `POST /channels/test_connection` — validate the operator's credentials
   * BEFORE a channel row is created, so a wrong hotel id surfaces as a readable
   * message in the admin drawer instead of a half-created connection.
   *
   * Not every adapter implements it; an unsupported response is treated as
   * "can't tell" (`ok: true, checked: false`) rather than a hard failure.
   */
  async testChannelConnection(
    channelCode: string,
    settings: Record<string, unknown>,
  ): Promise<{ ok: boolean; checked: boolean; error?: string }> {
    try {
      await this.req('/channels/test_connection', {
        method: 'POST',
        body: JSON.stringify({ channel: { channel: channelCode, settings } }),
      });
      return { ok: true, checked: true };
    } catch (err) {
      const e = err as Error & { code?: string };
      // A 4xx that isn't an auth/validation rejection usually means "this
      // adapter has no test endpoint" — don't block the request on it.
      if (e.code === 'client_error' && /not_found|unsupported|no_route/i.test(e.message)) {
        return { ok: true, checked: false };
      }
      return { ok: false, checked: true, error: e.message };
    }
  }

  /**
   * `POST /channels/mapping_details` — the rooms/rates the OTA itself reports
   * for these credentials, so VIORA's rate plans map onto real remote ids
   * instead of guesses.
   */
  async channelMappingDetails(
    channelCode: string,
    settings: Record<string, unknown>,
  ): Promise<ChannexRemoteRoom[]> {
    try {
      const data = await this.req<{ data?: unknown }>('/channels/mapping_details', {
        method: 'POST',
        body: JSON.stringify({ channel: { channel: channelCode, settings } }),
      });
      return normalizeRemoteRooms(data.data);
    } catch {
      // Optional enrichment — failing here just means the channel is created
      // without pre-filled mappings and the admin finishes them in Channex.
      return [];
    }
  }

  /**
   * `POST /channels` — create the connection. Channex creates it DISABLED;
   * `activateChannel()` is a separate, explicit step (and the one that starts
   * the data exchange), which is why the two aren't merged here.
   */
  async createChannel(input: {
    channelCode: string;
    title: string;
    properties: string[];
    settings: Record<string, unknown>;
    currency?: string;
    ratePlans?: Array<{ rate_plan_id: string; settings: Record<string, unknown> }>;
  }): Promise<{ ok: true; channelId: string } | { ok: false; error: string }> {
    try {
      const data = await this.req<{ data?: { id?: string } }>('/channels', {
        method: 'POST',
        body: JSON.stringify({
          channel: {
            channel: input.channelCode,
            title: input.title,
            properties: input.properties,
            currency: input.currency ?? 'SAR',
            settings: input.settings,
            ...(input.ratePlans?.length ? { rate_plans: input.ratePlans } : {}),
          },
        }),
      });
      const channelId = data.data?.id;
      if (!channelId) return { ok: false, error: 'no_channel_id' };
      return { ok: true, channelId };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'create_channel_failed' };
    }
  }

  /** `POST /channels/{id}/activate` — starts the exchange and a full ARI sync. */
  async activateChannel(channelId: string): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      await this.req(`/channels/${channelId}/activate`, { method: 'POST' });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'activate_failed' };
    }
  }

  /**
   * `GET /channels?filter[property_id]=…` — every channel currently attached to
   * one property, whoever created it.
   *
   * This is how VIORA learns that an admin finished a connection by hand in the
   * Channex console (or that an Airbnb host approved a link): the channel simply
   * appears here, and the request it belongs to is reconciled against it. There
   * is no other signal — Channex has no "channel created" webhook.
   *
   * Returns `null` (not an empty list) when the call itself failed, so a network
   * blip is never mistaken for "the admin hasn't created it yet".
   */
  async listPropertyChannels(
    channexPropertyId: string,
  ): Promise<Array<{ id: string; channel: string; title: string; isActive: boolean }> | null> {
    try {
      const data = await this.req<{
        data?: Array<{
          id?: string;
          attributes?: {
            id?: string;
            title?: string;
            channel?: string;
            is_active?: boolean;
            property_id?: string;
            properties?: string[];
          };
        }>;
      }>(`/channels?filter[property_id]=${encodeURIComponent(channexPropertyId)}`);

      return (data.data ?? [])
        .map((c) => {
          const a = c.attributes ?? {};
          return {
            id: c.id ?? a.id ?? '',
            channel: a.channel ?? '',
            title: a.title ?? '',
            isActive: Boolean(a.is_active),
            // Kept only to re-check the filter below.
            properties: a.properties ?? (a.property_id ? [a.property_id] : []),
          };
        })
        // Belt and braces: an account-wide list would silently attribute another
        // property's channel to this request, so re-check the filter locally
        // whenever Channex told us which properties a channel covers.
        .filter((c) => c.id && (c.properties.length === 0 || c.properties.includes(channexPropertyId)))
        .map(({ id, channel, title, isActive }) => ({ id, channel, title, isActive }));
    } catch (err) {
      console.error('[channex] listPropertyChannels failed:', err);
      return null;
    }
  }

  /** `GET /channels/{id}` — the connection as Channex currently sees it. */
  async getChannel(
    channelId: string,
  ): Promise<
    { ok: true; title: string; channel: string; isActive: boolean } | { ok: false; error: string }
  > {
    try {
      const data = await this.req<{
        data?: { attributes?: { title?: string; channel?: string; is_active?: boolean } };
      }>(`/channels/${channelId}`);
      const a = data.data?.attributes ?? {};
      return {
        ok: true,
        title: a.title ?? '',
        channel: a.channel ?? '',
        isActive: Boolean(a.is_active),
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'get_channel_failed' };
    }
  }

  /**
   * `GET /channels/{id}/action/listings` — the host's listings as reported by
   * the OTA after an OAuth approval (Airbnb). Each still has to be mapped onto a
   * VIORA rate plan before the channel does anything useful.
   */
  async channelListings(channelId: string): Promise<ChannexRemoteRoom[]> {
    try {
      const data = await this.req<{ data?: unknown }>(`/channels/${channelId}/action/listings`);
      return normalizeRemoteRooms(data.data);
    } catch {
      return [];
    }
  }

  /** `POST /channels/{id}/mappings` — bind one remote listing to one rate plan. */
  async createChannelMapping(
    channelId: string,
    mapping: { ratePlanId: string; settings: Record<string, unknown> },
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      await this.req(`/channels/${channelId}/mappings`, {
        method: 'POST',
        body: JSON.stringify({
          mapping: { rate_plan_id: mapping.ratePlanId, settings: mapping.settings },
        }),
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'mapping_failed' };
    }
  }

  /**
   * `GET /groups` — the account's property groups, with the properties in each.
   *
   * Needed because `connection_link` demands a `group_id` (Channex rejects the
   * call with `group_id: can't be blank` otherwise — undocumented, found live
   * 2026-08-22). Resolving it from the group that actually CONTAINS the property
   * keeps a multi-group account correct, rather than assuming there is one.
   */
  async listGroups(): Promise<Array<{ id: string; title: string; propertyIds: string[] }>> {
    try {
      const data = await this.req<{
        data?: Array<{
          id?: string;
          attributes?: { id?: string; title?: string };
          relationships?: { properties?: { data?: Array<{ id?: string }> } };
        }>;
      }>('/groups');
      return (data.data ?? [])
        .map((g) => ({
          id: g.id ?? g.attributes?.id ?? '',
          title: g.attributes?.title ?? '',
          propertyIds: (g.relationships?.properties?.data ?? [])
            .map((p) => p.id ?? '')
            .filter(Boolean),
        }))
        .filter((g) => g.id);
    } catch {
      return [];
    }
  }

  /** The group holding this property, falling back to the account's first. */
  async resolveGroupId(propertyId: string): Promise<string | null> {
    const groups = await this.listGroups();
    return groups.find((g) => g.propertyIds.includes(propertyId))?.id ?? groups[0]?.id ?? null;
  }

  /**
   * `POST /meta/airbnb/connection_link` — the authorization URL the HOST opens
   * to approve VIORA's Channex account on their own Airbnb account. Valid for
   * two hours. `token` is echoed back on the redirect and is what authorises our
   * public callback route, which has no session to check.
   *
   * This is the whole reason the request form's submit button reads
   * «طلب رابط الربط» for OAuth platforms: there is nothing for the operator to
   * type, only a link for them to open.
   *
   * `groupId` is resolved for the caller when omitted — Channex requires it even
   * though its docs show the call without one.
   */
  async airbnbConnectionLink(input: {
    properties: string[];
    redirectUri: string;
    failureRedirectUri: string;
    token: string;
    groupId?: string;
  }): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
    try {
      const groupId = input.groupId ?? (await this.resolveGroupId(input.properties[0] ?? ''));
      if (!groupId) return { ok: false, error: 'no_channex_group' };
      const data = await this.req<{ data?: { attributes?: { url?: string } } }>(
        '/meta/airbnb/connection_link',
        {
          method: 'POST',
          body: JSON.stringify({
            connection_link: {
              group_id: groupId,
              properties: input.properties,
              redirect_uri: input.redirectUri,
              failure_redirect_uri: input.failureRedirectUri,
              token: input.token,
            },
          }),
        },
      );
      const url = data.data?.attributes?.url;
      if (!url) return { ok: false, error: 'no_connection_link' };
      return { ok: true, url };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'connection_link_failed' };
    }
  }

  /** One-time setup: register VIORA's webhook callback URL with Channex. */
  async registerWebhook(input: {
    callbackUrl: string;
    /** Echoed back by Channex on every delivery — our shared-secret check. */
    headers?: Record<string, string>;
    propertyId?: string;
  }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
    try {
      const data = await this.req<{ data?: { id?: string } }>('/webhooks', {
        method: 'POST',
        body: JSON.stringify({
          webhook: {
            callback_url: input.callbackUrl,
            event_mask: '*',
            property_id: input.propertyId ?? null,
            is_global: !input.propertyId,
            headers: input.headers ?? {},
            is_active: true,
            send_data: true,
          },
        }),
      });
      const id = data.data?.id;
      if (!id) return { ok: false, error: 'no_webhook_id' };
      return { ok: true, id };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'register_webhook_failed' };
    }
  }
}

// ---------------------------------------------------------------------------
// Channel adapter descriptors (GET /channels/list)
//
// These describe what each OTA needs in order to be connected. VIORA renders
// `params` straight into the operator's request form, so "Booking.com asks for a
// hotel id" is Channex's statement, not a VIORA hardcoding — the form stays
// correct when Channex adds a platform or changes its requirements.
// ---------------------------------------------------------------------------

/**
 * One field in a channel's connection form, as declared by Channex.
 *
 * Shapes verified against the live catalogue (121 adapters, 2026-08-22):
 * observed `type` values are string · boolean · select · switch · password ·
 * hidden · number · integer · slug, and **no param carries a required/optional
 * flag** — which is why `required` below is derived rather than read.
 */
export interface ChannexAdapterParam {
  key: string;
  position: number;
  /**
   * Channex's control type. Kept as a widened string so an unrecognised type
   * renders as a plain text input instead of disappearing from the form.
   *   string/password/number/integer/slug → text-ish input
   *   boolean                              → on/off toggle
   *   switch                               → two-option segmented control
   *   select                               → dropdown
   *   hidden                               → never rendered (see `hidden`)
   */
  type: string;
  title: string;
  default?: string;
  options?: { value: string; label: string }[];
  /**
   * Never shown and never asked for: Channex fills it itself (e.g. Airbnb's
   * `code`, which the OAuth redirect supplies). Rendering it would ask the
   * operator for a value they cannot possibly know.
   */
  hidden: boolean;
  /**
   * The one conditional rule Channex actually ships (`apply: 'hidden'`): hide
   * this field while `field` equals `equals`. Used by every adapter's `email`,
   * which only appears once notifications are switched on.
   */
  hideWhen?: { field: string; equals: string };
  /**
   * Derived, not declared: a value the operator must type. Only text-ish,
   * non-hidden params qualify — booleans/switches/selects all ship a default,
   * so "empty" is a real answer for them, not a missing one.
   */
  required: boolean;
}

/** One channel adapter Channex can connect to. */
export interface ChannexAdapter {
  code: string;
  title: string;
  /** Observed values: 'ota' | 'meta' | 'dummy' (test adapters, filtered out). */
  kind: string;
  params: ChannexAdapterParam[];
  rateParams: ChannexAdapterParam[] | null;
  propertyMapping: string;
  mappingMode: string;
  /**
   * True when the adapter authorises via OAuth rather than credentials — the
   * operator has nothing to type and needs an authorization link instead.
   *
   * Derived from the adapter's own `payload.client_id` (an OAuth client), which
   * in the live catalogue singles out exactly one adapter: Airbnb. Deriving it
   * means a second OAuth channel is handled the day Channex adds one, with no
   * VIORA release.
   */
  oauth: boolean;
}

/** A room/listing the OTA reports back for mapping. */
export interface ChannexRemoteRoom {
  id: string;
  title: string;
  /** Rate/plan ids under this room, when the adapter reports them separately. */
  rates: { id: string; title: string }[];
}

/** Param types the operator actually types a value into. */
const TEXT_PARAM_TYPES = new Set(['string', 'password', 'number', 'integer', 'slug']);

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

/** Channex writes booleans/strings interchangeably in `default` and `with_value`. */
function scalar(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  return undefined;
}

/**
 * The single conditional rule Channex ships: `{ apply: 'hidden', when,
 * influence_field, with_value }` — hide this field while `influence_field`
 * equals `when`. Anything else is ignored rather than guessed at.
 */
function parseHideRule(raw: unknown): { field: string; equals: string } | undefined {
  for (const entry of Array.isArray(raw) ? raw : []) {
    const rule = asRecord(entry);
    if (rule.apply !== 'hidden') continue;
    const field = str(rule.influence_field);
    if (!field) continue;
    return { field, equals: scalar(rule.when) ?? 'false' };
  }
  return undefined;
}

/**
 * Channex returns adapter params as an object keyed by field name (each value
 * carrying `position`), so flatten to a sorted array the form can iterate.
 */
function normalizeParams(raw: unknown): ChannexAdapterParam[] {
  const entries = Array.isArray(raw)
    ? raw.map((v, i) => [str(asRecord(v).key, `field_${i}`), v] as const)
    : Object.entries(asRecord(raw));

  return entries
    .map(([key, value], index) => {
      const p = asRecord(value);
      const type = str(p.type, 'string');
      const hidden = type === 'hidden';
      const options = Array.isArray(p.options)
        ? p.options.map((o) => {
            if (typeof o === 'string') return { value: o, label: o };
            const rec = asRecord(o);
            const v = str(rec.value ?? rec.key ?? rec.id);
            return { value: v, label: str(rec.label ?? rec.title ?? rec.name, v) };
          })
        : undefined;
      return {
        key,
        position: typeof p.position === 'number' ? p.position : index,
        type,
        title: str(p.title ?? p.label, key),
        default: scalar(p.default),
        options,
        hidden,
        hideWhen: parseHideRule(p.rules),
        // Derived: no adapter in the live catalogue declares required/optional,
        // and only text-ish fields have no sensible default to fall back on.
        required: !hidden && TEXT_PARAM_TYPES.has(type),
      } satisfies ChannexAdapterParam;
    })
    .sort((a, b) => a.position - b.position);
}

/** Parse `GET /channels/list` into adapters, tolerating both response shapes. */
export function normalizeAdapters(raw: unknown): ChannexAdapter[] {
  const list = Array.isArray(raw) ? raw : Object.values(asRecord(raw));
  return list
    .map((entry) => {
      const e = asRecord(entry);
      // Channex wraps some collections in JSON:API `{ id, attributes }`.
      const a = { ...e, ...asRecord(e.attributes) };
      const code = str(a.code ?? a.channel ?? e.id);
      if (!code) return null;
      // 'dummy' adapters are Channex's own test channels — never offer one as
      // a real distribution platform.
      const kind = str(a.kind, 'ota');
      if (kind === 'dummy') return null;
      return {
        code,
        title: str(a.title ?? a.name, code),
        kind,
        params: normalizeParams(a.params),
        rateParams: a.rate_params == null ? null : normalizeParams(a.rate_params),
        propertyMapping: str(a.property_mapping, 'single'),
        mappingMode: str(a.mapping_mode, 'direct'),
        oauth: Boolean(asRecord(a.payload).client_id),
      } satisfies ChannexAdapter;
    })
    .filter((a): a is ChannexAdapter => a !== null)
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** Parse a mapping_details / listings payload into rooms with their rates. */
function normalizeRemoteRooms(raw: unknown): ChannexRemoteRoom[] {
  const list = Array.isArray(raw) ? raw : Object.values(asRecord(raw));
  return list
    .map((entry) => {
      const e = asRecord(entry);
      const a = { ...e, ...asRecord(e.attributes) };
      const id = str(a.id ?? a.room_id ?? a.listing_id ?? e.id);
      if (!id) return null;
      const rawRates = Array.isArray(a.rates ?? a.rate_plans) ? (a.rates ?? a.rate_plans) : [];
      return {
        id,
        title: str(a.title ?? a.name, id),
        rates: (rawRates as unknown[])
          .map((r) => {
            const rec = asRecord(r);
            const rid = str(rec.id ?? rec.rate_id);
            return rid ? { id: rid, title: str(rec.title ?? rec.name, rid) } : null;
          })
          .filter((r): r is { id: string; title: string } => r !== null),
      } satisfies ChannexRemoteRoom;
    })
    .filter((r): r is ChannexRemoteRoom => r !== null);
}

/** The fields channex-inbound.ts reads off a booking_revision. See Channex docs. */
export interface ChannexBookingRevision {
  id?: string;
  booking_id?: string;
  status?: 'new' | 'modified' | 'cancelled' | string;
  ota_name?: string;
  arrival_date?: string;
  departure_date?: string;
  amount?: string;
  currency?: string;
  occupancy?: { adults?: number; children?: number; infants?: number };
  customer?: { name?: string; surname?: string; phone?: string; mail?: string };
  rooms?: Array<{
    room_type_id?: string;
    rate_plan_id?: string;
    checkin_date?: string;
    checkout_date?: string;
  }>;
}
