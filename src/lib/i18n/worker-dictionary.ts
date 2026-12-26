// Worker-facing translation dictionary.
//
// VIORA's UI is authored in Arabic, and Arabic is what field workers
// (cleaning / maintenance) see by default. Since some are expatriate labour
// who may not read Arabic, *only* for users whose role is a worker they can
// manually switch the static UI strings on the pages they actually see
// (tasks, maintenance, task details, the quality checklist and the shared
// shell) to another supported language via the language switcher.
//
// This is a deliberately tiny, dependency-free i18n layer: a flat key→string
// map per locale. Keys are grouped by feature with dotted names for clarity.
// Arabic ('ar') is the source of truth and the fallback for any missing key.

// Wording rules, the glossary and the message templates: docs/UX_WRITING.md
// A key here IS the Arabic string rendered on screen — change one and you must
// change the other, in the same commit. `npm run audit:i18n` enforces it.
export type WorkerLocale = 'ar' | 'en' | 'ur' | 'hi';

export const WORKER_LOCALES: WorkerLocale[] = ['ar', 'en', 'ur', 'hi'];

/** Human label for each locale (shown in the language switcher, in its own script). */
export const LOCALE_LABELS: Record<WorkerLocale, string> = {
  ar: 'العربية',
  en: 'English',
  ur: 'اردو',
  hi: 'हिन्दी',
};

/** Right-to-left locales (Arabic + Urdu). Used to flip `dir`. */
export const RTL_LOCALES: WorkerLocale[] = ['ar', 'ur'];

export type TranslationKey =
  // task statuses
  | 'status.new'
  | 'status.assigned'
  | 'status.in_progress'
  | 'status.completed'
  | 'status.approved'
  // transitions / action buttons
  | 'action.assign'
  | 'action.start'
  | 'action.complete'
  | 'action.approve'
  | 'action.reject'
  // task page
  | 'tasks.title'
  | 'tasks.subtitle'
  | 'tasks.new'
  | 'tasks.allTypes'
  | 'tasks.cleaning'
  | 'tasks.maintenance'
  | 'tasks.urgent'
  | 'tasks.details'
  | 'tasks.history'
  | 'tasks.doneAndApproved'
  | 'tasks.badge.report'
  | 'tasks.badge.arrival'
  | 'tasks.badge.after'
  // Operational Task Workspace redesign — summary cards, toolbar, views, drawer
  | 'tasks.overdue'
  | 'tasks.kpi.total'
  | 'tasks.kpi.open'
  | 'tasks.kpi.inProgress'
  | 'tasks.kpi.done'
  | 'tasks.kpi.overdue'
  | 'tasks.search'
  | 'tasks.filters'
  | 'tasks.filter.status'
  | 'tasks.filter.priority'
  | 'tasks.filter.assignee'
  | 'tasks.filter.date'
  | 'tasks.filter.fault'
  | 'tasks.filter.all'
  | 'tasks.filter.unassigned'
  | 'tasks.filter.today'
  | 'tasks.filter.week'
  | 'tasks.sort'
  | 'tasks.sort.due'
  | 'tasks.sort.priority'
  | 'tasks.sort.newest'
  | 'tasks.sort.updated'
  | 'tasks.view.board'
  | 'tasks.view.list'
  | 'tasks.view.table'
  | 'tasks.showMore'
  | 'tasks.empty'
  | 'tasks.emptyFiltered'
  | 'tasks.clearFilters'
  | 'tasks.dropHere'
  | 'tasks.updatedAt'
  | 'drawer.activity'
  | 'drawer.noActivity'
  // maintenance page
  | 'maint.title'
  | 'maint.subtitle'
  | 'maint.new'
  | 'maint.empty'
  | 'maint.priority.urgent'
  | 'maint.priority.high'
  | 'maint.priority.medium'
  | 'maint.priority.low'
  | 'maint.photos.report'
  | 'maint.photos.arrival'
  | 'maint.photos.after'
  | 'maint.repairReport'
  | 'maint.cost'
  | 'maint.sar'
  | 'maint.spareParts'
  | 'maint.techNotes'
  // task detail modal
  | 'detail.priority'
  | 'detail.priority.urgent'
  | 'detail.priority.high'
  | 'detail.priority.medium'
  | 'detail.priority.low'
  | 'detail.scheduledDate'
  | 'detail.assignee'
  | 'detail.description'
  | 'detail.notes'
  | 'detail.checklist'
  | 'detail.checklistEmpty'
  | 'detail.checklistGate'
  | 'detail.checklistLockedSelf'
  | 'detail.checklistLockedOther'
  | 'detail.photos.report'
  | 'detail.photos.arrival'
  | 'detail.photos.after'
  | 'detail.unit'
  // shared shell
  | 'nav.tasks'
  | 'nav.maintenance'
  | 'nav.support'
  | 'nav.settings'
  | 'shell.logout'
  | 'shell.language'
  | 'shell.notifications';

type Dict = Record<TranslationKey, string>;

const ar: Dict = {
  'status.new': 'جديدة',
  'status.assigned': 'تم الإسناد',
  'status.in_progress': 'قيد التنفيذ',
  'status.completed': 'مكتملة',
  'status.approved': 'معتمدة',

  'action.assign': 'إسناد المهمة',
  'action.start': 'بدء التنفيذ',
  'action.complete': 'إنهاء المهمة',
  'action.approve': 'اعتماد',
  'action.reject': 'إعادة للعامل',

  'tasks.title': 'مهام التشغيل والنظافة',
  'tasks.subtitle': 'إدارة مهام التنظيف والتشغيل - ٥ حالات متتابعة',
  'tasks.new': 'مهمة جديدة',
  'tasks.allTypes': 'جميع الأنواع',
  'tasks.cleaning': 'تنظيف',
  'tasks.maintenance': 'صيانة',
  'tasks.urgent': 'عاجل',
  'tasks.details': 'التفاصيل',
  'tasks.history': 'السجل',
  'tasks.doneAndApproved': 'مكتملة ومعتمدة',
  'tasks.badge.report': 'بلاغ',
  'tasks.badge.arrival': 'وصول',
  'tasks.badge.after': 'بعد',

  'tasks.overdue': 'متأخرة',
  'tasks.kpi.total': 'إجمالي المهام',
  'tasks.kpi.open': 'مهام مفتوحة',
  'tasks.kpi.inProgress': 'قيد التنفيذ',
  'tasks.kpi.done': 'مكتملة',
  'tasks.kpi.overdue': 'متأخرة',
  'tasks.search': 'ابحث عن مهمة، وحدة، عقار أو مسؤول…',
  'tasks.filters': 'فلاتر',
  'tasks.filter.status': 'الحالة',
  'tasks.filter.priority': 'الأولوية',
  'tasks.filter.assignee': 'المسؤول',
  'tasks.filter.date': 'التاريخ',
  'tasks.filter.fault': 'نوع العطل',
  'tasks.filter.all': 'الكل',
  'tasks.filter.unassigned': 'بدون إسناد',
  'tasks.filter.today': 'اليوم',
  'tasks.filter.week': 'خلال أسبوع',
  'tasks.sort': 'الترتيب',
  'tasks.sort.due': 'تاريخ الاستحقاق',
  'tasks.sort.priority': 'الأولوية',
  'tasks.sort.newest': 'الأحدث',
  'tasks.sort.updated': 'آخر تحديث',
  'tasks.view.board': 'لوحة',
  'tasks.view.list': 'قائمة',
  'tasks.view.table': 'جدول',
  'tasks.showMore': 'عرض المزيد',
  'tasks.empty': 'لا توجد مهام بعد',
  'tasks.emptyFiltered': 'لا توجد مهام مطابقة لهذه الفلاتر',
  'tasks.clearFilters': 'مسح الفلاتر',
  'tasks.dropHere': 'أفلت هنا',
  'tasks.updatedAt': 'آخر تحديث',
  'drawer.activity': 'النشاط',
  'drawer.noActivity': 'لا يوجد نشاط مسجّل بعد',

  'maint.title': 'بلاغات الصيانة',
  'maint.subtitle': 'إدارة ومتابعة أعمال الصيانة في الوحدات',
  'maint.new': 'بلاغ صيانة جديد',
  'maint.empty': 'لا توجد بلاغات صيانة',
  'maint.priority.urgent': 'عاجل',
  'maint.priority.high': 'عالية',
  'maint.priority.medium': 'متوسطة',
  'maint.priority.low': 'منخفضة',
  'maint.photos.report': 'صور البلاغ',
  'maint.photos.arrival': 'صور الوصول',
  'maint.photos.after': 'صور بعد',
  'maint.repairReport': 'تقرير الإصلاح',
  'maint.cost': 'التكلفة',
  'maint.sar': 'ريال',
  'maint.spareParts': 'قطع الغيار',
  'maint.techNotes': 'ملاحظات العامل',

  'detail.priority': 'أولوية',
  'detail.priority.urgent': 'عاجلة',
  'detail.priority.high': 'عالية',
  'detail.priority.medium': 'متوسطة',
  'detail.priority.low': 'منخفضة',
  'detail.scheduledDate': 'تاريخ التنفيذ',
  'detail.assignee': 'المسند إليه',
  'detail.description': 'الوصف',
  'detail.notes': 'ملاحظات',
  'detail.checklist': 'قائمة التحقق',
  'detail.checklistEmpty': 'لا توجد بنود تحقق لهذه المهمة.',
  'detail.checklistGate': 'يجب إكمال كل البنود قبل إنهاء المهمة.',
  'detail.checklistLockedSelf': 'لا يمكن التعديل في الحالة الحالية.',
  'detail.checklistLockedOther': 'يمكن للعامل المسند إليه فقط تعليم البنود.',
  'detail.photos.report': 'البلاغ / المشكلة',
  'detail.photos.arrival': 'عند الوصول',
  'detail.photos.after': 'بعد الإنجاز',
  'detail.unit': 'وحدة',

  'nav.tasks': 'مهام التشغيل',
  'nav.maintenance': 'الصيانة',
  'nav.support': 'الدعم الفني',
  'nav.settings': 'الإعدادات',
  'shell.logout': 'تسجيل الخروج',
  'shell.language': 'اللغة',
  'shell.notifications': 'الإشعارات',
};

const en: Dict = {
  'status.new': 'New',
  'status.assigned': 'Assigned',
  'status.in_progress': 'In Progress',
  'status.completed': 'Completed',
  'status.approved': 'Approved',

  'action.assign': 'Assign task',
  'action.start': 'Start work',
  'action.complete': 'Finish task',
  'action.approve': 'Approve',
  'action.reject': 'Send back',

  'tasks.title': 'Operations & Cleaning Tasks',
  'tasks.subtitle': 'Manage cleaning and operations tasks — 5 sequential stages',
  'tasks.new': 'New task',
  'tasks.allTypes': 'All types',
  'tasks.cleaning': 'Cleaning',
  'tasks.maintenance': 'Maintenance',
  'tasks.urgent': 'Urgent',
  'tasks.details': 'Details',
  'tasks.history': 'History',
  'tasks.doneAndApproved': 'Completed & approved',
  'tasks.badge.report': 'Report',
  'tasks.badge.arrival': 'Arrival',
  'tasks.badge.after': 'After',

  'tasks.overdue': 'Overdue',
  'tasks.kpi.total': 'Total tasks',
  'tasks.kpi.open': 'Open tasks',
  'tasks.kpi.inProgress': 'In progress',
  'tasks.kpi.done': 'Completed',
  'tasks.kpi.overdue': 'Overdue',
  'tasks.search': 'Search a task, unit, property or assignee…',
  'tasks.filters': 'Filters',
  'tasks.filter.status': 'Status',
  'tasks.filter.priority': 'Priority',
  'tasks.filter.assignee': 'Assignee',
  'tasks.filter.date': 'Date',
  'tasks.filter.fault': 'Fault type',
  'tasks.filter.all': 'All',
  'tasks.filter.unassigned': 'Unassigned',
  'tasks.filter.today': 'Today',
  'tasks.filter.week': 'Within a week',
  'tasks.sort': 'Sort',
  'tasks.sort.due': 'Due date',
  'tasks.sort.priority': 'Priority',
  'tasks.sort.newest': 'Newest',
  'tasks.sort.updated': 'Last updated',
  'tasks.view.board': 'Board',
  'tasks.view.list': 'List',
  'tasks.view.table': 'Table',
  'tasks.showMore': 'Show more',
  'tasks.empty': 'No tasks yet',
  'tasks.emptyFiltered': 'No tasks match these filters',
  'tasks.clearFilters': 'Clear filters',
  'tasks.dropHere': 'Drop here',
  'tasks.updatedAt': 'Last updated',
  'drawer.activity': 'Activity',
  'drawer.noActivity': 'No activity recorded yet',

  'maint.title': 'Maintenance Requests',
  'maint.subtitle': 'Manage and track maintenance work on units',
  'maint.new': 'New maintenance request',
  'maint.empty': 'No maintenance requests',
  'maint.priority.urgent': 'Urgent',
  'maint.priority.high': 'High',
  'maint.priority.medium': 'Medium',
  'maint.priority.low': 'Low',
  'maint.photos.report': 'Report photos',
  'maint.photos.arrival': 'Arrival photos',
  'maint.photos.after': 'After photos',
  'maint.repairReport': 'Repair report',
  'maint.cost': 'Cost',
  'maint.sar': 'SAR',
  'maint.spareParts': 'Spare parts',
  'maint.techNotes': 'Worker notes',

  'detail.priority': 'priority',
  'detail.priority.urgent': 'Urgent',
  'detail.priority.high': 'High',
  'detail.priority.medium': 'Medium',
  'detail.priority.low': 'Low',
  'detail.scheduledDate': 'Scheduled date',
  'detail.assignee': 'Assigned to',
  'detail.description': 'Description',
  'detail.notes': 'Notes',
  'detail.checklist': 'Checklist',
  'detail.checklistEmpty': 'No checklist items for this task.',
  'detail.checklistGate': 'All items must be completed before finishing the task.',
  'detail.checklistLockedSelf': 'Cannot edit in the current status.',
  'detail.checklistLockedOther': 'Only the assigned worker can tick the items.',
  'detail.photos.report': 'Report / issue',
  'detail.photos.arrival': 'On arrival',
  'detail.photos.after': 'After completion',
  'detail.unit': 'Unit',

  'nav.tasks': 'Operations tasks',
  'nav.maintenance': 'Maintenance',
  'nav.support': 'Support',
  'nav.settings': 'Settings',
  'shell.logout': 'Log out',
  'shell.language': 'Language',
  'shell.notifications': 'Notifications',
};

const ur: Dict = {
  'status.new': 'نیا',
  'status.assigned': 'تفویض شدہ',
  'status.in_progress': 'جاری ہے',
  'status.completed': 'مکمل',
  'status.approved': 'منظور شدہ',

  'action.assign': 'کام تفویض کریں',
  'action.start': 'کام شروع کریں',
  'action.complete': 'کام مکمل کریں',
  'action.approve': 'منظور کریں',
  'action.reject': 'واپس بھیجیں',

  'tasks.title': 'آپریشن اور صفائی کے کام',
  'tasks.subtitle': 'صفائی اور آپریشن کے کاموں کا انتظام — 5 مراحل',
  'tasks.new': 'نیا کام',
  'tasks.allTypes': 'تمام اقسام',
  'tasks.cleaning': 'صفائی',
  'tasks.maintenance': 'مرمت',
  'tasks.urgent': 'فوری',
  'tasks.details': 'تفصیلات',
  'tasks.history': 'تاریخچہ',
  'tasks.doneAndApproved': 'مکمل اور منظور شدہ',
  'tasks.badge.report': 'رپورٹ',
  'tasks.badge.arrival': 'آمد',
  'tasks.badge.after': 'بعد میں',

  'tasks.overdue': 'تاخیر شدہ',
  'tasks.kpi.total': 'کل کام',
  'tasks.kpi.open': 'کھلے کام',
  'tasks.kpi.inProgress': 'جاری ہے',
  'tasks.kpi.done': 'مکمل',
  'tasks.kpi.overdue': 'تاخیر شدہ',
  'tasks.search': 'کام، یونٹ، پراپرٹی یا ذمہ دار تلاش کریں…',
  'tasks.filters': 'فلٹرز',
  'tasks.filter.status': 'حالت',
  'tasks.filter.priority': 'ترجیح',
  'tasks.filter.assignee': 'ذمہ دار',
  'tasks.filter.date': 'تاریخ',
  'tasks.filter.fault': 'خرابی کی قسم',
  'tasks.filter.all': 'تمام',
  'tasks.filter.unassigned': 'غیر تفویض شدہ',
  'tasks.filter.today': 'آج',
  'tasks.filter.week': 'ایک ہفتے میں',
  'tasks.sort': 'ترتیب',
  'tasks.sort.due': 'مقررہ تاریخ',
  'tasks.sort.priority': 'ترجیح',
  'tasks.sort.newest': 'تازہ ترین',
  'tasks.sort.updated': 'آخری تازہ کاری',
  'tasks.view.board': 'بورڈ',
  'tasks.view.list': 'فہرست',
  'tasks.view.table': 'ٹیبل',
  'tasks.showMore': 'مزید دکھائیں',
  'tasks.empty': 'ابھی کوئی کام نہیں',
  'tasks.emptyFiltered': 'ان فلٹرز سے مطابقت رکھنے والا کوئی کام نہیں',
  'tasks.clearFilters': 'فلٹرز صاف کریں',
  'tasks.dropHere': 'یہاں چھوڑیں',
  'tasks.updatedAt': 'آخری تازہ کاری',
  'drawer.activity': 'سرگرمی',
  'drawer.noActivity': 'ابھی کوئی سرگرمی درج نہیں',

  'maint.title': 'مرمت کی درخواستیں',
  'maint.subtitle': 'یونٹس میں مرمت کے کاموں کا انتظام اور نگرانی',
  'maint.new': 'نئی مرمت کی درخواست',
  'maint.empty': 'کوئی مرمت کی درخواست نہیں',
  'maint.priority.urgent': 'فوری',
  'maint.priority.high': 'زیادہ',
  'maint.priority.medium': 'درمیانہ',
  'maint.priority.low': 'کم',
  'maint.photos.report': 'رپورٹ کی تصاویر',
  'maint.photos.arrival': 'آمد کی تصاویر',
  'maint.photos.after': 'بعد کی تصاویر',
  'maint.repairReport': 'مرمت کی رپورٹ',
  'maint.cost': 'لاگت',
  'maint.sar': 'ریال',
  'maint.spareParts': 'فاضل پرزے',
  'maint.techNotes': 'ٹیکنیشن کے نوٹس',

  'detail.priority': 'ترجیح',
  'detail.priority.urgent': 'فوری',
  'detail.priority.high': 'زیادہ',
  'detail.priority.medium': 'درمیانہ',
  'detail.priority.low': 'کم',
  'detail.scheduledDate': 'مقررہ تاریخ',
  'detail.assignee': 'تفویض کردہ',
  'detail.description': 'تفصیل',
  'detail.notes': 'نوٹس',
  'detail.checklist': 'چیک لسٹ',
  'detail.checklistEmpty': 'اس کام کے لیے کوئی چیک لسٹ آئٹم نہیں ہے۔',
  'detail.checklistGate': 'کام مکمل کرنے سے پہلے تمام آئٹمز مکمل کرنا ضروری ہے۔',
  'detail.checklistLockedSelf': 'موجودہ حالت میں ترمیم ممکن نہیں۔',
  'detail.checklistLockedOther': 'صرف تفویض کردہ کارکن ہی آئٹمز نشان زد کر سکتا ہے۔',
  'detail.photos.report': 'رپورٹ / مسئلہ',
  'detail.photos.arrival': 'آمد پر',
  'detail.photos.after': 'مکمل ہونے کے بعد',
  'detail.unit': 'یونٹ',

  'nav.tasks': 'آپریشن کے کام',
  'nav.maintenance': 'مرمت',
  'nav.support': 'مدد',
  'nav.settings': 'ترتیبات',
  'shell.logout': 'لاگ آؤٹ',
  'shell.language': 'زبان',
  'shell.notifications': 'اطلاعات',
};

const hi: Dict = {
  'status.new': 'नया',
  'status.assigned': 'सौंपा गया',
  'status.in_progress': 'जारी है',
  'status.completed': 'पूर्ण',
  'status.approved': 'स्वीकृत',

  'action.assign': 'कार्य सौंपें',
  'action.start': 'कार्य शुरू करें',
  'action.complete': 'कार्य पूरा करें',
  'action.approve': 'स्वीकृत करें',
  'action.reject': 'वापस भेजें',

  'tasks.title': 'संचालन और सफाई कार्य',
  'tasks.subtitle': 'सफाई और संचालन कार्यों का प्रबंधन — 5 चरण',
  'tasks.new': 'नया कार्य',
  'tasks.allTypes': 'सभी प्रकार',
  'tasks.cleaning': 'सफाई',
  'tasks.maintenance': 'रखरखाव',
  'tasks.urgent': 'तत्काल',
  'tasks.details': 'विवरण',
  'tasks.history': 'इतिहास',
  'tasks.doneAndApproved': 'पूर्ण और स्वीकृत',
  'tasks.badge.report': 'रिपोर्ट',
  'tasks.badge.arrival': 'आगमन',
  'tasks.badge.after': 'बाद में',

  'tasks.overdue': 'विलंबित',
  'tasks.kpi.total': 'कुल कार्य',
  'tasks.kpi.open': 'खुले कार्य',
  'tasks.kpi.inProgress': 'जारी है',
  'tasks.kpi.done': 'पूर्ण',
  'tasks.kpi.overdue': 'विलंबित',
  'tasks.search': 'कार्य, इकाई, संपत्ति या ज़िम्मेदार व्यक्ति खोजें…',
  'tasks.filters': 'फ़िल्टर',
  'tasks.filter.status': 'स्थिति',
  'tasks.filter.priority': 'प्राथमिकता',
  'tasks.filter.assignee': 'ज़िम्मेदार',
  'tasks.filter.date': 'तारीख़',
  'tasks.filter.fault': 'खराबी का प्रकार',
  'tasks.filter.all': 'सभी',
  'tasks.filter.unassigned': 'असौंपा गया',
  'tasks.filter.today': 'आज',
  'tasks.filter.week': 'एक सप्ताह में',
  'tasks.sort': 'क्रम',
  'tasks.sort.due': 'नियत तिथि',
  'tasks.sort.priority': 'प्राथमिकता',
  'tasks.sort.newest': 'नवीनतम',
  'tasks.sort.updated': 'अंतिम अद्यतन',
  'tasks.view.board': 'बोर्ड',
  'tasks.view.list': 'सूची',
  'tasks.view.table': 'तालिका',
  'tasks.showMore': 'और दिखाएं',
  'tasks.empty': 'अभी तक कोई कार्य नहीं',
  'tasks.emptyFiltered': 'इन फ़िल्टरों से मेल खाने वाला कोई कार्य नहीं',
  'tasks.clearFilters': 'फ़िल्टर हटाएं',
  'tasks.dropHere': 'यहाँ छोड़ें',
  'tasks.updatedAt': 'अंतिम अद्यतन',
  'drawer.activity': 'गतिविधि',
  'drawer.noActivity': 'अभी तक कोई गतिविधि दर्ज नहीं',

  'maint.title': 'रखरखाव अनुरोध',
  'maint.subtitle': 'इकाइयों में रखरखाव कार्य का प्रबंधन और ट्रैकिंग',
  'maint.new': 'नया रखरखाव अनुरोध',
  'maint.empty': 'कोई रखरखाव अनुरोध नहीं',
  'maint.priority.urgent': 'तत्काल',
  'maint.priority.high': 'उच्च',
  'maint.priority.medium': 'मध्यम',
  'maint.priority.low': 'कम',
  'maint.photos.report': 'रिपोर्ट फ़ोटो',
  'maint.photos.arrival': 'आगमन फ़ोटो',
  'maint.photos.after': 'बाद की फ़ोटो',
  'maint.repairReport': 'मरम्मत रिपोर्ट',
  'maint.cost': 'लागत',
  'maint.sar': 'रियाल',
  'maint.spareParts': 'स्पेयर पार्ट्स',
  'maint.techNotes': 'तकनीशियन नोट्स',

  'detail.priority': 'प्राथमिकता',
  'detail.priority.urgent': 'तत्काल',
  'detail.priority.high': 'उच्च',
  'detail.priority.medium': 'मध्यम',
  'detail.priority.low': 'कम',
  'detail.scheduledDate': 'निर्धारित तिथि',
  'detail.assignee': 'सौंपा गया',
  'detail.description': 'विवरण',
  'detail.notes': 'टिप्पणियाँ',
  'detail.checklist': 'चेकलिस्ट',
  'detail.checklistEmpty': 'इस कार्य के लिए कोई चेकलिस्ट आइटम नहीं है।',
  'detail.checklistGate': 'कार्य पूरा करने से पहले सभी आइटम पूरे करने आवश्यक हैं।',
  'detail.checklistLockedSelf': 'वर्तमान स्थिति में संपादन संभव नहीं।',
  'detail.checklistLockedOther': 'केवल सौंपा गया कर्मचारी ही आइटम चिह्नित कर सकता है।',
  'detail.photos.report': 'रिपोर्ट / समस्या',
  'detail.photos.arrival': 'आगमन पर',
  'detail.photos.after': 'पूरा होने के बाद',
  'detail.unit': 'इकाई',

  'nav.tasks': 'संचालन कार्य',
  'nav.maintenance': 'रखरखाव',
  'nav.support': 'सहायता',
  'nav.settings': 'सेटिंग्स',
  'shell.logout': 'लॉग आउट',
  'shell.language': 'भाषा',
  'shell.notifications': 'सूचनाएं',
};

export const WORKER_DICTIONARY: Record<WorkerLocale, Dict> = { ar, en, ur, hi };
