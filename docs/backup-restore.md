# النسخ الاحتياطي والاستعادة | Backup and restore

## الاستعادة من داخل التطبيق

- افتح **النسخ الاحتياطية**، واختر نسخة حالتها **موثّقة** وملفها موجود.
- الاستعادة متاحة للمالك فقط. يلزم إدخال كلمة مرور المالك الحالية وكتابة العبارة حرفيًا: `استعادة قاعدة البيانات من النسخة الاحتياطية`.
- قبل الاستبدال، ينشئ التطبيق نسخة أمان موثّقة ومثبّتة من قاعدة البيانات الحالية. ثم يتحقق من النسخة المختارة وبصمتها وSQLite integrity / foreign-key checks، ويجهزها في ملف مرحلي.
- يستبدل التطبيق قاعدة البيانات مع إتاحة التراجع إلى الملف الأصلي إذا فشل الفتح أو التحقق، ويسجل عملية الاستعادة ونسخة الأمان في قاعدة البيانات المستعادة ثم يعيد تشغيل التطبيق.
- بعد التشغيل، سجّل الدخول بحساب موجود في النسخة المستعادة. قد لا تكون بيانات الحسابات أو كلمة المرور الحالية موجودة في النسخة الأقدم.

## الحدود

تُتاح هنا النسخ المسجلة في سجل التطبيق فقط؛ استيراد ملف خارجي غير مدعوم بعد. احتفظ بنسخة خارج الجهاز للوقاية من تلف أو فقد الجهاز. الاختبارات الآلية تغطي الاستعادة والتراجع وملف الأمان، لكنها لا تثبت دورة الاستعادة على Windows فعلي؛ راجع `hardware-smoke-tests.md` قبل اعتماد إصدار إنتاجي.

## In-app restore

- Open **Backups** and select a backup marked verified with its file present.
- Restore is Owner-only and requires the Owner's current password plus the exact confirmation phrase shown in the dialog.
- The app first creates a verified, pinned safety copy of the current database. It verifies the selected backup, checksum, SQLite integrity and foreign keys, then stages it before replacing the live database.
- If opening or validating the restored database fails, the app attempts to roll back to the original database. Successful restores are recorded, the safety copy is retained and the app restarts.
- Sign in using an account from the restored backup; accounts and passwords created after that backup will not be present.

Only backups already registered in the app are selectable; importing arbitrary external files is not supported yet. Automated tests cover the restore path and safety copy, but not a real Windows device—see `hardware-smoke-tests.md` before production release.
