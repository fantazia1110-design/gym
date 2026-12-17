# تقرير المرحلة PHASE 04 — معالج أول تشغيل، حساب Owner، أول نسخة موثّقة، وعمود سطح المكتب

- **المرحلة:** PHASE 4 — First Run Wizard وحساب المالك (Owner)، التهيئة المالية الافتتاحية، فحص ما قبل الحفظ (Preflight)، أول نسخة احتياطية موثّقة قبل إعلان اكتمال الإعداد، وربط العمود الفقري لسطح المكتب (Main + Preload معزول + IPC مسموح + واجهة RTL/LTR) بمعالج الخطوات الخمس.
- **معيار الخروج في `docs/architecture/EXECUTION-PLAN.md`:** «إنشاء الجيم + Owner + المالية + ترحيل + فحص + أول Backup + الثيم ذريًا؛ لا كلمة مرور ثابتة».
- **تاريخ التحقق:** 2026-12-09 — Node `v22.22.3` / SQLite `3.51.3` / TypeScript `5.9.3` / Vite `8.4.2` / Vitest `5.1.2` على Debian 12 x86_64.

## 1. ما تم تنفيذه

### أ. خدمات التطبيق والنسخة الأولى (Backend)
- **`src/application/bootstrap/bootstrap-service.ts`:**
  - `getStatus()`: يقرأ حالة الإعداد الفعلية من القاعدة (`setupCompletedAt`، وجود Owner، `pendingFirstBackup`، الخطوة التالية `nextStep`، حالة الترحيل والسلامة، ومعرّف أول نسخة موثّقة `system.first_backup_id`).
  - `preflight()`: يتحقق من تطابق الترحيلات حتى `v3` مع بصمات الحزمة، وعدّ البذر الأساسي (8 أدوار، الصلاحيات، 12 قاعدة عمل، 9 مظاهر، 22 وحدة)، ويشغّل `quick_check` + `PRAGMA integrity_check` + `foreign_key_check` ويقيس زمنهما.
  - `completeFirstRun(payload)`: يتحقق عبر `firstRunPayloadSchema` (5 خطوات)، ويفحص قوة كلمة مرور المالك (طول/شائعة/leet/suffix)، وينفّذ تجزئة Argon2id لكلمة المرور ومفتاح الاسترداد **خارج** المعاملة المتزامنة، ثم يحفظ ذريًا داخل `BEGIN IMMEDIATE`: ملف الجيم والمواعيد والعملة الأساسية وسعر صرف العملة الأجنبية الاختياري (micros)؛ مالكًا واحدًا بدور `role-owner` (بلا كلمة مرور افتراضية أو ثابتة) مع مفتاح استرداد 128-bit Base32 يُخزَّن هاشه فقط؛ الخزينة الرئيسية وقيد الرصيد الافتتاحي `cashopen-cashbox-main` / `TX-000001` (`isOperational: false`) فقط عندما `openingBalanceMinor > 0`؛ تفعيل وسائل الدفع المختارة؛ الخطط الأولية `plan-init-<code>`؛ سياسة المحاسبة والضريبة؛ والمظهر/الكثافة/اللغة الافتراضية.
  - **حاجز النسخة الأولى:** يبقى `setup_completed_at = NULL` إلى أن تُنشأ نسخة `first_run` مثبّتة وتُتحقَّق فعليًا (integrity + FK + إعادة قراءة SHA-256 + manifest) ثم ينجح فحص quick/FK للقاعدة الحية؛ عند فشل النسخ ينتشر خطأ آمن ولا يُعلَن اكتمال الإعداد.
  - **استئناف آمن:** إن وُجدت لقطة محفوظة بانتظار النسخة الأولى (`system.setup_step`)، يُسمح بالاستئناف من الخطوة 4 بعد التحقق من كلمة مرور المالك نفسها، مع إرجاع `recoveryKey: null` و`recoveryKeyAlreadyIssued: true` وعدم تكرار المالك أو الخزينة أو قيد الافتتاح، ورفض تغيير الرصيد الافتتاحي بعد ترحيله.
- **`src/infrastructure/backup/backup-service.ts`:** Online Backup (`node:sqlite` `backup()`) إلى `<dir>/gym-backup-<UTC>-<id8>.sqlite` عبر ملف `.partial` + `fsync` + rename ذري + sidecar `.manifest.json` (v1)؛ رفض مجلد النسخ إذا كان داخل/مطابقًا لمجلد القاعدة الحية؛ فحص المساحة الحرة `statfsSync` قبل النسخ؛ فحص الملف الناتج quick + full integrity + FK + ترويسة SQLite + SHA-256 بعد إعادة الفتح؛ تسجيل المحاولات الفاشلة/التالفة في `backup_records` مع `errorSafe` منقّح من المسارات (≤300 حرف) دون حذف النسخ الموثّقة السابقة.

### ب. العمود الفقري لسطح المكتب وIPC والأمان
- **`src/shared/ipc/{contracts,types}.ts`:** مصدر واحد للأوامر المسموحة `IPC_COMMANDS` (`app.getBootstrap`, `app.retryStartup`, `setup.validateStep`, `setup.preflight`, `setup.complete`, `backups.list`) مع مخططات Zod صارمة (`.strict()`) وأنواع DTO مشتركة بين Main وPreload وRenderer، وقناة `gym:cmd` بحد أقصى `1,000,000` محرف وقناة أحداث مسموحة `gym:event`.
- **`src/main/ipc/router.ts`:** موزّع نقي مستقل عن Electron: allowlist (يرفض `__proto__`/`constructor`/أي أمر غير مسجل) → حاجز الحجم → Zod لكل أمر → تنفيذ → `JSON.parse(JSON.stringify(...))` لضمان بيانات قابلة للاستنساخ فقط → `Result<T>` بخطأ منقّح (`toErrorPayload`) لا يسرّب SQL أو stack أو أسرار؛ وبوابة `senderFrame.url` عند `ipcMain.handle` ترفض أي أصل غير موثوق بـ `FORBIDDEN`.
- **`src/main/service-container.ts`:** يفتح القاعدة محليًا، ويفحص سلامة أي قاعدة موجودة قبل البدء، وإن كانت قاعدة مأهولة (`users`/`members`) ولديها ترحيلات معلّقة ينشئ **نسخة `pre_migration` موثّقة قبل `db.migrate()`** ويلغي الترقية إن فشلت؛ ثم يبذر البيانات النظامية فقط (بلا بيانات تجريبية) ويبني `getBootstrap` ومعالجات الأوامر. ويوفّر `createResilientCommandHandlers` واجهة تُسجَّل مرة واحدة: عند فشل الإقلاع تعرض `app.getBootstrap` الخطأ الآمن، وتمنع أوامر البيانات بـ `STATE_CONFLICT`/`CONFLICT`، وتسمح بـ `app.retryStartup` بعد معالجة السبب دون إعادة تشغيل العملية.
- **`src/main/index.ts` + `src/main/window-security.ts`:** قفل نسخة واحدة (`requestSingleInstanceLock`)، `BrowserWindow` مقوّى (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`, `allowRunningInsecureContent: false`, `spellcheck: false`)، منع `window.open` والتنقل الخارجي، رؤوس CSP في وضع التطوير، ومسارات تشغيل محلية فقط عبر `runtime-paths.ts` (رفض UNC وممنع داخل مجلد التثبيت). فشل الإقلاع لم يعد يستدعي `app.exit(1)` صامتًا؛ تُفتح النافذة لعرض السبب الآمن وزر إعادة المحاولة.
- **`src/preload/index.ts` + `scripts/build-preload.mts`:** جسر `window.gym` (`invoke`, `onEvent`, `platform`) عبر `contextBridge`؛ يُحزَم في ملف CJS واحد `dist/main/preload.cjs` لأن Preload في وضع `sandbox: true` لا يستطيع `require('zod')` أو وحدات محلية متعددة وقت التشغيل، ويتحقق سكربت البناء آليًا من أن الاستيراد الخارجي الوحيد هو `require("electron")`.
- **`src/shared/security/csp.{json,ts}` + `vite.config.mts`:** توجيهات CSP في ملف JSON واحد يقرأه `buildLocalCsp()` لرؤوس Main (مع اشتقاق HMR من `devServerUrl` لعناوين loopback فقط) ويقرأه `vite.config.mts` لحقن `<meta http-equiv="Content-Security-Policy">` في `dist/renderer/index.html` لتحميل `file://` (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, بلا `unsafe-eval` وبلا أصول خارجية؛ `style-src 'unsafe-inline'` لازمة لمتغيرات `--gym-*` عبر `element.style`).

### ج. واجهة أول تشغيل عربية RTL / إنجليزية LTR
- **قاعدة العرض:** `src/renderer/index.html` (`lang="ar" dir="rtl"` + أيقونة محلية)، خطوط محلية بالكامل `styles/fonts.css` (`@fontsource/cairo` عربي/لاتيني 400/600/700 + `@fontsource/inter` لاتيني 400–700؛ صفر CDN)، `I18nProvider` يضبط `<html lang/dir>`، و`ThemeProvider` يطبّق رموز `--gym-*` عبر `applyThemeToElement` مع `data-theme/mode/density` و`.dark` ودعم حي لـ `prefers-reduced-motion` دون تعديل كائن المظهر الأصلي في مكانه.
- **عدة مكونات رمزية:** `components/ui/{button,inputs,feedback,index}` (`Button`/`Spinner`, `TextInput`/`SelectInput`/`TextareaInput`/`Checkbox`/`Field` بعلامة إلزامية CSS زائفة حتى يبقى الاسم الميسّر نظيفًا، `Card`/`Alert`/`Badge`) — ألوان `--gym-*` فقط وصفر `#hex` في ملفات `.tsx`.
- **منطق النموذج النقي `features/setup/wizard-form.ts`:** يفصل حالة النموذج عن JSX وعن طبقة Domain، ويحوّل النصوص إلى وحدات صحيحة عبر `src/shared/money/decimal.ts` (`BigInt` بلا أرقام عائمة، يدعم الأرقام العربية المشرقية `٠-٩` والفاصل العشري `٫` والآلاف `٬` وحتى 6 منازل لسعر الصرف بالميكرو بينما يبقى Domain `minor.ts` عند كسور العملة 0..3)، مع `bps` للضريبة وتحويل مسارات أخطاء الخادم إلى خطوتها وحقلها.
- **المعالج `FirstRunWizard.tsx` + `steps/Step{Profile,Owner,Finance,Database,Appearance}.tsx`:**
  1. بيانات الجيم والمواعيد والعملة (وسعر صرف صريح إن كانت العملة غير الأساسية) والعطلات.
  2. حساب المالك وتأكيد كلمة المرور وفحص القوة في Main وإقرار فهم مفتاح الاسترداد.
  3. الخزينة والرصيد الافتتاحي ووسائل الدفع والضريبة وخطط اشتراك أولية اختيارية (بلا بيانات وهمية).
  4. مجلد النسخ (مسار نصي يتحقق منه Main) وتشغيل `setup.preflight` وعرض نسخة المخطط وسلامة القاعدة وإقرار التشغيل المحلي فقط.
  5. معاينة حية للمظهر والكثافة واللغة؛ قبل الإرسال تُضيّق إقرارات التأكيد ويُفحص الحمل كاملًا بـ `firstRunPayloadSchema.parse` ثم `setup.complete`.
- **`SetupComplete.tsx`:** يعرض مفتاح الاسترداد **مرة واحدة** مع نسخ للحافظة (وبديل تحديد يدوي عند غياب الحافظة) و`window.print()` بقواعد طباعة، ومسار النسخة الموثّقة وبصمة `data-testid="backup-sha256"` وشارات `integrity_check`/`foreign_key_check`/نسخة المخطط؛ وعند الاستئناف (`recoveryKey: null`) يوضح أن المفتاح صدر سابقًا ولم يُعَد إصداره بدل إظهاره مجددًا.
- **`App.tsx`:** يزامن `info.defaults` المحفوظة (لغة/مظهر/كثافة) مرة واحدة عند أول `ready` دون مسّ معاينة الخطوة 5؛ يعرض `DESKTOP_BRIDGE_UNAVAILABLE` بوضوح إن فُتحت الواجهة خارج Electron؛ ويعرض خطأ إقلاع Main الآمن مع زر «إعادة المحاولة» (`app.retryStartup`). بعد اكتمال الإعداد تظهر `SetupReadyScreen` كحالة انتقالية صريحة حتى ربط تسجيل الدخول والجلسات في P05 (ليست شاشة دخول وهمية).
- **`scripts/generate-icons.ts`:** مولّد محلي نقي بلا شبكة يرسم علامة الجيم من ألوان مظهر `midnight-black` المركزية (RGBA + PNG CRC32/deflate) بمقاسات `16..512` وملف `build/icons/icon.ico` متعدد الصور (7 مقاسات) وأيقونة `src/renderer/public/app-icon.png`، ويربط `build/icons/icon.png` بنافذة Electron.

## 2. الملفات الجديدة والمعدلة والمحذوفة

- **ملفات جديدة (هذه المرحلة):**
  - مشترك: `src/shared/{setup/wizard.ts, backup/manifest.ts, money/decimal.ts, i18n/messages.ts, ipc/contracts.ts, ipc/types.ts, security/csp.ts, security/csp.json}`.
  - تطبيق/بنية تحتية: `src/application/bootstrap/bootstrap-service.ts`, `src/infrastructure/backup/backup-service.ts`.
  - سطح المكتب: `src/main/{index.ts, window-security.ts, service-container.ts, ipc/router.ts, ipc/contracts-internal.ts}`, `src/preload/index.ts`, `scripts/{build-preload.mts, generate-icons.ts}`, `build/icons/*` (مولّدة حتميًا، ~34 KB)، `src/renderer/public/app-icon.png`.
  - واجهة: `src/renderer/index.html`, `src/renderer/src/{main.tsx, App.tsx, env.d.ts}`, `styles/{fonts.css, index.css (قواعد الأنماط والحركة والطباعة)}`, `lib/{cn.ts, bridge.ts}`, `i18n/I18nProvider.tsx`, `theme/ThemeProvider.tsx`, `components/ui/*`, `features/setup/*`.
  - اختبارات: `tests/backup/backup-service.test.ts`, `tests/integration/{first-run-wizard.test.ts, main-services.test.ts}`, `tests/security/ipc-and-shell.test.ts`, `tests/setup-ui.ts`, `tests/ui/{wizard-form.test.ts, theme-provider.test.tsx, first-run-wizard.test.tsx, app-shell.test.tsx}`.
- **ملفات معدلة:** `package.json` (`build:main`, `build:renderer`, `icons`, `test:all`), `package-lock.json`, `tsconfig.web.json` (`baseUrl` + مسارات `@shared/*`, `@renderer/*`), `vite.config.mts` (`manualChunks` دالة لـ Rolldown، `sourcemap: false` للإنتاج، حقن CSP من JSON), `vitest.ui.config.mts` (كان مضافًا مع تهيئة UI وأصبح مستخدمًا فعليًا الآن), `src/domain/money/minor.ts` (يفوّض التحليل النصي إلى `shared/money/decimal.ts`), `src/application/business-rules.ts` (`applyValueInTx`), `src/db/seed.ts` (`seedSystemData(tx: DbOrTx)`).
- **ملفات محذوفة:** لا ملفات مصدرية محذوفة. أُزيلت خرائط `.map` من ناتج الإنتاج `dist/renderer/assets` بتعطيل `sourcemap` في الإنتاج فقط (تبقى في خادم التطوير) لأن محوّل `@tailwindcss/vite` مع Rolldown لا يولّد خريطة CSS صحيحة.

## 3. الجداول الجديدة أو المعدلة

- **لا تغيير في مخطط SQLite في P04:** بقي المخطط عند **v3** دون أي تعديل في بصمات `0001..0003` (`f05b7c21…`, `eebf5719…`, `2fe9804d…`)؛ **94 جدولًا STRICT** (99 مع ظلال FTS)، **295 فهرسًا**، **40 Trigger**.
- **الجداول المقروءة/المكتوبة بواسطة P04:** `gym_profile`, `currencies`, `exchange_rates` (عند عملة غير أساسية), `users`, `roles`, `user_roles`, `cashboxes`, `cash_transactions`, `sequences`, `payment_methods`, `income_categories`, `expense_categories`, `membership_plans`, `app_settings` (`system.locale`, `system.theme_key`, `system.density`, `system.setup_step`, `system.first_backup_id`), `business_rule_versions` / سياسة المحاسبة، `backup_records`, `audit_logs`, `schema_migrations` (قراءة وتحقق وترحيل عند الحاجة).

## 4. الاختبارات التي نُفّذت ونتائجها الفعلية

### اختبارات P04 الجديدة (19 Node + 9 UI = 28 اختبارًا)
- `tests/backup/backup-service.test.ts` **(4/4):** إنشاء نسخة موثّقة + sidecar + منع مجلد القاعدة نفسه؛ كشف العبث بالملف/البصمة؛ بقاء النسخة الموثّقة السابقة عند فشل لاحق وتسجيل خطأ منقّح؛ `latestVerified` لا يعيد نسخة فاشلة أو مفقودة.
- `tests/integration/first-run-wizard.test.ts` **(3/3):** رفض عملة أجنبية بلا سعر صرف صريح دون بقاء مستخدمين؛ إتمام الخطوات الخمس ذريًا مع Argon2id فقط للأسرار وقيد افتتاحي غير تشغيلي وترقيم `TX-000001` ونسخة أولى موثّقة؛ الاستئناف بعد بقاء `setup_completed_at = NULL` دون تكرار المالك/الخزينة/القيد ومع `recoveryKey: null` و`recoveryKeyAlreadyIssued: true`.
- `tests/integration/main-services.test.ts` **(4/4):** إقلاع نظيف + `getBootstrap` بكتالوج أساسي فقط (`users=0`, `members=0`, 9 مظاهر)؛ قاعدة v2 مأهولة بمستخدم تُنسخ `pre_migration` وتُتحقَّق **قبل** الترقية إلى v3 (اللقطة v2 وفيها `u-pre-mig`، والحية v3 وفيها المستخدم نفسه)؛ إجهاض الترقية وبقاء القاعدة عند v2 عندما يتعذّر النسخ الآمن؛ بقاء خطأ الإقلاع ظاهرًا ومنع أوامر البيانات ثم التعافي بـ `app.retryStartup` بعد تصحيح مسار النسخ.
- `tests/security/ipc-and-shell.test.ts` **(8/8):** رفض الأوامر غير المسموحة وخصائص Prototype والمظاريف المعيبة؛ Zod لكل أمر + رفض الحقول الزائدة + حد المليون محرف؛ تنقيح SQL/أسرار/stack من الأخطاء غير المتوقعة؛ رفض `senderFrame.url` غير الموثوق قبل التنفيذ؛ ثقة ملف Renderer المحدد فقط أو loopback dev؛ منع `window.open` والتنقل الخارجي + رؤوس CSP + اشتقاق منفذ loopback ورفض المضيف الخارجي؛ أرقام عربية مشرقية `٢٬٥٠٠٫٧٥` → `250075` ودقة `KWD` (3) ورفض كسر زائد؛ صحة ترويسات PNG الثمانية وبنية ICO (7 صور، 256 ممثّلة بـ `0`).
- `tests/ui/wizard-form.test.ts` **(2/2):** تحويلات `minor`/`bps`/`micros` الدقيقة (EGP بمنزلتين، KWD بثلاث، `0.006417` → `6417` micros، العطلات العربية الفاصلة)، ورفض كسر زائد على EGP وعدم تطابق تأكيد كلمة المرور.
- `tests/ui/theme-provider.test.tsx` **(1/1):** تطبيق `--gym-*` و`data-theme/mode/density` و`.dark` والتبديل إلى `light-professional` و`compact` والتبديل `ar/RTL` ↔ `en/LTR`.
- `tests/ui/first-run-wizard.test.tsx` **(3/3):** مسار كامل من 5 خطوات بـ `window.gym` وهمي يشغّل مخططات Zod الحقيقية (حجب الحقول الفارغة، كلمة مرور شائعة، إقرار القاعدة المحلية)، preflight في الخطوة 4، معاينة `light-professional` والتبديل إلى الإنجليزية، ثم التحقق من الحمل المرسل (`openingBalanceMinor: 250075`, `defaultTaxBps: 1400`, `priceMinor: 80000`) وعرض مفتاح الاسترداد مرة واحدة والنسخ للحافظة وبصمة النسخة؛ ظهور `BACKUP_FAILED` على الخطوة 4 دون ادعاء الاكتمال؛ إشعار الاستئناف `pendingFirstBackup`.
- `tests/ui/app-shell.test.tsx` **(3/3):** الفشل المغلق عند غياب `window.gym` مع `DESKTOP_BRIDGE_UNAVAILABLE`؛ خطأ إقلاع Main (`INTEGRITY_ERROR`) ثم زر «إعادة المحاولة» يستدعي `app.retryStartup` ويعرض المعالج ويطبّق التفضيلات المحفوظة (`en`, `ltr`, `light-professional`, `compact`)؛ وعدم إعادة عرض/نسخ مفتاح الاسترداد عند `recoveryKeyAlreadyIssued`.

### ملخص البوابة الكاملة (2026-12-09)
| الفحص | النتيجة الفعلية |
|---|---|
| `npm run typecheck` (`tsconfig.node` + `tsconfig.web`) | **PASS — 0 أخطاء** |
| `npm test` (Node: unit + security + db + backup + integration) | **PASS — 14 ملفًا / 80 اختبارًا** (11.45s) |
| `npm run test:ui` (jsdom + Testing Library) | **PASS — 4 ملفات / 9 اختبارات** (8.60s) |
| **الإجمالي (`npm run test:all`)** | **18 ملفًا / 89 اختبارًا ناجحًا — 0 فاشل** |
| `npm run verify:migrations` | `ok: true`, SQLite `3.51.3`, `latestVersion: 3`, `packagedChecksumsVerified: 3`, `94 STRICT / 99 tables`, `295 indexes`, `40 triggers`, `integrityOk: true`, `foreignKeysOk: true`, `quickCheckMs: 1.52`, `fullCheckMs: 1.88`, `elapsedMs: 144.52` |
| `npm run db:check` | **PASS** — `Verified 3 migrations (92 STRICT tables, 199 indexes in 0001)` |
| `npm run tokens` (ضمن `build:renderer`) | **PASS** — 9/9 مظاهر بلا مشاكل تباين |
| `npm run build` (`icons` + `build:main` + `build:renderer`) | **PASS (exit 0) بلا تحذيرات**؛ `dist/main/preload.cjs` = `765,237 B` والاستيراد الخارجي الوحيد `require("electron")`؛ `index-*.css` `108.44 kB` (gzip `17.60 kB`)، `index-*.js` `201.19 kB` (gzip `60.48 kB`)، `vendor-*.js` `218.17 kB` (gzip `68.12 kB`) + 10 ملفات خطوط `woff2` محلية؛ `<meta>` CSP موجودة مرة واحدة في `dist/renderer/index.html`؛ `dist/main/src/shared/security/csp.json` منسوخ |
| فحص `#hex` في `src/renderer/src/**/*.tsx` | **0 مطابقات** (مؤكد أيضًا في `tests/unit/themes.test.ts`) |
| فحص `TODO` / `FIXME` / `HACK` في `src` و`scripts` | **0 مطابقات** |

> ملاحظة منهجية: أُعيد تشغيل `tsc` وVitest بـ `set -o pipefail` وبرموز خروج مسجّلة صراحة، بعد أن تبيّن أن سلاسل `tsc ... | tail` السابقة قد تعيد كود خروج `tail` (`0`) رغم فشل `tsc`.

## 5. الأخطاء المكتشفة والإصلاحات

- **`B-P04-01` (أُصلح):** `wizardPlanSchema` كان يفحص شروط النوع قبل تعبئة `PLAN_KIND_PRESET_TERMS`؛ حُوّل إلى `.transform(...)` ثم `.superRefine(...)`.
- **`B-P04-02` (أُصلح):** الاستئناف كان يقبل تعديلات أوسع على اللقطة المحفوظة؛ حُصر في بادئات `inc-cust-*`/`exp-cust-*` الخاصة بالإعداد، وأُسقط `expectedVersion: 1` المتكرر على `accounting.policy`، ورُفض تغيير الرصيد الافتتاحي بعد ترحيله.
- **`B-P04-03` (أُصلح):** `seedSystemData` يقبل الآن `DbOrTx` ليُستدعى داخل معاملة واحدة أثناء التهيئة والاستئناف.
- **`B-P04-04` (أُصلح):** `scaleForFractionDigits` المشترك حدّ الكسور عند 3 منازل فرفض `nonBaseExchangeRateMicros` ذا الـ 6 منازل (`0.006417`)؛ وسّع المشترك إلى `0..6` مع بقاء كسور العملة في Domain `minor.ts` عند `0..3`.
- **`B-P04-05` (أُصلح):** فشل `bootstrapMain` كان يستدعي `app.exit(1)` بعد السجل فقط (اختفاء صامت)؛ أُضيفت واجهة `createResilientCommandHandlers` وأمر `app.retryStartup` وشاشة خطأ آمنة قابلة لإعادة المحاولة مع منع أوامر البيانات أثناء التعطّل.
- **`B-P04-06` (أُصلح):** `App` لم يكن يطبّق `info.defaults` المحفوظة على المزوّدات الخارجية (فتظهر حالة اختيار المظهر/اللغة مختلفة عن القاعدة عند الاستئناف)، و`ThemeProvider` كان يعدّل `base.appearance` في مكانه؛ أُضيفت مزامنة لمرة واحدة عند أول `ready` وأصبح التعديل نسخًا غير مُغيِّر للكائن.
- **`B-P04-07` (أُصلح):** Electron 45 `webRequest.onHeadersReceived` متعدد التواقيع رفض `SessionLike` المكتوب يدويًا (TS2345)؛ استُخدم `Pick<Session, 'webRequest'>` و`Pick<WebContents, ...>` نوعيًا فقط.
- **`B-P04-08` (أُصلح):** Vite 8 / Rolldown يشترط أن تكون `output.manualChunks` دالة لا كائنًا، و`I18nProvider` وسّع `dir` إلى `string` (TS2322)، و`tsconfig.web.json` افتقد مسارات `@shared/*`/`@renderer/*`؛ صُحّحت الثلاثة.
- **`W-P04-09` (أُصلح):** تحذير محمّل Vite `ESM syntax in a file loaded as CommonJS` عند استيراد `csp.ts` من `vite.config.mts`؛ نُقلت التوجيهات إلى `csp.json` كمصدر وحيد يقرأه الطرفان فاختفى التحذير دون تغيير `"type": "commonjs"`. وتحذير `[SOURCEMAP_BROKEN]` من `@tailwindcss/vite` عولج بتعطيل خرائط الإنتاج مع إبقائها في التطوير.
- **`T-P04-10` (تحسين قابلية الوصول والاختبار):** نقل نجمة الإلزام `*` من داخل نص `<label>` إلى `::after` زائف، وإضافة `aria-label` ثنائي اللغة لبطاقات اختيار المظهر، وتحديد `level: 2` في استعلامات عناوين خطوات المعالج لتمييزها عن عناوين البطاقات الفرعية `<h3>`.

## 6. المتبقي والمؤجّل وفق الخطة (ليس مُنجَزًا ولا مُعلَنًا كناجح)

- **P05 — الدخول والجلسات وRBAC:** خدمة الجلسات (رمز 256-bit وبصمة SHA-256 وانتهاء خمول مقابل انتهاء مطلق وخنق محاولات الدخول واسترداد المالك بمفتاح يُلغى فور استخدامه)، سجل دخول/خروج، فرض الصلاحيات في الخدمة وIPC، شاشة تسجيل الدخول وإدارة المستخدمين وهيكل التطبيق الكامل بدل `SetupReadyScreen` الانتقالية، وسجل الإعدادات.
- **P15 — مركز النسخ والاستعادة:** أُنجز مسار الاستعادة من واجهة النسخ للمالك: إعادة تحقق وبصمة، كلمة مرور حالية وعبارة تأكيد، نسخة `pre_restore` مثبّتة، ملف مرحلي وفحوص SQLite، استبدال قاعدة البيانات مع rollback عند الفشل، تسجيل `restore_records` وسجل التدقيق، ثم إعادة تشغيل التطبيق. يغطيه اختبار تكاملي من البداية للنهاية. يبقى استيراد ملفات خارجية وتهذيب GFS الفعلي (`planGfsRetention` موجود ومختبر كدالة نقية فقط) غير منفذين؛ لا يثبت الاختبار الآلي دورة الاستعادة على Windows فعلي.
- **P16–P19 وأدوات مساندة:** `scripts/{dev-electron.mjs, bench-10k.ts}`, `electron-builder.yml`, `knip.json`, `scripts/windows/*`, سير عمل `windows-latest`, و`README.md`/أدلة المستخدم؛ تدقيق `knip` لم يُشغَّل بعد لغياب `knip.json`.
- **حواجز بيئية غير متغيرة:**
  - **`E-0001`:** تنزيل ثنائيات Electron من CDN إصدارات GitHub محجوب في هذه البيئة (`node_modules/electron/dist/electron` غير موجود)؛ لذلك **لم يُشغَّل Electron فعليًا** واختُبرت حدود Main/Preload/IPC/CSP بالبناء والاختبارات المعزولة وjsdom فقط.
  - **`E-0002`:** لا يوجد Windows / Wine / `makensis` / Xvfb هنا؛ بناء `Setup.exe` (P18) وبروتوكول التثبيت/الترقية/الإزالة مع حفظ البيانات/إعادة التثبيت (P19) والطباعة الفيزيائية **غير منفّذة هنا** ولن تُوسم ناجحة إلا على مضيف Windows فعلي.

## 7. قرار الانتقال للمرحلة التالية

**ناجح (PASS لمعايير P04 البرمجية والاختبارية) — انتقال إلى PHASE 05.** تحقّق إنشاء الجيم + Owner + المالية الافتتاحية + الترحيل/الفحص + أول نسخة موثّقة + المظهر ضمن تدفّق ذري بلا كلمة مرور ثابتة وبلا بيانات تجريبية، مع 89/89 اختبارًا ناجحًا وفحص أنواع وبناء نظيفين؛ مع بقاء التحقق الحي داخل Electron وعلى Windows مشروطًا برفع `E-0001`/`E-0002`، وعدم استبدال `SetupReadyScreen` إلا بخدمة جلسات ودخول حقيقية في P05.
