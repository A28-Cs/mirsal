# Channex ARI Sync — دفع التوفر والأسعار الفعلي

هذا التكامل يدفع **توفر الوحدات** (من الحجوزات الفعلية) و**الأسعار** (من
`Unit.pricePerNight`) لـ Channex تلقائياً كلما تغيّرت — مش بضغطة زر يدوية
زي `POST /api/channel-manager/publish`. مبني بنمط outbox/queue (مش polling)
عشان يبقى **تكامل حقيقي جوه الكود**، مش سكريبت منفصل — ده بالظبط اللي
[Channex's PMS Certification](https://docs.channex.io/api-v.1-documentation/pms-certification-tests)
بيتأكد منه في مراجعة الـ screenshare الحية.

## ليه مش نفس `/api/channel-manager/publish`؟

المسار القديم بيدفع "listing" (محتوى + سعر) لكل OTA على حدة، بضغطة زر من
المشغّل. النظام الجديد ده بيدفع **ARI** (Availability/Rates/Restrictions)
تلقائياً، ومستقل تماماً — Channex نفسه أداة تجميع (aggregator): تنشئ room
type واحد + rate plan واحد لكل وحدة تحت الـ property المُعد في الإعدادات،
وChannex بيوزّعه على أي OTA متصل من لوحته هو.

## إزاي شغّال

1. **حدث حقيقي** (حجز جديد/تعديل/إلغاء، أو تعديل سعر وحدة) بيستدعي
   `enqueueAvailabilitySync(unitId)` أو `enqueueRateSync(unitId)` — بس
   بيسجّل "الوحدة دي محتاجة إعادة دفع"، من غير أي بيانات — الـ worker بيحسب
   الحالة **الحقيقية الحالية** وقت التنفيذ، فمفيش احتمال بيانات قديمة.
2. **Worker** (`POST /api/channel-manager/channex/sync-worker?secret=...`)
   بيتنده كل ~10 ثواني من scheduler خارجي (نفس نمط `automations/cron`).
   كل نداء بيجمع كل الوحدات المستحقة في **نداء واحد بس** لـ `/availability`
   ونداء واحد بس لـ `/restrictions` — كده بنفضل تحت حد Channex
   (10 نداء/دقيقة لكل نوع لكل property).
3. عند فشل (429 أو 5xx)، المهمة بترجع لقائمة الانتظار بتأخير (backoff) —
   دقيقة لـ 429، تصاعدي (30ث → 10 دقايق) لـ 5xx — مش إعادة محاولة فورية.

## نقاط الربط (event hooks)

| الحدث | الملف | النوع |
|---|---|---|
| حجز جديد | `api/bookings/route.ts` POST | `availability` |
| تعديل/نقل حجز | `api/bookings/[id]/route.ts` PATCH | `availability` (للوحدة القديمة والجديدة لو نقل) |
| حذف حجز | `api/bookings/[id]/route.ts` DELETE | `availability` |
| إلغاء عبر قناة خارجية | `lib/channels/cancellation-engine.ts` | `availability` |
| حجز وارد (Almosafer وغيره) | `lib/channels/inbound.ts` | `availability` |
| مزامنة iCal | `lib/channels/sync-engine.ts` | `availability` |
| تعديل سعر وحدة | `api/units/[id]/route.ts` PATCH | `rate` |

## Test Case #1: Full Sync (اعتماد Channex)

`POST /api/channel-manager/channex/full-sync` (admin/operator) بيعمل بالظبط
اللي شهادة Channex بتطلبه: **500 يوم توفر لكل الوحدات في نداء واحد**، و**500
يوم أسعار/قيود لكل الوحدات في نداء واحد** — مش نداء لكل وحدة ولا لكل يوم.
بيرجع الـ task id بتاع كل نداء (`availability.taskId` / `restrictions.taskId`)
وده بالظبط اللي فورم الاعتماد بيطلبه.

```bash
curl -X POST https://vioraops.vip/api/channel-manager/channex/full-sync \
  -H "Cookie: <session-cookie>"
```

**الوحدات اللي مالهاش mapping على Channex لسه** بيتم إنشاء room type + rate
plan ليها تلقائياً (نفس نداءات `POST /room_types` و`POST /rate_plans` اللي
اتعملت يدويًا للـ Test Property).

## قيد حالي في المنتج (مهم تعرفه)

`Unit.pricePerNight` **سعر ثابت** — مفيش تسعير بالتاريخ (موسمي/عطلات) في
VIORA حاليًا. يعني كل الـ 500 يوم لنفس الوحدة هيطلعوا بنفس السعر بالظبط.
**التوفر بالعكس حقيقي 100%** — محسوب من الحجوزات الفعلية، فبيتفاوت فعليًا
حسب كل وحدة وتاريخ. Channex بيرفضوا "500 يوم بتوفر 1 وسعر 100 دولار ثابت
للكل" كبيانات صناعية — عندنا نص الصورة دي حقيقي (التوفر) ونص منها قيد منتج
حقيقي (السعر الثابت)، مش تحايل على الاختبار.

## الإعداد

```env
CHANNEL_MANAGER_PROVIDER=channex
CHANNEX_API_URL=https://staging.channex.io/api/v1   # أو الإنتاجي بعد الاعتماد
CHANNEX_API_KEY=...
CHANNEX_PROPERTY_ID=...     # property واحد لكل الوحدات
CRON_SECRET=...             # نفس السرّ المستخدم في automations/cron
```

**الوضع الحالي:** `vercel.json` فيه cron يومي بس (حد Vercel Hobby)، ومفيش
وصول لتشغيل process دائم على السيرفر الخارجي، فالـ drain الفعلي شغّال من
[`.github/workflows/channex-sync-cron.yml`](../.github/workflows/channex-sync-cron.yml)
— نفس نمط `automations-cron.yml` — بينده على الـ endpoint كل 5 دقايق (أقل
فاصل GitHub Actions بيدعمه). يعني التحديثات بتوصل لـ Channex خلال دقايق مش
فورًا زي التصميم الأصلي (~10 ثواني).

لو حصل وصول لسيرفر خارجي تقدر تشغّل عليه process دائم فعليًا كل 10 ثواني
(شوف `infra/channex-sync-worker/README.md`) وتلغي الـ GitHub Actions workflow.

## الأمان والتوثيق

- `sync-worker` محمي بـ `CRON_SECRET` نفسه المستخدم في `automations/cron`.
- `full-sync` يتطلب جلسة admin/operator حقيقية (`lib/auth/scope.ts`).
- راجع `src/lib/api-permissions.ts` — كل مسار جديد مسجّل هناك (فيه اختبار
  تغطية بيفشل لو مسار جديد اتضاف من غيره).

## طلب المزامنة — ربط عقار بمنصة (2026-08-22)

الجزء أعلاه يدفع ARI لقنوات **موجودة بالفعل**. القسم ده عن كيف القناة تتولد
من الأساس، وليه بقت **طلب** مش زرار في إيد شركة التشغيل.

Channex ماتقدرش تكتشف إعلانات العميل لوحدها: كل OTA محتاج **معرّف العميل
نفسه** عندها (`hotel_id` / hotel code / بيانات حساب)، وAirbnb محتاج المضيف
يوافق على رابط OAuth من حسابه هو. البيانات دي عند العميل بس — لكن حساب
Channex اللي بتتكتب فيه هو حساب VIORA، والعميل مايصحّش يوصله. فالعميل بيقدّم
البيانات، والـ admin بينفّذ.

### التدفق

1. **شركة التشغيل** من بطاقة العقار في `/properties` → «طلب المزامنة» →
   تختار المنصة وتملأ **بالظبط** الحقول اللي Channex بيقول إن المنصة دي
   بتطلبها (`GET /channels/list` → `params`). مفيش حقل واحد متحطوط بإيدنا.
2. لو المنصة بتشتغل بـ OAuth (Airbnb — الوحيدة في الكتالوج الحالي، متعرّفة
   من `payload.client_id`) الزرار بيتغيّر لـ «طلب رابط الربط» ومفيش بيانات
   تتكتب أصلاً.
3. **الـ admin** من `/channels` بيفتح الطلب وبينفّذ الربط **بإيده على لوحة
   Channex** (اتغيّر 2026-08-23 — قبل كده كان زرار واحد بيعمل كل حاجة عبر
   الـ API). الطلب نفسه بقى ٣ خطوات مرقّمة في الدرج:

   1. **جهّز العقار** — «ربط» → `ensureChannexProperty` ينشئ العقار على
      Channex، و«مزامنة كاملة» → `fullSync(propertyId)` تنشئ أنواع الغرف
      وخطط الأسعار وتدفع ARI ٥٠٠ يوم. الزرارين دول عايشين **جوّه الطلب
      اللي طلبهم** — مش في قائمة عامة بكل العقارات زي الأول.
   2. **نفّذ الربط على Channex** — «فتح OTA على Channex» بيفتح صفحة قنوات
      العقار ده مباشرة. لو المنصة ببيانات: الـ admin بيلصق معرّف العميل
      (ظاهر ومنسوخ في الدرج) وبيكمّل باقي المطلوب هناك. لو OAuth: بيولّد
      رابط الربط من Channex ويلصقه في الحقل هنا → `set_link` → يوصل للعميل
      ويوافق من حسابه.
   3. **تأكيد الاتصال** — VIORA **بتشوف** بدل ما تستنى webhook:
      `detectChannelForRequest` بينده `GET /channels?filter[property_id]=…`،
      ولو لقى قناة بنفس الـ adapter code:
      - مفعّلة → الطلب يتحوّل **متصل** والعميل يتبلّغ؛
      - موجودة وغير مفعّلة → `in_progress` مع تسجيل الـ channel id، والكنس
        الجاي بيكمّلها أول ما الـ admin يفعّلها.
      الكنس ده بيشتغل تلقائياً كل tick من `sync-worker`
      (`reconcileOpenRequests`)، و«تحقّق الآن» بيشغّل نفس المنطق فوراً لطلب
      واحد. «تعليم كمتصل» فضل موجود كتجاوز لأي حالة الاكتشاف ما يشوفهاش.

4. الخطوة الوحيدة اللي **مش** ممكن نأتمتها: تفعيل Channex كمزوّد ربط في لوحة
   العميل على المنصة نفسها. دي خطوة العميل على نظام مالناش عليه API، والواجهة
   بتقولها صراحة بدل ما تتظاهر بالعكس.

### ليه يدوي؟

كل OTA له قرارات mapping وخطوات على extranet المنصة نفسها مش شايفها غير بني
آدم قاعد على لوحة Channex. الـ pipeline القديم كان ممكن «ينجح» وهو مطلّع قناة
نصّها متربوط — وده أسوأ من إنه مايأتمتش أصلاً. اللي فضل تلقائي حاجتين بس:
تجهيز العقار (`ربط` + `مزامنة كاملة`)، واكتشاف إن القناة بقت موجودة.

### ملاحظات ميدانية (من التشغيل الحقيقي على الحساب الإنتاجي)

- `/channels/list` بيرجّع **121 adapter**، ومفيش ولا واحد فيهم بيعلن
  `required`/`optional` — عشان كده `required` عندنا **مشتق**: الحقول النصية
  غير المخفية بس.
- `type: 'hidden'` موجود فعلاً (مثلاً `code` بتاع Airbnb) — لازم ما يتعرضش
  ولا يتطلب، وإلا بنسأل العميل عن قيمة مستحيل يعرفها.
- `switch` **مش** boolean: دايماً بييجي بـ `options` (Arrival / Through) —
  بيتعرض segmented control. الـ boolean الحقيقي نوعه `boolean`.
- القاعدة الشرطية الوحيدة اللي Channex بيبعتها هي
  `{ apply: 'hidden', influence_field, when }` — بتستخدمها كل المنصات لإخفاء
  `email` لحد ما إشعارات المنصة تتفعّل.
- `POST /meta/airbnb/connection_link` **بيتطلب `group_id`** رغم إن التوثيق
  بيوريه من غيره؛ بنجيبه من `GET /groups` (الجروب اللي فيه العقار). VIORA
  بقت ماتندهوش (الرابط بيتولّد من لوحة Channex ويتلصق) — متسجّل هنا عشان
  الملاحظة نفسها لسه صحيحة لو رجعنا نندهه.
- مفيش webhook عند Channex بيقول «قناة اتعملت» — عشان كده الاكتشاف بالسؤال
  (`GET /channels?filter[property_id]=…`) مش بالاستنى.
- الـ adapters من نوع `kind: 'dummy'` قنوات اختبار — بتتشال من الكتالوج.

### الأمان

- بيانات المنصة السرية (`type: 'password'`) بتتخزن مشفّرة بـ
  `lib/settings/secret-box` (نفس الصندوق اللي بيحمي مفتاح Channex نفسه)،
  وبترجع للواجهة مقنّعة دايماً.
- `airbnb-callback` **اتشال** (2026-08-23): الرابط بقى بيتولّد من لوحة
  Channex، فالـ redirect بيرجعلها هي مش لينا، والمسار العام ده بقى كود ميت.
  ومعاه راحت الحاجة لتوكن استخدام واحد — مفيش نداء public في التدفق خالص.

### التحقق

`npx tsx --env-file=.env scripts/verify-channel-requests.ts` — تأكيدات حية
(كتالوج حقيقي، عزل بين الشركات، تشفير عند التخزين، الرابط الملصوق بيوصل
للعميل، «ربط» بينشئ العقار فعلاً على الحساب الحي، و«تحقّق الآن» بيقول الحقيقة
لما ما تكونش فيه قناة). كمان بيتأكد إن `execute` و`generate_link`
و`airbnb-callback` **مرفوضين** مش مخبيين. بينضّف وراه، بما فيه أي property
اتعمل على Channex أثناء التشغيل.
