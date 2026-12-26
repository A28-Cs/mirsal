# VIORA — قاعدة البيانات (PostgreSQL + Prisma)

يستخدم النظام **PostgreSQL** عبر **Prisma ORM**. نفس الكود يعمل محلياً وعلى
**Neon** في الإنتاج — يتغيّر فقط `DATABASE_URL`.

## الملفات

- `prisma/schema.prisma` — مخطط قاعدة البيانات (مصدر الحقيقة الوحيد).
- `prisma/migrations/` — سجل التهجيرات (migrations) المُولّد من المخطط.
- `prisma/seed.ts` — بذر البيانات من `src/lib/mock-data.ts`.

## الإعداد المحلي (للتطوير)

1. شغّل خادم PostgreSQL محلياً (الإصدار 14+).
2. انسخ `.env.example` إلى `.env` و `.env.local` واضبط `DATABASE_URL`:
   ```
   DATABASE_URL="postgresql://postgres:viora_dev@127.0.0.1:5433/viora?schema=public"
   ```
3. طبّق المخطط وازرع البيانات:
   ```bash
   npm run db:migrate   # ينشئ/يحدّث الجداول (prisma migrate dev)
   npm run db:seed      # يزرع البيانات الوهمية
   # أو معاً:
   npm run db:setup     # migrate deploy ثم seed
   ```
4. لاستعراض البيانات بصرياً:
   ```bash
   npm run db:studio    # يفتح Prisma Studio
   ```

## النشر على Neon (Production)

1. أنشئ مشروعاً على [neon.tech](https://neon.tech) وانسخ رابط الاتصال.
2. ضع الرابط في متغيّرات البيئة لدى مزوّد الاستضافة:
   ```
   DATABASE_URL="postgresql://USER:PASSWORD@ep-xxx.aws.neon.tech/viora?sslmode=require"
   ```
3. طبّق التهجيرات على قاعدة الإنتاج:
   ```bash
   npm run db:deploy    # prisma migrate deploy (لا ينشئ تهجيرات جديدة)
   ```
4. (اختياري) ازرع بيانات أولية: `npm run db:seed`.

> ملاحظة: `prisma generate` يعمل تلقائياً بعد `npm install` عبر سكربت
> `postinstall`، فلا حاجة لتشغيله يدوياً عادةً.

## أوامر مفيدة

| الأمر | الوظيفة |
|------|---------|
| `npm run db:migrate` | إنشاء/تطبيق تهجير جديد في التطوير |
| `npm run db:deploy`  | تطبيق التهجيرات في الإنتاج |
| `npm run db:seed`    | بذر البيانات |
| `npm run db:generate`| توليد عميل Prisma |
| `npm run db:studio`  | واجهة استعراض البيانات |
