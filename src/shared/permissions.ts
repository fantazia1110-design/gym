export type CrudAction =
  | 'view'
  | 'create'
  | 'update'
  | 'archive'
  | 'delete'
  | 'print'
  | 'export'
  | 'import'
  | 'approve'
  | 'cancel'
  | 'void'
  | 'refund'
  | 'adjust'
  | 'merge'
  | 'closeDay'
  | 'manage'
  | 'send'
  | 'restore'
  | 'reset'
  | 'manual'
  | 'override'
  | 'viewSensitive'
  | 'viewSalary'
  | 'pay';

export interface PermissionDef {
  key: string;
  module: string;
  action: CrudAction;
  labelAr: string;
  labelEn: string;
  sensitive?: boolean;
}

const ACTION_AR: Record<CrudAction, string> = {
  view: 'عرض',
  create: 'إضافة',
  update: 'تعديل',
  archive: 'أرشفة',
  delete: 'حذف',
  print: 'طباعة',
  export: 'تصدير',
  import: 'استيراد',
  approve: 'اعتماد',
  cancel: 'إلغاء',
  void: 'إلغاء قيد/فاتورة',
  refund: 'استرداد',
  adjust: 'تسوية',
  merge: 'دمج سجلات',
  closeDay: 'إغلاق يومية',
  manage: 'إدارة',
  send: 'إرسال',
  restore: 'استعادة',
  reset: 'إعادة ضبط',
  manual: 'تسجيل يدوي',
  override: 'تجاوز قيد',
  viewSensitive: 'عرض بيانات وصور حساسة',
  viewSalary: 'عرض الرواتب',
  pay: 'صرف/سداد',
};

const ACTION_EN: Record<CrudAction, string> = {
  view: 'View',
  create: 'Create',
  update: 'Update',
  archive: 'Archive',
  delete: 'Delete',
  print: 'Print',
  export: 'Export',
  import: 'Import',
  approve: 'Approve',
  cancel: 'Cancel',
  void: 'Void',
  refund: 'Refund',
  adjust: 'Adjust',
  merge: 'Merge records',
  closeDay: 'Close day',
  manage: 'Manage',
  send: 'Send',
  restore: 'Restore',
  reset: 'Reset',
  manual: 'Manual entry',
  override: 'Override rule',
  viewSensitive: 'View sensitive data & photos',
  viewSalary: 'View salaries',
  pay: 'Pay / settle',
};

const MODULE_ACTIONS: ReadonlyArray<{
  module: string;
  ar: string;
  en: string;
  actions: readonly CrudAction[];
}> = [
  { module: 'dashboard', ar: 'لوحة المعلومات', en: 'Dashboard', actions: ['view', 'manage'] },
  { module: 'members', ar: 'الأعضاء', en: 'Members', actions: ['view', 'create', 'update', 'archive', 'print', 'export', 'import', 'merge', 'viewSensitive'] },
  { module: 'memberships', ar: 'الاشتراكات', en: 'Memberships', actions: ['view', 'create', 'update', 'cancel', 'refund', 'approve', 'print', 'export', 'manage', 'override'] },
  { module: 'plans', ar: 'باقات الاشتراك', en: 'Membership plans', actions: ['view', 'create', 'update', 'archive', 'manage'] },
  { module: 'attendance', ar: 'الحضور', en: 'Attendance', actions: ['view', 'create', 'manual', 'override', 'update', 'export', 'print'] },
  { module: 'trainers', ar: 'المدربون', en: 'Trainers', actions: ['view', 'create', 'update', 'archive', 'viewSalary', 'pay', 'export', 'print'] },
  { module: 'pt', ar: 'التدريب الشخصي', en: 'Personal Training', actions: ['view', 'create', 'update', 'cancel', 'approve', 'export', 'print', 'manage'] },
  { module: 'classes', ar: 'الحصص الجماعية', en: 'Group Classes', actions: ['view', 'create', 'update', 'cancel', 'manage', 'export', 'print'] },
  { module: 'finance', ar: 'المالية', en: 'Finance', actions: ['view', 'create', 'update', 'adjust', 'approve', 'void', 'refund', 'closeDay', 'export', 'print', 'manage'] },
  { module: 'pos', ar: 'نقطة البيع', en: 'Point of Sale', actions: ['view', 'create', 'void', 'refund', 'approve', 'print', 'export'] },
  { module: 'inventory', ar: 'المخزون', en: 'Inventory', actions: ['view', 'create', 'update', 'archive', 'adjust', 'approve', 'import', 'export', 'print', 'manage'] },
  { module: 'hr', ar: 'الموارد البشرية', en: 'HR', actions: ['view', 'create', 'update', 'archive', 'approve', 'viewSalary', 'pay', 'export', 'print', 'manage'] },
  { module: 'fitness', ar: 'القياسات والتقدم', en: 'Body & Progress', actions: ['view', 'create', 'update', 'delete', 'viewSensitive', 'export', 'print'] },
  { module: 'maintenance', ar: 'الأجهزة والصيانة', en: 'Assets & Maintenance', actions: ['view', 'create', 'update', 'archive', 'approve', 'export', 'print', 'manage'] },
  { module: 'reports', ar: 'التقارير', en: 'Reports', actions: ['view', 'export', 'print', 'manage'] },
  { module: 'notifications', ar: 'الإشعارات', en: 'Notifications', actions: ['view', 'update', 'manage'] },
  { module: 'messaging', ar: 'رسائل واتساب', en: 'WhatsApp Messaging', actions: ['view', 'create', 'send', 'manage', 'export'] },
  { module: 'users', ar: 'المستخدمون والصلاحيات', en: 'Users & Roles', actions: ['view', 'create', 'update', 'archive', 'approve', 'reset', 'manage', 'export'] },
  { module: 'audit', ar: 'سجل المراجعة', en: 'Audit Log', actions: ['view', 'export', 'print'] },
  { module: 'backups', ar: 'النسخ الاحتياطي', en: 'Backups', actions: ['view', 'create', 'restore', 'manage', 'export'] },
  { module: 'control', ar: 'مركز التحكم', en: 'Control Center', actions: ['view', 'update', 'approve', 'manage', 'export', 'reset'] },
  { module: 'settings', ar: 'الإعدادات', en: 'Settings', actions: ['view', 'update', 'reset', 'manage'] },
  { module: 'themes', ar: 'الثيمات', en: 'Themes', actions: ['view', 'create', 'update', 'delete', 'import', 'export', 'manage'] },
];

const SENSITIVE = new Set<string>([
  'members:viewSensitive',
  'members:merge',
  'memberships:refund',
  'memberships:override',
  'attendance:override',
  'finance:adjust',
  'finance:void',
  'finance:refund',
  'finance:closeDay',
  'pos:void',
  'pos:refund',
  'trainers:viewSalary',
  'hr:viewSalary',
  'hr:pay',
  'fitness:viewSensitive',
  'users:manage',
  'users:reset',
  'backups:restore',
  'backups:manage',
  'control:manage',
  'control:reset',
  'messaging:manage',
]);

export const PERMISSIONS: readonly PermissionDef[] = MODULE_ACTIONS.flatMap(({ module, ar, en, actions }) =>
  actions.map((action) => {
    const key = `${module}:${action}`;
    const def: PermissionDef = {
      key,
      module,
      action,
      labelAr: `${ACTION_AR[action]} — ${ar}`,
      labelEn: `${ACTION_EN[action]} — ${en}`,
    };
    if (SENSITIVE.has(key)) def.sensitive = true;
    return def;
  }),
);

export const PERMISSION_KEYS: readonly string[] = PERMISSIONS.map((p) => p.key);
export const PERMISSION_SET: ReadonlySet<string> = new Set(PERMISSION_KEYS);

export function isPermissionKey(value: string): boolean {
  return PERMISSION_SET.has(value);
}

export type BuiltInRoleKey =
  | 'owner'
  | 'manager'
  | 'receptionist'
  | 'accountant'
  | 'trainer'
  | 'sales'
  | 'inventory_manager'
  | 'hr';

export interface BuiltInRoleDef {
  key: BuiltInRoleKey;
  nameAr: string;
  nameEn: string;
  system: boolean;
  patterns: readonly string[];
  deny?: readonly string[];
}

export const BUILT_IN_ROLES: readonly BuiltInRoleDef[] = [
  { key: 'owner', nameAr: 'المالك', nameEn: 'Owner', system: true, patterns: ['*'] },
  {
    key: 'manager',
    nameAr: 'مدير الجيم',
    nameEn: 'Manager',
    system: true,
    patterns: ['*'],
    deny: ['users:manage', 'users:reset', 'backups:restore', 'control:reset', 'control:manage', 'messaging:manage'],
  },
  {
    key: 'receptionist',
    nameAr: 'موظف الاستقبال',
    nameEn: 'Receptionist',
    system: true,
    patterns: [
      'dashboard:view', 'members:view', 'members:create', 'members:update', 'members:print', 'members:import',
      'memberships:view', 'memberships:create', 'memberships:update', 'memberships:print',
      'plans:view', 'attendance:view', 'attendance:create', 'attendance:print',
      'classes:view', 'classes:create', 'pt:view', 'pt:create', 'pt:update',
      'pos:view', 'pos:create', 'pos:print', 'inventory:view',
      'finance:view', 'finance:create', 'finance:print',
      'notifications:view', 'notifications:update', 'messaging:view', 'messaging:create',
      'reports:view', 'reports:print', 'themes:view',
    ],
  },
  {
    key: 'accountant',
    nameAr: 'المحاسب',
    nameEn: 'Accountant',
    system: true,
    patterns: [
      'dashboard:view', 'finance:*', 'reports:*', 'audit:view', 'audit:export',
      'members:view', 'members:export', 'memberships:view', 'memberships:export', 'memberships:approve',
      'pos:view', 'pos:export', 'pos:refund', 'inventory:view', 'inventory:export',
      'hr:view', 'hr:viewSalary', 'hr:pay', 'hr:export', 'trainers:view', 'trainers:viewSalary', 'trainers:pay',
      'backups:view', 'backups:create', 'notifications:view', 'notifications:update', 'themes:view',
    ],
    deny: ['finance:manage'],
  },
  {
    key: 'trainer',
    nameAr: 'مدرب',
    nameEn: 'Trainer',
    system: true,
    patterns: [
      'dashboard:view', 'members:view', 'attendance:view', 'attendance:create',
      'fitness:view', 'fitness:create', 'fitness:update', 'fitness:viewSensitive',
      'pt:view', 'pt:update', 'classes:view', 'classes:update',
      'trainers:view', 'notifications:view', 'notifications:update', 'themes:view',
    ],
  },
  {
    key: 'sales',
    nameAr: 'المبيعات',
    nameEn: 'Sales',
    system: true,
    patterns: [
      'dashboard:view', 'members:view', 'members:create', 'members:update', 'members:print', 'members:export',
      'memberships:view', 'memberships:create', 'memberships:update', 'memberships:print', 'plans:view',
      'pos:view', 'pos:create', 'pos:print', 'inventory:view',
      'messaging:view', 'messaging:create', 'notifications:view', 'notifications:update',
      'reports:view', 'reports:export', 'themes:view',
    ],
  },
  {
    key: 'inventory_manager',
    nameAr: 'أمين المخزن',
    nameEn: 'Inventory Manager',
    system: true,
    patterns: ['dashboard:view', 'inventory:*', 'pos:view', 'pos:export', 'reports:view', 'reports:export', 'notifications:view', 'notifications:update', 'themes:view'],
    deny: ['inventory:manage'],
  },
  {
    key: 'hr',
    nameAr: 'الموارد البشرية',
    nameEn: 'HR',
    system: true,
    patterns: ['dashboard:view', 'hr:*', 'trainers:view', 'trainers:create', 'trainers:update', 'trainers:viewSalary', 'maintenance:view', 'reports:view', 'reports:export', 'notifications:view', 'notifications:update', 'themes:view'],
    deny: ['hr:manage'],
  },
] as const;

function expandPatterns(patterns: readonly string[]): string[] {
  const out = new Set<string>();
  for (const pattern of patterns) {
    if (pattern === '*') {
      for (const key of PERMISSION_KEYS) out.add(key);
    } else if (pattern.endsWith(':*')) {
      const mod = pattern.slice(0, -2);
      let matched = false;
      for (const p of PERMISSIONS) {
        if (p.module === mod) {
          out.add(p.key);
          matched = true;
        }
      }
      if (!matched) throw new Error(`Unknown permission module pattern: ${pattern}`);
    } else if (PERMISSION_SET.has(pattern)) {
      out.add(pattern);
    } else {
      throw new Error(`Unknown permission pattern: ${pattern}`);
    }
  }
  return [...out];
}

export function resolveRolePatterns(patterns: readonly string[], deny: readonly string[] = []): string[] {
  const denied = new Set(expandPatterns(deny));
  return expandPatterns(patterns).filter((key) => !denied.has(key)).sort();
}

export function rolePermissionKeys(role: BuiltInRoleDef): string[] {
  return resolveRolePatterns(role.patterns, role.deny ?? []);
}
