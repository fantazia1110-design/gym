# App updates / تحديثات التطبيق

## عربي

التطبيق المُثبّت على Windows يعرض في **الإعدادات ← تحديث التطبيق** زرًا للتحقق من أحدث إصدار عام في GitHub، ثم تنزيله وتثبيته بعد موافقة المستخدم. لا يُرفع شيء من قاعدة بيانات النادي أو ملفات النسخ الاحتياطية إلى GitHub؛ الذي يُنشر هو ملف تثبيت البرنامج وبيانات الإصدار فقط. معاينة المتصفح لا تدعم التحديثات.

### نشر إصدار للمستخدمين

1. ارفع التغييرات إلى الفرع الافتراضي بعد مراجعتها.
2. ارفع رقم `version` في `package.json`، مثل `1.0.1`.
3. أنشئ وادفع وسمًا يطابق الرقم بالضبط، مثل `v1.0.1`:
   `git tag v1.0.1 && git push origin v1.0.1`
4. ينفّذ GitHub Actions بناء Windows وينشر ملف NSIS وملف `latest.yml` في GitHub Release عام.
5. يضغط مستخدمو النسخة المثبّتة **الإعدادات ← تحديث التطبيق ← تحقق من التحديث**، ثم **تنزيل التحديث** و**تثبيت وإعادة التشغيل** عند توفر إصدار.

يفشل الـ workflow إذا لم يطابق الوسم إصدار `package.json`. لا يوجد إصدار جديد للمستخدمين قبل نجاح أول Release. بما أن مستودع GitHub عام، ستكون ملفات التثبيت في Releases عامة أيضًا. لم تُضف مفاتيح أو رموز GitHub داخل التطبيق؛ يستخدم الـ workflow رمز GitHub المؤقت الممنوح له من Actions.

### تجربة Setup.exe قبل النشر

عند دفع التغييرات إلى فرع `arena/**`، يبني سير عمل **Build Windows test installer** ملف Setup.exe على Windows ويرفعه كـ Artifact مؤقت لمدة 14 يومًا (وليس كـ Release، فلا يظهر لزر التحديث). نزّله من تبويب GitHub Actions على جهاز Windows وثبّته للتجربة. لا يمكن اختبار المُثبّت فعليًا داخل معاينة المتصفح.

> ملاحظة توزيع: إعداد التحديثات يستخدم حزم Windows NSIS. يوصى بتوقيع رقمي للمثبّت قبل التوزيع التجاري الواسع لتقليل تحذيرات Windows SmartScreen وإثبات هوية الناشر.

## English

Installed Windows builds expose **Settings → App updates**. Users can check the latest public GitHub Release, download it, and explicitly install/restart. Gym databases and backups are never uploaded; only application installers and release metadata are published. Browser preview does not support updating.

### Publish a release

1. Merge reviewed changes to the default branch.
2. Increment `version` in `package.json` (for example, `1.0.1`).
3. Push the matching tag: `git tag v1.0.1 && git push origin v1.0.1`.
4. GitHub Actions builds the Windows NSIS installer and publishes it with `latest.yml` as a public GitHub Release.
5. Installed users go to **Settings → App updates → Check for updates**, then choose **Download update** and **Install and restart**.

The workflow rejects tags that do not match `package.json`. No update is available to recipients until a release is successfully published. The repository and its release assets are public. No GitHub credential is embedded in the application; Actions uses its temporary repository token.

### Test Setup.exe before publishing

Pushing changes to an `arena/**` branch runs **Build Windows test installer** on Windows and uploads the Setup.exe as a temporary 14-day Actions artifact, not a Release; recipients' update buttons will not see it. Download it from GitHub Actions on a Windows PC and install it for testing. The installer cannot be exercised inside the browser preview.

> For broad commercial distribution, configure a code-signing certificate to reduce Windows SmartScreen warnings and identify the publisher.
