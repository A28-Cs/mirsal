// VIORA — Arabic labels for Channex adapter params.
//
// Channex's `GET /channels/list` ships param titles and option labels in
// English only ("Hotel ID", "Min Stay Type", "Arrival"…). The dashboard is
// authored in Arabic, so known titles are mapped here; anything Channex adds
// that we have not mapped yet falls back to its English title rather than
// disappearing. The Arabic strings below are also dictionary keys in
// lib/i18n/ar-en-c.ts, so the English UI translates them back.

const TITLES: Record<string, string> = {
  'hotel id': 'معرّف الفندق',
  'hotel code': 'رمز الفندق',
  'property id': 'معرّف العقار',
  'property code': 'رمز العقار',
  'account id': 'معرّف الحساب',
  'chain id': 'معرّف السلسلة',
  'listing id': 'معرّف الإعلان',
  username: 'اسم المستخدم',
  login: 'اسم المستخدم',
  password: 'كلمة المرور',
  'api key': 'مفتاح API',
  'api token': 'رمز API',
  token: 'رمز الربط',
  email: 'البريد الإلكتروني',
  'property email': 'البريد الإلكتروني للعقار',
  'send property notification': 'إرسال إشعارات إلى بريد العقار',
  'send email notifications': 'إرسال إشعارات إلى بريد العقار',
  currency: 'العملة',
  'min stay type': 'طريقة احتساب الحد الأدنى للإقامة',
  'max stay type': 'طريقة احتساب الحد الأقصى للإقامة',
  'booking amount': 'طريقة احتساب مبلغ الحجز',
  'ari amount': 'طريقة احتساب الأسعار المرسلة',
  'cohost payout calculations': 'احتساب المستحقات كمضيف مشارك',
  'tax setting for bookings': 'إعداد الضريبة على الحجوزات',
  'partner account': 'حساب الشريك',
  'request credit card': 'طلب بطاقة ائتمانية',
  'get bookings': 'استقبال الحجوزات',
  'sync logic': 'منطق المزامنة',
  'property username': 'اسم مستخدم العقار',
  'property password': 'كلمة مرور العقار',
};

const OPTION_LABELS: Record<string, string> = {
  arrival: 'من تاريخ الوصول',
  through: 'طوال مدة الإقامة',
  'with commission': 'شامل العمولة',
  'without commission': 'بدون العمولة',
  inclusive: 'شامل',
  exclusive: 'غير شامل',
  'payout amount': 'صافي المستحق بعد العمولة',
  'total amount': 'إجمالي المبلغ',
  'total paid amount': 'إجمالي المبلغ المدفوع',
  yes: 'نعم',
  no: 'لا',
};

/** Arabic label for a Channex param title — the English original if unmapped. */
export function channexTitleAr(title: string): string {
  return TITLES[title.trim().toLowerCase()] ?? title;
}

/** Arabic label for a switch/select option — the English original if unmapped. */
export function channexOptionAr(label: string): string {
  return OPTION_LABELS[label.trim().toLowerCase()] ?? label;
}
