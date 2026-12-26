# الأقفال الذكية — دليل التفعيل (Smart Locks)

نظام الأقفال في VIORA مبني بنمط **Provider Abstraction**: التطبيق لا يتحدث أبداً
مع جهاز معيّن، بل مع واجهة واحدة (`LockProviderClient`). التبديل بين المحاكاة
والأجهزة الحقيقية = **تغيير متغير بيئة واحد فقط**، بدون لمس أي كود.

```
التطبيق ─▶ getLockProvider() ─▶ ┌─ MockLockProvider   (LOCK_PROVIDER=mock)
                                └─ TtlockProvider     (LOCK_PROVIDER=ttlock)
```

---

## 1) الوضعان

| الوضع | المتغير | السلوك |
|------|---------|--------|
| المحاكاة (افتراضي) | `LOCK_PROVIDER=mock` | كل شيء يُحاكى داخلياً، بدون أجهزة. مثالي للتطوير والعرض. |
| الحقيقي (TTLock) | `LOCK_PROVIDER=ttlock` | استدعاءات حقيقية لسحابة TTLock: توليد/حذف رموز PIN، فتح عن بُعد، قراءة البطارية. |

> **fallback آمن:** لو وضعت `ttlock` لكن نسيت أحد متغيرات `TTLOCK_*`، يسجّل
> النظام تحذيراً ويرجع تلقائياً للمحاكاة بدل أن ينهار.

---

## 2) متطلبات الربط الحقيقي (من جهتك)

1. **حساب مطوّر TTLock**: سجّل في <https://open.ttlock.com> واحصل على
   `clientId` و `clientSecret`.
2. **حساب مستخدم تطبيق TTLock**: حساب الـ APP (وليس حساب المطوّر) الذي يملك
   الأقفال — منه نأخذ `username` و `password`.
3. **بوّابة TTLock Gateway**: مطلوبة فعلياً للتحكم **عن بُعد** (إضافة/حذف رمز
   عن بُعد + الفتح عن بُعد). بدون بوّابة لا تصل الأوامر للجهاز عبر السحابة.
4. **أقفال V4** تدعم الرموز المخصّصة (custom passcode).

---

## 3) خطوات التفعيل

### أ. أنشئ التطبيق في منصة TTLock
- ادخل <https://open.ttlock.com> ← أنشئ تطبيقاً ← انسخ `clientId` و `clientSecret`.

### ب. اربط الأقفال بحساب الـ APP
- ثبّت الأقفال وأضفها في تطبيق TTLock/Sciener على نفس الحساب.
- اربط **Gateway** وتأكد أنها online، وفعّل "Remote Unlock" في إعدادات القفل.
- لكل قفل، خذ **lockId الرقمي** من المنصة.

### ج. خزّن lockId في VIORA
في VIORA، حقل `SmartLock.externalId` يجب أن يساوي **lockId الرقمي من TTLock**.
مثال عبر API:
```bash
curl -X PATCH http://<host>/api/locks/<lock-internal-id> \
  -H 'Content-Type: application/json' \
  -d '{"provider":"ttlock","externalId":"7600001"}'
```

### د. اضبط متغيرات البيئة
في `.env` / `.env.local` (إنتاجاً: في إعدادات الاستضافة):
```bash
LOCK_PROVIDER=ttlock
TTLOCK_CLIENT_ID="xxxxxxxx"
TTLOCK_CLIENT_SECRET="xxxxxxxx"
TTLOCK_USERNAME="user@example.com"     # حساب الـ APP، ليس المطوّر
TTLOCK_PASSWORD="plain-or-md5"         # نص عادي (سيُحوّل md5) أو md5 جاهز
TTLOCK_API_BASE="https://euapi.ttlock.com"   # EU/MENA  أو  https://api.sciener.com
```
ثم أعد تشغيل التطبيق.

### هـ. تأكّد من الوضع
```bash
curl http://<host>/api/locks/status
# { "ok": true, "data": { "provider": "ttlock", "live": true } }
```
في صفحة "الأقفال الذكية" ستتحوّل الشارة إلى **«متصل بأجهزة حقيقية (TTLock)»**.

---

## 4) كيف تُترجم عمليات VIORA إلى TTLock

| عملية VIORA | استدعاء TTLock | ملاحظة |
|-------------|----------------|--------|
| توليد رمز ضيف/نظافة/صيانة | `POST /v3/keyboardPwd/add` (`addType=2`) | يولّد PIN ويُرسله عبر البوّابة. نخزّن `keyboardPwdId` في `AccessCode.externalCodeId`. |
| إلغاء رمز | `POST /v3/keyboardPwd/delete` (`deleteType=2`) | يستخدم `externalCodeId` المخزّن (`lockId:keyboardPwdId`). |
| فتح عن بُعد | `POST /v3/lock/unlock` | يتطلب بوّابة + تفعيل "Remote Unlock". |
| تحديث الحالة/البطارية | `GET /v3/lock/detail` | `electricQuantity` = نسبة البطارية. |
| المصادقة | `POST /oauth2/token` | OAuth password grant، التوكن صالح ~90 يوماً ويُجدَّد تلقائياً. |

---

## 5) مزوّدون آخرون (مستقبلاً)

لإضافة مزوّد جديد (Yale / Nuki / igloohome):
1. أنشئ `src/lib/locks/providers/<vendor>.ts` يطبّق `LockProviderClient`.
2. أضف `case '<vendor>'` في `src/lib/locks/provider.ts`.
3. أضف متغيرات بيئته في `.env.example`.

لا يتغيّر شيء آخر في التطبيق — هذا هو جوهر التصميم.
