export const DATA_MANAGEMENT_ACTIONS = {
  customers: {
    confirmation: 'مسح بيانات العملاء بالكامل',
  },
  settings: {
    confirmation: 'استعادة الإعدادات الافتراضية',
  },
  factory: {
    confirmation: 'ضبط المصنع بالكامل',
  },
} as const;

export type DataManagementAction = keyof typeof DATA_MANAGEMENT_ACTIONS;
