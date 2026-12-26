// VIORA — WhatsApp alert to a cleaning worker / maintenance technician on task assignment
//
// Fired alongside the in-app taskAssignedNotification (see
// lib/notifications/create.ts), but restricted to the actual execution roles
// (isWorker) — a supervisor's first-hop hand-off stays in-app only, since the
// worker is the one physically doing the job and needs it on WhatsApp. Never
// throws: a WhatsApp outage must not break task assignment (same
// fire-and-forget contract as safeNotify).

import { prisma } from '@/lib/prisma';
import { dispatchMessage } from './send';
import { taskAssignedWhatsAppBody } from './templates';
import { normalizeSaudiNumber } from './providers/oursms';
import { isWorker } from '@/lib/task-permissions';

export async function notifyWorkerTaskAssignedWhatsApp(args: {
  assigneeId: string;
  title: string;
  unitId: string;
}): Promise<void> {
  try {
    const worker = await prisma.user.findUnique({
      where: { id: args.assigneeId },
      select: { role: true, phone: true, name: true, isActive: true },
    });
    if (!worker || !worker.isActive || !isWorker(worker.role) || !worker.phone) return;

    const to = normalizeSaudiNumber(worker.phone);
    if (!to) return;

    const unit = await prisma.unit
      .findUnique({ where: { id: args.unitId }, select: { unitNumber: true } })
      .catch(() => null);

    await dispatchMessage({
      channel: 'whatsapp',
      to,
      body: taskAssignedWhatsAppBody({
        workerName: worker.name,
        title: args.title,
        unitNumber: unit?.unitNumber,
      }),
    });
  } catch (err) {
    console.error(
      '[messages] failed to send task-assigned WhatsApp:',
      err instanceof Error ? err.message : err,
    );
  }
}
