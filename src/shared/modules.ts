export type ModuleKey =
  | 'dashboard'
  | 'members'
  | 'memberships'
  | 'attendance'
  | 'trainers'
  | 'pt'
  | 'classes'
  | 'finance'
  | 'pos'
  | 'inventory'
  | 'hr'
  | 'fitness'
  | 'maintenance'
  | 'reports'
  | 'notifications'
  | 'messaging'
  | 'users'
  | 'audit'
  | 'backups'
  | 'controlCenter'
  | 'settings'
  | 'themeStudio';

export interface ModuleDefinition {
  key: ModuleKey;
  route: string;
  labelAr: string;
  labelEn: string;
  groupAr: string;
  groupEn: string;
  icon: string;
  /** Core modules cannot be disabled; they can only be hidden per user/role. */
  core: boolean;
  defaultEnabled: boolean;
  viewPermission: string;
}

export const MODULES: readonly ModuleDefinition[] = [
  { key: 'dashboard', route: '/dashboard', labelAr: 'لوحة المعلومات', labelEn: 'Dashboard', groupAr: 'الرئيسية', groupEn: 'Main', icon: 'LayoutDashboard', core: true, defaultEnabled: true, viewPermission: 'dashboard:view' },
  { key: 'members', route: '/members', labelAr: 'الأعضاء', labelEn: 'Members', groupAr: 'العمليات اليومية', groupEn: 'Daily Operations', icon: 'Users', core: true, defaultEnabled: true, viewPermission: 'members:view' },
  { key: 'memberships', route: '/memberships', labelAr: 'الاشتراكات', labelEn: 'Memberships', groupAr: 'العمليات اليومية', groupEn: 'Daily Operations', icon: 'IdCard', core: true, defaultEnabled: true, viewPermission: 'memberships:view' },
  { key: 'attendance', route: '/attendance', labelAr: 'الحضور والانصراف', labelEn: 'Attendance', groupAr: 'العمليات اليومية', groupEn: 'Daily Operations', icon: 'ScanLine', core: true, defaultEnabled: true, viewPermission: 'attendance:view' },
  { key: 'pos', route: '/pos', labelAr: 'نقطة البيع', labelEn: 'Point of Sale', groupAr: 'العمليات اليومية', groupEn: 'Daily Operations', icon: 'ShoppingCart', core: false, defaultEnabled: true, viewPermission: 'pos:view' },
  { key: 'trainers', route: '/trainers', labelAr: 'المدربون', labelEn: 'Trainers', groupAr: 'التدريب واللياقة', groupEn: 'Coaching & Fitness', icon: 'Dumbbell', core: false, defaultEnabled: true, viewPermission: 'trainers:view' },
  { key: 'pt', route: '/pt', labelAr: 'التدريب الشخصي', labelEn: 'Personal Training', groupAr: 'التدريب واللياقة', groupEn: 'Coaching & Fitness', icon: 'Timer', core: false, defaultEnabled: true, viewPermission: 'pt:view' },
  { key: 'classes', route: '/classes', labelAr: 'الحصص الجماعية', labelEn: 'Group Classes', groupAr: 'التدريب واللياقة', groupEn: 'Coaching & Fitness', icon: 'UsersRound', core: false, defaultEnabled: true, viewPermission: 'classes:view' },
  { key: 'fitness', route: '/fitness', labelAr: 'القياسات والتقدم', labelEn: 'Body & Progress', groupAr: 'التدريب واللياقة', groupEn: 'Coaching & Fitness', icon: 'Activity', core: false, defaultEnabled: true, viewPermission: 'fitness:view' },
  { key: 'finance', route: '/finance', labelAr: 'المالية والخزينة', labelEn: 'Finance & Cashbox', groupAr: 'المالية والمخزون', groupEn: 'Finance & Stock', icon: 'Wallet', core: true, defaultEnabled: true, viewPermission: 'finance:view' },
  { key: 'inventory', route: '/inventory', labelAr: 'المخزون والموردون', labelEn: 'Inventory & Suppliers', groupAr: 'المالية والمخزون', groupEn: 'Finance & Stock', icon: 'Package', core: false, defaultEnabled: true, viewPermission: 'inventory:view' },
  { key: 'hr', route: '/hr', labelAr: 'الموظفون والرواتب', labelEn: 'HR & Payroll', groupAr: 'الإدارة', groupEn: 'Administration', icon: 'BriefcaseBusiness', core: false, defaultEnabled: true, viewPermission: 'hr:view' },
  { key: 'maintenance', route: '/maintenance', labelAr: 'الأجهزة والصيانة', labelEn: 'Assets & Maintenance', groupAr: 'الإدارة', groupEn: 'Administration', icon: 'Wrench', core: false, defaultEnabled: true, viewPermission: 'maintenance:view' },
  { key: 'reports', route: '/reports', labelAr: 'التقارير والتحليلات', labelEn: 'Reports & Analytics', groupAr: 'الإدارة', groupEn: 'Administration', icon: 'ChartColumn', core: true, defaultEnabled: true, viewPermission: 'reports:view' },
  { key: 'notifications', route: '/notifications', labelAr: 'مركز الإشعارات', labelEn: 'Notifications', groupAr: 'التواصل', groupEn: 'Communication', icon: 'Bell', core: true, defaultEnabled: true, viewPermission: 'notifications:view' },
  { key: 'messaging', route: '/messaging', labelAr: 'رسائل واتساب', labelEn: 'WhatsApp Messaging', groupAr: 'التواصل', groupEn: 'Communication', icon: 'MessageSquare', core: false, defaultEnabled: true, viewPermission: 'messaging:view' },
  { key: 'users', route: '/users', labelAr: 'المستخدمون والصلاحيات', labelEn: 'Users & Roles', groupAr: 'النظام', groupEn: 'System', icon: 'ShieldCheck', core: true, defaultEnabled: true, viewPermission: 'users:view' },
  { key: 'audit', route: '/audit', labelAr: 'سجل المراجعة', labelEn: 'Audit Log', groupAr: 'النظام', groupEn: 'System', icon: 'ScrollText', core: true, defaultEnabled: true, viewPermission: 'audit:view' },
  { key: 'backups', route: '/backups', labelAr: 'النسخ الاحتياطي والاستعادة', labelEn: 'Backup & Restore', groupAr: 'النظام', groupEn: 'System', icon: 'DatabaseBackup', core: true, defaultEnabled: true, viewPermission: 'backups:view' },
  { key: 'controlCenter', route: '/control-center', labelAr: 'مركز التحكم', labelEn: 'Control Center', groupAr: 'النظام', groupEn: 'System', icon: 'SlidersHorizontal', core: true, defaultEnabled: true, viewPermission: 'control:view' },
  { key: 'settings', route: '/settings', labelAr: 'الإعدادات', labelEn: 'Settings', groupAr: 'النظام', groupEn: 'System', icon: 'Settings', core: true, defaultEnabled: true, viewPermission: 'settings:view' },
  { key: 'themeStudio', route: '/theme-studio', labelAr: 'استوديو الثيمات', labelEn: 'Theme Studio', groupAr: 'النظام', groupEn: 'System', icon: 'Palette', core: true, defaultEnabled: true, viewPermission: 'themes:view' },
] as const;

export const MODULE_MAP: ReadonlyMap<ModuleKey, ModuleDefinition> = new Map(MODULES.map((m) => [m.key, m]));
