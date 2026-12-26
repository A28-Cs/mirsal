// Server error code -> human Arabic message, for the tasks module's toast
// host and /tasks/new's inline server-error banner. Every string here is a
// NEW literal (not a reword of an existing one) — each has a matching entry
// in src/lib/i18n/ar-en-c.ts so admin/operator EN mode still reads correctly.

const MESSAGES: Record<string, string> = {
  no_approved_partnership: 'لا توجد شراكة معتمدة مع شركة تنفيذ لهذا النوع من المهام. راجع صفحة الشراكات.',
  assignee_not_partner: 'الجهة المختارة ليست ضمن شركاء التنفيذ المعتمدين لهذا النوع من المهام.',
  no_operating_company: 'العقار غير مرتبط بشركة تشغيل بعد.',
  worker_not_in_your_crew: 'هذا العامل ليس ضمن فريقك.',
  invalid_assignee: 'الجهة المختارة غير صالحة لهذا الإسناد.',
  forbidden: 'ليست لديك صلاحية لتنفيذ هذا الإجراء.',
  not_found: 'تعذّر العثور على المهمة — قد تكون حُذفت.',
  missing_fields: 'تحقق من تعبئة كل الحقول المطلوبة.',
  invalid_body: 'تعذّر فهم البيانات المُرسلة.',
  request_failed_422: 'يجب إرفاق صور «قبل» و«بعد» قبل إنهاء أو اعتماد هذه المهمة.',
  request_timeout: 'انتهت مهلة الاتصال بالخادم.',
};

export function taskErrorMessageAr(code: string): string {
  return MESSAGES[code] ?? 'تعذّر حفظ التغيير. تحقق من الاتصال وحاول مرة أخرى.';
}
