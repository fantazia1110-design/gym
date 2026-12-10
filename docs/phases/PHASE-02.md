# تقرير المرحلة PHASE 02 — نظام التصميم والثيمات (النواة المركزية)

- **المرحلة:** PHASE 2 — Design Tokens المركزية، الثيمات التسعة الجاهزة، فحص التباين، ومولّد أنماط Tailwind v4 (تُستكمل شاشة Theme Studio المرتبطة بجدول `theme_presets` والتفضيلات لكل مستخدم بعد P03/P05 وتُختبر في P14).
- **ما تم تنفيذه:**
  - مصدر واحد للرموز `src/shared/design-tokens/`: ألوان العلامة والخلفيات والبطاقات والقائمة الجانبية والشريط العلوي والنصوص والحدود والحقول والقوائم والنوافذ والتنبيهات والجداول والأزرار المعطلة، الحالات الدلالية (نجاح/تحذير/خطأ/معلومات)، 7 حالات اشتراك، 5 حالات حضور، و6 ألوان رسوم بيانية مع شبكة وتسميات — لكل حالة نص/خلفية ناعمة/تعبئة مصمتة/نص على التعبئة.
  - رموز المظهر: Light/Dark، نوع الخط من خطوط محلية (`Cairo`، `Inter`، `system`)، حجم ووزن الخط والعناوين، حجم الأيقونات، استدارات البطاقات/الأزرار/الحقول/النوافذ/القوائم/التنبيهات، الظلال، الكثافة، المسافات، ارتفاع عناصر التحكم والصفوف، عرض القائمة الجانبية مطوية/مطوية جزئيًا، أشكال البطاقات والجداول، مدد الحركة واحترام تقليل الحركة (`system`/`full`/`reduced`/`none` + `prefers-reduced-motion`).
  - الثيمات التسعة: Midnight Black، Graphite، Royal Purple، Ocean Blue، Emerald، Crimson، Light Professional، Dark Professional، High Contrast — مشتقة من لوحات منسقة وليست عشوائية.
  - مدقق تباين WCAG آلي (`auditThemeContrast`) لـ 72+ زوجًا لونيًا لكل ثيم: حد AA `4.5:1` للنصوص والحالات، وAAA `7:1` لثيم High Contrast.
  - مخطط Zod صارم للثيم والاستيراد/التصدير (`format: 'gym-theme'`) مع تطبيع Hex، وتطبيق تعديلات جزئية آمن، ومولّد `scripts/build-tokens.ts` يُنتج `tokens.generated.css` ويربط `--gym-*` بـ Tailwind `@theme inline`، وورقة `index.css` للحالات Hover/Focus/Active/Disabled والكثافة والطباعة.
- **الملفات الجديدة:** `src/shared/design-tokens/{types,color,presets,schema,css-vars,index}.ts`, `scripts/build-tokens.ts`, `src/renderer/src/styles/{index.css,tokens.generated.css}`, `tests/unit/themes.test.ts`, `docs/phases/PHASE-02.md`.
- **الملفات المعدلة:** `package.json` (أمر `tokens` عبر `tsx`).
- **الملفات المحذوفة وسبب الحذف:** لا يوجد.
- **الجداول الجديدة أو المعدلة:** `theme_presets` (عُرّفت ضمن P03 وتُبذر بالثيمات التسعة؛ اختبارها ضمن `tests/db/schema-migrations.test.ts`).
- **الاختبارات التي تم تنفيذها:**
  - `npx vitest run --config vitest.config.mts tests/unit/themes.test.ts`: 6 اختبارات (اكتمال الثيمات التسعة وفريديتها، تباين كل الأزواج AA/AAA، تصدير/استيراد Zod وتطبيع Hex ورفض القيم غير الصالحة، تعديلات مسطحة وداخل حالات وكشف ثيم مخصص منخفض التباين، توليد CSS vars وتفعيل reduced motion، وفحص آلي لخلو ملفات `.tsx` من أكواد Hex).
  - `npm run tokens`: توليد فعلي.
  - `npm run typecheck`: فحص Node + Web.
- **نتائج الاختبارات الفعلية:** **6/6 ناجحة** (~26–31ms)؛ `midnight-black..high-contrast: issues 0` لكل ثيم؛ التوليد نجح؛ `typecheck` نجح.
- **الأخطاء المكتشفة:**
  - `B-P02-01`: استخدام `spec.surfaceAlt` غير الموجود بدل `surfaceAlt` المحلي.
  - `B-P02-02`: نص القائمة الجانبية في `light-professional` كان يأخذ لون نص الثيم الداكن على خلفية جانبية داكنة (`1.01:1`).
  - `B-P02-03`: ألوان التعبئة المصمتة للحالات والتعطيل في `high-contrast` كانت بين `2.84` و`6.79` أي دون `7:1`.
  - `T-P02-04`: استخدام `HTMLElement` في ملف مشترك يُفحص أيضًا بمكتبات Node دون DOM.
- **الأخطاء التي تم إصلاحها:**
  - `B-P02-01`: تصحيح المرجع إلى `surfaceAlt`.
  - `B-P02-02`: اختيار `sidebarText`/`sidebarMuted` وفق لمعان `sidebarBg` الفعلي.
  - `B-P02-03`: مقارنة `#000000` في `bestOnColor`، خلفية تعطيل `#161616`، وتعبئات فاتحة عالية اللمعان للحالات في High Contrast → صفر مخالفات.
  - `T-P02-04`: واجهة هيكلية `ThemeTargetElement` صالحة لـ DOM وNode.
- **المتبقي:** شاشة Theme Studio الكاملة (إنشاء/تعديل/نسخ/إعادة تسمية/حذف مخصص/استيراد/تصدير/افتراضي/معاينة حية/إعادة ضبط/ثيم لكل مستخدم) فوق `theme_presets` و`user_preferences` وتُختبر UI + تكاملًا في P14.
- **قرار الانتقال للمرحلة التالية:** **ناجح لنواة التصميم والثيمات — انتقال إلى PHASE 03** مع إبقاء بند شاشة Theme Studio مفتوحًا صراحة ضمن خطة P14.

---

## ملحق ما بعد البوابة — تحديث الواجهة البصرية (2026-12-09 23:25 UTC)
- **سياق:** بعد ملاحظة المستخدم أن الشكل تقليدي، أُعيد تصميم طبقة Renderer بالكامل فوق نفس الرموز المركزية (`--gym-*`) دون أي `#hex` في `.tsx` (خلفية `app-canvas` محيطية، `glass-panel`/`surface-card` بحدود داخلية، حقول وحالات `focus/invalid/autofill`، `gym-checkbox` وSelect مخصّصان، أوزان Cairo `500/800` وInter `800` محليًا، أيقونات `lucide-react`، معاينات مصغّرة للمظاهر، واحترام `reduced/none` و`high-contrast`).
- **`B-P02-04` (اكتُشف باختبار حلّ المتغيرات الجديد وأُصلح):** `kebab('chart1'..'chart6')` في `css-vars.ts` كانت تُصدر `--gym-chart1` بينما `build-tokens.ts` كان يولّد `--color-chart-1: var(--gym-chart-1)` غير المعرفة. عولجت `kebab` (`chart1 → chart-1`) وأصبح `build-tokens.ts` يشتق `semanticTailwindColors` آليًا من `Object.keys(colorsToCssVars(...))` باستثناء `-rgb` لمنع أي انحراف مستقبلي.
- **`--gym-primary-text` (+`-rgb`):** رمز مشتق وقت توليد متغيرات CSS (دون كسر مخطط التصدير `v1`) للنصوص والأيقونات الصغيرة فوق `surface`/`surfaceAlt`/`primarySoft`/`bg`؛ يُبقي `primary` إن اجتاز `4.5:1` (`7:1` في `high-contrast`) وإلا يمزجه بأقل خطوة `5%` لاجتياز الحد (`crimson`: `#e11d48` للأزرار كما هو، و`#e95676` للنص الصغير بحد أدنى `4.55:1`). أدنى تباين للنصوص فوق وهج الخلفية في المظاهر غير عالية التباين: `text ≥ 13.10:1` و`textMuted ≥ 6.29:1`.
- **اختبارات إضافية:** `themes.test.ts` أصبحت **8/8** (تشمل حلّ كل `var(--gym-*)` و`*-rgb` في `src/renderer/src/**/*.{ts,tsx,css}` عبر المظاهر التسعة)، و`tests/ui/design-system.test.tsx` **4/4**.

---

## ملحق ما بعد البوابة — التبسيط الهادئ والإظهار التدريجي (2026-12-10 00:45 UTC)
- **السياق:** بطلب المستخدم تبسيط كل الشاشات وتحسين التصميم وUI/UX بعد زخرفة `10d1405`، طُبّقت لغة هادئة فوق **نفس** مصدر الرموز `--gym-*` دون تعديل ملفات المظاهر التسعة أو المخطط أو عقود IPC:
  - إزالة شبكة `app-canvas` و`glass-panel`/`backdrop-filter` وتدرجات الأزرار والشعار وظلال التوهج ورفع `hover` وحركات `pop/rise/halo` (مع إبقاء `fade-in` خفيف ونبض نقطة الحالة، وكلاهما يخضع لـ`reduced/none`).
  - `FormSection` بلا صندوق متداخل افتراضيًا (`framed` اختياري)، `Badge`/`Alert` بحواف ومسافات أهدأ، `icon-tile` بسطح `primary-soft` مسطّح، وشريط تقدم بلون `primary` واحد يظل واضحًا في `high-contrast`.
  - مكوّن `Disclosure` (`components/ui/disclosure.tsx` + `.disclosure` في `index.css`) يفتح تلقائيًا ولا يُغلق ذاتيًا عند وجود قيم غير افتراضية (`defaultOpen`) أو أخطاء (`hasError`/`countGroupErrors`)، ويتكامل مع `openAncestorDisclosures` في `scroll-reset.ts` لكشف الحقل الخاطئ المطوي والتركيز عليه.
  - تبسيط الهيكل: معالج `max-w-3xl` بشريط خطوات أفقي واحد، إتمام `max-w-2xl` يقدّم مفتاح الاسترداد أولًا، دخول/قفل/استرداد `max-w-md` بلا عمود تسويقي، و`WorkspaceHome` بعرض `max-w-6xl` بلا شريط جانبي مع تنقل `#home-*` وشارات حالة/مصدر نسخ معرّبة وتواريخ `ar-EG-u-nu-latn`/`en-GB` خالية من محارف الاتجاه الخفية.
- **تشديد فحص التباين في `themes.test.ts` (يبقى 8/8):** لكل مظهر من التسعة وللحالات `success/warning/danger/info`: `contrastRatio(tone.text, tone.softBg) ≥ 4.5` (`≥ 7` في `high-contrast`) و`contrastRatio(tone.onSolid, tone.solid) ≥ 4.5` — كلها ناجحة دون تغيير أي لوحة ألوان.
- **حارس الخلو من Hex:** لا يزال صفر `#hex` في كل `.tsx`، وتُحلّ كل `var(--gym-*)` المستخدمة في `.disclosure` والمكوّنات المعدّلة عبر المظاهر التسعة.
- **التحقق الفعلي بعد الملحق:** `typecheck` 0؛ `test:all` **23 ملفًا / 113 اختبارًا** (Node 94 + UI 19)؛ `build` بلا تحذيرات (`css 127.53 kB / gzip 20.84`، `index.js 286.09 kB / gzip 83.54`)؛ وتدقيق Chromium 158 الحقيقي (`1366×768`, `1280×720`, `1440×900`, `390×844`، AR داكن / EN فاتح / `high-contrast`) `AUDIT_EXIT=0` بصفر فيض أفقي وصفر blur أو تدرجات على عناصر `main` وانخفاض لوحة الخطوة 1 من `1260px` إلى `435px` (وعلى الموبايل من `2375px` إلى `607px`). التفاصيل في `docs/reports/browser-preview.md`.
- **ما لم يتغير / لم يُنفَّذ:** شاشة **Theme Studio** الكاملة تبقى ضمن **P14**؛ هذا الملحق لا يُغني عن `E-0001` (تشغيل Electron الفعلي) أو `E-0002` (NSIS/Windows/الطباعة الورقية).
