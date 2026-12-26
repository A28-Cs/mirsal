// VIORA — Phase 4 data-isolation E2E test.
// Seeds 2 operator companies + 1 cleaning company, attaches properties/tasks,
// then asserts that the scope where-builders correctly isolate each tenant.

import { prisma } from '../src/lib/prisma';
import {
  propertyWhere,
  relationPropertyWhere,
  taskWhere,
  type RequestScope,
} from '../src/lib/auth/scope';

const TAG = 'ISOTEST';

function scope(partial: Partial<RequestScope> & Pick<RequestScope, 'role'>): RequestScope {
  return {
    userId: partial.userId ?? 'u_' + partial.role,
    role: partial.role,
    companyId: partial.companyId ?? null,
    isAdmin: partial.role === 'admin',
    isExecutor: ['cleaning_supervisor', 'cleaning_worker', 'maintenance_supervisor', 'maintenance_worker'].includes(partial.role),
  };
}

let pass = 0;
let failCount = 0;
function assert(label: string, cond: boolean) {
  if (cond) { pass++; console.log(`  ✅ ${label}`); }
  else { failCount++; console.log(`  ❌ ${label}`); }
}

async function cleanup() {
  // Delete in FK-safe order, anything tagged with our marker.
  await prisma.task.deleteMany({ where: { title: { startsWith: TAG } } });
  await prisma.unit.deleteMany({ where: { unitNumber: { startsWith: TAG } } });
  await prisma.property.deleteMany({ where: { name: { startsWith: TAG } } });
  await prisma.company.deleteMany({ where: { name: { startsWith: TAG } } });
}

async function main() {
  await cleanup();

  // --- Seed companies ---
  const planId = (await prisma.plan.findFirst())?.id ?? null;
  const compA = await prisma.company.create({
    data: { name: `${TAG} Operator A`, type: 'operator', contactName: 'A Manager', contactEmail: `${TAG.toLowerCase()}-a@x.sa`, contactPhone: '0500000001', status: 'active', planId },
  });
  const compB = await prisma.company.create({
    data: { name: `${TAG} Operator B`, type: 'operator', contactName: 'B Manager', contactEmail: `${TAG.toLowerCase()}-b@x.sa`, contactPhone: '0500000002', status: 'active', planId },
  });
  const compC = await prisma.company.create({
    data: { name: `${TAG} Cleaning C`, type: 'cleaning', contactName: 'C Manager', contactEmail: `${TAG.toLowerCase()}-c@x.sa`, contactPhone: '0500000003', status: 'active', planId },
  });

  // --- Seed properties (A owns 2, B owns 1) ---
  // ownerId/operatorId/createdBy must be a real User (FK constraints).
  const anyUser = await prisma.user.findFirst();
  if (!anyUser) throw new Error('No user in DB — cannot seed properties (need a User for FK).');
  const ownerId = anyUser.id;
  const propA1 = await prisma.property.create({ data: { name: `${TAG} A-1`, nameAr: 'أ-1', address: '', city: '', type: 'apartment', ownerId, operatorId: ownerId, companyId: compA.id, totalUnits: 0 } });
  const propA2 = await prisma.property.create({ data: { name: `${TAG} A-2`, nameAr: 'أ-2', address: '', city: '', type: 'apartment', ownerId, operatorId: ownerId, companyId: compA.id, totalUnits: 0 } });
  const propB1 = await prisma.property.create({ data: { name: `${TAG} B-1`, nameAr: 'ب-1', address: '', city: '', type: 'apartment', ownerId, operatorId: ownerId, companyId: compB.id, totalUnits: 0 } });

  // --- Seed units ---
  const unitA1 = await prisma.unit.create({ data: { unitNumber: `${TAG}-A1U`, propertyId: propA1.id, floor: 0, bedrooms: 1, bathrooms: 1, status: 'available', pricePerNight: 0, images: [] } });
  const unitB1 = await prisma.unit.create({ data: { unitNumber: `${TAG}-B1U`, propertyId: propB1.id, floor: 0, bedrooms: 1, bathrooms: 1, status: 'available', pricePerNight: 0, images: [] } });

  // --- Seed tasks ---
  // Task on A's property, routed to cleaning company C.
  const taskA_toC = await prisma.task.create({ data: { type: 'cleaning', unitId: unitA1.id, propertyId: propA1.id, companyId: compA.id, assigneeCompanyId: compC.id, status: 'new', priority: 'medium', title: `${TAG} clean A→C`, createdBy: ownerId, scheduledDate: new Date() } });
  // Task on B's property, NOT routed to C (operator B handles internally).
  const taskB_internal = await prisma.task.create({ data: { type: 'maintenance', unitId: unitB1.id, propertyId: propB1.id, companyId: compB.id, status: 'new', priority: 'medium', title: `${TAG} maint B`, createdBy: ownerId, scheduledDate: new Date() } });

  console.log('\n=== Phase 4 Data Isolation E2E ===\n');

  // ---------- ADMIN sees everything ----------
  console.log('[ADMIN]');
  const adminScope = scope({ role: 'admin' });
  const adminProps = await prisma.property.findMany({ where: { AND: [{ name: { startsWith: TAG } }, propertyWhere(adminScope) ?? {}] } });
  assert('admin sees all 3 tagged properties', adminProps.length === 3);
  const adminTasks = await prisma.task.findMany({ where: { AND: [{ title: { startsWith: TAG } }, taskWhere(adminScope) ?? {}] } });
  assert('admin sees both tagged tasks', adminTasks.length === 2);

  // ---------- OPERATOR A sees only its own ----------
  console.log('[OPERATOR A]');
  const aScope = scope({ role: 'operator', companyId: compA.id });
  const aProps = await prisma.property.findMany({ where: { AND: [{ name: { startsWith: TAG } }, propertyWhere(aScope) as object] } });
  assert('operator A sees exactly its 2 properties', aProps.length === 2 && aProps.every(p => p.companyId === compA.id));
  const aUnits = await prisma.unit.findMany({ where: { AND: [{ unitNumber: { startsWith: TAG } }, relationPropertyWhere(aScope) as object] } });
  assert('operator A sees only its unit (A1U)', aUnits.length === 1 && aUnits[0].id === unitA1.id);
  const aTasks = await prisma.task.findMany({ where: { AND: [{ title: { startsWith: TAG } }, taskWhere(aScope) as object] } });
  assert('operator A sees only its task (clean A→C)', aTasks.length === 1 && aTasks[0].id === taskA_toC.id);

  // ---------- OPERATOR B sees only its own ----------
  console.log('[OPERATOR B]');
  const bScope = scope({ role: 'operator', companyId: compB.id });
  const bProps = await prisma.property.findMany({ where: { AND: [{ name: { startsWith: TAG } }, propertyWhere(bScope) as object] } });
  assert('operator B sees exactly its 1 property', bProps.length === 1 && bProps[0].id === propB1.id);
  const bTasks = await prisma.task.findMany({ where: { AND: [{ title: { startsWith: TAG } }, taskWhere(bScope) as object] } });
  assert('operator B sees only its task (maint B)', bTasks.length === 1 && bTasks[0].id === taskB_internal.id);

  // ---------- CLEANING C sees only tasks routed to it ----------
  console.log('[CLEANING C]');
  const cScope = scope({ role: 'cleaning_supervisor', companyId: compC.id });
  const cProps = await prisma.property.findMany({ where: { AND: [{ name: { startsWith: TAG } }, propertyWhere(cScope) as object] } });
  assert('cleaning C sees NO properties (executor)', cProps.length === 0);
  const cTasks = await prisma.task.findMany({ where: { AND: [{ title: { startsWith: TAG } }, taskWhere(cScope) as object] } });
  assert('cleaning C sees only the task routed to it (clean A→C)', cTasks.length === 1 && cTasks[0].id === taskA_toC.id);

  // ---------- NON-ADMIN with NO company sees nothing ----------
  console.log('[NO-COMPANY non-admin]');
  const orphanScope = scope({ role: 'operator', companyId: null });
  const orphanProps = await prisma.property.findMany({ where: { AND: [{ name: { startsWith: TAG } }, propertyWhere(orphanScope) as object] } });
  assert('no-company operator sees NO properties', orphanProps.length === 0);
  const orphanTasks = await prisma.task.findMany({ where: { AND: [{ title: { startsWith: TAG } }, taskWhere(orphanScope) as object] } });
  assert('no-company operator sees NO tasks', orphanTasks.length === 0);

  // ---------- UNAUTHENTICATED (null scope) fails closed ----------
  console.log('[UNAUTHENTICATED]');
  const nullProps = await prisma.property.findMany({ where: { AND: [{ name: { startsWith: TAG } }, propertyWhere(null) as object] } });
  assert('unauthenticated sees NO properties (fail-closed)', nullProps.length === 0);
  const nullTasks = await prisma.task.findMany({ where: { AND: [{ title: { startsWith: TAG } }, taskWhere(null) as object] } });
  assert('unauthenticated sees NO tasks (fail-closed)', nullTasks.length === 0);

  await cleanup();

  console.log(`\n=== RESULT: ${pass} passed, ${failCount} failed ===`);
  if (failCount > 0) process.exit(1);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
