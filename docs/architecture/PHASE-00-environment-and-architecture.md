# PHASE 0 — فحص بيئة العمل وتثبيت المعمارية

**التاريخ:** 2026-12-09 (UTC)
**الفرع:** `arena/16c19949-gym` (Base: `a3f0b4731fe3c07a5ffbac50dee9680ab311ecbf`)
**المشروع:** GYM MANAGEMENT SYSTEM — Windows 10/11 x64 · Offline First · Single Branch

---

## 1. نتيجة فحص البيئة الفعلية

| البند | القيمة المقاسة / المرصودة | الأثر على التنفيذ |
|---|---|---|
| نظام الحاوية | Debian GNU/Linux 12 (bookworm), `x86_64`, Kernel `6.1.158+` | لا يوجد Windows حقيقي داخل الحاوية |
| الموارد | 2 vCPU · RAM 3.8 GiB · Swap 0 · قرص 21 GB (متاح ~20 GB) | يُوثَّق في تقرير أداء 10,000 عميل كجهاز القياس الفعلي |
| Node / npm | Node `v22.22.3` · npm `10.9.8` | `node:sqlite` متاح مع `DatabaseSync`, `StatementSync`, `backup`, `ENABLE_FTS5=1` |
| أدوات البناء | `python3`, `gcc`, `g++`, `make`, `ld` متاحة | اختيرت حزم N-API جاهزة لتفادي `node-gyp` عند تجهيز Windows |
| GitHub / npm | `registry.npmjs.org`, `api.github.com`, `github.com`, `codeload.github.com` تعمل | تثبيت 679 حزمة نجح فعليًا (~55s) |
| ثنائيات Release على GitHub | إعادة التوجيه إلى `release-assets.githubusercontent.com` / `objects.githubusercontent.com` تفشل (`SSL_ERROR_SYSCALL` / `EOF`) | **مانع بيئي موثّق:** لا يمكن تنزيل `electron-v45.7.0-win32-x64.zip` أو `nsis-*.7z` داخل هذه الحاوية |
| Wine / NSIS / X server | غير مثبتة ولا مصدر حزم نظام مسموح به | لا يمكن تشغيل إطار Electron رسومي أو تثبيت NSIS على Windows هنا |
| `@node-rs/argon2` | `2.2.2` يعمل فعليًا على Linux x64، ويتوفر له `@node-rs/argon2-win32-x64-msvc` | تحقق فعلي من `$argon2id$v=19$m=19456,t=2,p=1$...` (صحيحة=true، خاطئة=false) |
| `node:sqlite` `backup()` | اختبار عملي: نسخ قاعدة WAL إلى ملف ثانٍ ثم قراءة الصفوف و`PRAGMA integrity_check = ok` | يُستخدم SQLite Online Backup API حقيقيًا |

### قاعدة الصدق في التقارير
- كل اختبار يُنفَّذ هنا يُسجَّل برقمه وزمنه ونتيجته الفعلية في `docs/reports/` و`docs/phases/`.
- توليد `Gym-Management-Setup.exe` وتثبيته/تحديثه/إزالته على Windows 10/11 x64، وتشغيل النافذة الرسومية لـ Electron، والطباعة على طابعة حرارية/A4 فعلية: **لا تُوصَف بأنها Passed هنا**؛ بل تُسلَّم مع حزمة بناء NSIS كاملة وسكربت تحقق آلي على Windows (`scripts/windows/Verify-WindowsInstaller.ps1`) ومسار CI (`windows-latest`)، وتُصنَّف في جدول القبول بوضوح إلى أن تُنفَّذ على جهاز Windows.

---

## 2. القرارات الثابتة المعتمدة

- فرع واحد (Single Branch)، جهاز Windows واحد وقاعدة SQLite محلية مستقلة.
- **ممنوع** فتح ملف SQLite عبر مجلد شبكة مشترك بين أجهزة متعددة.
- التوسع المستقبلي لعدة أجهزة (موثق في ADR-007): خادم محلي داخل الفرع (API + PostgreSQL أو SQLite خلف خادم واحد يملك الاتصال حصريًا) دون تغيير عقود طبقة التطبيق أو الإضرار بالنسخة المستقلة.
- لا تطبيق أعضاء ولا تطبيق مدربين؛ كل الوظائف الإدارية داخل تطبيق سطح المكتب.
- العربية RTL افتراضيًا، والإنجليزية LTR؛ العملة الافتراضية EGP مع جدول عملات ودقة كسور لكل عملة.
- لا بيانات تجريبية في قاعدة الإنتاج؛ البيانات الاصطناعية تُنشأ حصرًا في مسار اختبار معزول عبر `GYM_DATA_DIR` المؤقت.

---

## 3. المعمارية — Modular Monolith

```text
React Renderer (Presentation)
  └─ window.gymApi.invoke(command, payload)        [Preload: contextBridge, sandboxed, no Node]
       └─ IPC Dispatcher (Main)                     [Allowlist + Zod + Session + Rate-limit]
            └─ Application Services                 [Use cases · RBAC · Audit · Idempotency · Tx]
                 ├─ Domain Layer                    [Pure rules: money, dates, freezes, refunds, POS, GFS]
                 ├─ Security Layer                  [Argon2id, sessions, lockout, RBAC, safeStorage]
                 ├─ Reporting Layer                 [Query catalog, comparison, grouping, print templates]
                 ├─ Integration Layer               [WhatsApp Cloud API outbox (online-only sender)]
                 ├─ Infrastructure Layer            [Backup/Restore, files, exporters, diagnostics, scheduler]
                 └─ Database Layer                  [Drizzle ORM + node:sqlite + numbered SQL migrations]
```

### حدود إلزامية بين الطبقات
1. `src/renderer` لا يستورد `electron` أو `node:*` أو `src/db`؛ يتعامل فقط مع عقود `src/shared` عبر `window.gymApi`.
2. `src/domain` دوال نقية بلا DB أو Electron أو واجهة؛ كل حسابات المال والتواريخ والسياسات تُكتب مرة واحدة هنا.
3. `src/db` يُستدعى من `src/application` / `src/infrastructure` / `src/reporting` فقط؛ كل كتابة مالية داخل Transaction واحدة.
4. كل أمر حساس يمر عبر: `requirePermission(actor, permission)` داخل الخدمة (وليس إخفاء زر فقط) + `audit()` + `idempotent()` عند وجود أثر مالي/مخزني.
5. `audit_logs` و`sessions` وقيود الخزينة المرحلة محمية بـ Triggers تمنع `UPDATE/DELETE` الصامت؛ التصحيح بقيد عكسي مرتبط `reverses_id` مع سبب وصلاحية.

---

## 4. سجل القرارات المعمارية (ADRs)

### ADR-001 — SQLite عبر `node:sqlite` مع محوّل Drizzle متوافق
- **السياق:** `better-sqlite3` يتطلب ثنائية مطابقة لـ ABI الخاص بـ Electron أو إعادة بناء برؤوس من `electronjs.org` (غير مسموح شبكيًا هنا وقد يفشل على أجهزة البناء).
- **القرار:** استخدام `DatabaseSync` و`backup` من `node:sqlite` (مدمج في Node ≥22.16 وElectron 45) خلف محوّل `src/db/drizzle-node-sqlite.ts` يطبق واجهة `SQLiteSession` / `SQLitePreparedQuery` من `drizzle-orm/sqlite-core` (بما فيها `setReturnArrays` لصفوف `values/raw`، و`BEGIN IMMEDIATE` و`SAVEPOINT` للمعاملات المتداخلة).
- **مبرر التوافق مع المتطلب:** SQLite حقيقي + Drizzle ORM لإدارة المخطط والاستعلامات + Online Backup API رسمي (`backup()` يغلّف `sqlite3_backup_*`)، بدون أي اعتماد native لقاعدة البيانات داخل `app.asar`.
- **التحقق:** اختبارات `tests/db` تغطي الاستعلامات، المعاملات المتداخلة، القيود، الفهارس، FTS5، والترحيلات.

### ADR-002 — كلمات المرور والاسترداد والجلسات
- Argon2id عبر `@node-rs/argon2` (`memoryCost=19456 KiB`, `timeCost=2`, `parallelism=1`, salt عشوائي تلقائي) مع `needsRehash` عند تغيير المعاملات.
- لا كلمة مرور افتراضية؛ حساب Owner يُنشأ إلزاميًا في First Run Wizard بسياسة كلمة مرور (≥10 أحرف وتنوع فئات، ورفض كلمات شائعة).
- **استرداد المالك:** مفتاح استرداد عالي العشوائية (128-bit مرمّز في مجموعات Base32) يُعرض مرة واحدة في المعالج ويُطلب تنزيله/طباعته؛ يُخزَّن **Argon2id hash** فقط + `used_at` عند الاستخدام، مع إصدار مفتاح جديد بعد الاسترداد وإبطال كل الجلسات. محاولات الاسترداد محدودة بنفس حارس المحاولات.
- حماية الدخول: عداد فشل لكل `(username)` ولكل عنوان/مصدر محلي، تأخير تصاعدي وقفل مؤقت قابل للضبط، وتسجيل نجاح/فشل الدخول والخروج والقفل في `audit_logs` و`system_events` دون تسجيل كلمات المرور.
- الجلسات: رمز عشوائي 256-bit في ذاكرة Main فقط؛ تُخزَّن بصمة SHA-256 في `sessions` مع انتهاء صلاحية وقفل خمول وإبطال عند تغيير كلمة المرور/الصلاحيات.

### ADR-003 — المال كوحدات صحيحة، دفتر غير قابل للتعديل الصامت، وIdempotency
- جميع المبالغ `INTEGER` بوحدات العملة الصغرى (`*_minor`) + `currency_code` (EGP = خانتان = قرش/قرش صحيح حسب `currencies.fraction_digits`). ممنوع `REAL/FLOAT` للمال.
- `cash_transactions` المرحلة (`status='posted'`) لا تُعدَّل ولا تُحذف (Trigger + خدمة). التصحيح/الاسترداد ينشئ قيدًا عكسيًا (`entry_kind='reversal'`, `reverses_id`) أو حركة استرداد موثقة بصلاحية `finance:refund`.
- `idempotency_keys(key, operation)` فريد؛ يُحفَظ طلبُ البصمة (`request_hash`) والنتيجة داخل **نفس Transaction** مع العملية المالية/البيع/الدفع/الحضور: إعادة نفس المفتاح بنفس الحمولة تُرجع النتيجة الأصلية، وبنفس المفتاح مع حمولة مختلفة يُرفض بـ `IDEMPOTENCY_CONFLICT`.
- تعريف صافي الربح المعتمد افتراضيًا (**نقدي Cash Basis**): المقبوضات المرحلة التشغيلية (اشتراكات/تجديد/PT/حصص/مبيعات/خدمات) ناقص المصروفات المدفوعة المرحلة والمرتجعات، مع استبعاد الرصيد الافتتاحي والتحويلات بين الخزائن ورأس المال. ويُتاح عرض **استحقاقي مبسّط** (الإيراد المفوتر في الفترة ناقص المصروفات المستحقة) بجانبه مع تسمية صريحة لكل رقم، وتُرحَّل تسويات الجرد كتكلفة مخزون لا كإيراد.

### ADR-004 — سطح IPC محدود وآمن
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, منع `will-navigate` و`setWindowOpenHandler`، وCSP محلية بلا CDN وبلا `unsafe-eval` في الإنتاج.
- قناتان فقط: `gym:cmd` (أوامر allowlisted بمخطط Zod لكل أمر) و`gym:event` (أحداث Main→Renderer لمخرجات محددة مثل تغيّر النسخ/الإشعارات/قفل الجلسة، بلا كائنات `IpcMainEvent`).
- Preload لا يمرر `ipcRenderer` ولا يقبل قنوات حرة؛ يستخرج `sessionToken` ويمرر معرف الأمر والحمولة فقط، وتُعاد الأخطاء كغلاف `Result<T>` (`code`, `messageKey`, `fields`) دون كشف Stack أو أسرار للواجهة.

### ADR-005 — Design Tokens أحادية المصدر وTheme Studio
- `src/shared/design-tokens/` هو المصدر الوحيد لأسماء الرموز، القيم الافتراضية، والثيمات التسعة الجاهزة.
- `scripts/build-tokens.mjs` يولّد `src/renderer/src/styles/tokens.generated.css` (متغيرات `--gym-*` + ربط Tailwind v4 `@theme inline`)؛ مكونات TSX تستخدم فئات دلالية (`bg-surface`, `text-muted`, `border-border`...) ولا تحتوي أكواد Hex.
- الثيمات المخصصة تُخزَّن كـ JSON مُتحقق منه بـ Zod في `theme_presets`، وتُطبَّق لحظيًا بضبط متغيرات CSS على `:root` مع خيار ثيم لكل مستخدم في `user_preferences`، واحترام `prefers-reduced-motion` وإعداد تقليل الحركة.

### ADR-006 — مسارات Windows والترحيل الآمن والنسخ الاحتياطي
- البرنامج يُثبَّت في `Program Files` (أو مسار يختاره المستخدم عبر NSIS) للقراءة فقط.
- بيانات المستخدم افتراضيًا تحت `%APPDATA%\GymManagementSystem` (ملف `gym.sqlite` + `attachments/` + `logs/` + `runtime.json`) — قاعدة الجهاز الواحد/المستخدم الواحد؛ ويُدعَم `%PROGRAMDATA%\GymManagementSystem` كخيار مشترك بين مستخدمي **نفس الجهاز** عبر إعداد التثبيت/متغير البيئة `GYM_DATA_DIR` (ممنوع أن يكون مسار شبكة لقاعدة البيانات — فحص `UNC` ورفضه لملف DB).
- النسخ الاحتياطية افتراضيًا في مجلد مستقل `%USERPROFILE%\GymManagementBackups` (قابل للتغيير إلى قرص/USB/مجلد شبكة للنسخ فقط، لا لقاعدة التشغيل).
- قبل أي Migration أو استعادة أو عملية خطرة: نسخة Online Backup إلى ملف مؤقت → `integrity_check` + `foreign_key_check` → SHA-256 → تسجيل `backup_records` → استبدال ذري؛ لا تُحذف النسخ السابقة إلا بعد نجاح النسخة الجديدة والتحقق منها وفق سياسة GFS (7 يومية / 4 أسبوعية / 12 شهرية).
- NSIS: لا يحذف بيانات المستخدم افتراضيًا عند الإزالة؛ يسأل صراحة بمربع حوار (الافتراضي: الاحتفاظ بالبيانات).

### ADR-007 — الفرع الواحد اليوم والتوسع متعدد الأجهزة لاحقًا
- عقود الأوامر في `src/shared/ipc` وخدمات `src/application` مستقلة عن النقل المحلي.
- عند الحاجة لأكثر من جهاز داخل الفرع مستقبلًا: خادم فرع محلي (Local Server) يستضيف نفس الخدمات خلف HTTP/IPC محلي مصادق عليه مع PostgreSQL (أو SQLite يملكه الخادم وحده على قرص محلي)، وتتحدث الأجهزة مع الخادم لا مع ملف `.sqlite` عبر SMB. لا يُفعَّل أي مسار شبكة لملف SQLite في النسخة الحالية.

---

## 5. سجل التغييرات في قواعد العمل والإعدادات
- سجل إعدادات مركزي (`settings-registry.ts`): لكل مفتاح اسم عربي/إنجليزي، وصف، افتراضي، نطاق (`system`/`module`/`user`)، مخطط Zod، صلاحية تعديل، وإمكانية استعادة الافتراضي.
- قواعد العمل الحساسة (الاشتراك/التجديد/الحضور/الخصم/التأخير/الإلغاء/الاسترداد/التجميد/العمولة/حدود التنبيه/حدود الموافقة) تُخزَّن في `business_rules` مع `version` متزايد + `business_rule_history` (القيمة السابقة/الجديدة، السبب الإلزامي، المستخدم، الوقت) ولا تُحذف تاريخيًا.
