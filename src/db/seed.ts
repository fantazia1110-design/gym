import { eq, sql } from 'drizzle-orm';
import { BUILT_IN_THEMES } from '../shared/design-tokens';
import { newId } from '../shared/ids';
import { MODULES } from '../shared/modules';
import { BUILT_IN_ROLES, PERMISSIONS, rolePermissionKeys } from '../shared/permissions';
import { BUSINESS_RULE_LIST } from '../shared/settings/policies';
import type { DbOrTx } from './client';
import {
  appSettings,
  businessRules,
  businessRuleHistory,
  currencies,
  expenseCategories,
  incomeCategories,
  messageTemplates,
  moduleControls,
  paymentMethods,
  permissions,
  printTemplates,
  productCategories,
  rolePermissions,
  roles,
  sequences,
  themePresets,
  units,
} from './schema';

const ROLE_IDS: Record<string, string> = {
  owner: 'role-owner',
  manager: 'role-manager',
  receptionist: 'role-receptionist',
  accountant: 'role-accountant',
  trainer: 'role-trainer',
  sales: 'role-sales',
  inventory_manager: 'role-inventory-manager',
  hr: 'role-hr',
};

export interface SeedSummary {
  currencies: number;
  permissions: number;
  roles: number;
  themes: number;
  businessRules: number;
  modules: number;
}

export function seedSystemData(db: DbOrTx): SeedSummary {
  for (const c of [
    { code: 'EGP', nameAr: 'جنيه مصري', nameEn: 'Egyptian Pound', symbol: 'EGP', symbolAr: 'ج.م', fractionDigits: 2, isBase: true, isActive: true },
    { code: 'USD', nameAr: 'دولار أمريكي', nameEn: 'US Dollar', symbol: '$', symbolAr: '$', fractionDigits: 2, isBase: false, isActive: false },
    { code: 'EUR', nameAr: 'يورو', nameEn: 'Euro', symbol: '€', symbolAr: '€', fractionDigits: 2, isBase: false, isActive: false },
    { code: 'GBP', nameAr: 'جنيه إسترليني', nameEn: 'British Pound', symbol: '£', symbolAr: '£', fractionDigits: 2, isBase: false, isActive: false },
    { code: 'SAR', nameAr: 'ريال سعودي', nameEn: 'Saudi Riyal', symbol: 'SAR', symbolAr: 'ر.س', fractionDigits: 2, isBase: false, isActive: false },
    { code: 'AED', nameAr: 'درهم إماراتي', nameEn: 'UAE Dirham', symbol: 'AED', symbolAr: 'د.إ', fractionDigits: 2, isBase: false, isActive: false },
    { code: 'KWD', nameAr: 'دينار كويتي', nameEn: 'Kuwaiti Dinar', symbol: 'KWD', symbolAr: 'د.ك', fractionDigits: 3, isBase: false, isActive: false },
  ]) {
    db.insert(currencies).values(c).onConflictDoNothing({ target: currencies.code }).run();
  }

  for (const p of PERMISSIONS) {
    db.insert(permissions)
      .values({
        key: p.key,
        module: p.module,
        action: p.action,
        labelAr: p.labelAr,
        labelEn: p.labelEn,
        isSensitive: p.sensitive ?? false,
      })
      .onConflictDoUpdate({
        target: permissions.key,
        set: { labelAr: p.labelAr, labelEn: p.labelEn, isSensitive: p.sensitive ?? false },
      })
      .run();
  }

  for (const r of BUILT_IN_ROLES) {
    const id = ROLE_IDS[r.key]!;
    const inserted = db
      .insert(roles)
      .values({ id, key: r.key, nameAr: r.nameAr, nameEn: r.nameEn, isSystem: true, isActive: true })
      .onConflictDoNothing({ target: roles.key })
      .run();
    const existing = db.select({ id: roles.id }).from(roles).where(eq(roles.key, r.key)).get();
    const roleId = existing?.id ?? id;
    const keys = rolePermissionKeys(r);
    if (Number(inserted.changes) > 0 || r.key === 'owner') {
      if (r.key === 'owner') db.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId)).run();
      for (const key of keys) {
        db.insert(rolePermissions).values({ roleId, permissionKey: key }).onConflictDoNothing().run();
      }
    }
  }

  for (const u of [
    { code: 'pcs', name: 'قطعة', nameEn: 'Piece', allowFraction: false },
    { code: 'box', name: 'علبة', nameEn: 'Box', allowFraction: false },
    { code: 'kg', name: 'كيلوجرام', nameEn: 'Kilogram', allowFraction: true },
    { code: 'g', name: 'جرام', nameEn: 'Gram', allowFraction: false },
    { code: 'l', name: 'لتر', nameEn: 'Liter', allowFraction: true },
    { code: 'ml', name: 'ملليلتر', nameEn: 'Milliliter', allowFraction: false },
    { code: 'service', name: 'خدمة', nameEn: 'Service', allowFraction: false },
  ]) {
    db.insert(units)
      .values({ id: `unit-${u.code}`, ...u, isActive: true })
      .onConflictDoNothing({ target: units.code })
      .run();
  }

  for (const [i, c] of [
    { code: 'supplements', name: 'مكملات غذائية', nameEn: 'Supplements' },
    { code: 'drinks', name: 'مشروبات', nameEn: 'Drinks' },
    { code: 'apparel', name: 'ملابس رياضية', nameEn: 'Apparel' },
    { code: 'accessories', name: 'إكسسوارات', nameEn: 'Accessories' },
  ].entries()) {
    db.insert(productCategories)
      .values({ id: `pcat-${c.code}`, ...c, sortOrder: i, isActive: true })
      .onConflictDoNothing({ target: productCategories.code })
      .run();
  }

  for (const [i, c] of [
    { code: 'membership_new', name: 'اشتراكات جديدة', nameEn: 'New memberships', sourceType: 'membership_new' as const },
    { code: 'membership_renewal', name: 'تجديد اشتراكات', nameEn: 'Membership renewals', sourceType: 'membership_renewal' as const },
    { code: 'membership_upgrade', name: 'ترقية اشتراكات', nameEn: 'Membership upgrades', sourceType: 'membership_upgrade' as const },
    { code: 'pt', name: 'تدريب شخصي', nameEn: 'Personal training', sourceType: 'pt' as const },
    { code: 'class', name: 'حصص جماعية', nameEn: 'Group classes', sourceType: 'class' as const },
    { code: 'pos', name: 'مبيعات المنتجات', nameEn: 'Product sales', sourceType: 'pos' as const },
    { code: 'service', name: 'خدمات أخرى', nameEn: 'Other services', sourceType: 'service' as const },
    { code: 'other', name: 'إيرادات أخرى', nameEn: 'Other income', sourceType: 'other' as const },
  ].entries()) {
    db.insert(incomeCategories)
      .values({ id: `inc-${c.code}`, ...c, sortOrder: i, isActive: true })
      .onConflictDoNothing({ target: incomeCategories.code })
      .run();
  }

  for (const [i, c] of [
    { code: 'rent', name: 'إيجار', nameEn: 'Rent', kind: 'rent' as const },
    { code: 'salaries', name: 'رواتب وأجور', nameEn: 'Salaries & wages', kind: 'salaries' as const },
    { code: 'electricity', name: 'كهرباء', nameEn: 'Electricity', kind: 'electricity' as const },
    { code: 'water', name: 'مياه', nameEn: 'Water', kind: 'water' as const },
    { code: 'maintenance', name: 'صيانة', nameEn: 'Maintenance', kind: 'maintenance' as const },
    { code: 'marketing', name: 'تسويق', nameEn: 'Marketing', kind: 'marketing' as const },
    { code: 'purchases', name: 'مشتريات', nameEn: 'Purchases', kind: 'purchases' as const },
    { code: 'taxes', name: 'ضرائب ورسوم', nameEn: 'Taxes & fees', kind: 'taxes' as const },
    { code: 'other', name: 'مصروفات أخرى', nameEn: 'Other expenses', kind: 'other' as const },
  ].entries()) {
    db.insert(expenseCategories)
      .values({ id: `exp-${c.code}`, ...c, sortOrder: i, isActive: true })
      .onConflictDoNothing({ target: expenseCategories.code })
      .run();
  }

  for (const [i, m] of [
    { code: 'cash', name: 'نقدي', nameEn: 'Cash', kind: 'cash' as const, requiresReference: false },
    { code: 'card', name: 'بطاقة بنكية', nameEn: 'Bank card', kind: 'card' as const, requiresReference: false },
    { code: 'instapay', name: 'إنستاباي', nameEn: 'InstaPay', kind: 'instapay' as const, requiresReference: true },
    { code: 'wallet', name: 'محفظة إلكترونية', nameEn: 'Mobile wallet', kind: 'wallet' as const, requiresReference: true },
    { code: 'bank_transfer', name: 'تحويل بنكي', nameEn: 'Bank transfer', kind: 'bank_transfer' as const, requiresReference: true },
  ].entries()) {
    db.insert(paymentMethods)
      .values({ id: `pm-${m.code}`, ...m, sortOrder: i, isActive: true })
      .onConflictDoNothing({ target: paymentMethods.code })
      .run();
  }

  for (const s of [
    { name: 'member_no', prefix: 'MEM-' },
    { name: 'membership_no', prefix: 'SUB-' },
    { name: 'invoice_no', prefix: 'INV-' },
    { name: 'receipt_no', prefix: 'RCP-' },
    { name: 'cash_entry_no', prefix: 'TX-' },
    { name: 'expense_no', prefix: 'EXP-' },
    { name: 'refund_no', prefix: 'REF-' },
    { name: 'sale_no', prefix: 'POS-' },
    { name: 'return_no', prefix: 'RET-' },
    { name: 'purchase_no', prefix: 'PO-' },
    { name: 'stocktake_no', prefix: 'STK-' },
    { name: 'movement_no', prefix: 'MOV-' },
    { name: 'supplier_no', prefix: 'SUP-' },
    { name: 'product_sku', prefix: 'PRD-' },
    { name: 'trainer_no', prefix: 'TRN-' },
    { name: 'class_no', prefix: 'CLS-' },
    { name: 'employee_no', prefix: 'EMP-' },
    { name: 'payroll_no', prefix: 'PAY-' },
    { name: 'asset_no', prefix: 'AST-' },
    { name: 'maintenance_no', prefix: 'MNT-' },
  ]) {
    db.insert(sequences).values({ ...s, nextValue: 1, padding: 6 }).onConflictDoNothing({ target: sequences.name }).run();
  }

  for (const t of BUILT_IN_THEMES) {
    db.insert(themePresets)
      .values({
        id: t.id,
        key: t.key,
        name: t.name,
        nameAr: t.nameAr,
        mode: t.mode,
        isBuiltIn: true,
        isDefault: t.key === 'dark-professional',
        definitionJson: JSON.stringify(t),
        createdAt: new Date(0).toISOString(),
        updatedAt: new Date(0).toISOString(),
      })
      .onConflictDoNothing({ target: themePresets.key })
      .run();
  }

  for (const p of [
    { documentType: 'member_card' as const, name: 'بطاقة عضوية قياسية', paperSize: 'A5' as const },
    { documentType: 'payment_receipt' as const, name: 'إيصال قبض حراري 80مم', paperSize: 'thermal80' as const },
    { documentType: 'sale_invoice' as const, name: 'فاتورة نقطة بيع 80مم', paperSize: 'thermal80' as const },
    { documentType: 'refund_receipt' as const, name: 'إيصال استرداد 80مم', paperSize: 'thermal80' as const },
    { documentType: 'statement' as const, name: 'كشف حساب A4', paperSize: 'A4' as const },
    { documentType: 'attendance_report' as const, name: 'تقرير حضور A4', paperSize: 'A4' as const },
    { documentType: 'financial_report' as const, name: 'تقرير مالي A4', paperSize: 'A4' as const },
    { documentType: 'membership_report' as const, name: 'تقرير اشتراكات A4', paperSize: 'A4' as const },
    { documentType: 'inventory_report' as const, name: 'تقرير مخزون A4', paperSize: 'A4' as const },
    { documentType: 'payslip' as const, name: 'قسيمة راتب A5', paperSize: 'A5' as const },
  ]) {
    db.insert(printTemplates)
      .values({
        id: `print-default-${p.documentType}`,
        ...p,
        isDefault: true,
        configJson: {
          showLogo: true, showGymInfo: true, showTaxNo: true, showBarcode: true, showQr: true,
          marginMm: p.paperSize.startsWith('thermal') ? 4 : 12, fontSizePx: p.paperSize.startsWith('thermal') ? 12 : 13,
          footerAr: 'شكرًا لزيارتكم', footerEn: 'Thank you for visiting',
        },
      })
      .onConflictDoNothing({ target: printTemplates.id })
      .run();
  }

  for (const tpl of [
    {
      key: 'membership_expiring', locale: 'ar' as const, name: 'تذكير قرب انتهاء الاشتراك',
      bodyTemplate: 'مرحبًا {{member_name}}، يقترب اشتراكك في {{gym_name}} من الانتهاء بتاريخ {{end_date}}. للتجديد تواصل معنا على {{gym_phone}}.',
    },
    {
      key: 'membership_expired', locale: 'ar' as const, name: 'إشعار انتهاء الاشتراك',
      bodyTemplate: 'مرحبًا {{member_name}}، انتهى اشتراكك في {{gym_name}} بتاريخ {{end_date}}. يسعدنا تجديد اشتراكك عبر {{gym_phone}}.',
    },
    {
      key: 'payment_confirmation', locale: 'ar' as const, name: 'تأكيد استلام دفعة',
      bodyTemplate: 'مرحبًا {{member_name}}، تم تسجيل دفعة بقيمة {{amount}} في {{gym_name}} برقم إيصال {{receipt_no}}. شكرًا لك.',
    },
    {
      key: 'pt_reminder', locale: 'ar' as const, name: 'تذكير موعد تدريب شخصي',
      bodyTemplate: 'مرحبًا {{member_name}}، نذكّرك بموعد جلستك مع {{trainer_name}} يوم {{session_date}} الساعة {{session_time}} في {{gym_name}}.',
    },
    {
      key: 'custom', locale: 'ar' as const, name: 'رسالة مخصصة',
      bodyTemplate: 'مرحبًا {{member_name}}، {{custom_text}} — {{gym_name}}',
    },
    {
      key: 'membership_expiring', locale: 'en' as const, name: 'Membership expiring reminder',
      bodyTemplate: 'Hello {{member_name}}, your {{gym_name}} membership expires on {{end_date}}. To renew, contact us at {{gym_phone}}.',
    },
    {
      key: 'membership_expired', locale: 'en' as const, name: 'Membership expired notice',
      bodyTemplate: 'Hello {{member_name}}, your {{gym_name}} membership expired on {{end_date}}. We would be glad to renew it via {{gym_phone}}.',
    },
    {
      key: 'payment_confirmation', locale: 'en' as const, name: 'Payment confirmation',
      bodyTemplate: 'Hello {{member_name}}, a payment of {{amount}} was recorded at {{gym_name}} (receipt {{receipt_no}}). Thank you.',
    },
    {
      key: 'pt_reminder', locale: 'en' as const, name: 'PT session reminder',
      bodyTemplate: 'Hello {{member_name}}, reminder for your session with {{trainer_name}} on {{session_date}} at {{session_time}} at {{gym_name}}.',
    },
    {
      key: 'custom', locale: 'en' as const, name: 'Custom message',
      bodyTemplate: 'Hello {{member_name}}, {{custom_text}} — {{gym_name}}',
    },
  ]) {
    const id = `msgtpl-${tpl.key}-${tpl.locale}`;
    db.insert(messageTemplates)
      .values({ id, ...tpl, isActive: true })
      .onConflictDoNothing()
      .run();
  }

  for (const def of BUSINESS_RULE_LIST) {
    const existing = db.select({ key: businessRules.key }).from(businessRules).where(eq(businessRules.key, def.key)).get();
    if (!existing) {
      const json = JSON.stringify(def.defaultValue);
      db.insert(businessRules)
        .values({ key: def.key, module: def.module, valueJson: json, version: 1 })
        .run();
      db.insert(businessRuleHistory)
        .values({
          id: newId(), ruleKey: def.key, version: 1, beforeJson: null, afterJson: json,
          reason: 'Initial system default', changedBy: null,
        })
        .run();
    }
  }

  for (const m of MODULES) {
    db.insert(moduleControls)
      .values({ moduleKey: m.key, enabled: m.defaultEnabled, hiddenFromMenu: false })
      .onConflictDoNothing({ target: moduleControls.moduleKey })
      .run();
  }

  for (const s of [
    { key: 'system.locale', value: 'ar', type: 'string' as const, scope: 'system' as const },
    { key: 'system.setup_version', value: '1', type: 'string' as const, scope: 'system' as const },
    { key: 'invoice.footer_ar', value: 'شكرًا لتعاملكم معنا', type: 'string' as const, scope: 'printing' as const },
    { key: 'invoice.footer_en', value: 'Thank you for your business', type: 'string' as const, scope: 'printing' as const },
    { key: 'whatsapp.enabled', value: false, type: 'boolean' as const, scope: 'integration' as const },
    { key: 'updates.check_on_launch', value: false, type: 'boolean' as const, scope: 'system' as const },
  ]) {
    db.insert(appSettings)
      .values({ key: s.key, valueJson: JSON.stringify(s.value), valueType: s.type, scope: s.scope })
      .onConflictDoNothing({ target: appSettings.key })
      .run();
  }

  return {
    currencies: db.select({ n: sql<number>`count(*)` }).from(currencies).get()?.n ?? 0,
    permissions: db.select({ n: sql<number>`count(*)` }).from(permissions).get()?.n ?? 0,
    roles: db.select({ n: sql<number>`count(*)` }).from(roles).get()?.n ?? 0,
    themes: db.select({ n: sql<number>`count(*)` }).from(themePresets).get()?.n ?? 0,
    businessRules: db.select({ n: sql<number>`count(*)` }).from(businessRules).get()?.n ?? 0,
    modules: db.select({ n: sql<number>`count(*)` }).from(moduleControls).get()?.n ?? 0,
  };
}
