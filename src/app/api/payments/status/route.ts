// VIORA — payment provider status
//   GET /api/payments/status -> { provider, live }

import { paymentProviderStatus } from '@/lib/payments/provider';
import { ok, handle } from '@/lib/data/api-helpers';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => ok(await paymentProviderStatus()));
}
