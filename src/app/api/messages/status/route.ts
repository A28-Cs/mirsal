// VIORA — messaging provider status
//   GET /api/messages/status -> which email/SMS providers are active + live flags

import { messageProviderStatus } from '@/lib/messages/provider';
import { ok, handle } from '@/lib/data/api-helpers';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => ok(await messageProviderStatus()));
}
