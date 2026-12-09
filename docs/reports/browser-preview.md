# دليل تجربة المتصفح الحية (Browser Trial) + نطاق نواة P05 المضافة

- **الأمر:** `npm run preview:browser` (`tsx scripts/dev-preview.mts`) — يرفع Vite على `0.0.0.0:5173` مع مساحة بيانات معزولة بالكامل في `.tmp/browser-preview/` (مستثناة من Git).
- **الغرض:** إتاحة تجربة فعلية بالنقر من المتصفح لنفس واجهة Renderer ونفس خدمات Main (`createMainServices`) ونفس موزّع `dispatchIpcCommand`، لأن ثنائي Electron محجوب التنزيل في هذه البيئة (`E-0001`) ولا تتوفر واجهة رسومية/Windows (`E-0002`).
- **هذه المعاينة ليست تحققًا من تشغيل Electron أو حزمة Windows:** لا تُرفع بها موانع `E-0001`/`E-0002` ولا تُوسَم P05 أو P15 أو P18/P19 كمكتملة بسببها.

## ما الذي يعمل فعليًا في التجربة؟
1. **معالج أول تشغيل من 5 خطوات (P04):** بيانات الجيم والمواعيد والعملة ← حساب المالك وفحص قوة كلمة المرور في Main ← الخزينة والرصيد الافتتاحي ووسائل الدفع وخطة أولية اختيارية ← فحص `preflight` الحقيقي (`quick_check` + `integrity_check` + `foreign_key_check`) وإقرار التشغيل المحلي ← المظهر/الكثافة/اللغة، ثم حفظ ذري + نسخة `first_run` موثّقة على القرص + عرض مفتاح الاسترداد **مرة واحدة** وبصمة SHA‑256.
2. **تسجيل الدخول والجلسات (نواة P05):**
   - `AuthService` (`src/application/auth/auth-service.ts`): تطبيع اسم المستخدم، تحقق Argon2id مع هاش وهمي مخزّن مؤقتًا لمساواة زمن المستخدم غير الموجود، عدّاد فشل دائم + قفل مؤقت + تأخير تصاعدي محدود من قاعدة `security.policy`.
   - رمز جلسة عشوائي 256-bit (base64url بطول 43) يُحفَظ **في ذاكرة Renderer فقط**؛ ولا يُخزَّن في SQLite إلا بصمة `SHA-256("gym-session:v1:" + token)` داخل `sessions.token_hash` مع `token_version`.
   - انتهاء مطلق (`sessionHours`) يُبطِل الجلسة نهائيًا، مقابل خمول (`idleLockMinutes`) يقفل الجلسة (`SESSION_LOCKED`) ويُفتَح بكلمة المرور (`auth.unlock`)؛ تحديث النشاط مُخنَّق إلى مرة كل 30 ثانية؛ قفل يدوي (`auth.lock`) وخروج موثّق (`auth.logout`).
   - استرداد المالك لمرة واحدة (`auth.recoverOwner`): يستهلك المفتاح الحالي، ويضبط كلمة مرور قوية جديدة، ويدوّر مفتاح استرداد جديدًا يظهر مرة واحدة، ويزيد `token_version`، ويُبطِل كل الجلسات النشطة للمالك، مع حد محاولات استرداد (`recoveryMaxAttempts`) ورفض استرداد غير المالك.
3. **شاشة ما بعد الدخول (`WorkspaceHome`):** حالة قاعدة البيانات والإعداد من بيانات فعلية، تفاصيل الجلسة الحالية (آخر نشاط/قفل الخمول/الانتهاء المطلق) بتوقيت النادي، تبديل فوري AR/RTL ↔ EN/LTR والمظهر والكثافة، وقائمة النسخ الفعلية مع:
   - `backups.create` (`backups:create`): إنشاء نسخة `manual` موثّقة فعلية مع خيار التثبيت `isPinned`.
   - `backups.verify` (`backups:view`): إعادة فحص الملف على القرص (ترويسة + quick + full integrity + FK + SHA‑256 مقابل المسجّل + sidecar) وتحديث الحالة `verified`/`corrupted`/`missing` **مع الإبقاء على البصمة الأصلية** عند اكتشاف عبث.
   - فرض RBAC في Main: `backups.*` ترفض بلا جلسة بـ `UNAUTHENTICATED`، وترفض دور الاستقبال بـ `FORBIDDEN`، و`user_permissions.effect='deny'` يتغلّب على منح الدور.
4. **شريط التجربة أعلى الصفحة (DEV فقط):** يعرض حالة الإعداد وعدد النسخ الموثّقة، ويتيح تنزيل ملف `.sqlite` و`manifest.json` لآخر نسخة موثّقة داخل مجلد التجربة، وزر **إعادة ضبط التجربة / Reset** لمسح `.tmp/browser-preview` فقط والعودة للخطوة 1.

## ضوابط العزل والأمان في المعاينة
- **استبعاد الإنتاج:** في `src/renderer/src/main.tsx` يُحمَّل `./dev/browser-preview` ديناميكيًا فقط عند `import.meta.env.DEV && import.meta.env.VITE_BROWSER_PREVIEW === 'true' && !window.gym`؛ تأكّد فحص `dist/renderer/assets/*.js` و`index.html` بعد `npm run build` من **عدم وجود** `/__preview` أو `x-gym-preview` أو `VITE_BROWSER_PREVIEW`. في الإنتاج أو `vite` العادي بلا العَلَم يبقى الفشل المغلق `DESKTOP_BRIDGE_UNAVAILABLE`.
- **حدود HTTP:** تُسجَّل `/__preview` في `configureServer` قبل معالج 404 الداخلي؛ طلبات `POST /ipc` و`POST /reset` تتطلب `x-gym-preview: 1` وتطابق `Origin.host === Host` (أو `Sec-Fetch-Site: same-origin` إذا أعاد البروكسي كتابة `Host` إلى loopback) وترفض `cross-site`/`same-site` بـ `403`؛ حد الجسم ≤ حد IPC + 64 KiB؛ الطلبات متسلسلة لمنع تعارض `reset` مع `setup.complete`.
- **حماية المسارات:** `assertIsolatedPreviewRoot` يقبل المطابقة التامة لـ `<repo>/.tmp/browser-preview` فقط ويرفض الروابط الرمزية؛ `resolvePreviewDownload` لا يقبل مسارًا بل `id` لسجل `verified` موجود مباشرةً داخل مجلد نسخ التجربة (مع مطابقة `realpath` للمجلد الأب)؛ محاولة `../../data/gym.sqlite` تعيد `404`.
- **خطوات مقترحة للتجربة اليدوية:** اسم مستخدم مثل `gym.owner` وكلمة مرور قوية غير شائعة مثل `N7#kQ9!vR2#mX4` → احفظ مفتاح الاسترداد → انتقل لتسجيل الدخول → جرّب كلمة خاطئة لرؤية رسالة عربية موضّحة → ادخل بكلمة المرور الصحيحة → أنشئ نسخة مثبّتة وأعد فحصها → اقفل الجلسة وافتحها → سجّل الخروج → جرّب «استرداد حساب المالك» بالمفتاح الذي حفظته لترى إبطال الجلسات وتدوير المفتاح → استخدم **Reset** للبدء من جديد.

## نتائج التحقق (2026-12-09)
- `npm run typecheck` (يشمل الآن `scripts/**/*.ts`): **0 أخطاء**.
- Node: **16 ملفًا / 89 اختبارًا ناجحًا** (منها `tests/security/auth-service.test.ts` 5/5 و`tests/security/browser-preview.test.ts` 4/4 و`tests/security/ipc-and-shell.test.ts` 8/8).
- UI: **5 ملفات / 11 اختبارًا ناجحًا** (منها `tests/ui/auth-flow.test.tsx` 2/2). **الإجمالي: 21 ملفًا / 100 اختبارًا ناجحًا.**
- `npm run build`: **exit 0 بلا تحذيرات**؛ `preload.cjs` = `766,733 B` (`electron` فقط خارجيًا)؛ `index-*.js` `226.83 kB` (gzip `67.17 kB`)، `vendor-*.js` `218.17 kB`، `index-*.css` `110.14 kB`؛ صفر `#hex` في `.tsx` وصفر `TODO/FIXME/HACK`.
- `verify:migrations` و`db:check`: **ok=true** عند v3 دون تغيير في المخطط أو البصمات.
- **فحص دخان HTTP حي** على الخادم الفعلي `:5173`: نجحت كل المراحل (RTL/أيقونة محلية، رفض CSRF `403`، `UNAUTHENTICATED`/`UNKNOWN_COMMAND`، `setup.complete`، نسخة `first_run` موثّقة `1,884,160` بايت + تنزيل `.sqlite` و`manifest` + رفض traversal `404`، دخول خاطئ/صحيح، نسخة يدوية مثبّتة وإعادة فحص، `lock → SESSION_LOCKED → unlock`، `logout → SESSION_EXPIRED`) ثم `reset` أعاد البيئة إلى الخطوة 1 نظيفة.

## ما تبقّى لإغلاق P05 (لم يُنجَز بعد)
إدارة المستخدمين والأدوار من الواجهة (إنشاء/تعديل/تعطيل/أرشفة/إعادة تعيين كلمة المرور ومحرّر الصلاحيات الفردية)، سجل الدخول/الخروج المعروض للمستخدم المصرّح، أحداث `session:locked` الفورية عبر `gym:event` بدل اكتشاف القفل عند النداء، سجل الإعدادات الموثّق، وربط القفل عند فقدان تركيز نافذة Electron حسب السياسة، ثم بوابة `docs/phases/PHASE-05.md`.
