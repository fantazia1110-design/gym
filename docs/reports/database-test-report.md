# تقرير اختبار قاعدة البيانات — GYM MANAGEMENT SYSTEM

**تاريخ التنفيذ:** 2026-12-09 · **البيئة:** Debian 12 x86_64 · Node `v22.22.3` · SQLite `3.51.3` (`node:sqlite`) · Drizzle ORM `0.45.4` · drizzle-kit `0.31.11`

## ملخص النتائج المنفذة فعليًا

| الفحص | النتيجة الفعلية | الدليل |
|---|---|---|
| عدد الترحيلات وتسلسلها | 3 ترحيلات متصلة (`0001`..`0003`) | `migrations/manifest.json` |
| تطبيق ترحيل نظيف + بذر + إعادة ترحيل | ناجح (`upToDate: true`, `currentVersion: 3`) | `npm run verify:migrations` |
| زمن الترحيلات | `0001: 13ms`, `0002: 1ms`, `0003: 2ms`, الإجمالي مع الفتح والبذر والفحص الكامل `143.89ms` | ناتج `verify:migrations` |
| سلامة القاعدة | `quick_check = ok` (`1.87ms`), `integrity_check = ok` (`1.94ms`), `foreign_key_check = []` | `GymDatabase.checkIntegrity(true)` |
| الجداول STRICT | 94 جدولًا عاديًا كلها `strict=1` (92 مجال + `schema_migrations` + `search_index_state`) + FTS5 وجداوله الظلية | `pragma_table_list` |
| الفهارس | 199 فهرسًا ثانويًا معلنًا في `0001` + فهارس `0002` + فهارس `UNIQUE/PK` التلقائية (295 إجمالًا) | `sqlite_schema` |
| Triggers الحماية | 40 Trigger | `migrations/0003_immutability_triggers.sql` |
| منع الأموال العائمة | رفض فعلي: `cannot store REAL value in INTEGER column cashboxes.opening_balance_minor` عند إدخال `10.5` | `tests/db/schema-migrations.test.ts` |
| Foreign Keys / Unique / Check | رفض `created_by` مفقود، تكرار `member_no` أو `barcode`، قاصر بلا ولي أمر، `paid > total`، وحضور مفتوح مكرر لنفس العضو | `tests/db/constraints-triggers.test.ts` |
| منع التعديل الصامت | رفض UPDATE/DELETE على `audit_logs`, `payments`, `cash_transactions` المرحلة, `schema_migrations`, `inventory_movements` والسجلات التاريخية | Triggers + اختبارات مباشرة |
| القيود العكسية | رفض عكس بمبلغ/اتجاه خاطئ، قبول العكس المطابق، رفض عكس ثانٍ لنفس القيد | `trg_*_reversal_insert_guard` + UNIQUE جزئي |
| الموافقة على قيد معلّق | رفض تغيير المبلغ أثناء الاعتماد؛ قبول `pending_approval → posted` مع `approved_by/at`؛ منع أي تعديل لاحق | `trg_cash_tx_*` |
| الفواتير والأعضاء التاريخيون | منع تعديل مبالغ/بنود فاتورة مرحلة وحذفها؛ منع حذف عضو له فاتورة/اشتراك/دفع/حضور | `trg_invoices_*`, `trg_members_history_no_delete` |
| سلامة الترحيلات | كشف تعديل ملف الحزمة (SHA-256)، كشف drift بين القاعدة والحزمة، Rollback كامل لترحيل فاشل دون بقاء آثاره | `tests/db/schema-migrations.test.ts` |
| البذر | متكرر بأمان؛ يحفظ تخصيص دور Receptionist؛ يضمن كل الصلاحيات لدور Owner؛ `foreign_key_check = []` | `tests/db/schema-migrations.test.ts` |
| البحث العربي/الجزئي | مطابقة `احمد`, `محمد`, `012345`, `mem-000`, `00184` عبر `trigram` + تعقيم علامات الاقتباس وصيغ MATCH | `tests/db/constraints-triggers.test.ts` |
| معاملات Drizzle | JOIN متداخل يفك `integer→boolean`؛ Rollback خارجي يمحو الكل؛ Savepoint داخلي يتراجع عن الداخلي ويُبقي الخارجي | فحص تنفيذي + اختبارات الخدمات اللاحقة |

## سياسة الترحيل بعد الإصدار
- `migrations/manifest.json` يحمل SHA-256 لكل ملف؛ أي تعديل في ملف مرحّل أو ملف الحزمة يوقف الإقلاع برسالة `MIGRATION_FAILED` واضحة بدل تشغيل قاعدة غير متطابقة.
- بعد أول إصدار تجاري، أي تعديل مخطط يُنشأ عبر `drizzle-kit generate` كترحيل تفاضلي جديد ويُضاف باسم `0004_*.sql` مع تحديث `manifest.json`؛ `prepare-migrations.ts` يرفض الكتابة فوق `0001` إذا اختلف عن البصمة ما لم يُستخدم `--rebuild-initial` صراحة قبل وجود بيانات مستخدمين.
- قبل ترحيل قاعدة قائمة عليها بيانات، تُنشأ نسخة `pre_migration` عبر Online Backup API وتُتحقق قبل `BEGIN IMMEDIATE` (يُربط في P15 وفي مسار إقلاع Main).

## حدود هذا التقرير
- جميع الاختبارات أعلاه نُفذت على قواعد مؤقتة معزولة في `/tmp/gym-*` وحُذفت بعد الانتهاء، ولم تُنشأ أو تُمَس أي قاعدة مستخدم.
- فحص التزامن عبر عمليات متعددة على نفس ملف WAL واختبار انقطاع الطاقة الفعلي على NTFS/Windows يُوثق ضمن بروتوكول Windows في `docs/windows-verification/` ولا يُدَّعى هنا.
