/**
 * Bilingual content (ar / en) for the VIORA marketing landing page.
 *
 * This is intentionally a plain data module (no external i18n library) so the
 * landing page stays self-contained and a future CMS can replace these strings
 * by feeding the same shape. Every section the page renders reads from here.
 *
 * All product facts are sourced from docs/FEATURES.md — only REAL VIORA
 * capabilities and REAL integrations are described here.
 */

export type MarketingLocale = 'ar' | 'en';

export type MarketingContent = {
  dir: 'rtl' | 'ltr';
  /** Nav — mirrors design/Samples/"Your Control Panel"'s 8-item header exactly. */
  nav: { home: string; about: string; services: string; features: string; app: string; packages: string; faq: string; contact: string; login: string; cta: string; dashboard: string };
  /** Hero */
  hero: {
    badge: string;
    title1: string;
    title2: string;
    subtitle: string;
    ctaPrimary: string;
    ctaSecondary: string;
    stats: { value: string; label: string }[];
  };
  /** Why VIORA */
  why: { eyebrow: string; title: string; subtitle: string; stats: { value: string; label: string }[]; items: { title: string; desc: string }[] };
  /** Features */
  features: { eyebrow: string; title: string; subtitle: string; items: { title: string; desc: string }[] };
  /** How it works */
  how: { eyebrow: string; title: string; subtitle: string; steps: { title: string; desc: string }[] };
  /** Integrations */
  integrations: { eyebrow: string; title: string; subtitle: string; note: string; groups: { title: string; desc: string; items: string[] }[] };
  /** Screens */
  screens: { eyebrow: string; title: string; subtitle: string; dashboardAlt: string; mobileAlt: string; captionDashboard: string; captionMobile: string };
  /** Testimonials (placeholder) */
  testimonials: { eyebrow: string; title: string; subtitle: string; placeholder: string; items: { quote: string; name: string; role: string }[] };
  /** Licenses (placeholder) */
  licenses: { eyebrow: string; title: string; subtitle: string; placeholder: string };
  /** FAQ */
  faq: { eyebrow: string; title: string; subtitle: string; items: { q: string; a: string }[] };
  /** CTA */
  cta: { title: string; subtitle: string; button: string };
  /** Contact page */
  contact: {
    eyebrow: string;
    title: string;
    subtitle: string;
    form: {
      name: string;
      email: string;
      phone: string;
      message: string;
      submit: string;
      sending: string;
    };
    success: string;
    errorGeneric: string;
    errorValidation: string;
    channels: { phoneLabel: string; phone: string; emailLabel: string; email: string; whatsappLabel: string; whatsapp: string; addressLabel: string; address: string };
  };
  /** About page — mirrors design's about.tsx exactly: story + vision (no
      separate mission/stats/closing CTA — the reference doesn't have them). */
  about: {
    eyebrow: string;
    title: string;
    subtitle: string;
    story: { title: string; paragraphs: string[] };
    vision: { title: string; desc: string };
    values: { title: string; items: { title: string; desc: string }[] };
  };
  /** Legal pages (privacy + terms). Generic doc: intro + titled sections. */
  legal: {
    updated: string;
    privacy: { title: string; intro: string; sections: { heading: string; body: string[] }[] };
    terms: { title: string; intro: string; sections: { heading: string; body: string[] }[] };
  };
  /** Footer — mirrors design's SiteFooter exactly: brand+tagline, "المنصة"
      (10 links), "الحساب" (2 links), "تواصل" (location + email), then a
      payment-methods strip. */
  footer: {
    tagline: string;
    platform: string;
    account: string;
    contactTitle: string;
    rights: string;
    paymentsLabel: string;
    location: string;
    email: string;
    platformLinks: string[];
    accountLinks: string[];
  };
};

export const MARKETING: Record<MarketingLocale, MarketingContent> = {
  ar: {
    dir: 'rtl',
    nav: { home: 'الرئيسية', about: 'من نحن', services: 'الخدمات', features: 'المزايا', app: 'التطبيق', packages: 'الباقات', faq: 'الأسئلة الشائعة', contact: 'تواصل معنا', login: 'دخول', cta: 'أنشئ حسابك الآن', dashboard: 'لوحة التحكم' },
    hero: {
      badge: 'نظام تشغيل متكامل لمضيفي العقارات',
      title1: 'نُمكّن المضيفين من',
      title2: 'زيادة الإيرادات والعمل بذكاء',
      subtitle:
        'أول منصة مخصّصة لمضيفي بيوت العطلات في المنطقة. تمكّنك من زيادة إيراداتك، وتخفّف عنك تعقيدات التشغيل اليومي، لتدير أعمالك كمضيف بذكاء واحترافية.',
      ctaPrimary: 'ابدأ التجربة المجانية 14 يوم',
      ctaSecondary: 'احجز مكالمة توضيحية',
      stats: [
        { value: '٧', label: 'أدوار بصلاحيات دقيقة' },
        { value: '٥', label: 'مراحل لكل مهمة' },
        { value: '٤', label: 'لغات لواجهة العامل' },
      ],
    },
    why: {
      eyebrow: 'لماذا VIORA',
      title: 'لماذا VIORA؟',
      subtitle: 'منصة مبنية خصيصاً لشركات النظافة العاملة في سوق التأجير اليومي بالسعودية.',
      stats: [
        { value: 'فوري', label: 'استقبال المهمة' },
        { value: '✓', label: 'توثيق كامل بالصور' },
        { value: '0', label: 'مكالمات انتظار' },
      ],
      items: [
        { title: 'شغّال من اليوم الأول', desc: 'إعداد سريع — تبدأ تستقبل مهام من نفس اليوم.' },
        { title: 'دعم سعودي مباشر', desc: 'فريق يفهم سوق التأجير اليومي المحلي.' },
        { title: 'تطبيق سهل الاستخدام', desc: 'ما تحتاج تدريب — بسيط من اليوم الأول.' },
        { title: 'يكبر مع شركتك', desc: 'ابدأ بعقار وكبّر لعدة عقارات بدون تغيير.' },
      ],
    },
    features: {
      eyebrow: 'المميزات',
      title: 'ما نقدمه لشركتك',
      subtitle: 'مزايا حقيقية مصممة لشركات النظافة، جاهزة للاستخدام من اليوم الأول.',
      items: [
        { title: 'المهمة توصلك تلقائياً', desc: 'فور خروج الضيف — بدون انتظار الموقع أو الدور أو المتطلبات.' },
        { title: 'تفاصيل الوحدة كاملة', desc: 'الموقع والدور والمتطلبات جاهزة مع كل مهمة.' },
        { title: 'توثيق صور قبل وبعد', desc: 'محفوظة ومرتبطة بالمهمة تلقائياً.' },
        { title: 'اعتماد المهمة بضغطة', desc: 'الوحدة تصبح جاهزة فوراً بعد الاعتماد.' },
        { title: 'متابعة كل مهامك', desc: 'جديدة · جارية · مكتملة، لحظة بلحظة.' },
        { title: 'إدارة الفريق', desc: 'وزّع المهام على عمالك وتابع أداء كل واحد.' },
        { title: 'تقارير أداء شركتك', desc: 'مهام منجزة وأداء فريقك في تقرير واضح.' },
        { title: 'تطبيق iOS و Android', desc: 'شغّل من الجوال — بدون حاجة لكمبيوتر.' },
      ],
    },
    how: {
      eyebrow: 'آلية العمل',
      title: 'من الحجز إلى التقرير في خطوات واضحة',
      subtitle: 'سير عمل متّسق يضمن الجودة في كل مرحلة، مصمَّم على واقع عمليات التأجير اليومي.',
      steps: [
        { title: 'استقبال الحجز ومزامنته', desc: 'يصل الحجز من المنصات أو يدوياً ويُربط تلقائياً بالعقار والوحدة والمالك والمشغّل. المزامنة عبر iCal وChannex تمنع الحجوزات المزدوجة.' },
        { title: 'إنشاء المهام تلقائياً', desc: 'محرّك القواعد يُنشئ مهام التنظيف أو الصيانة عند كل حدث (تسجيل خروج، بلاغ عطل)، ويرسل التنبيهات للفريق المختص فوراً.' },
        { title: 'التنفيذ والتوثيق', desc: 'الفريق يفتح المهمة من تطبيق الجوال، يكمل قائمة التحقق الإلزامية، ويرفع صور قبل وبعد الإنجاز بجودة موثّقة.' },
        { title: 'الاعتماد والتقارير', desc: 'المشرف يعتمد المهمة بعد المراجعة، وتُسجَّل الحركة المالية والعمولات تلقائياً في التقارير التشغيلية والمالية.' },
      ],
    },
    integrations: {
      eyebrow: 'التكاملات',
      title: 'متكامل مع الأدوات التي تعتمد عليها',
      subtitle: 'تكاملات حقيقية مفعّلة داخل النظام.',
      note: 'نعرض هنا التكاملات المتوفرة فعلياً فقط.',
      groups: [
        { title: 'منصات الحجز', desc: 'مزامنة عبر iCal و Channel Manager (Channex).', items: ['Airbnb', 'Booking.com', 'Channex'] },
        { title: 'المدفوعات', desc: 'تحصيل آمن للعربون والخدمات.', items: ['Tap'] },
        { title: 'الرسائل', desc: 'إشعارات الضيوف والفرق.', items: ['WhatsApp API'] },
        { title: 'الأقفال الذكية', desc: 'أكواد دخول مؤقتة وسجل دخول.', items: ['رمز مؤقت', 'انتهاء تلقائي', 'سجل دخول'] },
      ],
    },
    screens: {
      eyebrow: 'لقطات من النظام',
      title: 'واجهة واضحة على كل الأجهزة',
      subtitle: 'لوحة تحكم للمكتب وواجهة عامل على الجوال.',
      dashboardAlt: 'لوحة تحكم VIORA',
      mobileAlt: 'واجهة المهام على الجوال',
      captionDashboard: 'لوحة تحكم بنظرة شاملة على الإشغال والحجوزات والمهام.',
      captionMobile: 'واجهة العامل على الجوال مع قائمة التحقّق وصور قبل/بعد.',
    },
    testimonials: {
      eyebrow: 'آراء العملاء',
      title: 'يثقون بـ VIORA',
      subtitle: 'قريباً — تجارب حقيقية من شركات التشغيل.',
      placeholder: 'سيتم إضافة آراء العملاء الحقيقية لاحقاً.',
      items: [
        { quote: 'منذ اعتمدنا VIORA انتظمت عمليات التنظيف والصيانة بشكل كبير وقلّت الأخطاء.', name: '—', role: 'شركة تشغيل (نموذج)' },
        { quote: 'المزامنة مع منصات الحجز وفّرت علينا وقتاً كبيراً ومنعت ازدواج الحجوزات.', name: '—', role: 'مدير عمليات (نموذج)' },
      ],
    },
    licenses: {
      eyebrow: 'التراخيص والاعتمادات',
      title: 'موثوق ومرخّص',
      subtitle: 'قريباً — شعارات الجهات والتراخيص.',
      placeholder: 'سيتم إضافة شعارات التراخيص والاعتمادات لاحقاً.',
    },
    faq: {
      eyebrow: 'الأسئلة الشائعة',
      title: 'إجابات واضحة ومباشرة',
      subtitle: 'كل ما تود معرفته عن VIORA قبل أن تبدأ.',
      items: [
        { q: 'هل يتكامل VIORA مع Airbnb و Booking.com؟', a: 'نعم. VIORA يتكامل مع المنصات الرئيسية عبر iCal ومزوّد Channel Manager (Channex)، مما يضمن مزامنة التقويمات لحظياً ويمنع الحجوزات المزدوجة.' },
        { q: 'هل المنصة تدعم اللغة العربية بالكامل؟', a: 'نعم. VIORA مصمَّمة للعربية أولاً بواجهة RTL أنيقة ومحسّنة للجوال من قياس 320px، مع توفّر واجهة العامل بأربع لغات (عربية، إنجليزية، أوردو، بنغالية).' },
        { q: 'كيف تعمل الأقفال الذكية؟', a: 'يقوم النظام تلقائياً بتوليد كود دخول مؤقت لكل حجز، يُرسل للنزيل قبل موعد الوصول، وينتهي مفعوله تلقائياً مع نهاية فترة الإقامة.' },
        { q: 'هل بياناتي معزولة عن الشركات الأخرى؟', a: 'نعم. VIORA منصة متعددة المستأجرين بعزل تام للبيانات على مستوى قاعدة البيانات، مع تحكّم دقيق بالصلاحيات على مستوى كل صفحة.' },
        { q: 'كيف تدعم المنصة المدفوعات؟', a: 'نتكامل مع Tap لمعالجة المدفوعات محلياً بالريال السعودي، مع تتبّع كامل للعمولات والمصروفات ضمن التقارير المالية.' },
        { q: 'هل يمكنني تصدير التقارير؟', a: 'بالتأكيد. جميع التقارير المالية والتشغيلية قابلة للتصدير بصيغة CSV، وتشمل الإيرادات، المصروفات، العمولات، ومعدل الإشغال.' },
        { q: 'كم يستغرق تفعيل الحساب؟', a: 'يتم تفعيل الحساب خلال دقائق من التسجيل. يمكنك ربط عقاراتك ومنصات الحجز والبدء بإدارة العمليات في نفس اليوم.' },
      ],
    },
    cta: {
      title: 'جاهز تنقل إدارة عقاراتك للمستوى التالي؟',
      subtitle: 'ابدأ مع VIORA وأدِر التشغيل والصيانة والمالية من منصة واحدة.',
      button: 'ابدأ الآن',
    },
    contact: {
      eyebrow: 'تواصل معنا',
      title: 'نحن قريبون منك',
      subtitle: 'راسلنا وسنعاود التواصل معك خلال ساعات عمل قصيرة.',
      form: {
        name: 'الاسم',
        email: 'البريد الإلكتروني',
        phone: 'الجوال',
        message: 'رسالتك',
        submit: 'إرسال الرسالة',
        sending: 'جارٍ الإرسال…',
      },
      success: 'تم استلام رسالتك بنجاح، بنتواصل معك قريباً. شكراً لتواصلك!',
      errorGeneric: 'تعذّر إرسال الرسالة حالياً، حاول مرة أخرى لاحقاً.',
      errorValidation: 'تأكد من تعبئة الاسم والبريد والرسالة بشكل صحيح.',
      channels: {
        phoneLabel: 'الهاتف',
        phone: '+966 55 000 0000',
        emailLabel: 'البريد',
        email: 'hello@viora.sa',
        whatsappLabel: 'واتساب',
        whatsapp: '+966 55 000 0000',
        addressLabel: 'العنوان',
        address: 'الرياض، المملكة العربية السعودية',
      },
    },
    about: {
      eyebrow: 'من نحن',
      title: 'نُدير عقاراتك بروح الفخامة',
      subtitle: 'فيورا منصة سعودية متخصصة في تشغيل الوحدات الفندقية والعقارات الفاخرة، نجمع بين الحرفية التشغيلية والتقنية المتقدمة.',
      story: {
        title: 'قصتنا',
        paragraphs: [
          'وُلدت فيورا من قناعة بأن العقار الفاخر يستحق تشغيلاً يليق بقيمته. جمعنا بين خبرات الضيافة وتقنيات الأتمتة الحديثة لنقدّم لملّاك العقارات تجربة شفّافة، مربحة، وخالية من التعقيد.',
          'اليوم، نُشغّل مئات الوحدات في أرقى المواقع، ونساعد الملّاك على تحقيق أعلى معدلات إشغال وأفضل تقييمات ضيوف.',
        ],
      },
      vision: {
        title: 'رؤيتنا',
        desc: 'أن نكون المرجع الأول في المملكة والمنطقة لإدارة العقارات الفاخرة، وأن نُعيد تعريف معنى الضيافة الراقية عبر تقنية ذكية وخدمة استثنائية.',
      },
      values: {
        title: 'قيمنا',
        items: [
          { title: 'الفخامة', desc: 'تفاصيل مصقولة في كل تجربة تشغيل ومكان.' },
          { title: 'الدقة', desc: 'أرقام واضحة وقرارات مبنية على البيانات.' },
          { title: 'الرؤية', desc: 'نقود صناعة الضيافة نحو معايير عالمية.' },
          { title: 'الشراكة', desc: 'نجاح ملّاكنا هو مقياس نجاحنا الأول.' },
        ],
      },
    },
    legal: {
      updated: 'آخر تحديث: يونيو 2026',
      privacy: {
        title: 'سياسة الخصوصية',
        intro: 'تصف هذه السياسة كيف تجمع منصة VIORA بياناتك وتستخدمها وتحميها عند استخدامك لخدماتنا. نحرص على حماية خصوصيتك والتعامل مع بياناتك بمسؤولية وشفافية.',
        sections: [
          { heading: 'البيانات التي نجمعها', body: [
            'بيانات الحساب: الاسم، البريد الإلكتروني، رقم الجوال، واسم المنشأة عند التسجيل.',
            'بيانات التشغيل: معلومات العقارات، الحجوزات، المهام، والمدفوعات التي تُدخلها أنت أو فريقك لإدارة أعمالك.',
            'بيانات تقنية: عنوان IP ونوع المتصفّح وسجلّات الاستخدام لأغراض الأمان وتحسين الخدمة.',
          ] },
          { heading: 'كيف نستخدم بياناتك', body: [
            'تشغيل المنصة وتقديم الخدمات التي طلبتها وإدارة حسابك.',
            'إرسال إشعارات تشغيلية ورسائل الدعم والتحديثات المتعلّقة بالخدمة.',
            'تحسين المنصة وتحليل الأداء وضمان أمان النظام ومنع إساءة الاستخدام.',
          ] },
          { heading: 'مشاركة البيانات', body: [
            'لا نبيع بياناتك لأي طرف ثالث.',
            'قد نشارك بيانات محدودة مع مزوّدي خدمات موثوقين (مثل مزوّدي الدفع والرسائل) بالقدر اللازم لتشغيل الخدمة، وبموجب اتفاقيات تحفظ سرّية البيانات.',
            'قد نُفصح عن البيانات عند الالتزام بمتطلّبات نظامية أو أمر قضائي.',
          ] },
          { heading: 'حماية البيانات', body: [
            'نطبّق إجراءات تقنية وتنظيمية لحماية بياناتك، ونقيّد الوصول إليها بصلاحيات دقيقة حسب دور كل مستخدم.',
          ] },
          { heading: 'حقوقك', body: [
            'يمكنك الوصول إلى بياناتك أو تصحيحها أو طلب حذف حسابك بالتواصل معنا.',
          ] },
          { heading: 'التواصل', body: [
            'لأي استفسار بخصوص الخصوصية، راسلنا على info@nextdigital.sa.',
          ] },
        ],
      },
      terms: {
        title: 'الشروط والأحكام',
        intro: 'باستخدامك منصة VIORA فإنك توافق على هذه الشروط. يُرجى قراءتها بعناية قبل استخدام الخدمة.',
        sections: [
          { heading: 'قبول الشروط', body: [
            'يمثّل استخدامك للمنصة موافقةً على هذه الشروط وعلى سياسة الخصوصية. إذا لم توافق عليها، يُرجى عدم استخدام الخدمة.',
          ] },
          { heading: 'استخدام الخدمة', body: [
            'تلتزم باستخدام المنصة لأغراض مشروعة فقط ووفقاً للأنظمة المعمول بها في المملكة العربية السعودية.',
            'أنت مسؤول عن سرّية بيانات دخولك وعن جميع الأنشطة التي تتم عبر حسابك.',
          ] },
          { heading: 'الحسابات والاشتراكات', body: [
            'تخضع بعض الميزات لاشتراك مدفوع حسب الباقة المختارة. تُوضّح الأسعار والمدد عند الاشتراك.',
            'نحتفظ بحق تعليق أو إنهاء الحسابات المخالفة لهذه الشروط.',
          ] },
          { heading: 'المدفوعات', body: [
            'تُعالَج المدفوعات عبر مزوّدي دفع معتمدين. أنت مسؤول عن صحّة بيانات الدفع المُدخلة.',
          ] },
          { heading: 'حدود المسؤولية', body: [
            'تُقدَّم الخدمة "كما هي"، ونبذل جهدنا لضمان استمراريتها ودقّتها دون ضمان خلوّها التام من الأعطال.',
            'لا تتحمّل VIORA المسؤولية عن أضرار غير مباشرة ناتجة عن سوء الاستخدام أو انقطاع خارج عن إرادتنا.',
          ] },
          { heading: 'تعديل الشروط', body: [
            'قد نُحدّث هذه الشروط من وقت لآخر، وسنُشعر المستخدمين بالتغييرات الجوهرية. استمرارك في الاستخدام يعني قبول النسخة المُحدّثة.',
          ] },
          { heading: 'التواصل', body: [
            'لأي استفسار بخصوص الشروط، راسلنا على info@nextdigital.sa.',
          ] },
        ],
      },
    },
    footer: {
      tagline: 'نظام تشغيل متكامل للعقارات قصيرة الأجل والشقق المخدومة.',
      platform: 'المنصة',
      account: 'الحساب',
      contactTitle: 'تواصل',
      rights: '© 2026 VIORA. جميع الحقوق محفوظة.',
      paymentsLabel: 'طرق الدفع:',
      location: 'المملكة العربية السعودية',
      email: 'VioraOps@vioraops.com',
      platformLinks: ['من نحن', 'الخدمات', 'المزايا', 'التطبيق', 'مكتبة المضيفين', 'شروحات', 'المتجر', 'الباقات', 'الأسئلة الشائعة', 'تواصل معنا'],
      accountLinks: ['دخول', 'ابدأ تجربتك'],
    },
  },
  en: {
    dir: 'ltr',
    nav: { home: 'Home', about: 'About', services: 'Services', features: 'Features', app: 'App', packages: 'Packages', faq: 'FAQ', contact: 'Contact', login: 'Log in', cta: 'Get started', dashboard: 'Dashboard' },
    hero: {
      badge: 'An all-in-one operating system for vacation-rental hosts',
      title1: 'We empower hosts to',
      title2: 'grow revenue and work smarter',
      subtitle:
        'The first platform built for vacation-rental hosts in the region. Grow your revenue, simplify day-to-day operations, and run your business like a professional host.',
      ctaPrimary: 'Start your 14-day free trial',
      ctaSecondary: 'Book a demo call',
      stats: [
        { value: '8', label: 'fine-grained roles' },
        { value: '5', label: 'stages per task' },
        { value: '4', label: 'worker UI languages' },
      ],
    },
    why: {
      eyebrow: 'Why VIORA',
      title: 'Why VIORA?',
      subtitle: 'A platform built specifically for cleaning companies operating in the Saudi daily-rental market.',
      stats: [
        { value: 'Instant', label: 'Task receipt' },
        { value: '✓', label: 'Complete photo documentation' },
        { value: '0', label: 'Waiting calls' },
      ],
      items: [
        { title: 'Working from day one', desc: 'Quick setup — start receiving tasks the same day.' },
        { title: 'Direct Saudi support', desc: 'A team that understands the local daily-rental market.' },
        { title: 'Easy-to-use app', desc: 'No training needed — simple from day one.' },
        { title: 'Grows with your company', desc: 'Start with one property and scale to many, without switching systems.' },
      ],
    },
    features: {
      eyebrow: 'Features',
      title: 'What we offer your company',
      subtitle: 'Real capabilities built for cleaning companies, ready to use from day one.',
      items: [
        { title: 'The task reaches you automatically', desc: 'The moment the guest checks out — no waiting on location, floor, or requirements.' },
        { title: 'Complete unit details', desc: 'Location, floor and requirements ready with every task.' },
        { title: 'Before/after photo documentation', desc: 'Saved and linked to the task automatically.' },
        { title: 'One-tap task approval', desc: "The unit becomes ready the moment it's approved." },
        { title: 'Track every task', desc: 'New, in progress, or completed — moment by moment.' },
        { title: 'Team management', desc: "Assign tasks to your workers and track each one's performance." },
        { title: 'Company performance reports', desc: 'Completed tasks and team performance in one clear report.' },
        { title: 'iOS & Android app', desc: 'Run everything from your phone — no computer needed.' },
      ],
    },
    how: {
      eyebrow: 'How it works',
      title: 'From booking to report in clear steps',
      subtitle: 'A consistent workflow that protects quality at every stage, built for the reality of daily-rental operations.',
      steps: [
        { title: 'Intake & sync the booking', desc: 'Bookings arrive from channels or manually and are automatically linked to the property, unit, owner and operator. Sync via iCal and Channex prevents double bookings.' },
        { title: 'Auto-create tasks', desc: 'The rules engine creates cleaning or maintenance tasks on every event (checkout, fault report) and instantly notifies the right team.' },
        { title: 'Execute & document', desc: 'The team opens the task from the mobile app, completes the mandatory checklist, and uploads documented before/after photos.' },
        { title: 'Approve & report', desc: 'The supervisor approves after review, and the financial entry and commissions are automatically recorded in the operational and financial reports.' },
      ],
    },
    integrations: {
      eyebrow: 'Integrations',
      title: 'Works with the tools you rely on',
      subtitle: 'Real integrations active inside the system.',
      note: 'We only show integrations that are actually available.',
      groups: [
        { title: 'Booking channels', desc: 'Sync via iCal and the Channel Manager (Channex).', items: ['Airbnb', 'Booking.com', 'Channex'] },
        { title: 'Payments', desc: 'Secure collection of deposits and services.', items: ['Tap'] },
        { title: 'Messaging', desc: 'Guest and team notifications.', items: ['WhatsApp API'] },
        { title: 'Smart locks', desc: 'Temporary access codes and access logs.', items: ['Temp code', 'Auto-expiry', 'Access log'] },
      ],
    },
    screens: {
      eyebrow: 'Inside the product',
      title: 'A clear interface on every device',
      subtitle: 'A desktop dashboard and a mobile worker interface.',
      dashboardAlt: 'VIORA dashboard',
      mobileAlt: 'Mobile tasks interface',
      captionDashboard: 'A dashboard with a full overview of occupancy, bookings and tasks.',
      captionMobile: 'The mobile worker interface with checklist and before/after photos.',
    },
    testimonials: {
      eyebrow: 'Testimonials',
      title: 'Trusted by operators',
      subtitle: 'Coming soon — real stories from operators.',
      placeholder: 'Real customer testimonials will be added later.',
      items: [
        { quote: 'Since adopting VIORA our cleaning and maintenance became far more organized with fewer errors.', name: '—', role: 'Operator (sample)' },
        { quote: 'Channel sync saved us a lot of time and prevented double bookings.', name: '—', role: 'Operations manager (sample)' },
      ],
    },
    licenses: {
      eyebrow: 'Licenses & certifications',
      title: 'Trusted & licensed',
      subtitle: 'Coming soon — license and certification logos.',
      placeholder: 'License and certification logos will be added later.',
    },
    faq: {
      eyebrow: 'FAQ',
      title: 'Clear, direct answers',
      subtitle: 'Everything you want to know about VIORA before you start.',
      items: [
        { q: 'Does VIORA integrate with Airbnb and Booking.com?', a: 'Yes. VIORA integrates with the major platforms via iCal and a Channel Manager provider (Channex), keeping calendars synced live and preventing double bookings.' },
        { q: 'Is the platform fully Arabic?', a: 'Yes. VIORA is designed Arabic-first with a polished RTL UI audited down to 320px, plus a worker interface in four languages (Arabic, English, Urdu, Bengali).' },
        { q: 'How do the smart locks work?', a: 'The system automatically generates a temporary access code for each booking, sent to the guest before arrival, and it expires automatically at the end of the stay.' },
        { q: 'Is my data isolated from other companies?', a: 'Yes. VIORA is a multi-tenant platform with full data isolation at the database level, plus fine-grained page-level permissions.' },
        { q: 'How does the platform handle payments?', a: 'We integrate with Tap to process payments locally in Saudi riyals, with full tracking of commissions and expenses in the financial reports.' },
        { q: 'Can I export reports?', a: 'Absolutely. All financial and operational reports are exportable as CSV, including revenue, expenses, commissions and occupancy rate.' },
        { q: 'How long does account activation take?', a: 'Your account is activated within minutes of signing up. You can connect your properties and booking platforms and start running operations the same day.' },
      ],
    },
    cta: {
      title: 'Ready to take property operations to the next level?',
      subtitle: 'Start with VIORA and run operations, maintenance and finance from one platform.',
      button: 'Get started',
    },
    contact: {
      eyebrow: 'Contact us',
      title: 'We are close to you',
      subtitle: 'Write to us and we will get back to you within short working hours.',
      form: {
        name: 'Name',
        email: 'Email',
        phone: 'Phone',
        message: 'Your message',
        submit: 'Send message',
        sending: 'Sending…',
      },
      success: 'Your message has been received. We will contact you soon. Thank you!',
      errorGeneric: 'Could not send your message right now, please try again later.',
      errorValidation: 'Please fill in your name, email and message correctly.',
      channels: {
        phoneLabel: 'Phone',
        phone: '+966 55 000 0000',
        emailLabel: 'Email',
        email: 'hello@viora.sa',
        whatsappLabel: 'WhatsApp',
        whatsapp: '+966 55 000 0000',
        addressLabel: 'Address',
        address: 'Riyadh, Saudi Arabia',
      },
    },
    about: {
      eyebrow: 'About us',
      title: 'We run your properties in the spirit of luxury',
      subtitle: 'VIORA is a Saudi platform specialized in operating hospitality units and luxury properties, combining operational craftsmanship with advanced technology.',
      story: {
        title: 'Our story',
        paragraphs: [
          'VIORA was born from the belief that a luxury property deserves operations worthy of its value. We combined hospitality expertise with modern automation technology to give property owners a transparent, profitable, hassle-free experience.',
          'Today, we operate hundreds of units in the finest locations, helping owners achieve the highest occupancy rates and the best guest reviews.',
        ],
      },
      vision: {
        title: 'Our vision',
        desc: 'To be the leading reference in the Kingdom and the region for luxury property management, redefining refined hospitality through smart technology and exceptional service.',
      },
      values: {
        title: 'Our values',
        items: [
          { title: 'Luxury', desc: 'Polished details in every operation and every place.' },
          { title: 'Precision', desc: 'Clear numbers and decisions built on data.' },
          { title: 'Vision', desc: 'We lead the hospitality industry toward global standards.' },
          { title: 'Partnership', desc: 'Our owners\' success is our first measure of success.' },
        ],
      },
    },
    legal: {
      updated: 'Last updated: June 2026',
      privacy: {
        title: 'Privacy Policy',
        intro: 'This policy describes how VIORA collects, uses and protects your data when you use our services. We are committed to protecting your privacy and handling your data responsibly and transparently.',
        sections: [
          { heading: 'Data we collect', body: [
            'Account data: name, email, phone number and business name at sign-up.',
            'Operational data: property, booking, task and payment information you or your team enter to run your business.',
            'Technical data: IP address, browser type and usage logs for security and service improvement.',
          ] },
          { heading: 'How we use your data', body: [
            'To operate the platform, provide the services you requested and manage your account.',
            'To send operational notifications, support messages and service-related updates.',
            'To improve the platform, analyze performance and ensure system security.',
          ] },
          { heading: 'Data sharing', body: [
            'We do not sell your data to any third party.',
            'We may share limited data with trusted service providers (e.g. payment and messaging providers) only as needed to operate the service, under confidentiality agreements.',
            'We may disclose data to comply with legal requirements or a court order.',
          ] },
          { heading: 'Data protection', body: [
            'We apply technical and organizational measures to protect your data and restrict access with fine-grained, role-based permissions.',
          ] },
          { heading: 'Your rights', body: [
            'You can access, correct or request deletion of your data by contacting us.',
          ] },
          { heading: 'Contact', body: [
            'For any privacy inquiry, email us at info@nextdigital.sa.',
          ] },
        ],
      },
      terms: {
        title: 'Terms & Conditions',
        intro: 'By using VIORA you agree to these terms. Please read them carefully before using the service.',
        sections: [
          { heading: 'Acceptance of terms', body: [
            'Using the platform constitutes acceptance of these terms and the privacy policy. If you do not agree, please do not use the service.',
          ] },
          { heading: 'Use of the service', body: [
            'You agree to use the platform for lawful purposes only and in accordance with applicable regulations in Saudi Arabia.',
            'You are responsible for keeping your credentials confidential and for all activity under your account.',
          ] },
          { heading: 'Accounts & subscriptions', body: [
            'Some features require a paid subscription based on the chosen plan. Prices and durations are shown at subscription.',
            'We reserve the right to suspend or terminate accounts that violate these terms.',
          ] },
          { heading: 'Payments', body: [
            'Payments are processed via approved payment providers. You are responsible for the accuracy of the payment data entered.',
          ] },
          { heading: 'Limitation of liability', body: [
            'The service is provided "as is". We strive to ensure continuity and accuracy but do not guarantee it is entirely error-free.',
            'VIORA is not liable for indirect damages resulting from misuse or interruptions beyond our control.',
          ] },
          { heading: 'Changes to terms', body: [
            'We may update these terms from time to time and will notify users of material changes. Continued use means acceptance of the updated version.',
          ] },
          { heading: 'Contact', body: [
            'For any inquiry regarding these terms, email us at info@nextdigital.sa.',
          ] },
        ],
      },
    },
    footer: {
      tagline: 'An integrated operating system for short-term rentals and serviced apartments.',
      platform: 'Platform',
      account: 'Account',
      contactTitle: 'Contact',
      rights: '© 2026 VIORA. All rights reserved.',
      paymentsLabel: 'Payment methods:',
      location: 'Saudi Arabia',
      email: 'VioraOps@vioraops.com',
      platformLinks: ['About', 'Services', 'Features', 'App', 'Hosts library', 'Tutorials', 'Store', 'Packages', 'FAQ', 'Contact'],
      accountLinks: ['Log in', 'Start your trial'],
    },
  },
};
