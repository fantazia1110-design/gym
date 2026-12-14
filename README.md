# GYMORA | جيمورا — نظام إدارة النوادي الرياضية

تطبيق سطح مكتب لإدارة النوادي الرياضية، بواجهة **عربية RTL / إنجليزية LTR** مبنية على Electron + React + TypeScript + Tailwind v4، وقاعدة بيانات **SQLite (`node:sqlite` + Drizzle ORM)** بجداول `STRICT` ومعاملات ذرّية وسجل تدقيق متسلسل الهاش ونسخ احتياطية موثّقة بـ SHA‑256.

> **حالة التسليم الحالية (2026-12-10):** المراحل **P00–P04 ناجحة وموثّقة** في `docs/phases/`. نواة **P05** للدخول والجلسات واسترداد المالك مضافة ومختبرة، وباقي P05 ثم P06–P19 قيد التنفيذ وفق `docs/architecture/EXECUTION-PLAN.md`. الواجهة مبسّطة حاليًا بسطوح مصمتة هادئة، معالج أحادي العمود بإظهار تدريجي للحقول الاختيارية، دخول مركزي مباشر، وشاشة رئيسية بلا شريط جانبي؛ وقد فُحصت بلقطات وقياسات Chromium حقيقي (انظر `docs/reports/browser-preview.md`). لم يُبنَ `Setup.exe` ولم يُختبر التثبيت على Windows بعد بسبب حواجز البيئة الموثّقة أدناه.

---

## التشغيل السريع

### المتطلبات
- **Node.js `>= 22.16.0`** (يستخدم `node:sqlite` المدمج — لا حاجة لتجميع `better-sqlite3` أو Visual Studio Build Tools).
- **npm `>= 10`**.
- لبناء حزمة Windows الفعلية لاحقًا: مضيف **Windows 10/11 x64** (أو `windows-latest`) يسمح بتنزيل ثنائيات Electron وNSIS.

### التثبيت والفحص والبناء
```bash
npm ci
npm run typecheck        # فحص Node (Main/Preload/Domain/Application/Scripts) + فحص Web (Renderer)
npm run test:all         # جميع اختبارات Node + واجهة jsdom (113/113 ناجحة حاليًا: 94 Node + 19 UI)
npm run verify:migrations
npm run db:check
npm run build            # icons -> tokens -> Main + preload.cjs المُحزَّم -> Renderer بـ CSP محلي
```

### تجربة فورية في المتصفح (بنفس خدمات Main وSQLite الفعلية)
عند غياب ثنائي Electron أو الرغبة في تجربة سريعة من المتصفح:
```bash
npm run preview:browser
# ثم افتح http://localhost:7000
# الويب وElectron يستخدمان المنفذ 7000؛ شغّل وضعًا واحدًا في كل مرة.
```
- تشغّل نفس واجهة Renderer مع `createMainServices` و`dispatchIpcCommand` الحقيقيين (SQLite + Argon2id + مفتاح استرداد لمرة واحدة + نسخ موثّقة على القرص).
- كل بيانات التجربة معزولة في **`.tmp/browser-preview/`** (مستثناة من Git)، وتظهر الواجهة بدون شريط تجربة أو أدوات تطوير.
- جسر المتصفح مفعّل **في وضع التطوير فقط** ويُستبعَد تمامًا من حزمة الإنتاج؛ بدون `window.gym` يفشل الإنتاج مغلقًا برسالة `DESKTOP_BRIDGE_UNAVAILABLE`.
- التفاصيل وضوابط العزل: [`docs/reports/browser-preview.md`](docs/reports/browser-preview.md).

### وضع التطوير مع Electron (عند توفر ثنائي Electron)
```bash
npm run dev              # يتطلب scripts/dev-electron.mjs (ضمن أدوات P17/P18 القادمة) أو تشغيل build ثم electron .
npm run build
npx electron .           # بعد توفر ثنائي Electron على مضيف يسمح بتنزيله
```

---

## ما الذي يعمل الآن؟

| النطاق | الحالة | التحقق |
|---|---|---|
| **P00–P01** البيئة، العقود، الصلاحيات (>130 صلاحية / 8 أدوار / 22 وحدة)، المسارات المحلية الآمنة | ناجح | `docs/phases/PHASE-00.md`, `PHASE-01.md` |
| **P02** نظام التصميم المركزي: 9 مظاهر مضبوطة التباين (+ `--gym-primary-text` للنص الصغير وفحص تباين الشارات الدلالية)، سطوح مصمتة هادئة بلا زجاج/شبكة/تدرجات أزرار، مكوّن `Disclosure` للإظهار التدريجي، خطوط Cairo/Inter محلية، كثافات، حركة مخفّضة، بلا `#hex` في `.tsx` | ناجح (+ إصلاح `B-P02-04` وملحق التبسيط البصري) | `npm run tokens` + `docs/phases/PHASE-02.md` |
| **P03** قاعدة البيانات v3: 94 جدولًا `STRICT` (99 مع FTS)، 295 فهرسًا، 40 Trigger عدم تعديل/عكس، FTS5 عربي/هاتف، ترحيلات ببصمات SHA‑256 | ناجح | `docs/phases/PHASE-03.md`, `docs/reports/database-test-report.md` |
| نواة Domain/Security: أموال صحيحة `minor`/`bps`/أكبر باقٍ، اشتراكات وحضور وتسعير ومخزون ورواتب وGFS وOutbox، Argon2id (`19456/2/1`) + `parseOptions` rehash، مفاتيح استرداد Base32، RBAC مع تغلّب `deny`، تدقيق متسلسل، Idempotency، ترقيم | مختبَر | `tests/unit`, `tests/security`, `tests/db` |
| **P04** معالج أول تشغيل (5 خطوات أحادية العمود؛ المطلوب أولًا والاختياري في أقسام قابلة للطي تفتح تلقائيًا عند وجود قيمة أو خطأ) + Owner + رصيد افتتاحي غير تشغيلي + preflight + أول نسخة `first_run` موثّقة قبل إعلان الاكتمال + مفتاح الاسترداد أولًا + استئناف آمن + نسخة `pre_migration` قبل ترقية قاعدة مأهولة + تعافٍ ظاهر عبر `app.retryStartup` | ناجح | `docs/phases/PHASE-04.md` (4 Node/Integration suites + UI + تدقيق Chromium) |
| عمود سطح المكتب: `BrowserWindow` مقوّى (`sandbox`, `contextIsolation`)، Preload مُحزَّم بـ `electron` فقط خارجيًا، IPC مسموح بـ Zod وحد مليون محرف وتنقيح الأخطاء وفحص `senderFrame.url`، CSP واحد (`csp.json`) لرؤوس التطوير و`<meta>` الإنتاج، خطوط وأيقونات محلية | مبني ومختبر | `npm run build`, `tests/security/ipc-and-shell.test.ts` |
| **P05 (جزئي)** تسجيل دخول/خروج، خنق وقفل مؤقت للمحاولات، رمز جلسة 256-bit يُخزَّن هاشه فقط، قفل خمول قابل للفتح مقابل انتهاء مطلق، قفل/فتح يدوي، استرداد مالك لمرة واحدة مع تدوير المفتاح وإبطال الجلسات، فرض RBAC على `backups.list/create/verify`، وشاشة تشغيل أولية بالنسخ الفعلية | منجَز جزئيًا | `tests/security/auth-service.test.ts`, `tests/ui/auth-flow.test.tsx` |
| **P05 (متبقٍ)** إدارة المستخدمين والأدوار من الواجهة، سجل الدخول/الخروج المعروض، أحداث `session:locked` الفورية، سجل الإعدادات | قادم | لم يُغلق بعد |
| **P06–P14** الأعضاء والاشتراكات، الحضور والباركود، المدربون وPT والحصص، المالية والخزينة والفواتير، POS والمخزون، HR واللياقة والصيانة، التقارير والبحث، الإشعارات وWhatsApp، مركز التحكم | قادم | `docs/architecture/EXECUTION-PLAN.md` |
| **P15** الاستعادة الكاملة (`pre_restore` + استبدال ذري + `reopen` + فحص لاحق)، تنفيذ تهذيب GFS، النسخ المجدول/عند الإغلاق، منتقي مجلد النسخ الأصلي | قادم | دالة `planGfsRetention` النقية مختبرة فقط |
| **P16–P19** اختبار 10,000 عميل وOffline، تدقيق `knip`/الأداء، `electron-builder.yml`/NSIS/`Setup.exe`، بروتوكول التثبيت/الترقية/الإزالة على Windows | لم يُنفَّذ بعد | محجوب جزئيًا بـ `E-0001` / `E-0002` |

---

## البنية المختصرة

```text
src/
  shared/          عقود IPC وZod، الصلاحيات والوحدات، رموز التصميم، معالج الإعداد، CSP (csp.json)، تحليل عشري BigInt، i18n
  domain/          حسابات نقية (أموال/تواريخ/اشتراكات/حضور/تسعير/مخزون/رواتب/GFS/Outbox) وتطبيع النص العربي
  security/        Argon2id، مفاتيح الاسترداد، RBAC، التدقيق المتسلسل، Idempotency، الترقيم، Canonical JSON وإخفاء الأسرار
  application/     ServiceRuntime، قواعد العمل ذات الإصدارات، BootstrapService (P04)، AuthService (P05 core)، فهرسة البحث
  infrastructure/  BackupService (Online Backup + fsync + rename ذري + sidecar + فحص كامل + إعادة فحص)
  db/              مخطط Drizzle (8 ملفات)، محوّل node:sqlite المتزامن مع SAVEPOINT، المهاجر، العميل، البذر الأساسي
  main/            مدخل Electron، تقوية النافذة، المسارات المحلية، موزّع IPC، تجميع الخدمات وحواجز بدء التشغيل
  preload/         جسر window.gym فقط (يُحزَم إلى dist/main/preload.cjs)
  renderer/        واجهة React: المعالج، الدخول/الاسترداد/القفل، شاشة التشغيل الأولية، المزوّدات، مكونات UI الرمزية
migrations/        0001..0003.sql + manifest.json (بصمات مقفلة) + لقطات drizzle-kit
scripts/           build-tokens, generate-icons, prepare-migrations, verify-migrations, build-preload, dev-preview
docs/              قرارات المعمارية، خطة التنفيذ، تقارير بوابات المراحل والتقارير الفنية
tests/             unit / db / security / backup / integration / offline / ui (jsdom)
```

## نشر تحديثات Windows للمستخدمين

أُضيفت قناة تحديث عامة عبر GitHub Releases: بعد رفع رقم الإصدار في `package.json` ووسم مطابق (`vX.Y.Z`) إلى GitHub، ينشر GitHub Actions مُثبّت Windows وبيانات `latest.yml`. يستطيع مستخدمو التطبيق المثبّت فحص الإصدار وتنزيله وتثبيته من **الإعدادات ← تحديث التطبيق**. لا تُرفع بيانات النادي أو النسخ الاحتياطية. خطوات النشر وملاحظات التوقيع الرقمي في [`docs/app-updates.md`](docs/app-updates.md).

## مبادئ ثابتة
- **لا أرقام عائمة للمال:** وحدات صحيحة `minor` و`bps` وأسعار صرف `micros`، والتحليل النصي عبر `BigInt` يدعم الأرقام العربية المشرقية.
- **لا بيانات وهمية ولا كلمات مرور ثابتة:** البذر أساسي فقط (أدوار/صلاحيات/عملات/فئات/قواعد/مظاهر)، ولا يُفعَّل سعر صرف أجنبي دون قيمة صريحة.
- **القيود المالية والمخزونية والتدقيق إلحاقية (Append-only):** التصحيح بقيود عكسية موثّقة تحرسها Triggers.
- **القاعدة الحية محلية فقط:** داخل `%APPDATA%/GymManagementSystem` (أو `GYM_DATA_DIR`)؛ تُرفض مشاركات UNC/الشبكة ومجلد التثبيت القابل للاستبدال أثناء الترقية. النسخ الافتراضية في `~/GymManagementBackups` (أو `GYM_BACKUP_DIR`) منفصلة عن مجلد القاعدة الحية.
- **لا زر بلا أمر خلفي:** كل إجراء ظاهر في الواجهة الحالية موصول بخدمة فعلية ومسجّل في التدقيق حيث يلزم؛ الوحدات غير الجاهزة تُذكَر كنص خطة لا كأزرار صامتة.

## موانع بيئية موثّقة (غير مخفاة)
- **`E-0001`:** في بيئة Linux السحابية المقيّدة المستخدمة للتطوير هنا، تُحجَب شبكات CDN الخاصة بإصدارات Electron على GitHub، فلا يوجد `node_modules/electron/dist/electron` لتشغيل نافذة Electron فعلية. يعمل البناء (`build:main`/`build:renderer`) وكل اختبارات المنطق وIPC/CSP والواجهة، لكن تشغيل النافذة الأصلية يحتاج مضيفًا يسمح بتنزيل الثنائي.
- **`E-0002`:** لا تتوفر في تلك البيئة نواة Windows أو Wine أو `makensis` أو Xvfb أو طابعة فعلية؛ لذلك توليد `Setup.exe` (P18) وبروتوكول التثبيت/الترقية/الإزالة مع حفظ البيانات/إعادة التثبيت (P19) والطباعة الفيزيائية تتطلب جهاز/مشغّل **Windows 10/11 x64** ولن تُوسَم ناجحة قبل تنفيذها هناك.
