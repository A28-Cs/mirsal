// VIORA — Mock Channel Manager provider.
//
// Simulates an OTA aggregator so the whole "publish a unit to the channels"
// flow is testable end-to-end without a real aggregator contract. It logs the
// payload, returns a deterministic fake external id/url, and reports all
// supported channels as connected. Selected whenever no real aggregator is
// configured (safe default for dev/sandbox).

import { randomBytes } from 'crypto';
import type { ChannelPlatform } from '@/types';
import type {
  ChannelManagerProvider,
  ChannelStatus,
  PublishInput,
  PublishResult,
} from '../types';

const SUPPORTED: ChannelPlatform[] = [
  'booking_com',
  'expedia',
  'airbnb',
  'agoda',
  'vrbo',
];

function fakeId(prefix: string): string {
  return `${prefix}-${randomBytes(6).toString('hex')}`;
}

export class MockChannelManagerProvider implements ChannelManagerProvider {
  readonly name = 'mock';
  readonly live = false;

  async channels(): Promise<ChannelStatus[]> {
    return SUPPORTED.map((platform) => ({ platform, connected: true }));
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    console.log(
      `\n[CM][DEV][publish] platform=${input.platform} unit=${input.content.unitId}` +
        ` rate=${input.content.ratePerNight} SAR title="${input.content.title}"\n`,
    );
    const externalId = input.externalId ?? fakeId(`mock-${input.platform}`);
    return {
      ok: true,
      externalId,
      externalUrl: `https://demo.channels.viora.sa/${input.platform}/${externalId}`,
      // Mock OTAs "accept" immediately so the demo shows a published state.
      pending: false,
    };
  }

  async pushRate(externalId: string, ratePerNight: number): Promise<PublishResult> {
    console.log(`[CM][DEV][rate] listing=${externalId} rate=${ratePerNight} SAR`);
    return { ok: true, externalId };
  }

  async unpublish(externalId: string): Promise<PublishResult> {
    console.log(`[CM][DEV][unpublish] listing=${externalId}`);
    return { ok: true, externalId };
  }
}
