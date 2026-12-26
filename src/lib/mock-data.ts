import { User, UserRole, Property, Unit, Booking, Task, Transaction, DashboardStats, UnitStatus } from '@/types';

// ===== MOCK USERS =====
export const mockUsers: User[] = [
  { id: 'u1', name: 'أحمد الشهري', email: 'admin@viora.sa', phone: '+966501234567', role: 'admin', createdAt: '2024-01-01', isActive: true },
  { id: 'u2', name: 'محمد العتيبي', email: 'operator@viora.sa', phone: '+966502345678', role: 'operator', companyId: 'c1', createdAt: '2024-01-01', isActive: true },
  { id: 'u3', name: 'سارة القحطاني', email: 'cleaning.sup@viora.sa', phone: '+966503456789', role: 'cleaning_supervisor', companyId: 'c2', createdAt: '2024-01-01', isActive: true },
  { id: 'u4', name: 'فهد الدوسري', email: 'cleaner@viora.sa', phone: '+966504567890', role: 'cleaning_worker', companyId: 'c2', createdAt: '2024-02-01', isActive: true },
  { id: 'u5', name: 'خالد المطيري', email: 'maint.sup@viora.sa', phone: '+966505678901', role: 'maintenance_supervisor', companyId: 'c3', createdAt: '2024-01-01', isActive: true },
  { id: 'u6', name: 'عبدالله الحربي', email: 'tech@viora.sa', phone: '+966506789012', role: 'maintenance_worker', companyId: 'c3', createdAt: '2024-02-01', isActive: true },
  { id: 'u7', name: 'نواف السبيعي', email: 'owner@viora.sa', phone: '+966507890123', role: 'owner', createdAt: '2024-01-01', isActive: true },
  { id: 'u9', name: 'أسامة الفقيه', email: 'osama.develope@gmail.com', phone: '+966500000000', role: 'admin', createdAt: '2024-01-01', isActive: true },
];

// ===== MOCK PROPERTIES =====
export const mockProperties: Property[] = [
  // p1–p3 are operated by u2 (operating company c1), so they carry companyId c1
  // for tenant isolation (previously null, which left the units dashboard empty
  // for every non-admin tenant).
  { id: 'p1', name: 'VIORA Residences', nameAr: 'فيورا ريزيدنس', address: 'حي الملقا، طريق أنس بن مالك', city: 'الرياض', type: 'apartment', ownerId: 'u7', operatorId: 'u2', companyId: 'c1', totalUnits: 8, createdAt: '2024-01-01', images: [
    'https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?w=800&q=70&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?w=800&q=70&auto=format&fit=crop',
  ] },
  { id: 'p2', name: 'VIORA Suites', nameAr: 'فيورا سويتس', address: 'حي النرجس، طريق الملك سلمان', city: 'الرياض', type: 'suite', ownerId: 'u7', operatorId: 'u2', companyId: 'c1', totalUnits: 5, createdAt: '2024-02-01' },
  { id: 'p3', name: 'VIORA Villas', nameAr: 'فيورا فيلاز', address: 'حي الياسمين', city: 'الرياض', type: 'villa', ownerId: 'u7', operatorId: 'u2', companyId: 'c1', totalUnits: 3, createdAt: '2024-03-01' },
  // p4 belongs to company c2 (سارة القحطاني's tenant) so its units surface on
  // the c2 Units dashboard.
  { id: 'p4', name: 'VIORA Garden', nameAr: 'فيورا جاردن', address: 'حي القيروان، طريق الأمير محمد بن سلمان', city: 'الرياض', type: 'apartment', ownerId: 'u7', operatorId: 'u2', companyId: 'c2', totalUnits: 8, createdAt: '2024-04-01', images: [
    'https://images.unsplash.com/photo-1512917774080-9991f1c4c750?w=800&q=70&auto=format&fit=crop',
  ] },
];

// ===== MOCK UNITS =====
export const mockUnits: Unit[] = [
  { id: 'unit1', propertyId: 'p1', unitNumber: '101', floor: 1, bedrooms: 1, bathrooms: 1, status: 'available', pricePerNight: 450, images: ['https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?w=800&q=70&auto=format&fit=crop'], smartLockId: 'sl1', accessInstructions: 'صندوق المفاتيح على يمين الباب الرئيسي، الرمز 4521. موقف السيارة رقم 12 في البدروم. المصعد يتطلب بطاقة الدخول.', defaultCheckIn: '15:00', defaultCheckOut: '12:00' },
  { id: 'unit2', propertyId: 'p1', unitNumber: '102', floor: 1, bedrooms: 2, bathrooms: 1, status: 'occupied', pricePerNight: 650, images: [], smartLockId: 'sl2' },
  { id: 'unit3', propertyId: 'p1', unitNumber: '201', floor: 2, bedrooms: 1, bathrooms: 1, status: 'reserved', pricePerNight: 450, images: [], smartLockId: 'sl3' },
  { id: 'unit4', propertyId: 'p1', unitNumber: '202', floor: 2, bedrooms: 2, bathrooms: 2, status: 'cleaning', pricePerNight: 700, images: [], smartLockId: 'sl4' },
  { id: 'unit5', propertyId: 'p1', unitNumber: '301', floor: 3, bedrooms: 3, bathrooms: 2, status: 'maintenance', pricePerNight: 900, images: [], smartLockId: 'sl5' },
  { id: 'unit6', propertyId: 'p1', unitNumber: '302', floor: 3, bedrooms: 2, bathrooms: 1, status: 'available', pricePerNight: 650, images: [] },
  { id: 'unit7', propertyId: 'p2', unitNumber: 'S1', floor: 1, bedrooms: 1, bathrooms: 1, status: 'occupied', pricePerNight: 550, images: [], smartLockId: 'sl6' },
  { id: 'unit8', propertyId: 'p2', unitNumber: 'S2', floor: 1, bedrooms: 1, bathrooms: 1, status: 'available', pricePerNight: 550, images: [] },
  { id: 'unit9', propertyId: 'p2', unitNumber: 'S3', floor: 2, bedrooms: 2, bathrooms: 1, status: 'reserved', pricePerNight: 750, images: [] },
  { id: 'unit10', propertyId: 'p3', unitNumber: 'V1', floor: 1, bedrooms: 4, bathrooms: 3, status: 'available', pricePerNight: 1500, images: [], smartLockId: 'sl7' },
  { id: 'unit11', propertyId: 'p3', unitNumber: 'V2', floor: 1, bedrooms: 3, bathrooms: 2, status: 'occupied', pricePerNight: 1200, images: [] },

  // ===== Company c2 units (property p4 — فيورا جاردن) =====
  // A realistic spread of statuses and prices so the c2 Units dashboard and its
  // status filters are meaningful. Channel connectivity is added separately in
  // the seed (some units get channelLinks, others none) — see prisma/seed.ts.
  { id: 'unit12', propertyId: 'p4', unitNumber: '101', floor: 1, bedrooms: 1, bathrooms: 1, status: 'available',   pricePerNight: 400, images: [], accessInstructions: 'الدخول عبر البوابة الجانبية، رمز البوابة 8890. المفتاح مع حارس المبنى.', defaultCheckIn: '16:00', defaultCheckOut: '11:00' },
  { id: 'unit13', propertyId: 'p4', unitNumber: '102', floor: 1, bedrooms: 2, bathrooms: 1, status: 'occupied',    pricePerNight: 620, images: [], smartLockId: 'sl1' },
  { id: 'unit14', propertyId: 'p4', unitNumber: '103', floor: 1, bedrooms: 1, bathrooms: 1, status: 'maintenance', pricePerNight: 400, images: [] },
  { id: 'unit15', propertyId: 'p4', unitNumber: '201', floor: 2, bedrooms: 2, bathrooms: 2, status: 'available',   pricePerNight: 680, images: [] },
  { id: 'unit16', propertyId: 'p4', unitNumber: '202', floor: 2, bedrooms: 3, bathrooms: 2, status: 'occupied',    pricePerNight: 850, images: [], smartLockId: 'sl2' },
  { id: 'unit17', propertyId: 'p4', unitNumber: '203', floor: 2, bedrooms: 1, bathrooms: 1, status: 'cleaning',    pricePerNight: 420, images: [] },
  { id: 'unit18', propertyId: 'p4', unitNumber: '301', floor: 3, bedrooms: 3, bathrooms: 3, status: 'maintenance', pricePerNight: 990, images: [] },
  { id: 'unit19', propertyId: 'p4', unitNumber: '302', floor: 3, bedrooms: 2, bathrooms: 2, status: 'available',   pricePerNight: 720, images: [] },
];

// ===== MOCK BOOKINGS =====
export const mockBookings: Booking[] = [
  { id: 'b1', unitId: 'unit2', propertyId: 'p1', ownerId: 'u7', operatorId: 'u2', guestName: 'عمر بن خالد', guestPhone: '+966551234567', source: 'airbnb', status: 'checked_in', checkIn: '2026-06-20', checkOut: '2026-06-25', totalAmount: 3250, commission: 487.5, smartLockCode: '4521', createdAt: '2026-06-18' },
  { id: 'b2', unitId: 'unit3', propertyId: 'p1', ownerId: 'u7', operatorId: 'u2', guestName: 'سلطان الغامدي', guestPhone: '+966552345678', source: 'booking_com', status: 'confirmed', checkIn: '2026-06-26', checkOut: '2026-06-29', totalAmount: 1350, commission: 202.5, smartLockCode: '7832', createdAt: '2026-06-19' },
  { id: 'b3', unitId: 'unit7', propertyId: 'p2', ownerId: 'u7', operatorId: 'u2', guestName: 'مريم الزهراني', guestPhone: '+966553456789', source: 'manual', status: 'checked_in', checkIn: '2026-06-21', checkOut: '2026-06-24', totalAmount: 1650, commission: 247.5, createdAt: '2026-06-20' },
  { id: 'b4', unitId: 'unit9', propertyId: 'p2', ownerId: 'u7', operatorId: 'u2', guestName: 'فيصل العنزي', guestPhone: '+966554567890', source: 'agoda', status: 'confirmed', checkIn: '2026-06-28', checkOut: '2026-07-02', totalAmount: 3000, commission: 450, smartLockCode: '9156', createdAt: '2026-06-21' },
  { id: 'b5', unitId: 'unit11', propertyId: 'p3', ownerId: 'u7', operatorId: 'u2', guestName: 'عبدالرحمن القرني', guestPhone: '+966555678901', source: 'expedia', status: 'checked_in', checkIn: '2026-06-19', checkOut: '2026-06-23', totalAmount: 4800, commission: 720, createdAt: '2026-06-17' },
  { id: 'b6', unitId: 'unit10', propertyId: 'p3', ownerId: 'u7', operatorId: 'u2', guestName: 'تركي الشمري', guestPhone: '+966556789012', source: 'almatar', status: 'confirmed', checkIn: '2026-06-30', checkOut: '2026-07-05', totalAmount: 7500, commission: 1125, createdAt: '2026-06-22' },
];

// ===== MOCK TASKS =====
export const mockTasks: Task[] = [
  { id: 't1', type: 'cleaning', unitId: 'unit4', propertyId: 'p1', bookingId: 'b1', status: 'assigned', priority: 'high', title: 'تنظيف بعد المغادرة', description: 'تنظيف شامل للوحدة بعد خروج الضيف', assignedTo: 'u4', assignedCompany: 'c2', scheduledDate: '2026-06-22', createdAt: '2026-06-22', createdBy: 'u1', auditLog: [
    { id: 'al-t1-1', action: 'created', toStatus: 'new', actorId: 'u1', actorName: 'أحمد الشهري', actorRole: 'admin', at: '2026-06-22T07:30:00.000Z' },
    { id: 'al-t1-2', action: 'assign', fromStatus: 'new', toStatus: 'assigned', actorId: 'u3', actorName: 'سارة القحطاني', actorRole: 'cleaning_supervisor', at: '2026-06-22T07:45:00.000Z' },
  ] },
  { id: 't2', type: 'cleaning', unitId: 'unit2', propertyId: 'p1', bookingId: 'b1', status: 'new', priority: 'medium', title: 'تنظيف أثناء الإقامة', description: 'تنظيف يومي للوحدة - طلب من الضيف', scheduledDate: '2026-06-23', createdAt: '2026-06-22', createdBy: 'u2', auditLog: [
    { id: 'al-t2-1', action: 'created', toStatus: 'new', actorId: 'u2', actorName: 'محمد العتيبي', actorRole: 'operator', at: '2026-06-22T09:00:00.000Z' },
  ] },
  { id: 't3', type: 'maintenance', unitId: 'unit5', propertyId: 'p1', status: 'in_progress', priority: 'urgent', title: 'إصلاح تسريب مياه', description: 'تسريب مياه في الحمام الرئيسي', assignedTo: 'u6', assignedCompany: 'c3', scheduledDate: '2026-06-22', photoBefore: ['/photos/leak1.jpg'], createdAt: '2026-06-21', createdBy: 'u5', auditLog: [
    { id: 'al-t3-1', action: 'created', toStatus: 'new', actorId: 'u5', actorName: 'خالد المطيري', actorRole: 'maintenance_supervisor', at: '2026-06-21T14:10:00.000Z' },
    { id: 'al-t3-2', action: 'assign', fromStatus: 'new', toStatus: 'assigned', actorId: 'u5', actorName: 'خالد المطيري', actorRole: 'maintenance_supervisor', at: '2026-06-21T14:12:00.000Z' },
    { id: 'al-t3-3', action: 'start', fromStatus: 'assigned', toStatus: 'in_progress', actorId: 'u6', actorName: 'عبدالله الحربي', actorRole: 'maintenance_worker', at: '2026-06-22T08:05:00.000Z' },
  ] },
  { id: 't4', type: 'cleaning', unitId: 'unit7', propertyId: 'p2', status: 'completed', priority: 'medium', title: 'تنظيف قبل الوصول', description: 'تجهيز الوحدة لاستقبال الضيف', assignedTo: 'u4', assignedCompany: 'c2', scheduledDate: '2026-06-21', completedAt: '2026-06-21', photoBefore: ['/photos/before1.jpg'], photoAfter: ['/photos/after1.jpg'], createdAt: '2026-06-20', createdBy: 'u1', auditLog: [
    { id: 'al-t4-1', action: 'created', toStatus: 'new', actorId: 'u1', actorName: 'أحمد الشهري', actorRole: 'admin', at: '2026-06-20T10:00:00.000Z' },
    { id: 'al-t4-2', action: 'assign', fromStatus: 'new', toStatus: 'assigned', actorId: 'u3', actorName: 'سارة القحطاني', actorRole: 'cleaning_supervisor', at: '2026-06-20T10:05:00.000Z' },
    { id: 'al-t4-3', action: 'start', fromStatus: 'assigned', toStatus: 'in_progress', actorId: 'u4', actorName: 'فهد الدوسري', actorRole: 'cleaning_worker', at: '2026-06-21T06:30:00.000Z' },
    { id: 'al-t4-4', action: 'complete', fromStatus: 'in_progress', toStatus: 'completed', actorId: 'u4', actorName: 'فهد الدوسري', actorRole: 'cleaning_worker', at: '2026-06-21T08:15:00.000Z' },
  ] },
  { id: 't5', type: 'maintenance', unitId: 'unit6', propertyId: 'p1', status: 'approved', priority: 'low', title: 'صيانة مكيف', description: 'صيانة دورية للمكيف', assignedTo: 'u6', assignedCompany: 'c3', scheduledDate: '2026-06-20', completedAt: '2026-06-20', approvedBy: 'u5', approvedAt: '2026-06-20', photoAfter: ['/photos/ac_fixed.jpg'], createdAt: '2026-06-19', createdBy: 'u5', auditLog: [
    { id: 'al-t5-1', action: 'created', toStatus: 'new', actorId: 'u5', actorName: 'خالد المطيري', actorRole: 'maintenance_supervisor', at: '2026-06-19T09:00:00.000Z' },
    { id: 'al-t5-2', action: 'assign', fromStatus: 'new', toStatus: 'assigned', actorId: 'u5', actorName: 'خالد المطيري', actorRole: 'maintenance_supervisor', at: '2026-06-19T09:02:00.000Z' },
    { id: 'al-t5-3', action: 'start', fromStatus: 'assigned', toStatus: 'in_progress', actorId: 'u6', actorName: 'عبدالله الحربي', actorRole: 'maintenance_worker', at: '2026-06-20T07:00:00.000Z' },
    { id: 'al-t5-4', action: 'complete', fromStatus: 'in_progress', toStatus: 'completed', actorId: 'u6', actorName: 'عبدالله الحربي', actorRole: 'maintenance_worker', at: '2026-06-20T09:30:00.000Z' },
    { id: 'al-t5-5', action: 'approve', fromStatus: 'completed', toStatus: 'approved', actorId: 'u5', actorName: 'خالد المطيري', actorRole: 'maintenance_supervisor', at: '2026-06-20T11:00:00.000Z' },
  ] },
];

// ===== MOCK TRANSACTIONS =====
export const mockTransactions: Transaction[] = [
  { id: 'tr1', bookingId: 'b1', propertyId: 'p1', unitId: 'unit2', ownerId: 'u7', type: 'revenue', amount: 3250, description: 'إيراد حجز - عمر بن خالد', category: 'booking', date: '2026-06-20', createdAt: '2026-06-20' },
  { id: 'tr2', bookingId: 'b1', propertyId: 'p1', unitId: 'unit2', ownerId: 'u7', type: 'commission', amount: 487.5, description: 'عمولة تشغيل 15%', category: 'commission', date: '2026-06-20', createdAt: '2026-06-20' },
  { id: 'tr3', propertyId: 'p1', unitId: 'unit4', ownerId: 'u7', type: 'expense', amount: 150, description: 'تنظيف وحدة 202', category: 'cleaning', date: '2026-06-22', createdAt: '2026-06-22' },
  { id: 'tr4', propertyId: 'p1', unitId: 'unit5', ownerId: 'u7', type: 'expense', amount: 350, description: 'إصلاح تسريب مياه', category: 'maintenance', date: '2026-06-22', createdAt: '2026-06-22' },
  { id: 'tr5', bookingId: 'b3', propertyId: 'p2', unitId: 'unit7', ownerId: 'u7', type: 'revenue', amount: 1650, description: 'إيراد حجز - مريم الزهراني', category: 'booking', date: '2026-06-21', createdAt: '2026-06-21' },
  { id: 'tr6', bookingId: 'b5', propertyId: 'p3', unitId: 'unit11', ownerId: 'u7', type: 'revenue', amount: 4800, description: 'إيراد حجز - عبدالرحمن القرني', category: 'booking', date: '2026-06-19', createdAt: '2026-06-19' },
  { id: 'tr7', bookingId: 'b5', propertyId: 'p3', unitId: 'unit11', ownerId: 'u7', type: 'commission', amount: 720, description: 'عمولة تشغيل 15%', category: 'commission', date: '2026-06-19', createdAt: '2026-06-19' },
];

// ===== DASHBOARD STATS =====
export const mockDashboardStats: DashboardStats = {
  totalProperties: 3,
  totalUnits: 11,
  occupancyRate: 72,
  activeBookings: 6,
  pendingTasks: 3,
  monthlyRevenue: 21500,
  monthlyExpenses: 3200,
  unitsByStatus: {
    available: 4,
    occupied: 3,
    reserved: 2,
    cleaning: 1,
    maintenance: 1,
  },
};

// ===== ROLE PERMISSIONS =====
export const rolePermissions: Record<UserRole, string[]> = {
  admin: ['all'],
  operator: ['bookings', 'tasks', 'properties', 'units', 'financial.view', 'users.team'],
  cleaning_supervisor: ['tasks.cleaning', 'tasks.assign', 'tasks.approve'],
  cleaning_worker: ['tasks.cleaning.own', 'tasks.update', 'tasks.photos'],
  maintenance_supervisor: ['tasks.maintenance', 'tasks.assign', 'tasks.approve', 'maintenance.reports'],
  maintenance_worker: ['tasks.maintenance.own', 'tasks.update', 'tasks.photos', 'maintenance.reports.own'],
  owner: ['bookings.view', 'financial.view', 'properties.view', 'reports.download'],
};
