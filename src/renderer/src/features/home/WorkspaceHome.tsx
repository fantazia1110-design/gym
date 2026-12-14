import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  Archive,
  BadgeCheck,
  Cake,
  ContactRound,
  Building2,
  BarChart3,
  CalendarCheck2,
  Check,
  ChevronLeft,
  CreditCard,
  CalendarDays,
  Clock3,
  Dumbbell,
  UserCheck,
  UserX,
  History,
  Database,
  LayoutDashboard,
  Languages,
  Mail,
  MapPin,
  NotebookPen,
  Phone,
  PhoneCall,
  UserRound,
  ImagePlus,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  ShieldCheck,
  Copy,
  Download,
  FileCheck2,
  LockKeyhole,
  LogOut,
  Pin,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  QrCode,
  Settings2,
  Type,
  ShoppingCart,
  Trash2,
  X,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { ErrorPayload } from '@shared/errors';
import type { DensityKey } from '@shared/design-tokens';
import type { MessageKey } from '@shared/i18n/messages';
import type { BackupTrigger } from '@shared/ipc/types';
import { DATA_MANAGEMENT_ACTIONS, type DataManagementAction } from '@shared/settings/data-management';
import type { AppUpdateAction, AppUpdateState, AuthResultDto, BackupPolicySettingsDto, BackupRecordDto, BootstrapInfoDto, ClubProfileSettingsDto, DashboardSummaryDto, MemberCodeMode, MemberDto, MemberProfileDto, MembershipDto, MembershipPlanDto, AttendanceEntryDto, TrainerDto, PTPackageDto, PTSessionDto, GroupClassDto, ClassScheduleDto, ClassBookingDto, PaymentsOverviewDto, ReportsOverviewDto, AttendanceCheckInDto, VerifiedBackupDto, FinanceOverviewDto } from '@shared/ipc/contracts';
import {
  Alert,
  Badge,
  BrandMark,
  Button,
  Card,
  Checkbox,
  Field,
  LanguageToggle,
  SelectInput,
  TextInput,
  TextareaInput,
} from '@renderer/components/ui';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { callIpc, errorPayloadOf } from '@renderer/lib/bridge';
import { cn } from '@renderer/lib/cn';
import { describeError, formatDigits, formatLocalDateTime } from '@renderer/lib/error-text';
import { useTheme } from '@renderer/theme/ThemeProvider';
import { QRCodeDisplay } from '@renderer/components/QRCodeDisplay';
import { BarcodeDisplay } from '@renderer/components/BarcodeDisplay';
import { CameraQrScanner } from './CameraQrScanner';
import { UpdateErrorNotice } from './UpdateErrorNotice';

type Notice = { tone: 'success' | 'warning' | 'danger'; title: string; body: string } | null;

const STATUS_META: Record<BackupRecordDto['status'], { tone: 'success' | 'danger' | 'warning'; labelKey: MessageKey }> = {
  verified: { tone: 'success', labelKey: 'home.badgeVerified' },
  failed: { tone: 'danger', labelKey: 'home.badgeFailed' },
  corrupted: { tone: 'danger', labelKey: 'home.badgeCorrupted' },
  missing: { tone: 'warning', labelKey: 'home.badgeMissing' },
};

const TRIGGER_LABEL_KEYS: Record<BackupTrigger, MessageKey> = {
  first_run: 'home.triggerFirstRun',
  manual: 'home.triggerManual',
  scheduled_daily: 'home.triggerScheduledDaily',
  app_close: 'home.triggerAppClose',
  pre_migration: 'home.triggerPreMigration',
  pre_update: 'home.triggerPreUpdate',
  pre_restore: 'home.triggerPreRestore',
  pre_destructive: 'home.triggerPreDestructive',
};

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((p) => p[0] ?? '').join('').toUpperCase() || 'G';
}

function matchesSearch(query: string, ...values: Array<string | number | null | undefined>): boolean {
  const term = query.trim().toLocaleLowerCase();
  return !term || values.some((value) => String(value ?? '').toLocaleLowerCase().includes(term));
}

function memberProfileLabel(value: string, locale: 'ar' | 'en'): string {
  const labels: Record<string, [string, string]> = {
    search: ['بحث', 'Search'], member_no: ['رقم العضوية', 'Member number'], barcode: ['باركود', 'Barcode'], qr: ['QR', 'QR'], manual: ['يدوي', 'Manual'], import: ['استيراد', 'Import'],
    created: ['إنشاء اشتراك', 'Created'], renewed: ['تجديد', 'Renewed'], upgraded: ['ترقية', 'Upgraded'], downgraded: ['تخفيض', 'Downgraded'], frozen: ['تجميد', 'Frozen'], unfrozen: ['إنهاء التجميد', 'Unfrozen'], extended: ['تمديد', 'Extended'], visits_transferred: ['نقل زيارات', 'Visits transferred'], fee_added: ['إضافة رسوم', 'Fee added'], discount_applied: ['خصم', 'Discount applied'], suspended: ['إيقاف', 'Suspended'], reactivated: ['إعادة تفعيل', 'Reactivated'], cancelled: ['إلغاء', 'Cancelled'], refunded: ['استرداد', 'Refunded'], payment_allocated: ['تخصيص دفعة', 'Payment allocated'],
    membership: ['اشتراك', 'Membership'], pt: ['تدريب شخصي', 'Personal training'], class: ['حصة', 'Class'], pos: ['مبيعات', 'POS'], service: ['خدمة', 'Service'], purchase: ['مشتريات', 'Purchase'], payroll: ['رواتب', 'Payroll'], expense: ['مصروف', 'Expense'],
    membership_new: ['اشتراك جديد', 'New membership'], membership_renewal: ['تجديد اشتراك', 'Membership renewal'], class_booking: ['حجز حصة', 'Class booking'], installment: ['قسط', 'Installment'], debt_settlement: ['سداد مديونية', 'Debt settlement'], refund: ['استرداد', 'Refund'], other: ['أخرى', 'Other'],
    scheduled: ['مجدول', 'Scheduled'], checked_in: ['تم الحضور', 'Checked in'], completed: ['مكتمل', 'Completed'], no_show: ['غياب مسجل', 'No-show'], rescheduled: ['أعيدت جدولته', 'Rescheduled'], active: ['نشط', 'Active'], expired: ['منتهي', 'Expired'],
    booked: ['محجوز', 'Booked'], attended: ['حضر', 'Attended'], waitlist: ['قائمة انتظار', 'Waitlist'],
  };
  return labels[value]?.[locale === 'ar' ? 0 : 1] ?? value;
}

type HomeSection = 'overview' | 'members' | 'memberships' | 'attendance' | 'trainers' | 'pt' | 'classes' | 'finance' | 'payments' | 'reports' | 'backups' | 'session' | 'settings';
type SettingsTab = 'profile' | 'design' | 'backups' | 'language' | 'codes' | 'updates' | 'data';
const DEFAULT_CLUB_HOURS: ClubProfileSettingsDto['workingHours'] = Object.fromEntries(
  Array.from({ length: 7 }, (_, day) => [String(day), { closed: false, open: '08:00', close: '23:00' }]),
) as ClubProfileSettingsDto['workingHours'];
type MemberForm = Omit<MemberDto, 'id' | 'memberNo' | 'archivedAt' | 'createdAt' | 'updatedAt'>;
type WorkspaceNavItem = { route?: HomeSection; number?: string; labelKey: MessageKey; icon: LucideIcon; available: boolean };

function isQrLookup(value: string): boolean {
  return value.startsWith('gym-membership:v1:') || value.startsWith('gym-member:');
}

function isMemberBarcode(value: string): boolean {
  return /^MEM-/i.test(value.trim());
}

function todayYmd(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

type DashboardRange = { fromDate: string; toDate: string };
type DashboardRangePreset = 'today' | '7days' | 'month' | '30days' | 'allTime' | 'custom';
type QuickDashboardRangePreset = Exclude<DashboardRangePreset, 'custom'>;
const ALL_TIME_START_DATE = '0001-01-01';

function ymdInTimeZone(timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '00';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function shiftYmd(ymd: string, days: number): string {
  const [year, month, day] = ymd.split('-').map(Number);
  if (!year || !month || !day) return ymd;
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function dashboardRangeForPreset(timeZone: string, preset: QuickDashboardRangePreset): DashboardRange {
  const toDate = ymdInTimeZone(timeZone);
  switch (preset) {
    case 'today': return { fromDate: toDate, toDate };
    case '7days': return { fromDate: shiftYmd(toDate, -6), toDate };
    case '30days': return { fromDate: shiftYmd(toDate, -29), toDate };
    case 'month': return { fromDate: `${toDate.slice(0, 7)}-01`, toDate };
    case 'allTime': return { fromDate: ALL_TIME_START_DATE, toDate };
  }
}

function emptyMemberForm(): MemberForm {
  return {
    fullName: '', fullNameEn: null, phone: '', phoneAlt: null, email: null, birthDate: null,
    gender: null, address: null, joinDate: todayYmd(), status: 'active',
    emergencyContactName: null, emergencyContactPhone: null, emergencyContactRelation: null, notes: null,
  };
}

const APP_UPDATE_STATUS_KEYS: Record<AppUpdateState['status'], MessageKey> = {
  unsupported: 'home.updateStatusUnsupported', idle: 'home.updateStatusIdle', checking: 'home.updateStatusChecking',
  available: 'home.updateStatusAvailable', 'not-available': 'home.updateStatusCurrent', downloading: 'home.updateStatusDownloading',
  downloaded: 'home.updateStatusDownloaded', installing: 'home.updateStatusInstalling', error: 'home.updateStatusError',
};

const MEMBER_STATUS_KEYS: Record<MemberDto['status'], MessageKey> = {
  active: 'members.status.active', inactive: 'members.status.inactive',
  vip: 'members.status.vip', blacklisted: 'members.status.blacklisted',
};

function memberToForm(member: MemberDto): MemberForm {
  return {
    fullName: member.fullName, fullNameEn: member.fullNameEn, phone: member.phone,
    phoneAlt: member.phoneAlt, email: member.email, birthDate: member.birthDate,
    gender: member.gender, address: member.address, joinDate: member.joinDate,
    status: member.status, emergencyContactName: member.emergencyContactName,
    emergencyContactPhone: member.emergencyContactPhone,
    emergencyContactRelation: member.emergencyContactRelation, notes: member.notes,
  };
}

const WORKSPACE_NAV_GROUPS: ReadonlyArray<{ labelKey: MessageKey; items: readonly WorkspaceNavItem[] }> = [
  { labelKey: 'home.navGroup.main', items: [{ route: 'overview', number: '01', labelKey: 'home.overview', icon: LayoutDashboard, available: true }] },
  { labelKey: 'home.navGroup.operations', items: [
    { route: 'members', number: '02', labelKey: 'home.moduleMembers', icon: Users, available: true },
    { route: 'memberships', number: '03', labelKey: 'home.moduleMemberships', icon: CreditCard, available: true },
    { route: 'attendance', number: '04', labelKey: 'home.moduleAttendance', icon: CalendarCheck2, available: true },
    { route: 'payments', number: '05', labelKey: 'home.modulePayments', icon: Wallet, available: true },
    { route: 'reports', number: '06', labelKey: 'home.moduleReports', icon: BarChart3, available: true },
    { route: 'settings', number: '07', labelKey: 'home.settingsNav', icon: Settings2, available: true },
  ] },
];

function TableSelectionCheckbox({
  label,
  checked,
  indeterminate = false,
  onChange,
}: { label: string; checked: boolean; indeterminate?: boolean; onChange: (checked: boolean) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = indeterminate; }, [indeterminate]);
  return <input ref={ref} type="checkbox" className="gym-checkbox size-4 align-middle" aria-label={label} checked={checked} onChange={(event) => onChange(event.currentTarget.checked)} />;
}

export function WorkspaceHome({
  info,
  auth,
  showSessionControls = true,
  onLocked,
  onLoggedOut,
  onProfileUpdated,
}: {
  info: BootstrapInfoDto;
  auth: AuthResultDto;
  showSessionControls?: boolean;
  onLocked: () => void;
  onLoggedOut: () => void;
  onProfileUpdated?: () => Promise<void>;
}) {
  const { t, locale } = useI18n();
  const { themeKey, density, setThemeKey, setDensity, typography, setTypography, resetTypography, mouseEffectsEnabled, setMouseEffectsEnabled } = useTheme();
  const [selectedRowsByTable, setSelectedRowsByTable] = useState<Record<string, string[]>>({});
  const isTableRowSelected = (table: string, id: string) => selectedRowsByTable[table]?.includes(id) ?? false;
  const toggleTableRow = (table: string, id: string, checked: boolean) => setSelectedRowsByTable((current) => {
    const selected = new Set(current[table] ?? []);
    if (checked) selected.add(id); else selected.delete(id);
    return { ...current, [table]: [...selected] };
  });
  const toggleAllTableRows = (table: string, visibleIds: string[], checked: boolean) => setSelectedRowsByTable((current) => {
    const selected = new Set(current[table] ?? []);
    for (const id of visibleIds) { if (checked) selected.add(id); else selected.delete(id); }
    return { ...current, [table]: [...selected] };
  });
  const tableSelectAllChecked = (table: string, visibleIds: string[]) => visibleIds.length > 0 && visibleIds.every((id) => isTableRowSelected(table, id));
  const tableSelectAllMixed = (table: string, visibleIds: string[]) => {
    const selectedVisible = visibleIds.filter((id) => isTableRowSelected(table, id)).length;
    return selectedVisible > 0 && selectedVisible < visibleIds.length;
  };
  const [records, setRecords] = useState<BackupRecordDto[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [backupPolicySettings, setBackupPolicySettings] = useState<BackupPolicySettingsDto | null>(null);
  const [backupPolicyDraft, setBackupPolicyDraft] = useState<{ dailyEnabled: boolean; dailyTime: string } | null>(null);
  const [backupPolicyLoading, setBackupPolicyLoading] = useState(false);
  const [backupPolicySaving, setBackupPolicySaving] = useState(false);
  const [appUpdateState, setAppUpdateState] = useState<AppUpdateState | null>(null);
  const [appUpdateBusy, setAppUpdateBusy] = useState(false);
  const [dashboardSummary, setDashboardSummary] = useState<DashboardSummaryDto | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const dashboardRefreshRequestRef = useRef(0);
  const [memberRows, setMemberRows] = useState<MemberDto[]>([]);
  const [memberTotal, setMemberTotal] = useState(0);
  const [memberLoading, setMemberLoading] = useState(false);
  const [memberQuery, setMemberQuery] = useState('');
  const [memberStatusFilter, setMemberStatusFilter] = useState('all');
  const [memberDialogOpen, setMemberDialogOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<MemberDto | null>(null);
  const [memberForm, setMemberForm] = useState<MemberForm>(() => emptyMemberForm());
  const [memberSaving, setMemberSaving] = useState(false);
  const [memberSubscriptionPlanId, setMemberSubscriptionPlanId] = useState('');
  const [memberOriginalPlanId, setMemberOriginalPlanId] = useState('');
  const [memberChangeTiming, setMemberChangeTiming] = useState<'immediate' | 'after_current'>('after_current');
  const [walkInFinance, setWalkInFinance] = useState<FinanceOverviewDto | null>(null);
  const [walkInFinanceLoading, setWalkInFinanceLoading] = useState(false);
  const [walkInAmount, setWalkInAmount] = useState('20');
  const [walkInCustomer, setWalkInCustomer] = useState('');
  const [walkInCashboxId, setWalkInCashboxId] = useState('');
  const [walkInPaymentMethodId, setWalkInPaymentMethodId] = useState('');
  const [walkInReference, setWalkInReference] = useState('');
  const [walkInSaving, setWalkInSaving] = useState(false);
  const [memberDeleteTarget, setMemberDeleteTarget] = useState<MemberDto | null>(null);
  const [memberDeleting, setMemberDeleting] = useState(false);
  const [memberDeleteError, setMemberDeleteError] = useState<string | null>(null);
  const [bulkActionLoading, setBulkActionLoading] = useState(false);
  const [bulkDialog, setBulkDialog] = useState<'deleteMembers' | 'archiveMembers' | 'archiveTrainers' | 'cancelPTSessions' | null>(null);
  const [bulkReason, setBulkReason] = useState('');
  const [bulkMemberStatus, setBulkMemberStatus] = useState<MemberDto['status']>('active');
  const [bulkTrainerStatus, setBulkTrainerStatus] = useState<TrainerDto['status']>('active');
  const [memberProfile, setMemberProfile] = useState<MemberProfileDto | null>(null);
  const [memberProfileLoading, setMemberProfileLoading] = useState(false);
  const [memberProfileLoadingMore, setMemberProfileLoadingMore] = useState(false);
  const [memberProfileError, setMemberProfileError] = useState<string | null>(null);
  const [memberQrCard, setMemberQrCard] = useState<{ memberId: string; memberName: string; memberNo: string; codeMode: MemberCodeMode } | null>(null);
  const [memberCodeMode, setMemberCodeMode] = useState<MemberCodeMode>('barcode');
  const [memberCodeModeSaving, setMemberCodeModeSaving] = useState(false);
  const [membershipPlans, setMembershipPlans] = useState<MembershipPlanDto[]>([]);
  const [membershipRows, setMembershipRows] = useState<MembershipDto[]>([]);
  const [membershipLoading, setMembershipLoading] = useState(false);
  const [membershipSearch, setMembershipSearch] = useState('');
  const [membershipStatus, setMembershipStatus] = useState('all');
  const [membershipDialogOpen, setMembershipDialogOpen] = useState(false);
  const [membershipSaving, setMembershipSaving] = useState(false);
  const [membershipMemberId, setMembershipMemberId] = useState('');
  const [membershipSelectedMember, setMembershipSelectedMember] = useState<MemberDto | null>(null);
  const [membershipPlanId, setMembershipPlanId] = useState('');
  const [membershipStartDate, setMembershipStartDate] = useState(todayYmd());
  const [membershipQr, setMembershipQr] = useState<{ memberName: string; membershipNo: string; qrPayload: string } | null>(null);
  const [membershipBarcodeCard, setMembershipBarcodeCard] = useState<{ memberName: string; membershipNo: string; planName: string; startDate: string; endDate: string; barcodeId: string; barcodeValue: string } | null>(null);
  const [membershipCodesTarget, setMembershipCodesTarget] = useState<MembershipDto | null>(null);
  const [barcodeCardWidth, setBarcodeCardWidth] = useState('100');
  const [barcodeCardHeight, setBarcodeCardHeight] = useState('65');
  const [barcodeCardCodeHeight, setBarcodeCardCodeHeight] = useState('82');
  const [barcodeCardShowLogo, setBarcodeCardShowLogo] = useState(true);
  const [barcodeCardShowPlan, setBarcodeCardShowPlan] = useState(true);
  const [barcodeCardShowExpiry, setBarcodeCardShowExpiry] = useState(true);
  const [membershipBarcodeHistory, setMembershipBarcodeHistory] = useState<{ membershipNo: string; rows: Awaited<ReturnType<typeof callIpc<'memberships.barcode.history'>>> } | null>(null);
  const [barcodeCancelTarget, setBarcodeCancelTarget] = useState<{ barcodeId: string; membershipNo: string } | null>(null);
  const [barcodeCancelReason, setBarcodeCancelReason] = useState('');
  const [membershipCancelTarget, setMembershipCancelTarget] = useState<MembershipDto | null>(null);
  const [membershipCancelReason, setMembershipCancelReason] = useState('');
  const [membershipCancelling, setMembershipCancelling] = useState(false);
  const [planDialogOpen, setPlanDialogOpen] = useState(false);
  const [planSaving, setPlanSaving] = useState(false);
  const [attendanceRows, setAttendanceRows] = useState<AttendanceEntryDto[]>([]);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [attendanceLookup, setAttendanceLookup] = useState('');
  const [attendanceQuery, setAttendanceQuery] = useState('');
  const [attendanceDate, setAttendanceDate] = useState(todayYmd());
  const [attendanceSaving, setAttendanceSaving] = useState(false);
  const attendanceInputRef = useRef<HTMLInputElement>(null);
  const attendanceRequestRef = useRef(false);
  const [trainerRows, setTrainerRows] = useState<TrainerDto[]>([]);
  const [trainerLoading, setTrainerLoading] = useState(false);
  const [trainerQuery, setTrainerQuery] = useState('');
  const [trainerIncludeArchived, setTrainerIncludeArchived] = useState(false);
  const [trainerArchiveId, setTrainerArchiveId] = useState<string | null>(null);
  const [trainerArchiveReason, setTrainerArchiveReason] = useState('');
  const [trainerDialogOpen, setTrainerDialogOpen] = useState(false);
  const [trainerSaving, setTrainerSaving] = useState(false);
  const [ptPackages, setPtPackages] = useState<PTPackageDto[]>([]);
  const [ptSessions, setPtSessions] = useState<PTSessionDto[]>([]);
  const [ptLoading, setPtLoading] = useState(false);
  const [ptSaving, setPtSaving] = useState(false);
  const [ptPackageDialogOpen, setPtPackageDialogOpen] = useState(false);
  const [ptSessionPackageId, setPtSessionPackageId] = useState<string | null>(null);
  const [ptMemberId, setPtMemberId] = useState('');
  const [ptTrainerId, setPtTrainerId] = useState('');
  const [ptPackageName, setPtPackageName] = useState('جلسات تدريب شخصي');
  const [ptSessionCount, setPtSessionCount] = useState('8');
  const [ptPackagePrice, setPtPackagePrice] = useState('');
  const [ptStartDate, setPtStartDate] = useState(todayYmd());
  const [ptScheduledStart, setPtScheduledStart] = useState('');
  const [ptDuration, setPtDuration] = useState('60');
  const [ptCancelId, setPtCancelId] = useState<string | null>(null);
  const [ptCancelReason, setPtCancelReason] = useState('');
  const [groupClasses, setGroupClasses] = useState<GroupClassDto[]>([]);
  const [classSchedules, setClassSchedules] = useState<ClassScheduleDto[]>([]);
  const [classBookings, setClassBookings] = useState<ClassBookingDto[]>([]);
  const [classLoading, setClassLoading] = useState(false);
  const [classSaving, setClassSaving] = useState(false);
  const [classCreateOpen, setClassCreateOpen] = useState(false);
  const [classCode, setClassCode] = useState('YOGA');
  const [className, setClassName] = useState('يوغا');
  const [classDuration, setClassDuration] = useState('60');
  const [classCapacity, setClassCapacity] = useState('20');
  const [classPrice, setClassPrice] = useState('0');
  const [classTrainerId, setClassTrainerId] = useState('');
  const [classScheduleId, setClassScheduleId] = useState<string | null>(null);
  const [classScheduleStart, setClassScheduleStart] = useState('');
  const [classRosterId, setClassRosterId] = useState<string | null>(null);
  const [classMemberId, setClassMemberId] = useState('');
  const [reportsData, setReportsData] = useState<ReportsOverviewDto | null>(null);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsQuery, setReportsQuery] = useState('');
  const [paymentsData, setPaymentsData] = useState<PaymentsOverviewDto | null>(null);
  const [membershipInitialPayment, setMembershipInitialPayment] = useState('0');
  const [paymentsQuery, setPaymentsQuery] = useState('');
  const [paymentsLoading, setPaymentsLoading] = useState(false);
  const [paymentInvoice, setPaymentInvoice] = useState<PaymentsOverviewDto['outstandingInvoices'][number] | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentCashboxId, setPaymentCashboxId] = useState('');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [paymentReceipt, setPaymentReceipt] = useState<{ receiptNo: string; memberName: string; invoiceNo: string; amountMinor: number; currencyCode: string } | null>(null);
  const [attendanceScanResult, setAttendanceScanResult] = useState<AttendanceCheckInDto | null>(null);
  const [cameraQrOpen, setCameraQrOpen] = useState(false);
  const [editingTrainerId, setEditingTrainerId] = useState<string | null>(null);
  const [trainerName, setTrainerName] = useState('');
  const [trainerPhone, setTrainerPhone] = useState('');
  const [trainerHireDate, setTrainerHireDate] = useState(todayYmd());
  const [trainerEmploymentType, setTrainerEmploymentType] = useState<'full_time' | 'part_time' | 'freelance'>('full_time');
  const [trainerSpecialties, setTrainerSpecialties] = useState('');
  const [planCode, setPlanCode] = useState('MONTHLY');
  const [planName, setPlanName] = useState('اشتراك شهري');
  const [planPrice, setPlanPrice] = useState('');
  const [dashboardRange, setDashboardRange] = useState(() => dashboardRangeForPreset(info.defaults.timezone, 'allTime'));
  const [dashboardRangeDraft, setDashboardRangeDraft] = useState(() => dashboardRangeForPreset(info.defaults.timezone, 'allTime'));
  const [dashboardRangePreset, setDashboardRangePreset] = useState<DashboardRangePreset>('allTime');
  const [creating, setCreating] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [pin, setPin] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => typeof window !== 'undefined' && window.innerWidth < 1024);
  const [activeSection, setActiveSection] = useState<HomeSection>('overview');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('profile');
  const [dataManagementAction, setDataManagementAction] = useState<DataManagementAction | null>(null);
  const [dataManagementPassword, setDataManagementPassword] = useState('');
  const [dataManagementConfirmation, setDataManagementConfirmation] = useState('');
  const [dataManagementBusy, setDataManagementBusy] = useState(false);
  const initialClubProfile: ClubProfileSettingsDto = info.clubProfile ? {
    ...info.clubProfile,
    workingHours: { ...DEFAULT_CLUB_HOURS, ...info.clubProfile.workingHours },
    holidays: [...info.clubProfile.holidays],
    contactLinks: { ...info.clubProfile.contactLinks },
  } : {
    name: info.gymName ?? '', nameEn: info.gymNameEn, legalName: null, logoRelativePath: null,
    address: '', city: null, country: 'EG', phone: '', phoneAlt: null, email: null, website: null,
    taxRegistrationNo: null, commercialRegistrationNo: null,
    defaultCurrencyCode: info.defaults.currencyCode, timezone: info.defaults.timezone,
    timeFormat: '12h', dateFormat: info.defaults.dateFormat as ClubProfileSettingsDto['dateFormat'], numberFormat: 'latn',
    weekStartsOn: 6, workingHours: DEFAULT_CLUB_HOURS, holidays: [], contactLinks: {},
  };
  const [clubProfileSettings, setClubProfileSettings] = useState<ClubProfileSettingsDto>(initialClubProfile);
  const [clubProfileDraft, setClubProfileDraft] = useState(() => ({
    name: initialClubProfile.name,
    phone: initialClubProfile.phone,
    logoRelativePath: initialClubProfile.logoRelativePath ?? '',
    defaultCurrencyCode: initialClubProfile.defaultCurrencyCode,
    timezone: initialClubProfile.timezone,
    timeFormat: initialClubProfile.timeFormat,
    dateFormat: initialClubProfile.dateFormat,
    workingHours: { ...DEFAULT_CLUB_HOURS, ...initialClubProfile.workingHours },
    holidays: [...initialClubProfile.holidays],
  }));
  const [clubProfileSaving, setClubProfileSaving] = useState(false);
  const [clubLogoPendingDataUrl, setClubLogoPendingDataUrl] = useState('');
  const [clubLogoPreview, setClubLogoPreview] = useState(() => {
    if (info.clubLogoDataUrl) return info.clubLogoDataUrl;
    if (typeof window === 'undefined') return '';
    try { return window.localStorage.getItem('gym.profile.logo') ?? ''; } catch { return ''; }
  });
  const [notice, setNotice] = useState<Notice>(null);
  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), notice.tone === 'danger' ? 12_000 : 5_000);
    return () => window.clearTimeout(timeout);
  }, [notice]);
  const [created, setCreated] = useState<VerifiedBackupDto | null>(null);
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

  const tz = info.defaults.timezone;
  const digitStyle = typography.digitStyle;
  const numberingSystem = digitStyle === 'arabic' ? 'arab' : 'latn';
  const numberLocale = `${locale === 'ar' ? 'ar-EG' : 'en-US'}-u-nu-${numberingSystem}`;
  const gymTitle = t('app.name');
  const gymDisplayName = (locale === 'ar' ? clubProfileSettings.name : clubProfileSettings.nameEn?.trim() || clubProfileSettings.name).trim()
    || (locale === 'ar' ? info.gymName?.trim() : info.gymNameEn?.trim() || info.gymName?.trim())
    || gymTitle;
  const filteredExpiryAlerts = reportsData?.expiryAlerts.filter((row) => matchesSearch(reportsQuery, row.memberName, row.memberNo, row.planName)) ?? [];
  const filteredRecentMembers = reportsData?.recentMembers.filter((row) => matchesSearch(reportsQuery, row.fullName, row.memberNo)) ?? [];
  const filteredRecentRenewals = reportsData?.recentRenewals.filter((row) => matchesSearch(reportsQuery, row.memberName, row.membershipNo, row.planName)) ?? [];
  const membershipCardAccent = 'black';
  const membershipBarcodeInk = 'black';
  const roleLabel = locale === 'ar' ? auth.user.roleNameAr : auth.user.roleNameEn;
  const activeLabelKey = WORKSPACE_NAV_GROUPS.flatMap((group) => group.items).find((item) => item.route === activeSection)?.labelKey ?? 'home.overview';
  const fmt = (iso: string | null | undefined) => formatLocalDateTime(iso, locale, tz, digitStyle, clubProfileSettings.timeFormat);
  const currencyDigits = info.catalogs.currencies.find((currency) => currency.code === info.defaults.currencyCode)?.fractionDigits ?? 2;
  const fmtNumber = (value: number) => new Intl.NumberFormat(numberLocale).format(value);
  const dashboardTrendDays = dashboardSummary?.trends.slice(-14) ?? [];
  const maxDashboardAttendance = Math.max(1, ...dashboardTrendDays.map((day) => day.attendance));
  const fmtMoney = (minor: number) => new Intl.NumberFormat(numberLocale, {
    style: 'currency', currency: info.defaults.currencyCode,
    minimumFractionDigits: currencyDigits, maximumFractionDigits: currencyDigits,
  }).format(minor / (10 ** currencyDigits));
  const fmtProfileMoney = (minor: number, currencyCode: string) => {
    const digits = info.catalogs.currencies.find((currency) => currency.code === currencyCode)?.fractionDigits ?? 2;
    return new Intl.NumberFormat(numberLocale, { style: 'currency', currency: currencyCode, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(minor / (10 ** digits));
  };
  const walkInCurrencyCode = walkInFinance?.cashboxes.find((box) => box.id === walkInCashboxId)?.currencyCode ?? info.defaults.currencyCode;
  const walkInTotalMinor = walkInFinance?.summary.walkInIncomeByCurrency.find((row) => row.currencyCode === walkInCurrencyCode)?.amountMinor ?? 0;
  const canManageBackup = auth.user.roleKey === 'owner' || auth.user.permissions.includes('backups:manage');
  const canManageProfile = auth.user.roleKey === 'owner' || auth.user.permissions.includes('settings:update');
  const clubProfileDirty = clubProfileSettings.name !== clubProfileDraft.name
    || clubProfileSettings.phone !== clubProfileDraft.phone
    || clubProfileSettings.logoRelativePath !== (clubProfileDraft.logoRelativePath || null)
    || clubProfileSettings.defaultCurrencyCode !== clubProfileDraft.defaultCurrencyCode
    || clubProfileSettings.timeFormat !== clubProfileDraft.timeFormat
    || clubProfileSettings.dateFormat !== clubProfileDraft.dateFormat
    || JSON.stringify(clubProfileSettings.workingHours) !== JSON.stringify(clubProfileDraft.workingHours)
    || JSON.stringify(clubProfileSettings.holidays) !== JSON.stringify(clubProfileDraft.holidays)
    || Boolean(clubLogoPendingDataUrl);
  const backupPolicyDirty = Boolean(backupPolicySettings && backupPolicyDraft && (
    backupPolicySettings.dailyEnabled !== backupPolicyDraft.dailyEnabled || backupPolicySettings.dailyTime !== backupPolicyDraft.dailyTime
  ));
  const dashboardRangeInvalid = !dashboardRangeDraft.fromDate || !dashboardRangeDraft.toDate || dashboardRangeDraft.fromDate > dashboardRangeDraft.toDate;
  const chooseDashboardRangePreset = (preset: DashboardRangePreset) => {
    if (preset === 'custom') {
      const nextRange = dashboardRangeDraft.fromDate === ALL_TIME_START_DATE
        ? dashboardRangeForPreset(info.defaults.timezone, 'month')
        : dashboardRangeDraft;
      setDashboardRangeDraft(nextRange);
      setDashboardRange(nextRange);
      setDashboardRangePreset('custom');
      return;
    }
    const nextRange = dashboardRangeForPreset(info.defaults.timezone, preset);
    setDashboardRangeDraft(nextRange);
    setDashboardRange(nextRange);
    setDashboardRangePreset(preset);
  };
  const updateDashboardRangeDraft = (nextRange: DashboardRange) => {
    setDashboardRangeDraft(nextRange);
    setDashboardRangePreset('custom');
    if (nextRange.fromDate && nextRange.toDate && nextRange.fromDate <= nextRange.toDate) setDashboardRange(nextRange);
  };

  const handleAuthFailure = useCallback(
    (payload: ErrorPayload): boolean => {
      if (payload.code === 'SESSION_LOCKED') {
        onLocked();
        return true;
      }
      if (payload.code === 'SESSION_EXPIRED' || payload.code === 'UNAUTHENTICATED') {
        onLoggedOut();
        return true;
      }
      return false;
    },
    [onLocked, onLoggedOut],
  );

  const refresh = useCallback(async () => {
    setLoadingList(true);
    try {
      const list = await callIpc('backups.list', { sessionToken: auth.token, limit: 50 });
      setRecords(list);
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) {
        setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
      }
    } finally {
      setLoadingList(false);
    }
  }, [auth.token, handleAuthFailure, t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const loadBackupPolicy = useCallback(async () => {
    setBackupPolicyLoading(true);
    try {
      const settings = await callIpc('backups.policy.get', { sessionToken: auth.token });
      setBackupPolicySettings(settings);
      setBackupPolicyDraft({ dailyEnabled: settings.dailyEnabled, dailyTime: settings.dailyTime });
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    } finally {
      setBackupPolicyLoading(false);
    }
  }, [auth.token, handleAuthFailure, t]);

  useEffect(() => {
    if (!auth.user.permissions.includes('members:view')) return;
    let cancelled = false;
    void callIpc('members.codeSettings.get', { sessionToken: auth.token }).then((settings) => {
      if (!cancelled) setMemberCodeMode(settings.mode);
    }).catch((err) => {
      const payload = errorPayloadOf(err);
      // Older main-process builds may not expose this global setting yet. Keep the barcode default until restart/update.
      if (!cancelled && payload.code !== 'UNKNOWN_COMMAND' && !handleAuthFailure(payload)) {
        setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
      }
    });
    return () => { cancelled = true; };
  }, [auth.token, auth.user.permissions, handleAuthFailure, t]);

  const saveMemberCodeMode = async () => {
    setMemberCodeModeSaving(true);
    try {
      const settings = await callIpc('members.codeSettings.update', { sessionToken: auth.token, mode: memberCodeMode });
      setMemberCodeMode(settings.mode);
      setNotice({ tone: 'success', title: t('home.codeSettingsSaved'), body: t('home.codeSettingsHint') });
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (payload.code === 'UNKNOWN_COMMAND') {
        setNotice({ tone: 'danger', title: t('home.codeSettingsRestartTitle'), body: t('home.codeSettingsRestartHint') });
      } else if (!handleAuthFailure(payload)) {
        setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
      }
    } finally {
      setMemberCodeModeSaving(false);
    }
  };

  const executeDataManagement = async () => {
    if (!dataManagementAction) return;
    setDataManagementBusy(true);
    try {
      const result = await callIpc('settings.dataManagement.execute', {
        sessionToken: auth.token,
        action: dataManagementAction,
        password: dataManagementPassword,
        confirmation: dataManagementConfirmation,
      });
      setDataManagementPassword('');
      setDataManagementConfirmation('');
      setDataManagementAction(null);
      if (result.restartRequired) {
        const archiveInfo = result.attachmentArchiveName
          ? (locale === 'ar' ? ` أُرفقت نسخة الملفات في ${result.attachmentArchiveName}.` : ` Attachment archive saved as ${result.attachmentArchiveName}.`)
          : '';
        const cleanupWarning = result.attachmentFileCleanupFailures > 0
          ? (locale === 'ar' ? ` تعذر تنظيف ${result.attachmentFileCleanupFailures} عنصر من مجلد المرفقات.` : ` Could not clean ${result.attachmentFileCleanupFailures} item(s) from the attachments folder.`)
          : '';
        setNotice({ tone: result.attachmentFileCleanupFailures > 0 ? 'warning' : 'success', title: locale === 'ar' ? 'اكتمل ضبط المصنع' : 'Factory reset complete', body: (locale === 'ar' ? 'سيعاد تشغيل التطبيق الآن. تم الاحتفاظ بملفات النسخ الاحتياطية.' : 'The app will restart now. Backup files were retained.') + archiveInfo + cleanupWarning });
        if (window.gym?.platform === 'browser-preview') window.setTimeout(() => window.location.reload(), 1200);
      } else {
        const details = dataManagementAction === 'customers'
          ? (locale === 'ar' ? `تم مسح بيانات ${result.affectedMembers} عميل. النسخة الآمنة: ${result.backupFileName}.` : `Cleared data for ${result.affectedMembers} customers. Safety backup: ${result.backupFileName}.`)
          : (locale === 'ar' ? `أعيدت الإعدادات الافتراضية. النسخة الآمنة: ${result.backupFileName}.` : `Default settings restored. Safety backup: ${result.backupFileName}.`);
        const archiveInfo = result.attachmentArchiveName
          ? (locale === 'ar' ? ` وأرشيف المرفقات محفوظ باسم ${result.attachmentArchiveName}.` : ` Attachment archive saved as ${result.attachmentArchiveName}.`)
          : '';
        const cleanup = result.attachmentFileCleanupFailures > 0
          ? (locale === 'ar' ? ` تعذر حذف ${result.attachmentFileCleanupFailures} ملف مرفق؛ راجع مجلد المرفقات.` : ` Could not remove ${result.attachmentFileCleanupFailures} attachment files; review the attachments folder.`)
          : '';
        setNotice({ tone: result.attachmentFileCleanupFailures > 0 ? 'warning' : 'success', title: locale === 'ar' ? 'اكتملت العملية' : 'Action complete', body: details + archiveInfo + cleanup });
      }
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    } finally {
      setDataManagementBusy(false);
    }
  };

  const saveClubLogo = (file: File | undefined) => {
    if (!file) return;
    const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
    if (!allowedTypes.includes(file.type) || file.size > 700_000) {
      setNotice({ tone: 'danger', title: t('home.clubLogoInvalid'), body: t('home.clubLogoHint') });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      setClubLogoPreview(reader.result);
      setClubLogoPendingDataUrl(reader.result);
      setNotice({ tone: 'warning', title: t('home.clubLogoSaved'), body: t('home.clubLogoHint') });
    };
    reader.readAsDataURL(file);
  };

  const clearClubLogo = () => {
    setClubLogoPreview('');
    setClubLogoPendingDataUrl('');
    setClubProfileDraft((current) => ({ ...current, logoRelativePath: '' }));
    try { window.localStorage.removeItem('gym.profile.logo'); } catch { /* best effort */ }
  };

  const saveClubProfile = async () => {
    if (!canManageProfile || !clubProfileDirty || clubProfileSaving) return;
    setClubProfileSaving(true);
    try {
      const profile = await callIpc('club.profile.update', {
        sessionToken: auth.token,
        name: clubProfileDraft.name,
        phone: clubProfileDraft.phone,
        logoRelativePath: clubProfileDraft.logoRelativePath,
        logoImageDataUrl: clubLogoPendingDataUrl,
        defaultCurrencyCode: clubProfileDraft.defaultCurrencyCode,
        timeFormat: clubProfileDraft.timeFormat,
        dateFormat: clubProfileDraft.dateFormat,
        workingHours: clubProfileDraft.workingHours,
        holidays: clubProfileDraft.holidays,
      });
      setClubProfileSettings(profile);
      setClubProfileDraft({
        name: profile.name,
        phone: profile.phone,
        logoRelativePath: profile.logoRelativePath ?? '',
        defaultCurrencyCode: profile.defaultCurrencyCode,
        timezone: profile.timezone,
        timeFormat: profile.timeFormat,
        dateFormat: profile.dateFormat,
        workingHours: { ...DEFAULT_CLUB_HOURS, ...profile.workingHours },
        holidays: [...profile.holidays],
      });
      setClubLogoPendingDataUrl('');
      try {
        if (profile.logoRelativePath && clubLogoPreview) window.localStorage.setItem('gym.profile.logo', clubLogoPreview);
        else window.localStorage.removeItem('gym.profile.logo');
      } catch { /* bootstrap and the managed image file remain the source of truth */ }
      await onProfileUpdated?.();
      setNotice({ tone: 'success', title: t('home.clubProfileSaved'), body: t('home.clubProfileSavedHint') });
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    } finally {
      setClubProfileSaving(false);
    }
  };

  const saveBackupPolicy = async () => {
    if (!backupPolicyDraft || !canManageBackup || backupPolicySaving) return;
    setBackupPolicySaving(true);
    try {
      const settings = await callIpc('backups.policy.update', {
        sessionToken: auth.token,
        dailyEnabled: backupPolicyDraft.dailyEnabled,
        dailyTime: backupPolicyDraft.dailyTime,
      });
      setBackupPolicySettings(settings);
      setBackupPolicyDraft({ dailyEnabled: settings.dailyEnabled, dailyTime: settings.dailyTime });
      setRecords(await callIpc('backups.list', { sessionToken: auth.token, limit: 50 }));
      setNotice({ tone: 'success', title: t('home.backupSettingsSaved'), body: t('home.backupSettingsSubtitle') });
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    } finally {
      setBackupPolicySaving(false);
    }
  };

  const runAppUpdateAction = async (action: Exclude<AppUpdateAction, 'state'>) => {
    const updater = window.gym?.updates;
    if (!updater || appUpdateBusy) return;
    setAppUpdateBusy(true);
    try {
      const state = action === 'check' ? await updater.check() : action === 'download' ? await updater.download() : await updater.install();
      setAppUpdateState(state);
    } catch {
      setAppUpdateState({ status: 'error', currentVersion: info.appVersion, availableVersion: null, percent: null, message: null });
    } finally {
      setAppUpdateBusy(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const updater = window.gym?.updates;
    if (!updater) {
      setAppUpdateState({ status: 'unsupported', currentVersion: info.appVersion, availableVersion: null, percent: null, message: null });
      return () => { cancelled = true; };
    }
    const unsubscribe = updater.onState((state) => { if (!cancelled) setAppUpdateState(state); });
    void updater.getState().then((state) => { if (!cancelled) setAppUpdateState(state); }).catch(() => {
      if (!cancelled) setAppUpdateState({ status: 'error', currentVersion: info.appVersion, availableVersion: null, percent: null, message: null });
    });
    return () => { cancelled = true; unsubscribe(); };
  }, [info.appVersion]);

  useEffect(() => {
    if (activeSection === 'settings') void loadBackupPolicy();
  }, [activeSection, loadBackupPolicy]);

  const refreshDashboardSummary = useCallback(async (showLoading = false) => {
    const requestId = ++dashboardRefreshRequestRef.current;
    if (showLoading) setDashboardLoading(true);
    try {
      const summary = await callIpc('dashboard.summary', {
        sessionToken: auth.token,
        fromDate: dashboardRange.fromDate,
        toDate: dashboardRange.toDate,
      });
      if (requestId === dashboardRefreshRequestRef.current) setDashboardSummary(summary);
    } catch (err) {
      if (requestId !== dashboardRefreshRequestRef.current) return;
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    } finally {
      if (requestId === dashboardRefreshRequestRef.current) setDashboardLoading(false);
    }
  }, [auth.token, dashboardRange.fromDate, dashboardRange.toDate, handleAuthFailure, t]);

  useEffect(() => {
    if (activeSection !== 'overview') return;
    void refreshDashboardSummary(true);
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') void refreshDashboardSummary();
    };
    const timer = window.setInterval(refreshIfVisible, 15_000);
    window.addEventListener('focus', refreshIfVisible);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshIfVisible);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [activeSection, refreshDashboardSummary]);

  const loadMembers = useCallback(async () => {
    setMemberLoading(true);
    try {
      const result = await callIpc('members.list', {
        sessionToken: auth.token,
        query: memberQuery,
        ...(memberStatusFilter !== 'all' ? { status: memberStatusFilter as MemberDto['status'] } : {}),
        includeArchived: true,
        limit: 100,
        offset: 0,
      });
      setMemberRows(result.rows);
      setMemberTotal(result.total);
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    } finally {
      setMemberLoading(false);
    }
  }, [auth.token, handleAuthFailure, memberQuery, memberStatusFilter, t]);

  useEffect(() => {
    if (activeSection === 'members') void loadMembers();
  }, [activeSection, loadMembers]);

  const loadMemberSubscriptionOptions = useCallback(async () => {
    try {
      const [plans, subscriptions] = await Promise.all([
        callIpc('memberships.plans.list', { sessionToken: auth.token }),
        callIpc('memberships.list', { sessionToken: auth.token, status: 'all', limit: 100, offset: 0 }),
      ]);
      setMembershipPlans(plans);
      setMembershipRows(subscriptions.rows);
      setMemberSubscriptionPlanId((current) => current || plans[0]?.id || '');
    } catch {
      setMembershipPlans([]);
      setMembershipRows([]);
    }
  }, [auth.token]);

  const loadWalkInFinance = useCallback(async () => {
    setWalkInFinanceLoading(true);
    try {
      const result = await callIpc('finance.overview', {
        sessionToken: auth.token, fromDate: ALL_TIME_START_DATE, toDate: ymdInTimeZone(clubProfileSettings.timezone),
      });
      if (!result || !Array.isArray(result.cashboxes) || !Array.isArray(result.paymentMethods) || !Array.isArray(result.incomeCategories) || !result.summary || !Array.isArray(result.summary.walkInIncomeByCurrency)) {
        setWalkInFinance(null);
        return;
      }
      setWalkInFinance(result);
      setWalkInCashboxId((current) => current || result.cashboxes.find((box) => box.isDefault)?.id || result.cashboxes[0]?.id || '');
      setWalkInPaymentMethodId((current) => current || result.paymentMethods.find((method) => !method.requiresReference)?.id || result.paymentMethods[0]?.id || '');
    } catch {
      // Finance access is optional for the member workflow; avoid surfacing a second page-level error.
      setWalkInFinance(null);
    } finally {
      setWalkInFinanceLoading(false);
    }
  }, [auth.token, clubProfileSettings.timezone]);

  useEffect(() => {
    if (activeSection === 'members') {
      void loadWalkInFinance();
      void loadMemberSubscriptionOptions();
    }
  }, [activeSection, loadWalkInFinance, loadMemberSubscriptionOptions]);

  const loadMembershipWorkspace = useCallback(async () => {
    setMembershipLoading(true);
    try {
      const [plans, subscriptions, membersResult] = await Promise.all([
        callIpc('memberships.plans.list', { sessionToken: auth.token }),
        callIpc('memberships.list', { sessionToken: auth.token, query: membershipSearch, status: membershipStatus as 'all' | MembershipDto['status'], limit: 100, offset: 0 }),
        callIpc('members.list', { sessionToken: auth.token, limit: 100, offset: 0 }),
      ]);
      setMembershipPlans(plans);
      setMembershipRows(subscriptions.rows);
      setMemberRows(membersResult.rows.filter((member) => !member.archivedAt));
      setMembershipMemberId((current) => current || membersResult.rows.find((member) => !member.archivedAt)?.id || '');
      setMembershipPlanId((current) => current || plans[0]?.id || '');
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    } finally {
      setMembershipLoading(false);
    }
  }, [auth.token, handleAuthFailure, membershipSearch, membershipStatus, t]);

  useEffect(() => {
    if (activeSection === 'memberships') void loadMembershipWorkspace();
  }, [activeSection, loadMembershipWorkspace]);

  const loadClassWorkspace = useCallback(async () => {
    setClassLoading(true);
    try {
      const [classes, schedules, trainerResult, memberResult] = await Promise.all([
        callIpc('classes.list', { sessionToken: auth.token }), callIpc('classes.schedules.list', { sessionToken: auth.token }),
        callIpc('trainers.list', { sessionToken: auth.token, status: 'active', limit: 100, offset: 0 }),
        callIpc('members.list', { sessionToken: auth.token, limit: 100, offset: 0 }),
      ]);
      setGroupClasses(classes); setClassSchedules(schedules);
      setTrainerRows(trainerResult.rows.filter((row) => row.status === 'active' && !row.archivedAt));
      setMemberRows(memberResult.rows.filter((row) => !row.archivedAt));
      setClassTrainerId((value) => value || trainerResult.rows.find((row) => row.status === 'active' && !row.archivedAt)?.id || '');
      setClassMemberId((value) => value || memberResult.rows.find((row) => !row.archivedAt)?.id || '');
    } catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
    finally { setClassLoading(false); }
  }, [auth.token, handleAuthFailure, t]);

  useEffect(() => { if (activeSection === 'classes') void loadClassWorkspace(); }, [activeSection, loadClassWorkspace]);

  const createGroupClass = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setClassSaving(true);
    try {
      await callIpc('classes.create', { sessionToken: auth.token, code: classCode, name: className, nameEn: null,
        durationMinutes: Number(classDuration), capacity: Number(classCapacity), dropInPriceMinor: Math.round(Number(classPrice) * 100), trainerId: classTrainerId || null });
      setClassCreateOpen(false); setNotice({ tone: 'success', title: t('classes.created'), body: className }); await loadClassWorkspace();
    } catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
    finally { setClassSaving(false); }
  };

  const scheduleGroupClass = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!classScheduleId) return; setClassSaving(true);
    const classRow = groupClasses.find((row) => row.id === classScheduleId);
    if (!classRow) return;
    try {
      await callIpc('classes.schedule', { sessionToken: auth.token, classId: classRow.id, trainerId: classTrainerId,
        startAt: new Date(classScheduleStart).toISOString(), room: null });
      setClassScheduleId(null); setNotice({ tone: 'success', title: t('classes.scheduled'), body: classRow.name }); await loadClassWorkspace();
    } catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
    finally { setClassSaving(false); }
  };

  const openClassRoster = async (scheduleId: string) => {
    try { setClassBookings(await callIpc('classes.bookings.list', { sessionToken: auth.token, scheduleId })); setClassRosterId(scheduleId); }
    catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
  };

  const bookMemberInClass = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!classRosterId) return; setClassSaving(true);
    try { await callIpc('classes.book', { sessionToken: auth.token, scheduleId: classRosterId, memberId: classMemberId }); setClassBookings(await callIpc('classes.bookings.list', { sessionToken: auth.token, scheduleId: classRosterId })); await loadClassWorkspace(); }
    catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
    finally { setClassSaving(false); }
  };

  const markClassAttendance = async (booking: ClassBookingDto) => {
    try { await callIpc('classes.attendance.mark', { sessionToken: auth.token, bookingId: booking.id }); setClassBookings(await callIpc('classes.bookings.list', { sessionToken: auth.token, scheduleId: booking.scheduleId })); await loadClassWorkspace(); }
    catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
  };

  const loadPTWorkspace = useCallback(async () => {
    setPtLoading(true);
    try {
      const [packages, sessions, memberResult, trainerResult] = await Promise.all([
        callIpc('pt.packages.list', { sessionToken: auth.token }), callIpc('pt.sessions.list', { sessionToken: auth.token }),
        callIpc('members.list', { sessionToken: auth.token, limit: 100, offset: 0 }),
        callIpc('trainers.list', { sessionToken: auth.token, status: 'active', limit: 100, offset: 0 }),
      ]);
      setPtPackages(packages); setPtSessions(sessions);
      setMemberRows(memberResult.rows.filter((item) => !item.archivedAt)); setTrainerRows(trainerResult.rows.filter((item) => !item.archivedAt));
      setPtMemberId((current) => current || memberResult.rows.find((item) => !item.archivedAt)?.id || '');
      setPtTrainerId((current) => current || trainerResult.rows.find((item) => !item.archivedAt && item.status === 'active')?.id || '');
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    } finally { setPtLoading(false); }
  }, [auth.token, handleAuthFailure, t]);

  useEffect(() => { if (activeSection === 'pt') void loadPTWorkspace(); }, [activeSection, loadPTWorkspace]);

  const createPTPackage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setPtSaving(true);
    try {
      const pkg = await callIpc('pt.packages.create', { sessionToken: auth.token, memberId: ptMemberId, trainerId: ptTrainerId,
        name: ptPackageName, totalSessions: Number(ptSessionCount), priceMinor: Math.round(Number(ptPackagePrice) * 100), startDate: ptStartDate });
      setPtPackageDialogOpen(false); setNotice({ tone: 'success', title: t('pt.packageCreated'), body: `${pkg.name} · ${pkg.totalSessions} · ${pkg.invoiceId ? t('pt.invoiceCreated') : ''}` });
      await loadPTWorkspace();
    } catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
    finally { setPtSaving(false); }
  };

  const schedulePTSession = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!ptSessionPackageId) return; setPtSaving(true);
    try {
      const session = await callIpc('pt.sessions.schedule', { sessionToken: auth.token, packageId: ptSessionPackageId,
        scheduledStart: new Date(ptScheduledStart).toISOString(), durationMinutes: Number(ptDuration) });
      setPtSessionPackageId(null); setNotice({ tone: 'success', title: t('pt.sessionScheduled'), body: `${session.memberName} · ${formatDigits(session.scheduledStart, digitStyle)}` });
      await loadPTWorkspace();
    } catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
    finally { setPtSaving(false); }
  };

  const completePTSession = async (session: PTSessionDto) => {
    try { await callIpc('pt.sessions.complete', { sessionToken: auth.token, id: session.id, trainerNotes: null }); setNotice({ tone: 'success', title: t('pt.sessionCompleted'), body: session.memberName }); await loadPTWorkspace(); }
    catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
  };

  const cancelPTSession = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!ptCancelId) return;
    try { await callIpc('pt.sessions.cancel', { sessionToken: auth.token, id: ptCancelId, reason: ptCancelReason }); setPtCancelId(null); setPtCancelReason(''); setNotice({ tone: 'success', title: t('pt.sessionCancelled'), body: '' }); await loadPTWorkspace(); }
    catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
  };

  const loadTrainers = useCallback(async () => {
    setTrainerLoading(true);
    try {
      const result = await callIpc('trainers.list', { sessionToken: auth.token, query: trainerQuery, includeArchived: trainerIncludeArchived, limit: 100, offset: 0 });
      setTrainerRows(result.rows);
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    } finally { setTrainerLoading(false); }
  }, [auth.token, handleAuthFailure, t, trainerIncludeArchived, trainerQuery]);

  useEffect(() => { if (activeSection === 'trainers') void loadTrainers(); }, [activeSection, loadTrainers]);

  const openCreateTrainer = () => {
    setEditingTrainerId(null); setTrainerName(''); setTrainerPhone(''); setTrainerHireDate(todayYmd());
    setTrainerEmploymentType('full_time'); setTrainerSpecialties(''); setTrainerDialogOpen(true);
  };

  const openEditTrainer = (trainer: TrainerDto) => {
    setEditingTrainerId(trainer.id); setTrainerName(trainer.fullName); setTrainerPhone(trainer.phone);
    setTrainerHireDate(trainer.hireDate); setTrainerEmploymentType(trainer.employmentType);
    setTrainerSpecialties(trainer.specialties.join(', ')); setTrainerDialogOpen(true);
  };

  const saveTrainer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setTrainerSaving(true);
    const fields = { fullName: trainerName.trim(), fullNameEn: null, phone: trainerPhone.trim(), email: null, hireDate: trainerHireDate,
      employmentType: trainerEmploymentType, specialties: trainerSpecialties.split(',').map((item) => item.trim()).filter(Boolean),
      certifications: null, notes: null, status: 'active' as const };
    try {
      const saved = editingTrainerId
        ? await callIpc('trainers.update', { sessionToken: auth.token, id: editingTrainerId, fields })
        : await callIpc('trainers.create', { sessionToken: auth.token, fields });
      setNotice({ tone: 'success', title: t('trainers.saved'), body: `${saved.trainerNo} · ${saved.fullName}` });
      setTrainerDialogOpen(false); await loadTrainers();
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    } finally { setTrainerSaving(false); }
  };

  const archiveTrainer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!trainerArchiveId) return;
    try {
      await callIpc('trainers.archive', { sessionToken: auth.token, id: trainerArchiveId, reason: trainerArchiveReason });
      setTrainerArchiveId(null); setTrainerArchiveReason(''); await loadTrainers();
      setNotice({ tone: 'success', title: t('trainers.archived'), body: '' });
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    }
  };

  const restoreTrainer = async (id: string) => {
    try {
      await callIpc('trainers.restore', { sessionToken: auth.token, id });
      await loadTrainers(); setNotice({ tone: 'success', title: t('trainers.restored'), body: '' });
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    }
  };

  const loadAttendance = useCallback(async () => {
    setAttendanceLoading(true);
    try {
      setAttendanceRows(await callIpc('attendance.list', { sessionToken: auth.token, businessDate: attendanceDate, query: attendanceQuery, limit: 100 }));
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    } finally {
      setAttendanceLoading(false);
    }
  }, [attendanceDate, attendanceQuery, auth.token, handleAuthFailure, t]);

  useEffect(() => { if (activeSection === 'attendance') void loadAttendance(); }, [activeSection, loadAttendance]);

  const loadReports = useCallback(async () => {
    setReportsLoading(true);
    try { setReportsData(await callIpc('reports.overview', { sessionToken: auth.token, fromDate: dashboardRange.fromDate, toDate: dashboardRange.toDate })); }
    catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
    finally { setReportsLoading(false); }
  }, [auth.token, dashboardRange.fromDate, dashboardRange.toDate, handleAuthFailure, t]);

  useEffect(() => { if (activeSection === 'reports') void loadReports(); }, [activeSection, loadReports]);

  const exportReportsCsv = () => {
    if (!reportsData) return;
    const quote = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`;
    const rows = [[locale === 'ar' ? 'نوع السجل' : 'Record type', locale === 'ar' ? 'الاسم' : 'Name', locale === 'ar' ? 'الكود' : 'Code', locale === 'ar' ? 'التاريخ' : 'Date'],
      ...reportsData.recentMembers.map((row) => [locale === 'ar' ? 'عضو' : 'Member', row.fullName, row.memberNo, row.joinDate]),
      ...reportsData.expiryAlerts.map((row) => [locale === 'ar' ? 'اشتراك قريب الانتهاء' : 'Expiring membership', row.memberName, row.membershipNo, row.endDate]),
      ...reportsData.recentRenewals.map((row) => [locale === 'ar' ? 'تجديد' : 'Renewal', row.memberName, row.membershipNo, row.startDate])];
    const csv = `\\uFEFF${rows.map((row) => row.map(quote).join(',')).join('\\r\\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `gym-report-${reportsData.range.fromDate}-${reportsData.range.toDate}.csv`; anchor.click(); URL.revokeObjectURL(url);
  };

  const loadPayments = useCallback(async () => {
    setPaymentsLoading(true);
    try {
      const result = await callIpc('payments.overview', { sessionToken: auth.token, query: paymentsQuery, fromDate: dashboardRange.fromDate, toDate: dashboardRange.toDate });
      setPaymentsData(result);
      setPaymentCashboxId((value) => value || result.cashboxes.find((box) => box.isDefault)?.id || result.cashboxes[0]?.id || '');
      setPaymentMethodId((value) => value || result.paymentMethods.find((method) => method.code === 'cash')?.id || result.paymentMethods[0]?.id || '');
    } catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
    finally { setPaymentsLoading(false); }
  }, [auth.token, dashboardRange.fromDate, dashboardRange.toDate, handleAuthFailure, paymentsQuery, t]);

  useEffect(() => { if (activeSection === 'payments') void loadPayments(); }, [activeSection, loadPayments]);

  const openPaymentDialog = (invoice: PaymentsOverviewDto['outstandingInvoices'][number]) => {
    setPaymentInvoice(invoice); setPaymentAmount((invoice.outstandingMinor / (10 ** currencyDigits)).toFixed(currencyDigits)); setPaymentReference(''); setPaymentReceipt(null);
  };

  const collectPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!paymentInvoice) return; setPaymentSaving(true);
    try {
      const amountMinor = Math.round(Number(paymentAmount) * (10 ** currencyDigits));
      const result = await callIpc('payments.collect', { sessionToken: auth.token, invoiceId: paymentInvoice.id, cashboxId: paymentCashboxId,
        paymentMethodId, amountMinor, paidAtDate: todayYmd(), reference: paymentReference.trim() || null });
      setPaymentReceipt({ receiptNo: result.receiptNo, memberName: paymentInvoice.memberName, invoiceNo: paymentInvoice.invoiceNo, amountMinor, currencyCode: paymentInvoice.currencyCode });
      setPaymentInvoice(null); setNotice({ tone: 'success', title: locale === 'ar' ? 'تم تسجيل الدفعة' : 'Payment recorded', body: result.receiptNo });
      await loadPayments();
    } catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
    finally { setPaymentSaving(false); }
  };

  const collectMembershipInitialPayment = async (invoiceId: string | null, totalMinor: number, memberName: string, invoiceNo?: string) => {
    const amountMinor = Math.round(Number(membershipInitialPayment || 0) * (10 ** currencyDigits));
    if (amountMinor <= 0) return { paidMinor: 0, failed: false };
    if (!invoiceId || amountMinor > totalMinor || !paymentCashboxId || !paymentMethodId) {
      setNotice({ tone: 'danger', title: locale === 'ar' ? 'تعذر تسجيل الدفعة' : 'Could not record payment',
        body: locale === 'ar' ? 'تحقق من المبلغ وطريقة الدفع والخزينة. تم إنشاء الاشتراك والفاتورة ويمكن تحصيلهما من المدفوعات.' : 'Check the amount, payment method, and cashbox. The membership and invoice were created and can be collected from Payments.' });
      return { paidMinor: 0, failed: true };
    }
    try {
      await callIpc('payments.collect', { sessionToken: auth.token, invoiceId, cashboxId: paymentCashboxId, paymentMethodId,
        amountMinor, paidAtDate: todayYmd(), reference: paymentReference.trim() || null });
      setMembershipInitialPayment('0'); setPaymentReference('');
      if (activeSection === 'payments') await loadPayments();
      return { paidMinor: amountMinor, failed: false };
    } catch (err) {
      const payload = errorPayloadOf(err);
      setNotice({ tone: 'danger', title: locale === 'ar' ? 'تم إنشاء الاشتراك والفاتورة، لكن تعذر تسجيل الدفعة' : 'Membership and invoice created, but payment failed',
        body: `${describeError(payload, t)} · ${invoiceNo ?? memberName}` });
      return { paidMinor: 0, failed: true };
    }
  };

  const checkInLookup = useCallback(async (lookup: string, method: 'search' | 'qr' | 'barcode' | 'member_no') => {
    if (attendanceRequestRef.current || !lookup.trim()) return;
    attendanceRequestRef.current = true;
    const detectedMethod = isQrLookup(lookup) ? 'qr' : /^GMB-/i.test(lookup.trim()) ? 'barcode' : isMemberBarcode(lookup) ? 'member_no' : method;
    setAttendanceSaving(true);
    try {
      const result = await callIpc('attendance.checkIn', { sessionToken: auth.token, lookup, method: detectedMethod });
      setAttendanceScanResult(result);
      if (result.allowed) {
        setNotice({ tone: 'success', title: t('attendance.checkedIn'), body: `${result.entry.memberName} · ${result.entry.memberNo}` });
      } else setNotice({ tone: 'warning', title: t('attendance.denied'), body: locale === 'ar' ? result.messageAr : result.messageEn });
      await loadAttendance();
      if (result.allowed) void refreshDashboardSummary();
    } catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
    finally {
      setAttendanceLookup('');
      attendanceRequestRef.current = false;
      setAttendanceSaving(false);
      window.setTimeout(() => attendanceInputRef.current?.focus(), 0);
    }
  }, [auth.token, handleAuthFailure, loadAttendance, locale, refreshDashboardSummary, t]);

  const submitCheckIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const method = isQrLookup(attendanceLookup) ? 'qr' : /^GMB-/i.test(attendanceLookup.trim()) ? 'barcode' : isMemberBarcode(attendanceLookup) ? 'member_no' : 'search';
    await checkInLookup(attendanceLookup, method);
  };

  const handleScanKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if ((event.key === 'Enter' || event.key === 'Tab') && event.currentTarget.value.trim().length >= 2) {
      event.preventDefault();
      const value = event.currentTarget.value.trim();
      const method = isQrLookup(value) ? 'qr' : /^GMB-/i.test(value) ? 'barcode' : isMemberBarcode(value) ? 'member_no' : 'search';
      void checkInLookup(value, method);
    }
  };

  const handleCameraQrDecoded = useCallback((value: string) => {
    setCameraQrOpen(false); setAttendanceLookup(value); void checkInLookup(value, 'qr');
  }, [checkInLookup]);

  const submitCheckOut = async (entry: AttendanceEntryDto) => {
    try {
      await callIpc('attendance.checkOut', { sessionToken: auth.token, attendanceId: entry.id });
      setNotice({ tone: 'success', title: t('attendance.checkedOut'), body: entry.memberName });
      await loadAttendance();
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    }
  };

  async function runBulkAction<T extends { id: string }>(table: string, rows: T[], action: (row: T) => Promise<unknown>, refresh: () => Promise<void>, title: string) {
    if (!rows.length) return;
    setBulkActionLoading(true);
    let completed = 0;
    const failedIds: string[] = [];
    const failureMessages: string[] = [];
    try {
      for (const row of rows) {
        try { await action(row); completed += 1; }
        catch (error) { failedIds.push(row.id); failureMessages.push(describeError(errorPayloadOf(error), t)); }
      }
      const completedIds = new Set(rows.filter((row) => !failedIds.includes(row.id)).map((row) => row.id));
      setSelectedRowsByTable((current) => ({ ...current, [table]: (current[table] ?? []).filter((id) => !completedIds.has(id)) }));
      if (completed) await refresh();
      const countText = locale === 'ar' ? `تم تنفيذ الإجراء على ${completed} من ${rows.length}` : `Action completed for ${completed} of ${rows.length}`;
      const failureDetail = [...new Set(failureMessages)].slice(0, 2).join(' · ');
      setNotice({ tone: failedIds.length ? 'warning' : 'success', title, body: failedIds.length ? `${countText} · ${locale === 'ar' ? 'تعذر تنفيذ الإجراء على' : 'Could not update'} ${failedIds.length}${failureDetail ? ` · ${failureDetail}` : ''}` : countText });
    } finally { setBulkActionLoading(false); }
  }

  const selectedVisibleIds = (table: string, ids: string[]) => ids.filter((id) => isTableRowSelected(table, id));

  const applyBulkMemberStatus = async () => {
    const ids = new Set(selectedVisibleIds('members', memberRows.map((row) => row.id)));
    await runBulkAction('members', memberRows.filter((row) => ids.has(row.id)), (member) => callIpc('members.update', { sessionToken: auth.token, id: member.id, fields: { ...memberToForm(member), status: bulkMemberStatus } }), loadMembers, locale === 'ar' ? 'تم تحديث حالات الأعضاء' : 'Member statuses updated');
  };

  const applyBulkRestoreTrainers = async () => {
    const ids = new Set(selectedVisibleIds('trainers', trainerRows.filter((row) => Boolean(row.archivedAt)).map((row) => row.id)));
    await runBulkAction('trainers', trainerRows.filter((row) => ids.has(row.id) && Boolean(row.archivedAt)), (trainer) => callIpc('trainers.restore', { sessionToken: auth.token, id: trainer.id }), loadTrainers, locale === 'ar' ? 'تمت استعادة المدربين المحددين' : 'Selected trainers restored');
  };

  const applyBulkTrainerStatus = async () => {
    const ids = new Set(selectedVisibleIds('trainers', trainerRows.filter((row) => !row.archivedAt).map((row) => row.id)));
    await runBulkAction('trainers', trainerRows.filter((row) => ids.has(row.id) && !row.archivedAt), (trainer) => callIpc('trainers.update', { sessionToken: auth.token, id: trainer.id, fields: { fullName: trainer.fullName, fullNameEn: trainer.fullNameEn, phone: trainer.phone, email: trainer.email, hireDate: trainer.hireDate, employmentType: trainer.employmentType, specialties: trainer.specialties, certifications: trainer.certifications, notes: trainer.notes, status: bulkTrainerStatus } }), loadTrainers, locale === 'ar' ? 'تم تحديث حالات المدربين' : 'Trainer statuses updated');
  };

  const applyBulkCheckOut = async () => {
    const rows = attendanceRows.filter((row) => !row.checkOutAt && isTableRowSelected('attendance', row.id));
    await runBulkAction('attendance', rows, (entry) => callIpc('attendance.checkOut', { sessionToken: auth.token, attendanceId: entry.id }), loadAttendance, locale === 'ar' ? 'تم تسجيل الخروج للأعضاء المحددين' : 'Selected members checked out');
  };

  const applyBulkCompletePTSessions = async () => {
    const rows = ptSessions.filter((row) => ['scheduled', 'checked_in'].includes(row.status) && isTableRowSelected('ptSessions', row.id));
    await runBulkAction('ptSessions', rows, (session) => callIpc('pt.sessions.complete', { sessionToken: auth.token, id: session.id, trainerNotes: null }), loadPTWorkspace, locale === 'ar' ? 'تم إكمال الجلسات المحددة' : 'Selected sessions completed');
  };

  const submitBulkDialog = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (bulkDialog === 'deleteMembers') {
      const ids = new Set(selectedVisibleIds('members', memberRows.map((row) => row.id)));
      await runBulkAction('members', memberRows.filter((row) => ids.has(row.id)), (member) => callIpc('members.delete', { sessionToken: auth.token, id: member.id }), loadMembers, locale === 'ar' ? 'تم حذف الأعضاء المحددين' : 'Selected members deleted');
    } else if (bulkDialog === 'archiveMembers') {
      const ids = new Set(selectedVisibleIds('members', memberRows.map((row) => row.id)));
      await runBulkAction('members', memberRows.filter((row) => ids.has(row.id)), (member) => callIpc('members.archive', { sessionToken: auth.token, id: member.id, reason: bulkReason }), loadMembers, locale === 'ar' ? 'تمت أرشفة الأعضاء المحددين' : 'Selected members archived');
    } else if (bulkDialog === 'archiveTrainers') {
      const ids = new Set(selectedVisibleIds('trainers', trainerRows.filter((row) => !row.archivedAt).map((row) => row.id)));
      await runBulkAction('trainers', trainerRows.filter((row) => ids.has(row.id) && !row.archivedAt), (trainer) => callIpc('trainers.archive', { sessionToken: auth.token, id: trainer.id, reason: bulkReason }), loadTrainers, locale === 'ar' ? 'تمت أرشفة المدربين المحددين' : 'Selected trainers archived');
    } else if (bulkDialog === 'cancelPTSessions') {
      const ids = new Set(selectedVisibleIds('ptSessions', ptSessions.filter((row) => ['scheduled', 'checked_in'].includes(row.status)).map((row) => row.id)));
      await runBulkAction('ptSessions', ptSessions.filter((row) => ids.has(row.id) && ['scheduled', 'checked_in'].includes(row.status)), (session) => callIpc('pt.sessions.cancel', { sessionToken: auth.token, id: session.id, reason: bulkReason }), loadPTWorkspace, locale === 'ar' ? 'تم إلغاء الجلسات المحددة' : 'Selected sessions cancelled');
    }
    setBulkDialog(null);
    setBulkReason('');
  };

  const recordWalkIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!walkInFinance) return;
    const category = walkInFinance.incomeCategories.find((item) => item.code === 'class' && item.sourceType === 'class');
    const amountMinor = Math.round(Number(walkInAmount) * 100);
    if (!category || !walkInCashboxId || !walkInPaymentMethodId || !Number.isSafeInteger(amountMinor) || amountMinor < 1) return;
    setWalkInSaving(true);
    try {
      const customer = walkInCustomer.trim();
      await callIpc('finance.record', {
        sessionToken: auth.token, direction: 'in', cashboxId: walkInCashboxId, categoryId: category.id,
        paymentMethodId: walkInPaymentMethodId, amountMinor,
        description: customer
          ? `${locale === 'ar' ? 'دخول منفرد' : 'Walk-in pass'} · ${customer}`
          : locale === 'ar' ? 'دخول منفرد' : 'Walk-in pass',
        businessDate: ymdInTimeZone(clubProfileSettings.timezone), sourceType: 'class',
        ...(walkInReference.trim() ? { reference: walkInReference.trim() } : {}),
      });
      setWalkInCustomer('');
      setWalkInReference('');
      setNotice({ tone: 'success', title: locale === 'ar' ? 'تم تسجيل دخل الدخول المنفرد' : 'Walk-in income recorded', body: fmtMoney(amountMinor) });
      await loadWalkInFinance();
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    } finally {
      setWalkInSaving(false);
    }
  };

  const createMembership = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMembershipSaving(true);
    try {
      const membership = await callIpc('memberships.create', {
        sessionToken: auth.token, memberId: membershipMemberId, planId: membershipPlanId, startDate: membershipStartDate,
      });
      const paymentResult = await collectMembershipInitialPayment(membership.invoiceId, membership.totalAmountMinor, membership.memberName);
      setNotice({ tone: paymentResult.failed ? 'danger' : 'success', title: paymentResult.failed ? (locale === 'ar' ? 'تم إنشاء الاشتراك والفاتورة' : 'Membership and invoice created') : t('memberships.created'), body: `${membership.membershipNo} · ${membership.planName} · ${formatDigits(membership.startDate, digitStyle)} → ${formatDigits(membership.endDate, digitStyle)} · ${locale === 'ar' ? 'الإجمالي' : 'Total'} ${fmtMoney(membership.totalAmountMinor)} · ${locale === 'ar' ? 'المدفوع' : 'Paid'} ${fmtMoney(paymentResult.paidMinor)} · ${locale === 'ar' ? 'المتبقي' : 'Due'} ${fmtMoney(membership.totalAmountMinor - paymentResult.paidMinor)} · ${paymentResult.paidMinor === 0 ? (locale === 'ar' ? 'غير مدفوع' : 'Unpaid') : paymentResult.paidMinor < membership.totalAmountMinor ? (locale === 'ar' ? 'مدفوع جزئيًا' : 'Partially paid') : (locale === 'ar' ? 'مدفوع بالكامل' : 'Paid in full')}${paymentResult.failed ? ` · ${locale === 'ar' ? 'الفاتورة مفتوحة للتحصيل من قسم المدفوعات' : 'Invoice remains open for collection in Payments'}` : ''}` });
      if (membership.barcodeValue && membership.activeBarcodeId) setMembershipBarcodeCard({ memberName: membership.memberName, membershipNo: membership.membershipNo,
        planName: membership.planName, startDate: membership.startDate, endDate: membership.endDate,
        barcodeId: membership.activeBarcodeId, barcodeValue: membership.barcodeValue });
      else if (membership.qrPayload) setMembershipQr({ memberName: membership.memberName, membershipNo: membership.membershipNo, qrPayload: membership.qrPayload });
      setMembershipDialogOpen(false);
      setMembershipSelectedMember(null);
      await loadMembershipWorkspace();
      await refreshDashboardSummary();
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    } finally {
      setMembershipSaving(false);
    }
  };

  const reissueMembershipQr = async (row: MembershipDto) => {
    try {
      const result = await callIpc('memberships.qr.reissue', { sessionToken: auth.token, membershipId: row.id });
      setMembershipCodesTarget(null);
      setMembershipQr({ memberName: row.memberName, membershipNo: row.membershipNo, qrPayload: result.qrPayload });
      setNotice({ tone: 'success', title: locale === 'ar' ? 'تم إصدار QR جديد وإبطال القديم' : 'QR reissued; previous code revoked', body: row.membershipNo });
      await loadMembershipWorkspace();
    } catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
  };

  const openBarcodeCard = (row: MembershipDto) => {
    if (!row.barcodeValue || !row.activeBarcodeId) return;
    setMembershipCodesTarget(null);
    setMembershipBarcodeCard({ memberName: row.memberName, membershipNo: row.membershipNo, planName: row.planName,
      startDate: row.startDate, endDate: row.endDate, barcodeId: row.activeBarcodeId, barcodeValue: row.barcodeValue });
  };

  const reissueMembershipBarcode = async (row: MembershipDto) => {
    try {
      const issued = await callIpc('memberships.barcode.reissue', { sessionToken: auth.token, membershipId: row.id });
      setMembershipCodesTarget(null);
      setMembershipBarcodeCard({ memberName: row.memberName, membershipNo: row.membershipNo, planName: row.planName,
        startDate: row.startDate, endDate: row.endDate, barcodeId: issued.barcodeId, barcodeValue: issued.barcodeValue });
      setNotice({ tone: 'success', title: locale === 'ar' ? 'تم استبدال الباركود وإبطال السابق' : 'Barcode replaced; previous code revoked', body: row.membershipNo });
      await loadMembershipWorkspace();
    } catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
  };

  const loadMembershipBarcodeHistory = async (row: MembershipDto) => {
    try {
      const history = await callIpc('memberships.barcode.history', { sessionToken: auth.token, membershipId: row.id });
      setMembershipBarcodeHistory({ membershipNo: row.membershipNo, rows: history });
    } catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
  };

  const submitBarcodeCancellation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!barcodeCancelTarget) return;
    try {
      await callIpc('memberships.barcode.cancel', { sessionToken: auth.token, barcodeId: barcodeCancelTarget.barcodeId, reason: barcodeCancelReason });
      setNotice({ tone: 'success', title: locale === 'ar' ? 'تم إلغاء الباركود' : 'Barcode cancelled', body: barcodeCancelTarget.membershipNo });
      setBarcodeCancelTarget(null); setBarcodeCancelReason(''); await loadMembershipWorkspace();
    } catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
  };

  const submitMembershipCancellation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!membershipCancelTarget || membershipCancelling) return;
    setMembershipCancelling(true);
    try {
      await callIpc('memberships.cancel', { sessionToken: auth.token, membershipId: membershipCancelTarget.id, reason: membershipCancelReason });
      setNotice({ tone: 'success', title: locale === 'ar' ? 'تم إلغاء الاشتراك' : 'Membership cancelled', body: `${membershipCancelTarget.membershipNo} · ${locale === 'ar' ? 'لم يتم رد أو إلغاء الفاتورة تلقائيًا.' : 'The invoice was not refunded or voided automatically.'}` });
      setMembershipCancelTarget(null);
      setMembershipCancelReason('');
      await loadMembershipWorkspace();
      await refreshDashboardSummary();
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    } finally {
      setMembershipCancelling(false);
    }
  };

  const printMembershipBarcodeCard = async () => {
    if (!membershipBarcodeCard) return;
    try {
      await callIpc('memberships.barcode.printed', { sessionToken: auth.token, barcodeId: membershipBarcodeCard.barcodeId });
      window.print();
    } catch (err) { const payload = errorPayloadOf(err); if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) }); }
  };

  const createPlan = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPlanSaving(true);
    try {
      const priceMinor = Math.round(Number(planPrice) * 100);
      const plan = await callIpc('memberships.plans.create', {
        sessionToken: auth.token,
        fields: { code: planCode, name: planName, nameEn: null, kind: 'monthly', durationDays: null, durationMonths: 1, visitCount: null, priceMinor, taxRateBps: 0, maxFreezeDays: 30, maxFreezesPerTerm: 1, minFreezeDays: 3 },
      });
      setNotice({ tone: 'success', title: t('memberships.planCreated'), body: `${plan.code} · ${plan.name}` });
      setPlanDialogOpen(false);
      await loadMembershipWorkspace();
      await refreshDashboardSummary();
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
    } finally {
      setPlanSaving(false);
    }
  };

  const openCreateMember = () => {
    setEditingMember(null);
    setMemberForm(emptyMemberForm());
    setMemberOriginalPlanId('');
    setMemberSubscriptionPlanId(membershipPlans[0]?.id ?? '');
    setMemberChangeTiming('after_current');
    setMembershipInitialPayment('0'); setPaymentReference(''); void loadPayments();
    setMemberDialogOpen(true);
  };

  const openEditMember = async (member: MemberDto) => {
    let rows = membershipRows;
    try {
      const result = await callIpc('memberships.list', { sessionToken: auth.token, query: member.fullName, status: 'all', limit: 100, offset: 0 });
      rows = result.rows;
      setMembershipRows(rows);
    } catch { /* Fall back to the cached membership page if this user cannot view memberships. */ }
    const forMember = rows.filter((row) => row.memberId === member.id);
    const active = forMember.find((row) => row.status === 'active') ?? forMember.find((row) => row.status === 'pending');
    setEditingMember(member);
    setMemberForm(memberToForm(member));
    const selectedPlanId = active && membershipPlans.some((plan) => plan.id === active.planId) ? active.planId : membershipPlans[0]?.id ?? '';
    setMemberOriginalPlanId(active?.planId ?? '');
    setMemberSubscriptionPlanId(selectedPlanId);
    setMemberChangeTiming('after_current');
    setMembershipInitialPayment('0'); setPaymentReference(''); void loadPayments();
    setMemberDialogOpen(true);
  };

  const saveMember = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!membershipPlans.some((plan) => plan.id === memberSubscriptionPlanId)) {
      setNotice({ tone: 'danger', title: locale === 'ar' ? 'اختر باقة اشتراك فعلية' : 'Select an active membership plan', body: locale === 'ar' ? 'لا يمكن حفظ العضو دون ربطه باشتراك متاح.' : 'A member cannot be saved without an available membership plan.' });
      return;
    }
    setMemberSaving(true);
    setNotice(null);
    let subscriptionCreationFailed = false;
    let membershipPaymentSummary: { totalMinor: number; paidMinor: number; failed: boolean } | null = null;
    try {
      const saved = editingMember
        ? await callIpc('members.update', { sessionToken: auth.token, id: editingMember.id, fields: memberForm })
        : await callIpc('members.create', { sessionToken: auth.token, fields: memberForm });
      const subscriptionChanged = !memberOriginalPlanId || memberSubscriptionPlanId !== memberOriginalPlanId;
      if (subscriptionChanged && memberSubscriptionPlanId) {
        // Preserve the member if subscription issuance fails; retrying then edits this saved member rather than duplicating it.
        setEditingMember(saved);
        subscriptionCreationFailed = true;
        const issued = await callIpc('memberships.create', {
          sessionToken: auth.token, memberId: saved.id, planId: memberSubscriptionPlanId,
          ...(editingMember && memberOriginalPlanId ? { changeTiming: memberChangeTiming } : {}),
        });
        subscriptionCreationFailed = false;
        const paymentResult = await collectMembershipInitialPayment(issued.invoiceId, issued.totalAmountMinor, saved.fullName);
        membershipPaymentSummary = { totalMinor: issued.totalAmountMinor, paidMinor: paymentResult.paidMinor, failed: paymentResult.failed };
      }
      setNotice({ tone: membershipPaymentSummary?.failed ? 'danger' : 'success', title: membershipPaymentSummary?.failed ? (locale === 'ar' ? 'تم حفظ العضو والاشتراك؛ تعذر تسجيل الدفعة' : 'Member and membership saved; payment failed') : t('members.saved'), body: `${saved.memberNo} · ${saved.fullName}${membershipPaymentSummary ? ` · ${locale === 'ar' ? 'الإجمالي' : 'Total'} ${fmtMoney(membershipPaymentSummary.totalMinor)} · ${locale === 'ar' ? 'المدفوع' : 'Paid'} ${fmtMoney(membershipPaymentSummary.paidMinor)} · ${locale === 'ar' ? 'المتبقي' : 'Due'} ${fmtMoney(membershipPaymentSummary.totalMinor - membershipPaymentSummary.paidMinor)} · ${membershipPaymentSummary.paidMinor === 0 ? (locale === 'ar' ? 'غير مدفوع' : 'Unpaid') : membershipPaymentSummary.paidMinor < membershipPaymentSummary.totalMinor ? (locale === 'ar' ? 'مدفوع جزئيًا' : 'Partially paid') : (locale === 'ar' ? 'مدفوع بالكامل' : 'Paid in full')}` : ''}` });
      setMemberDialogOpen(false);
      if (!editingMember) setMemberQrCard({ memberId: saved.id, memberName: saved.fullName, memberNo: saved.memberNo, codeMode: memberCodeMode });
      await loadMembers();
      await loadMemberSubscriptionOptions();
      await loadMembershipWorkspace();
      await refreshDashboardSummary();
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setNotice(subscriptionCreationFailed
        ? { tone: 'danger', title: locale === 'ar' ? 'تم حفظ العضو لكن تعذر إنشاء الاشتراك' : 'Member saved, but membership creation failed', body: `${describeError(payload, t)} · ${locale === 'ar' ? 'بيانات العضو محفوظة؛ أعد المحاولة لإكمال الاشتراك.' : 'Member details are saved; retry to complete the membership.'}` }
        : { tone: 'danger', title: payload.code, body: describeError(payload, t) });
    } finally {
      setMemberSaving(false);
    }
  };

  const openMemberProfile = async (member: MemberDto) => {
    setMemberProfile(null);
    setMemberProfileError(null);
    setMemberProfileLoading(true);
    try {
      const profile = await callIpc('members.profile', { sessionToken: auth.token, id: member.id, attendanceOffset: 0, attendanceLimit: 50 });
      setMemberProfile(profile);
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setMemberProfileError(describeError(payload, t));
    } finally {
      setMemberProfileLoading(false);
    }
  };

  const loadMoreMemberAttendance = async () => {
    if (!memberProfile || memberProfileLoadingMore || memberProfile.attendance.rows.length >= memberProfile.attendance.total) return;
    setMemberProfileLoadingMore(true);
    setMemberProfileError(null);
    try {
      const next = await callIpc('members.profile', { sessionToken: auth.token, id: memberProfile.member.id, attendanceOffset: memberProfile.attendance.rows.length, attendanceLimit: memberProfile.attendance.limit });
      setMemberProfile((current) => current ? { ...current, attendance: { ...next.attendance, rows: [...current.attendance.rows, ...next.attendance.rows] } } : current);
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) setMemberProfileError(describeError(payload, t));
    } finally {
      setMemberProfileLoadingMore(false);
    }
  };

  const openMemberRenewal = async (member: MemberDto) => {
    await loadMembershipWorkspace();
    setMemberRows((current) => current.some((row) => row.id === member.id) ? current : [member, ...current]);
    setMembershipSelectedMember(member);
    setMembershipMemberId(member.id);
    setMembershipStartDate(todayYmd());
    setMembershipInitialPayment('0'); setPaymentReference(''); void loadPayments();
    setMemberProfile(null);
    setActiveSection('memberships');
    setMembershipDialogOpen(true);
  };

  const confirmDeleteMember = async () => {
    if (!memberDeleteTarget || memberDeleting) return;
    const member = memberDeleteTarget;
    setMemberDeleting(true);
    setMemberDeleteError(null);
    try {
      await callIpc('members.delete', { sessionToken: auth.token, id: member.id });
      setMemberDeleteTarget(null);
      setNotice({ tone: 'success', title: t('members.deleted'), body: member.memberNo });
      await loadMembers();
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (handleAuthFailure(payload)) setMemberDeleteTarget(null);
      else setMemberDeleteError(describeError(payload, t));
    } finally {
      setMemberDeleting(false);
    }
  };


  const createBackup = async () => {
    setCreating(true);
    setNotice(null);
    setCreated(null);
    try {
      const r = await callIpc('backups.create', {
        sessionToken: auth.token,
        pin,
        ...(locale === 'ar' ? { note: 'نسخة يدوية من الشاشة الرئيسية' } : { note: 'Manual backup from workspace home' }),
      });
      setCreated(r);
      setNotice({
        tone: 'success',
        title: t('setup.completeTitle'),
        body: `${r.fileName} · ${(r.sizeBytes / 1024).toFixed(1)} KiB · ${r.durationMs.toFixed(1)} ms`,
      });
      await refresh();
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) {
        setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
      }
    } finally {
      setCreating(false);
    }
  };

  const verifyBackup = async (id: string) => {
    setVerifyingId(id);
    setNotice(null);
    try {
      const r = await callIpc('backups.verify', { sessionToken: auth.token, id });
      setNotice({
        tone: r.verified ? 'success' : 'warning',
        title: r.record.fileName,
        body: r.verified ? t('home.verifyOk') : `${t('home.verifyBad')} ${r.errors.join(' | ')}`,
      });
      setRecords((prev) => prev.map((row) => (row.id === r.record.id ? r.record : row)));
    } catch (err) {
      const payload = errorPayloadOf(err);
      if (!handleAuthFailure(payload)) {
        setNotice({ tone: 'danger', title: payload.code, body: describeError(payload, t) });
      }
    } finally {
      setVerifyingId(null);
    }
  };

  const copyDigest = async (digest: string) => {
    if (!navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(digest);
      setCopiedHash(digest);
    } catch {
      setCopiedHash(null);
    }
  };

  const lockNow = async () => {
    try {
      await callIpc('auth.lock', { sessionToken: auth.token });
    } catch {
      // Even if the session already expired/idle-locked, transition to the lock/sign-in view.
    }
    onLocked();
  };

  const logoutNow = async () => {
    try {
      await callIpc('auth.logout', { sessionToken: auth.token });
    } catch {
      // Local sign-out always clears in-memory bearer token.
    }
    onLoggedOut();
  };
  const currentProfileMembership = memberProfile?.memberships.find((item) => ['active', 'expiring_soon', 'frozen'].includes(item.status)) ?? null;
  const profileDaysRemaining = currentProfileMembership
    ? Math.floor((Date.parse(`${currentProfileMembership.endDate}T00:00:00Z`) - Date.parse(`${memberProfile!.today}T00:00:00Z`)) / 86_400_000)
    : null;
  const memberInfoItems: Array<{ label: string; value: ReactNode; icon: LucideIcon; wide?: boolean }> = memberProfile ? [
    { label: t('members.phone'), icon: Phone, value: <><bdi dir="ltr" className="font-bold">{memberProfile.member.phone}</bdi>{memberProfile.member.phoneAlt ? <span className="mt-2 block border-t border-[var(--gym-border)] pt-2 text-xs text-[var(--gym-text-muted)]">{t('members.phoneAlt')}: <bdi dir="ltr" className="font-semibold text-[var(--gym-text)]">{memberProfile.member.phoneAlt}</bdi></span> : null}</> },
    { label: t('members.joinedAt'), icon: CalendarDays, value: <bdi dir="ltr">{formatDigits(memberProfile.member.joinDate, digitStyle)}</bdi> },
    { label: t('members.email'), icon: Mail, value: <bdi dir="ltr" className="break-all">{memberProfile.member.email || '—'}</bdi> },
    { label: t('members.birthDate'), icon: Cake, value: memberProfile.member.birthDate ? <bdi dir="ltr">{formatDigits(memberProfile.member.birthDate, digitStyle)}</bdi> : '—' },
    { label: t('members.gender'), icon: UserRound, value: memberProfile.member.gender ? t(`members.gender.${memberProfile.member.gender}` as MessageKey) : '—' },
    { label: t('members.address'), icon: MapPin, value: <span className="whitespace-pre-wrap break-words">{memberProfile.member.address || '—'}</span> },
    { label: t('members.emergencyContactName'), icon: ContactRound, value: <>{memberProfile.member.emergencyContactName || '—'}{memberProfile.member.emergencyContactRelation ? ` · ${memberProfile.member.emergencyContactRelation}` : ''}</> },
    { label: t('members.emergencyContactPhone'), icon: PhoneCall, value: <bdi dir="ltr">{memberProfile.member.emergencyContactPhone || '—'}</bdi> },
    { label: t('members.statusFilter'), icon: BadgeCheck, value: <Badge tone={memberProfile.member.archivedAt ? 'warning' : memberProfile.member.status === 'active' || memberProfile.member.status === 'vip' ? 'success' : 'neutral'}>{memberProfile.member.archivedAt ? t('members.archivedLabel') : t(MEMBER_STATUS_KEYS[memberProfile.member.status])}</Badge> },
    { label: t('members.notes'), icon: NotebookPen, value: <span className="whitespace-pre-wrap break-words">{memberProfile.member.notes || '—'}</span>, wide: true },
  ] : [];
  const bulkActionDialogView = bulkDialog ? <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"><Card role="dialog" aria-modal="true" aria-labelledby="bulk-action-title" className="w-full max-w-lg space-y-4 p-5"><form onSubmit={(event) => void submitBulkDialog(event)} className="space-y-4"><h3 id="bulk-action-title" className="text-lg font-bold">{bulkDialog === 'deleteMembers' ? (locale === 'ar' ? 'تأكيد حذف الأعضاء المحددين' : 'Confirm deletion of selected members') : bulkDialog === 'archiveMembers' ? (locale === 'ar' ? 'أرشفة الأعضاء المحددين' : 'Archive selected members') : bulkDialog === 'archiveTrainers' ? (locale === 'ar' ? 'أرشفة المدربين المحددين' : 'Archive selected trainers') : (locale === 'ar' ? 'إلغاء الجلسات المحددة' : 'Cancel selected sessions')}</h3>{bulkDialog === 'deleteMembers' ? <p className="text-sm text-[var(--gym-text-muted)]">{locale === 'ar' ? 'سيُحذف نهائيًا ملف كل عضو محدد وسجلاته المرتبطة، ولا يمكن التراجع عن ذلك.' : 'Each selected member and linked history will be permanently deleted. This cannot be undone.'}</p> : <Field label={bulkDialog === 'cancelPTSessions' ? (locale === 'ar' ? 'سبب الإلغاء' : 'Cancellation reason') : (locale === 'ar' ? 'سبب الأرشفة' : 'Archive reason')} htmlFor="bulk-action-reason" required><TextInput id="bulk-action-reason" required minLength={3} maxLength={300} value={bulkReason} onChange={(event) => setBulkReason(event.currentTarget.value)} /></Field>}<div className="flex justify-end gap-2 border-t border-[var(--gym-border)] pt-4"><Button type="button" variant="outline" disabled={bulkActionLoading} onClick={() => setBulkDialog(null)}>{t('common.cancel')}</Button><Button type="submit" variant={bulkDialog === 'deleteMembers' || bulkDialog === 'cancelPTSessions' ? 'danger' : 'primary'} loading={bulkActionLoading}>{bulkDialog === 'deleteMembers' ? (locale === 'ar' ? 'حذف نهائي' : 'Delete permanently') : bulkDialog === 'archiveMembers' || bulkDialog === 'archiveTrainers' ? (locale === 'ar' ? 'أرشفة المحددين' : 'Archive selected') : (locale === 'ar' ? 'تأكيد الإلغاء' : 'Confirm cancellation')}</Button></div></form></Card></div> : null;

  return (
    <div className="app-canvas min-h-full">
      <div
        dir="ltr"
        className={cn(
          'mx-auto grid min-h-screen w-full grid-cols-1 transition-[grid-template-columns] duration-200 ease-out min-[680px]:mx-0',
          sidebarCollapsed ? 'min-[680px]:grid-cols-[minmax(0,1fr)_84px]' : 'min-[680px]:grid-cols-[minmax(0,1fr)_252px]',
        )}
      >
        <main dir={locale === 'ar' ? 'rtl' : 'ltr'} className="min-w-0 px-4 pb-8 sm:px-6 lg:px-8">
          <header className="workspace-topbar sticky top-9 z-20 -mx-4 mb-5 border-b border-[var(--gym-border)] bg-[var(--gym-topbar-bg)]/95 px-4 py-3 backdrop-blur-sm sm:-mx-6 sm:px-6 sm:py-4 lg:-mx-8 lg:px-8">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 sm:gap-5">
              <div className="flex min-w-0 items-center gap-3">
                {clubLogoPreview ? <img src={clubLogoPreview} alt="" aria-hidden="true" className="size-[42px] shrink-0 rounded-xl object-contain" /> : <BrandMark size={42} />}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="whitespace-normal break-words text-base font-extrabold leading-tight text-[var(--gym-text)]">{t(activeLabelKey)}</span>
                    <span className="whitespace-normal break-words text-sm font-bold text-[var(--gym-primary)]">{gymDisplayName}</span>
                  </div>
                </div>
              </div>
              {activeSection !== 'overview' ? (
                <Button type="button" variant="outline" className="shrink-0 border-[rgb(var(--gym-primary-rgb)/0.35)] text-[var(--gym-primary)]" onClick={() => setActiveSection('overview')}>
                  <ChevronLeft aria-hidden="true" className="size-4 rtl-flip" />
                  <span>{t('home.backToDashboard')}</span>
                </Button>
              ) : null}
            </div>
          </header>

          <div className="workspace-content mx-auto flex max-w-[1440px] flex-col gap-5">
            {activeSection === 'overview' ? <section
              aria-labelledby="home-welcome-title"
              className="gym-hero relative isolate flex min-h-[190px] items-end overflow-hidden rounded-[var(--gym-radius-card)] border border-[var(--gym-border)] p-5 sm:min-h-[220px] sm:p-7"
            >
              <div className="relative z-10 max-w-2xl space-y-2.5">
                <span className="inline-flex rounded-full border border-lime-300/35 bg-black/35 px-3 py-1 text-[0.625rem] font-extrabold tracking-[0.16em] text-lime-300 backdrop-blur-sm">{locale === 'ar' ? 'القوة • الالتزام • الإنجاز' : 'STRENGTH • COMMITMENT • RESULTS'}</span>
                <h1 id="home-welcome-title" className="gym-hero-title text-3xl font-black tracking-[0.08em] text-white sm:text-4xl">{gymTitle}</h1>
                <p className="max-w-xl text-sm leading-relaxed text-white/85 sm:text-base">{t('home.subtitle')}</p>
              </div>
            </section> : null}

            {notice && typeof document !== 'undefined' ? createPortal(
              <div className="pointer-events-none fixed inset-x-0 top-[max(1rem,env(safe-area-inset-top))] z-[2147483000] flex justify-center px-3">
                <div className="pointer-events-auto relative w-full max-w-xl" role="region" aria-label={locale === 'ar' ? 'الإشعارات' : 'Notifications'}>
                  <Alert tone={notice.tone} title={<span dir="auto">{notice.title}</span>} className="notice-toast pe-11 shadow-2xl ring-1 ring-black/10 backdrop-blur-xl">
                    <div dir="auto" className="break-words">{notice.body}</div>
                  </Alert>
                  <button type="button" onClick={() => setNotice(null)} aria-label={locale === 'ar' ? 'إغلاق الإشعار' : 'Dismiss notification'} className="absolute end-2 top-2 inline-flex size-7 items-center justify-center rounded-lg text-current opacity-70 transition hover:bg-black/10 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current">
                    <X aria-hidden="true" className="size-4" />
                  </button>
                </div>
              </div>,
              document.body,
            ) : null}

            {activeSection === 'overview' ? <section id="home-overview" aria-label={t('home.overview')} className="scroll-mt-24">
              <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold">{t('home.overview')}</h2>
                  <p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('home.subtitle')}</p>
                </div>
              </div>
              <section className="dashboard-range-panel mb-5 rounded-2xl border border-[var(--gym-border)] bg-[var(--gym-surface)] p-4 sm:p-5" aria-label={t('home.dashboardPeriod')}>
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold">{t('home.dashboardPeriod')}</h3>
                      <p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('home.dashboardRangeHint')}</p>
                    </div>
                    <div className="min-w-0">
                      <div className="mb-2 text-xs font-semibold text-[var(--gym-text-muted)]">{t('home.dashboardRangePresets')}</div>
                      <div role="group" aria-label={t('home.dashboardRangePresets')} className="flex flex-wrap gap-2">
                        {([
                          ['allTime', 'home.dashboardPresetAllTime'],
                          ['today', 'home.dashboardPresetToday'],
                          ['7days', 'home.dashboardPreset7Days'],
                          ['month', 'home.dashboardPresetMonth'],
                          ['30days', 'home.dashboardPreset30Days'],
                          ['custom', 'home.dashboardPresetCustom'],
                        ] as const).map(([preset, labelKey]) => (
                          <Button key={preset} type="button" size="sm" variant={dashboardRangePreset === preset ? 'primary' : 'secondary'} aria-pressed={dashboardRangePreset === preset} onClick={() => chooseDashboardRangePreset(preset)}>
                            {t(labelKey)}
                          </Button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="grid items-end gap-3 border-t border-[var(--gym-border)] pt-4 sm:grid-cols-2">
                    {dashboardRangePreset === 'allTime' ? (
                      <p className="rounded-xl border border-[var(--gym-border)] bg-[var(--gym-surface-alt)] px-4 py-3 text-sm font-semibold text-[var(--gym-text)] sm:col-span-2">
                        {t('home.dashboardAllTimeApplied')}
                      </p>
                    ) : <>
                      <Field label={t('home.fromDate')} htmlFor="dashboard-from-date">
                        <TextInput id="dashboard-from-date" type="date" required max={dashboardRangeDraft.toDate || undefined} value={dashboardRangeDraft.fromDate} onChange={(event) => {
                          updateDashboardRangeDraft({ ...dashboardRangeDraft, fromDate: event.currentTarget.value });
                        }} />
                      </Field>
                      <Field label={t('home.toDate')} htmlFor="dashboard-to-date">
                        <TextInput id="dashboard-to-date" type="date" required min={dashboardRangeDraft.fromDate || undefined} value={dashboardRangeDraft.toDate} onChange={(event) => {
                          updateDashboardRangeDraft({ ...dashboardRangeDraft, toDate: event.currentTarget.value });
                        }} />
                      </Field>
                    </>}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--gym-border)] pt-3">
                    {dashboardRangeInvalid ? <p role="alert" className="text-sm font-bold text-[var(--gym-danger)]">{t('home.dashboardRangeInvalid')}</p> : <span />}
                    <div className="dashboard-range-applied">
                      <span className="dashboard-range-applied-label">{t('home.dashboardRangeApplied')}:</span>
                      <bdi dir="ltr" className="dashboard-range-applied-date font-mono tabular-nums">
                        {dashboardRange.fromDate === ALL_TIME_START_DATE ? t('home.dashboardPresetAllTime') : `${formatDigits(dashboardRange.fromDate, digitStyle)} – ${formatDigits(dashboardRange.toDate, digitStyle)}`}
                      </bdi>
                    </div>
                  </div>
                </div>
              </section>
              <section className="dashboard-stat-group space-y-3" aria-labelledby="dashboard-operations-heading" aria-busy={dashboardLoading}>
                <div>
                  <h3 id="dashboard-operations-heading" className="text-base font-bold">{t('home.dashboardOperationsGroup')}</h3>
                  <p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('home.dashboardOperationsHint')}</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {[
                    { label: t('home.dashboardMembers'), value: dashboardSummary?.members.total, detail: t('home.dashboardMembersNew', { count: dashboardSummary?.members.newInRange ?? 0 }), icon: Users },
                    { label: t('home.dashboardMembersActive'), value: dashboardSummary?.members.active, detail: t('home.dashboardMembersInactive', { count: dashboardSummary?.members.inactive ?? 0 }), icon: Activity },
                    { label: t('home.dashboardAttendanceToday'), value: dashboardSummary?.attendance.today, detail: t('home.dashboardInsideNow', { count: dashboardSummary?.attendance.insideNow ?? 0 }), icon: CalendarCheck2 },
                    { label: t('home.dashboardActiveMemberships'), value: dashboardSummary?.memberships.active, detail: `${t('home.dashboardExpiring', { count: dashboardSummary?.memberships.expiringIn7Days ?? 0 })} · ${t('home.dashboardExpiredCount', { count: dashboardSummary?.memberships.expired ?? 0 })}`, icon: CreditCard },
                  ].map(({ label, value, detail, icon: Icon }) => (
                    <div key={label} className="dashboard-stat surface-card flex min-h-44 flex-col items-center justify-center gap-2.5 rounded-2xl p-4 sm:p-5">
                      <div className="flex flex-col-reverse items-center gap-2 text-center">
                        <div className="dashboard-stat-label">{label}</div>
                        <span className="icon-tile size-9"><Icon aria-hidden="true" className="size-4" /></span>
                      </div>
                      <div dir="auto" className="text-3xl font-extrabold leading-none tabular-nums">{dashboardLoading ? '…' : typeof value === 'number' ? fmtNumber(value) : value ?? '—'}</div>
                      <div className="dashboard-stat-detail">{detail}</div>
                    </div>
                  ))}
                </div>
              </section>
              <section className="dashboard-stat-group mt-6 space-y-3" aria-labelledby="dashboard-trend-heading" aria-busy={dashboardLoading}>
                <div>
                  <h3 id="dashboard-trend-heading" className="text-base font-bold">{t('home.dashboardTrendTitle')}</h3>
                  <p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('home.dashboardTrendHint')}</p>
                </div>
                <div className="overflow-x-auto rounded-2xl border border-[var(--gym-border)] bg-[var(--gym-surface)] p-3">
                  <div role="list" className="grid min-w-[620px] grid-cols-7 gap-2 sm:grid-cols-[repeat(14,minmax(0,1fr))]">
                    {dashboardTrendDays.map((day) => {
                      const barHeight = Math.max(4, Math.round((day.attendance / maxDashboardAttendance) * 64));
                      const label = `${formatDigits(day.date, digitStyle)} · ${t('home.dashboardTrendAttendance', { count: fmtNumber(day.attendance) })} · ${t('home.dashboardTrendNewMembers', { count: fmtNumber(day.newMembers) })}`;
                      return <div key={day.date} role="listitem" aria-label={label} className="flex min-w-0 flex-col items-center justify-end gap-1.5 text-center">
                        <span className="text-[0.625rem] font-semibold tabular-nums text-[var(--gym-text-muted)]">{fmtNumber(day.attendance)}</span>
                        <span aria-hidden="true" className="w-3 rounded-t-md bg-[var(--gym-primary)] transition-[height]" style={{ height: `${barHeight}px` }} />
                        <bdi dir="ltr" className="text-[0.625rem] tabular-nums text-[var(--gym-text-muted)]">{formatDigits(day.date.slice(5), digitStyle)}</bdi>
                        <span className="text-[0.625rem] tabular-nums text-[var(--gym-text-muted)]">+{fmtNumber(day.newMembers)}</span>
                      </div>;
                    })}
                    {dashboardTrendDays.length === 0 ? <p className="col-span-7 py-4 text-center text-sm text-[var(--gym-text-muted)]">{dashboardLoading ? t('common.loading') : t('home.dashboardTrendEmpty')}</p> : null}
                  </div>
                </div>
              </section>
              {auth.user.permissions.includes('members:view') ? <section className="dashboard-stat-group mt-6 space-y-3" aria-labelledby="dashboard-member-roster-heading" aria-busy={dashboardLoading}>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h3 id="dashboard-member-roster-heading" className="text-base font-bold">{t('home.dashboardMemberRosterTitle')}</h3>
                    <p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('home.dashboardMemberRosterHint')}</p>
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={() => { setMemberQuery(''); setActiveSection('members'); }}>
                    <Users aria-hidden="true" className="size-4" />{t('home.dashboardShowAllMembers')}
                  </Button>
                </div>
                <div className="overflow-x-auto rounded-2xl border border-[var(--gym-border)] bg-[var(--gym-surface)]">
                  <table className="w-full min-w-[620px] text-start text-sm">
                    <thead className="bg-[var(--gym-surface-alt)] text-xs text-[var(--gym-text-muted)]"><tr>
                      <th className="px-4 py-3 font-semibold">{t('home.dashboardRosterMember')}</th>
                      <th className="px-4 py-3 font-semibold">{t('home.dashboardRosterMembership')}</th>
                      <th className="px-4 py-3 font-semibold">{t('home.dashboardRosterRemaining')}</th>
                    </tr></thead>
                    <tbody className="divide-y divide-[var(--gym-border)]">
                      {dashboardSummary?.memberRoster.map((row) => {
                        const statusKey = row.membershipStatus === 'active' ? 'home.dashboardRosterActive'
                          : row.membershipStatus === 'expired' ? 'home.dashboardRosterExpired'
                            : row.membershipStatus === 'upcoming' ? 'home.dashboardRosterUpcoming'
                              : row.membershipStatus === 'cancelled' ? 'home.dashboardRosterCancelled'
                                : row.membershipStatus === 'suspended' ? 'home.dashboardRosterSuspended'
                                  : row.membershipStatus === 'completed' ? 'home.dashboardRosterCompleted' : 'home.dashboardRosterNone';
                        const tone = row.membershipStatus === 'active' ? 'success'
                          : row.membershipStatus === 'expired' ? 'danger'
                            : row.membershipStatus === 'upcoming' || row.membershipStatus === 'suspended' ? 'warning' : 'neutral';
                        const remaining = row.daysRemaining === null ? '—'
                          : row.daysRemaining === 0 ? t('home.dashboardRosterExpiresToday')
                            : row.daysRemaining > 0 ? t('home.dashboardRosterRemainingDays', { count: fmtNumber(row.daysRemaining) })
                              : t('home.dashboardRosterExpiredDays', { count: fmtNumber(Math.abs(row.daysRemaining)) });
                        return <tr key={row.memberId}>
                          <td className="px-4 py-3"><div className="font-semibold">{row.fullName}</div><bdi dir="ltr" className="mt-1 block font-mono text-xs text-[var(--gym-text-muted)]">{row.memberNo}</bdi></td>
                          <td className="px-4 py-3"><div>{locale === 'ar' ? row.planName ?? '—' : row.planNameEn?.trim() || row.planName || '—'}</div>{row.membershipNo ? <bdi dir="ltr" className="mt-1 block font-mono text-xs text-[var(--gym-text-muted)]">{row.membershipNo}</bdi> : null}</td>
                          <td className="px-4 py-3"><div className="flex flex-wrap items-center gap-2"><Badge tone={tone}>{t(statusKey)}</Badge><span className="text-xs text-[var(--gym-text-muted)]">{remaining}</span></div>{row.endDate ? <bdi dir="ltr" className="mt-1 block text-xs text-[var(--gym-text-muted)]">{formatDigits(row.endDate, digitStyle)}</bdi> : null}</td>
                        </tr>;
                      })}
                      {!dashboardLoading && (dashboardSummary?.memberRoster.length ?? 0) === 0 ? <tr><td colSpan={3} className="px-4 py-8 text-center text-sm text-[var(--gym-text-muted)]">{t('home.dashboardRosterEmpty')}</td></tr> : null}
                      {dashboardLoading && !dashboardSummary ? <tr><td colSpan={3} className="px-4 py-8 text-center text-sm text-[var(--gym-text-muted)]">{t('common.loading')}</td></tr> : null}
                    </tbody>
                  </table>
                </div>
              </section> : null}
              {auth.user.permissions.includes('finance:view') ? <section className="dashboard-stat-group mt-6 space-y-3" aria-labelledby="dashboard-finance-heading" aria-busy={dashboardLoading}>
                <div>
                  <h3 id="dashboard-finance-heading" className="text-base font-bold">{t('home.dashboardFinanceGroup')}</h3>
                  <p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('home.dashboardFinanceHint')}</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  {[
                    { label: t('home.dashboardCashIn'), value: dashboardSummary ? fmtMoney(dashboardSummary.finance.cashInMinor) : null, detail: t('home.dashboardCashInHint'), icon: Wallet },
                    { label: t('home.dashboardCashOut'), value: dashboardSummary ? fmtMoney(dashboardSummary.finance.cashOutMinor) : null, detail: t('home.dashboardCashOutHint'), icon: ShoppingCart },
                    { label: t('home.dashboardReceivables'), value: dashboardSummary ? fmtMoney(dashboardSummary.finance.outstandingReceivablesMinor) : null, detail: t('home.dashboardReceivablesHint'), icon: Database },
                    { label: t('home.dashboardNetCashMovement'), value: dashboardSummary ? fmtMoney(dashboardSummary.finance.netCashMovementMinor) : null, detail: t('home.dashboardNetCashMovementHint'), icon: Activity },
                  ].map(({ label, value, detail, icon: Icon }) => (
                    <div key={label} className="dashboard-stat surface-card flex min-h-44 flex-col items-center justify-center gap-2.5 rounded-2xl p-4 sm:p-5">
                      <div className="flex flex-col-reverse items-center gap-2 text-center">
                        <div className="dashboard-stat-label">{label}</div>
                        <span className="icon-tile size-9"><Icon aria-hidden="true" className="size-4" /></span>
                      </div>
                      <div dir="auto" className="text-3xl font-extrabold leading-none tabular-nums">{dashboardLoading ? '…' : value ?? '—'}</div>
                      <div className="dashboard-stat-detail">{detail}</div>
                    </div>
                  ))}
                </div>
              </section> : null}
              <nav aria-label={t('home.dashboardQuickLinksTitle')} className="flex flex-wrap items-center gap-2 border-t border-[var(--gym-border)] pt-4">
                <span className="me-1 text-xs font-semibold text-[var(--gym-text-muted)]">{t('home.dashboardQuickLinksTitle')}</span>
                {[
                  { route: 'members' as const, labelKey: 'home.moduleMembers' as const, permission: 'members:view' },
                  { route: 'memberships' as const, labelKey: 'home.moduleMemberships' as const, permission: 'memberships:view' },
                  { route: 'attendance' as const, labelKey: 'home.moduleAttendance' as const, permission: 'attendance:view' },
                  { route: 'finance' as const, labelKey: 'home.moduleFinance' as const, permission: 'finance:view' },
                  { route: 'payments' as const, labelKey: 'home.modulePayments' as const, permission: 'finance:view' },
                  { route: 'reports' as const, labelKey: 'home.moduleReports' as const, permission: 'reports:view' },
                ].filter((item) => auth.user.permissions.includes(item.permission)).map((item) => (
                  <Button key={item.route} type="button" size="sm" variant="outline" onClick={() => setActiveSection(item.route)}>{t(item.labelKey)}</Button>
                ))}
              </nav>
            </section> : null}

            {activeSection === 'members' ? (
              <section aria-labelledby="members-title" className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 id="members-title" className="text-lg font-bold">{t('members.title')}</h2>
                    <p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('members.subtitle')}</p>
                  </div>
                  <Button type="button" onClick={openCreateMember}><Plus aria-hidden="true" className="size-4" /><span>{t('members.add')}</span></Button>
                </div>
                <Card className="space-y-4 p-4 sm:p-5">
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_220px_auto] xl:items-end">
                    <Field label={t('members.search')} htmlFor="member-search">
                      <TextInput id="member-search" value={memberQuery} onChange={(event) => setMemberQuery(event.currentTarget.value)} placeholder={t('members.searchPlaceholder')} />
                    </Field>
                    <Field label={t('members.statusFilter')} htmlFor="member-status-filter">
                      <SelectInput id="member-status-filter" value={memberStatusFilter} onChange={(event) => setMemberStatusFilter(event.currentTarget.value)}>
                        <option value="all">{t('members.status.all')}</option>
                        {(['active', 'inactive', 'vip', 'blacklisted'] as const).map((status) => <option key={status} value={status}>{t(MEMBER_STATUS_KEYS[status])}</option>)}
                      </SelectInput>
                    </Field>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--gym-border)] pt-3 text-xs text-[var(--gym-text-muted)]">
                    <div className="flex items-center gap-3"><span>{t('members.resultCount', { count: memberTotal })}</span></div>
                    <Button type="button" variant="ghost" size="sm" loading={memberLoading} onClick={() => void loadMembers()}>{t('common.refresh')}</Button>
                  </div>
                  {memberLoading && memberRows.length === 0 ? (
                    <div aria-label={t('common.loading')} className="space-y-3"><div className="skeleton-line w-2/3" /><div className="skeleton-line w-5/6" /></div>
                  ) : memberRows.length === 0 ? (
                    <div className="border-t border-[var(--gym-border)] py-8 text-center text-sm text-[var(--gym-text-muted)]">{memberTotal === 0 && !memberQuery.trim() && memberStatusFilter === 'all' ? t('members.noMembersYet') : t('members.empty')}</div>
                  ) : (
                    <div className="overflow-x-auto border-t border-[var(--gym-border)]">
                      {selectedVisibleIds('members', memberRows.map((row) => row.id)).length > 0 ? <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--gym-border)] bg-[var(--gym-surface-alt)] p-3 text-xs"><strong>{locale === 'ar' ? `المحدد: ${selectedVisibleIds('members', memberRows.map((row) => row.id)).length}` : `Selected: ${selectedVisibleIds('members', memberRows.map((row) => row.id)).length}`}</strong>{auth.user.permissions.includes('members:update') ? <><SelectInput aria-label={locale === 'ar' ? 'الحالة الجديدة للأعضاء المحددين' : 'New status for selected members'} className="w-auto min-w-36" value={bulkMemberStatus} onChange={(event) => setBulkMemberStatus(event.currentTarget.value as MemberDto['status'])}><option value="active">{t('members.status.active')}</option><option value="inactive">{t('members.status.inactive')}</option><option value="vip">{t('members.status.vip')}</option><option value="blacklisted">{t('members.status.blacklisted')}</option></SelectInput><Button type="button" size="sm" loading={bulkActionLoading} onClick={() => void applyBulkMemberStatus()}>{locale === 'ar' ? 'تطبيق الحالة' : 'Apply status'}</Button></> : null}{auth.user.permissions.includes('members:archive') ? <><Button type="button" variant="outline" size="sm" disabled={bulkActionLoading} onClick={() => { setBulkReason(''); setBulkDialog('archiveMembers'); }}>{locale === 'ar' ? 'أرشفة المحددين' : 'Archive selected'}</Button><Button type="button" variant="danger" size="sm" disabled={bulkActionLoading} onClick={() => setBulkDialog('deleteMembers')}>{locale === 'ar' ? 'حذف المحددين نهائيًا' : 'Delete selected permanently'}</Button></> : null}</div> : null}
                      <table className="w-full min-w-[720px] text-start text-xs">
                        <thead><tr>
                          <th className="px-3 py-3 text-center"><TableSelectionCheckbox label={locale === 'ar' ? 'تحديد كل الأعضاء المعروضين' : 'Select all visible members'} checked={tableSelectAllChecked('members', memberRows.map((row) => row.id))} indeterminate={tableSelectAllMixed('members', memberRows.map((row) => row.id))} onChange={(checked) => toggleAllTableRows('members', memberRows.map((row) => row.id), checked)} /></th>
                          <th className="px-3 py-3 font-semibold">{t('members.member')}</th>
                          <th className="px-3 py-3 font-semibold">{t('members.phone')}</th>
                          <th className="px-3 py-3 font-semibold">{t('members.joinDate')}</th>
                          <th className="px-3 py-3 font-semibold">{t('members.statusFilter')}</th>
                          <th className="px-3 py-3 text-center font-semibold">{t('members.actions')}</th>
                        </tr></thead>
                        <tbody className="divide-y divide-[var(--gym-border)]">
                          {memberRows.map((member) => (
                            <tr key={member.id} tabIndex={0} aria-label={t('members.openProfile', { name: member.fullName })} className={cn('cursor-pointer transition-colors hover:bg-[var(--gym-surface-alt)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--gym-primary)]', member.archivedAt && 'opacity-60')} onClick={(event) => { if ((event.target as HTMLElement).closest('button, a, input, select')) return; void openMemberProfile(member); }} onKeyDown={(event) => { if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return; event.preventDefault(); void openMemberProfile(member); }}>
                              <td className="px-3 py-3 text-center"><TableSelectionCheckbox label={`${locale === 'ar' ? 'تحديد العضو' : 'Select member'} ${member.fullName}`} checked={isTableRowSelected('members', member.id)} onChange={(checked) => toggleTableRow('members', member.id, checked)} /></td>
                              <td className="px-3 py-3"><button type="button" className="cursor-pointer rounded text-start font-semibold text-[var(--gym-primary-text)] underline decoration-[var(--gym-border-strong)] underline-offset-4 transition hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gym-primary)]" aria-label={t('members.openProfile', { name: member.fullName })} aria-haspopup="dialog" onClick={() => void openMemberProfile(member)}>{member.fullName}</button><bdi dir="ltr" className="mt-1 block font-mono text-[0.75rem] text-[var(--gym-text-muted)]">{member.memberNo}</bdi></td>
                              <td dir="ltr" className="px-3 py-3 text-start font-mono">{member.phone}</td>
                              <td dir="ltr" className="px-3 py-3 text-start font-mono">{formatDigits(member.joinDate, digitStyle)}</td>
                              <td className="px-3 py-3"><Badge tone={member.archivedAt ? 'warning' : member.status === 'active' || member.status === 'vip' ? 'success' : 'neutral'}>{member.archivedAt ? t('members.archivedLabel') : t(MEMBER_STATUS_KEYS[member.status])}</Badge></td>
                              <td className="px-3 py-3 text-center"><div className="flex flex-wrap justify-center gap-1.5">
                                <Button type="button" variant="outline" size="sm" onClick={() => setMemberQrCard({ memberId: member.id, memberName: member.fullName, memberNo: member.memberNo, codeMode: memberCodeMode })}>{t('members.card')}</Button>
                                <Button type="button" variant="primary" size="sm" onClick={() => openEditMember(member)}>{t('members.edit')}</Button>
                                <Button type="button" variant="danger" size="sm" aria-label={`${t('members.delete')} ${member.fullName}`} onClick={() => { setMemberDeleteError(null); setMemberDeleteTarget(member); }}><Trash2 aria-hidden="true" className="size-3.5" />{t('members.delete')}</Button>
                              </div></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>

                {walkInFinance && walkInFinance.incomeCategories.some((item) => item.code === 'class' && item.sourceType === 'class') ? <Card className="mt-4 space-y-4 border-[var(--gym-primary)]/40 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div><h3 className="text-base font-bold">{locale === 'ar' ? 'دخول أو حصة منفردة' : 'Walk-in / single-session income'}</h3><p className="mt-1 text-xs text-[var(--gym-text-muted)]">{locale === 'ar' ? 'لتحصيل دخول يومي أو حصة دون اشتراك. تسجيل اسم العميل اختياري.' : 'Record a day pass or single session without a membership. Customer details are optional.'}</p></div>
                    <div className="rounded-xl border border-[var(--gym-border)] bg-[var(--gym-surface-alt)] px-4 py-2 text-end"><span className="block text-xs text-[var(--gym-text-muted)]">{locale === 'ar' ? 'إجمالي دخل الدخولات المنفردة' : 'Total walk-in income'}</span><bdi dir="ltr" className="mt-1 block text-lg font-extrabold tabular-nums">{fmtProfileMoney(walkInTotalMinor, walkInCurrencyCode)}</bdi></div>
                  </div>
                  <form onSubmit={(event) => void recordWalkIn(event)} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_1fr_1fr_auto] xl:items-end">
                    <Field label={`${locale === 'ar' ? 'المبلغ' : 'Amount'} · ${walkInCurrencyCode}`} htmlFor="walk-in-amount" required><TextInput id="walk-in-amount" required type="number" min="0.01" step="0.01" value={walkInAmount} onChange={(event) => setWalkInAmount(event.currentTarget.value)} /></Field>
                    <Field label={locale === 'ar' ? 'اسم العميل (اختياري)' : 'Customer (optional)'} htmlFor="walk-in-customer"><TextInput id="walk-in-customer" value={walkInCustomer} onChange={(event) => setWalkInCustomer(event.currentTarget.value)} placeholder={locale === 'ar' ? 'يمكن تركه فارغًا' : 'Can be left blank'} /></Field>
                    <Field label={locale === 'ar' ? 'الصندوق' : 'Cashbox'} htmlFor="walk-in-cashbox"><SelectInput id="walk-in-cashbox" required value={walkInCashboxId} onChange={(event) => setWalkInCashboxId(event.currentTarget.value)}>{walkInFinance.cashboxes.map((box) => <option key={box.id} value={box.id}>{box.name} · {box.currencyCode}</option>)}</SelectInput></Field>
                    <Field label={locale === 'ar' ? 'طريقة الدفع' : 'Payment method'} htmlFor="walk-in-method"><SelectInput id="walk-in-method" required value={walkInPaymentMethodId} onChange={(event) => setWalkInPaymentMethodId(event.currentTarget.value)}>{walkInFinance.paymentMethods.map((method) => <option key={method.id} value={method.id}>{locale === 'ar' ? method.name : method.nameEn}</option>)}</SelectInput></Field>
                    {walkInFinance.paymentMethods.find((method) => method.id === walkInPaymentMethodId)?.requiresReference ? <Field label={locale === 'ar' ? 'رقم مرجع الدفع' : 'Payment reference'} htmlFor="walk-in-reference" required><TextInput id="walk-in-reference" required value={walkInReference} onChange={(event) => setWalkInReference(event.currentTarget.value)} /></Field> : null}
                    <Button type="submit" loading={walkInSaving || walkInFinanceLoading} disabled={!walkInCashboxId || !walkInPaymentMethodId}>{locale === 'ar' ? 'تسجيل التحصيل' : 'Record payment'}</Button>
                  </form>
                </Card> : null}

                {memberDialogOpen ? (
                  <div className="fixed inset-0 z-[1000] flex items-center justify-center overflow-y-auto bg-black/60 p-3 backdrop-blur-sm sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget && !memberSaving) setMemberDialogOpen(false); }}>
                    <Card role="dialog" aria-modal="true" aria-labelledby="member-dialog-title" className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden p-0 shadow-2xl">
                      <form onSubmit={(event) => void saveMember(event)} className="flex min-h-0 flex-1 flex-col">
                        <div className="z-10 flex shrink-0 items-start justify-between gap-3 border-b border-[var(--gym-border)] bg-[var(--gym-surface)] px-4 py-4 sm:px-6">
                          <div><h3 id="member-dialog-title" className="text-lg font-bold">{editingMember ? t('members.editTitle') : t('members.addTitle')}</h3><p className="mt-1 text-xs text-[var(--gym-text-muted)]">{editingMember ? editingMember.memberNo : t('members.codeAssignedAfterSave')}</p></div>
                          <Button type="button" variant="outline" size="sm" className="size-9 shrink-0 p-0" aria-label={t('common.cancel')} disabled={memberSaving} onClick={() => setMemberDialogOpen(false)}><X aria-hidden="true" className="size-4" /></Button>
                        </div>
                        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
                          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                            <Field label={t('members.fullName')} htmlFor="member-full-name" required><TextInput id="member-full-name" required autoFocus value={memberForm.fullName} onChange={(event) => setMemberForm({ ...memberForm, fullName: event.currentTarget.value })} /></Field>
                            <Field label={t('members.phone')} htmlFor="member-phone" required><TextInput id="member-phone" type="tel" required value={memberForm.phone} onChange={(event) => setMemberForm({ ...memberForm, phone: event.currentTarget.value })} /></Field>
                            <Field label={t('members.phoneAlt')} htmlFor="member-phone-alt"><TextInput id="member-phone-alt" type="tel" value={memberForm.phoneAlt ?? ''} onChange={(event) => setMemberForm({ ...memberForm, phoneAlt: event.currentTarget.value || null })} /></Field>
                            <Field label={t('members.gender')} htmlFor="member-gender"><SelectInput id="member-gender" value={memberForm.gender ?? ''} onChange={(event) => setMemberForm({ ...memberForm, gender: (event.currentTarget.value || null) as MemberForm['gender'] })}><option value="">{t('common.notSet')}</option><option value="female">{t('members.gender.female')}</option><option value="male">{t('members.gender.male')}</option><option value="other">{t('members.gender.other')}</option></SelectInput></Field>
                            <Field label={t('members.joinDate')} htmlFor="member-join-date" required><TextInput id="member-join-date" type="date" required value={memberForm.joinDate} onChange={(event) => setMemberForm({ ...memberForm, joinDate: event.currentTarget.value })} /></Field>
                            <Field label={locale === 'ar' ? 'الاشتراك' : 'Membership plan'} htmlFor="member-subscription-plan" required hint={membershipPlans.length ? (locale === 'ar' ? 'يُنشأ الاشتراك وفاتورته بعد حفظ بيانات العضو.' : 'The membership and its invoice are created after saving the member.') : (locale === 'ar' ? 'أنشئ باقة اشتراك أولاً لإكمال إضافة العضو.' : 'Create a membership plan first to add a member.')}>
                              {membershipPlans.length ? <SelectInput id="member-subscription-plan" required value={memberSubscriptionPlanId} onChange={(event) => setMemberSubscriptionPlanId(event.currentTarget.value)}>
                                {membershipPlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} · {new Intl.NumberFormat(numberLocale, { style: 'currency', currency: plan.currencyCode }).format(plan.priceMinor / 100)}</option>)}
                              </SelectInput> : <>
                                <p role="status" className="rounded-lg border border-dashed border-[var(--gym-border)] px-3 py-2 text-xs text-[var(--gym-text-muted)]">{locale === 'ar' ? 'لا توجد باقات اشتراك نشطة.' : 'No active membership plans are available.'}</p>
                                <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => { setMemberDialogOpen(false); setActiveSection('memberships'); }}>{locale === 'ar' ? 'إنشاء باقة اشتراك' : 'Create a membership plan'}</Button>
                              </>}
                            </Field>
                            {editingMember && memberOriginalPlanId && memberSubscriptionPlanId !== memberOriginalPlanId ? <div className="sm:col-span-2 xl:col-span-3 rounded-xl border border-[var(--gym-border)] bg-[var(--gym-surface-alt)]/40 p-3">
                              <p className="mb-2 text-sm font-semibold">{locale === 'ar' ? 'متى يبدأ الاشتراك الجديد؟' : 'When should the new plan take effect?'}</p>
                              <div className="grid gap-2 sm:grid-cols-2">
                                <label className={cn('flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors', memberChangeTiming === 'immediate' ? 'border-[var(--gym-primary)] bg-[var(--gym-primary-soft)]' : 'border-[var(--gym-border)]')}>
                                  <input type="radio" name="member-change-timing" value="immediate" checked={memberChangeTiming === 'immediate'} onChange={() => setMemberChangeTiming('immediate')} className="mt-1 accent-[var(--gym-primary)]" />
                                  <span><b className="block text-sm">{locale === 'ar' ? 'فورًا' : 'Immediately'}</b><small className="mt-1 block leading-5 text-[var(--gym-text-muted)]">{locale === 'ar' ? 'يُلغى الاشتراك الحالي وأي اشتراك مجدول ويبدأ الجديد الآن. الفواتير والمدفوعات السابقة تبقى كما هي دون استرداد تلقائي.' : 'Cancels the current and any queued memberships, then starts the new one now. Existing invoices and payments remain unchanged; no automatic refund is issued.'}</small></span>
                                </label>
                                <label className={cn('flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors', memberChangeTiming === 'after_current' ? 'border-[var(--gym-primary)] bg-[var(--gym-primary-soft)]' : 'border-[var(--gym-border)]')}>
                                  <input type="radio" name="member-change-timing" value="after_current" checked={memberChangeTiming === 'after_current'} onChange={() => setMemberChangeTiming('after_current')} className="mt-1 accent-[var(--gym-primary)]" />
                                  <span><b className="block text-sm">{locale === 'ar' ? 'بعد انتهاء الحالي' : 'After the current plan'}</b><small className="mt-1 block leading-5 text-[var(--gym-text-muted)]">{locale === 'ar' ? 'يستمر الاشتراك الحالي حتى نهايته، ويُجدول الجديد ليبدأ في اليوم التالي.' : 'Keeps the current plan through its end date and queues the new one to start the following day.'}</small></span>
                                </label>
                              </div>
                            </div> : null}
                            {!editingMember || memberSubscriptionPlanId !== memberOriginalPlanId ? <section className="sm:col-span-2 xl:col-span-3 rounded-xl border border-[var(--gym-border)] bg-[var(--gym-surface-alt)]/40 p-3 space-y-3" aria-label={locale === 'ar' ? 'الدفع الأولي للاشتراك' : 'Initial membership payment'}>
                              <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm">{locale === 'ar' ? 'الدفع الأولي للاشتراك' : 'Initial membership payment'}</b><span className="text-xs text-[var(--gym-text-muted)]">{locale === 'ar' ? 'الإجمالي' : 'Total'}: {fmtMoney(membershipPlans.find((plan) => plan.id === memberSubscriptionPlanId)?.priceMinor ?? 0)} · {locale === 'ar' ? 'المتبقي' : 'Due'}: {fmtMoney(Math.max(0, (membershipPlans.find((plan) => plan.id === memberSubscriptionPlanId)?.priceMinor ?? 0) - Math.round(Number(membershipInitialPayment || 0) * (10 ** currencyDigits))))}</span></div>
                              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                                <Field label={locale === 'ar' ? 'المبلغ المدفوع الآن' : 'Paid now'} htmlFor="member-initial-payment"><TextInput id="member-initial-payment" type="number" min="0" max={((membershipPlans.find((plan) => plan.id === memberSubscriptionPlanId)?.priceMinor ?? 0) / (10 ** currencyDigits)).toFixed(currencyDigits)} step={1 / (10 ** currencyDigits)} value={membershipInitialPayment} onChange={(event) => setMembershipInitialPayment(event.currentTarget.value)} /></Field>
                                <Field label={locale === 'ar' ? 'طريقة الدفع' : 'Payment method'} htmlFor="member-payment-method"><SelectInput id="member-payment-method" required={Number(membershipInitialPayment) > 0} value={paymentMethodId} onChange={(event) => setPaymentMethodId(event.currentTarget.value)}><option value="">{locale === 'ar' ? 'اختر طريقة الدفع' : 'Select method'}</option>{paymentsData?.paymentMethods.map((method) => <option key={method.id} value={method.id}>{locale === 'ar' ? method.name : method.nameEn}</option>)}</SelectInput></Field>
                                <Field label={locale === 'ar' ? 'الخزينة' : 'Cashbox'} htmlFor="member-payment-cashbox"><SelectInput id="member-payment-cashbox" required={Number(membershipInitialPayment) > 0} value={paymentCashboxId} onChange={(event) => setPaymentCashboxId(event.currentTarget.value)}><option value="">{locale === 'ar' ? 'اختر الخزينة' : 'Select cashbox'}</option>{paymentsData?.cashboxes.map((box) => <option key={box.id} value={box.id}>{locale === 'ar' ? box.name : box.nameEn || box.name}</option>)}</SelectInput></Field>
                              </div>
                              {Number(membershipInitialPayment) > 0 && paymentsData?.paymentMethods.find((method) => method.id === paymentMethodId)?.requiresReference ? <Field label={locale === 'ar' ? 'رقم مرجعي' : 'Reference'} htmlFor="member-payment-reference" required><TextInput id="member-payment-reference" required value={paymentReference} onChange={(event) => setPaymentReference(event.currentTarget.value)} /></Field> : null}
                              {paymentsLoading ? <p className="text-xs text-[var(--gym-text-muted)]">{locale === 'ar' ? 'جارٍ تحميل طرق الدفع والخزائن…' : 'Loading payment methods and cashboxes…'}</p> : null}
                              <p className="text-xs text-[var(--gym-text-muted)]">{locale === 'ar' ? 'اترك المبلغ صفرًا لتسجيل الاشتراك كغير مدفوع؛ ويمكن تحصيله لاحقًا من قسم المدفوعات.' : 'Leave the amount at zero to keep the invoice unpaid; collect it later from Payments.'}</p>
                            </section> : null}
                            <Field label={t('members.statusFilter')} htmlFor="member-status"><SelectInput id="member-status" value={memberForm.status} onChange={(event) => setMemberForm({ ...memberForm, status: event.currentTarget.value as MemberForm['status'] })}>{(['active', 'inactive', 'vip', 'blacklisted'] as const).map((status) => <option key={status} value={status}>{t(MEMBER_STATUS_KEYS[status])}</option>)}</SelectInput></Field>
                            <Field label={t('members.address')} htmlFor="member-address"><TextInput id="member-address" value={memberForm.address ?? ''} onChange={(event) => setMemberForm({ ...memberForm, address: event.currentTarget.value || null })} /></Field>
                            <Field label={t('members.notes')} htmlFor="member-notes" hint={t('members.notesHint')} className="sm:col-span-2 xl:col-span-3"><textarea id="member-notes" rows={4} className="control-base min-h-28 w-full resize-y py-2.5" value={memberForm.notes ?? ''} onChange={(event) => setMemberForm({ ...memberForm, notes: event.currentTarget.value || null })} /></Field>
                          </div>
                        </div>
                        <div dir="ltr" className="z-10 flex shrink-0 flex-wrap justify-end gap-2 border-t border-[var(--gym-border)] bg-[var(--gym-surface)] px-4 py-3 sm:px-6">
                          <Button type="button" variant="outline" disabled={memberSaving} onClick={() => setMemberDialogOpen(false)}>{t('common.cancel')}</Button>
                          <Button type="submit" loading={memberSaving}>{t('common.save')}</Button>
                        </div>
                      </form>
                    </Card>
                  </div>
                ) : null}
                {memberProfile || memberProfileLoading || memberProfileError ? (
                  <div className="fixed inset-0 z-[1050] flex items-center justify-center overflow-y-auto bg-black/65 p-3 backdrop-blur-sm sm:p-5">
                    <Card role="dialog" aria-modal="true" aria-labelledby="member-profile-title" className="flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden p-0 shadow-2xl">
                      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--gym-border)] bg-[var(--gym-surface-alt)]/50 px-4 py-4 sm:px-6">
                        <div className="min-w-0"><p className="mb-1 text-xs font-semibold text-[var(--gym-text-muted)]">{t('members.profileTitle')}</p><h3 id="member-profile-title" className="text-lg font-extrabold">{memberProfile?.member.fullName ?? t('members.profileTitle')}</h3>{memberProfile?.member.fullNameEn ? <bdi dir="ltr" className="mt-1 block text-start text-sm text-[var(--gym-text-muted)]">{memberProfile.member.fullNameEn}</bdi> : null}<p className="mt-2 inline-flex rounded-full border border-[var(--gym-border)] bg-[var(--gym-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--gym-text-muted)]"><bdi dir="ltr">{memberProfile?.member.memberNo ?? '—'}</bdi></p></div>
                        <Button type="button" variant="outline" size="sm" className="shrink-0 whitespace-nowrap" aria-label={t('members.closeProfile')} disabled={memberProfileLoading} onClick={() => { setMemberProfile(null); setMemberProfileError(null); }}><X aria-hidden="true" className="size-4" />{t('common.cancel')}</Button>
                      </div>
                      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
                        {memberProfileLoading ? <div role="status" className="py-10 text-center text-sm text-[var(--gym-text-muted)]">{t('members.profileLoading')}</div> : null}
                        {memberProfileError ? <p role="alert" className="rounded-lg border border-[var(--gym-danger)] bg-[var(--gym-danger-soft)] p-4 text-sm">{memberProfileError}</p> : null}
                        {memberProfile ? <>
                          <section dir={locale === 'ar' ? 'rtl' : 'ltr'} className="space-y-3 rounded-2xl border border-[var(--gym-border)] bg-[var(--gym-surface)] p-4 sm:p-5">
                            <h4 className="border-s-4 border-[var(--gym-primary)] ps-3 text-base font-bold">{t('members.memberInformation')}</h4>
                            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                              {memberInfoItems.map(({ label, value, icon: Icon, wide }) => <div key={label} className={cn('card-interactive group min-w-0 rounded-xl border border-[var(--gym-border)] bg-[var(--gym-surface-alt)]/40 p-3 transition-[transform,border-color,box-shadow] duration-(--gym-duration-fast) hover:-translate-y-0.5 hover:border-[var(--gym-primary)] hover:shadow-md', wide && 'lg:col-span-3')}>
                                <div className="flex items-center gap-2"><span className="icon-tile flex size-9 shrink-0 items-center justify-center rounded-lg"><Icon aria-hidden="true" className="size-4" /></span><span className="min-w-0 text-xs font-semibold leading-5 text-[var(--gym-text-muted)]">{label}</span></div>
                                <div dir="auto" className="mt-3 min-h-5 break-words text-start text-sm font-semibold leading-6">{value}</div>
                              </div>)}
                            </div>
                          </section>

                          <section className="space-y-4 rounded-2xl border border-[var(--gym-border)] bg-[var(--gym-surface)] p-4 sm:p-5">
                            <div className="flex flex-wrap items-center justify-between gap-3"><h4 className="border-s-4 border-[var(--gym-primary)] ps-3 text-base font-bold">{t('members.currentSubscription')}</h4><Button type="button" variant="primary" disabled={Boolean(memberProfile.member.archivedAt)} onClick={() => void openMemberRenewal(memberProfile.member)}>{t('members.renewMembership')}</Button></div>
                            {memberProfile.permissions.memberships ? <>
                              {currentProfileMembership ? <Card className="grid gap-3 border-[var(--gym-primary)] p-4 sm:grid-cols-2 lg:grid-cols-4">
                                <div><span className="block text-xs font-semibold text-[var(--gym-text-muted)]">{t('memberships.plan')}</span><p className="mt-2 font-bold">{currentProfileMembership.planName}</p></div>
                                <div><span className="block text-xs font-semibold text-[var(--gym-text-muted)]">{t('memberships.status')}</span><p className="mt-2"><Badge tone={currentProfileMembership.status === 'active' ? 'success' : currentProfileMembership.status === 'expired' ? 'neutral' : 'warning'}>{t(`memberships.status.${currentProfileMembership.status}` as MessageKey)}</Badge></p></div>
                                <div><span className="block text-xs font-semibold text-[var(--gym-text-muted)]">{t('members.remainingDays')}</span><p className="mt-2 font-bold">{formatDigits(Math.max(0, profileDaysRemaining ?? 0), digitStyle)} {locale === 'ar' ? 'يوم' : 'days'}</p></div>
                                {currentProfileMembership.totalVisits !== null ? <div><span className="block text-xs font-semibold text-[var(--gym-text-muted)]">{t('members.remainingVisits')}</span><p className="mt-2 font-bold">{formatDigits(Math.max(0, currentProfileMembership.totalVisits - currentProfileMembership.usedVisits), digitStyle)} <span className="text-xs font-medium text-[var(--gym-text-muted)]">/ {formatDigits(currentProfileMembership.totalVisits, digitStyle)} {t('members.visits')}</span></p></div> : null}
                                <div><span className="block text-xs font-semibold text-[var(--gym-text-muted)]">{t('memberships.period')}</span><bdi dir="ltr" className="mt-2 block text-sm font-semibold">{formatDigits(currentProfileMembership.startDate, digitStyle)} – {formatDigits(currentProfileMembership.endDate, digitStyle)}</bdi></div>
                              </Card> : <p className="rounded-xl border border-dashed border-[var(--gym-border)] bg-[var(--gym-surface-alt)]/40 p-4 text-sm font-medium text-[var(--gym-text-muted)]">{t('members.noCurrentMembership')}</p>}
                              <div className="space-y-3"><h5 className="text-sm font-bold">{t('members.subscriptionHistory')}</h5>{memberProfile.memberships.length ? memberProfile.memberships.map((item) => <div key={item.id} className="grid gap-3 rounded-xl border border-[var(--gym-border)] p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><b>{item.planName}</b><bdi dir="ltr" className="rounded bg-[var(--gym-surface-alt)] px-2 py-0.5 font-mono text-xs text-[var(--gym-text-muted)]">{item.membershipNo}</bdi></div><p className="mt-2 text-xs text-[var(--gym-text-muted)]">{t('memberships.period')}: <bdi dir="ltr" className="font-semibold text-[var(--gym-text)]">{formatDigits(item.startDate, digitStyle)} – {formatDigits(item.endDate, digitStyle)}</bdi></p><div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs"><span>{t('members.paid')}: <bdi dir="ltr" className="font-semibold">{fmtMoney(item.paidAmountMinor)}</bdi></span><span>{t('members.billed')}: <bdi dir="ltr" className="font-semibold">{fmtMoney(item.totalAmountMinor)}</bdi></span></div></div><Badge tone={item.status === 'active' ? 'success' : item.status === 'expired' || item.status === 'cancelled' ? 'neutral' : 'warning'}>{t(`memberships.status.${item.status}` as MessageKey)}</Badge></div>) : <p className="rounded-lg bg-[var(--gym-surface-alt)]/50 p-3 text-sm text-[var(--gym-text-muted)]">{t('memberships.empty')}</p>}</div>
                              {memberProfile.membershipEvents.length ? <div className="space-y-2"><h5 className="text-sm font-semibold">{t('members.membershipEvents')}</h5>{memberProfile.membershipEvents.map((event) => <div key={event.id} className="flex flex-wrap justify-between gap-2 border-s-2 border-[var(--gym-border)] ps-3 text-xs"><span>{memberProfileLabel(event.eventType, locale)} · {event.membershipNo}{event.reason ? ` · ${event.reason}` : ''}</span><bdi dir="ltr">{formatLocalDateTime(event.createdAt, locale, tz, digitStyle)}</bdi></div>)}</div> : null}
                              {memberProfile.freezes.length ? <div className="space-y-2"><h5 className="text-sm font-semibold">{t('members.freezeHistory')}</h5>{memberProfile.freezes.map((freeze) => <div key={freeze.id} className="rounded-lg border border-[var(--gym-border)] p-3 text-xs">{freeze.startDate} – {freeze.endDate ?? '—'} · {freeze.appliedDays} {locale === 'ar' ? 'يوم' : 'days'} · {memberProfileLabel(freeze.status, locale)} · {freeze.reason}</div>)}</div> : null}
                            </> : <p className="text-sm text-[var(--gym-text-muted)]">{t('memberships.status')}</p>}
                          </section>

                          {memberProfile.permissions.attendance ? <section dir={locale === 'ar' ? 'rtl' : 'ltr'} className="space-y-4 rounded-2xl border border-[var(--gym-border)] bg-[var(--gym-surface)] p-4 sm:p-5"><h4 className="border-s-4 border-[var(--gym-primary)] ps-3 text-base font-bold">{t('members.attendanceHistory')}</h4>
                            <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
                              {[
                                { label: t('members.daysVisited'), value: formatDigits(memberProfile.attendanceSummary.attendedDays, digitStyle), icon: CalendarDays },
                                { label: t('members.totalCheckIns'), value: formatDigits(memberProfile.attendanceSummary.checkIns, digitStyle), icon: UserCheck },
                                { label: t('members.totalMinutes'), value: formatDigits(memberProfile.attendanceSummary.totalMinutes, digitStyle), icon: Clock3 },
                                ...(memberProfile.permissions.classes ? [{ label: t('members.classAttendance'), value: formatDigits(memberProfile.attendanceSummary.classAttendance, digitStyle), icon: Dumbbell }] : []),
                                { label: t('members.recordedAbsenceDays'), value: memberProfile.permissions.classes || memberProfile.permissions.pt ? formatDigits(memberProfile.attendanceSummary.recordedNoShowDays, digitStyle) : '—', icon: UserX },
                              ].map(({ label, value, icon: Icon }) => <div key={label} className="dashboard-stat dashboard-stat-compact surface-card flex flex-col items-center justify-center gap-2 rounded-2xl p-4"><div className="flex flex-col-reverse items-center gap-2 text-center"><div className="dashboard-stat-label">{label}</div><span className="icon-tile size-9"><Icon aria-hidden="true" className="size-4" /></span></div><div dir="auto" className="text-3xl font-extrabold leading-none tabular-nums">{value}</div>{label === t('members.recordedAbsenceDays') && (memberProfile.permissions.classes || memberProfile.permissions.pt) ? <small className="text-center text-xs text-[var(--gym-text-muted)]">{memberProfile.permissions.classes ? `${t('members.classNoShowCount')}: ${formatDigits(memberProfile.attendanceSummary.classNoShows, digitStyle)}` : null}{memberProfile.permissions.classes && memberProfile.permissions.pt ? ' · ' : null}{memberProfile.permissions.pt ? `${t('members.ptNoShowCount')}: ${formatDigits(memberProfile.attendanceSummary.ptNoShows, digitStyle)}` : null}</small> : null}</div>)}
                            </div>
                            {memberProfile.permissions.classes || memberProfile.permissions.pt ? <p className="text-xs text-[var(--gym-text-muted)]">{t('members.absenceScopeHint')}</p> : null}
                            <div className="grid gap-3 sm:grid-cols-2">{[{ label: t('members.firstVisit'), value: memberProfile.attendanceSummary.firstCheckInAt ? formatLocalDateTime(memberProfile.attendanceSummary.firstCheckInAt, locale, tz, digitStyle) : '—', icon: History }, { label: t('members.lastVisit'), value: memberProfile.attendanceSummary.lastCheckInAt ? formatLocalDateTime(memberProfile.attendanceSummary.lastCheckInAt, locale, tz, digitStyle) : '—', icon: CalendarCheck2 }].map(({ label, value, icon: Icon }) => <div key={label} className="dashboard-stat dashboard-stat-compact surface-card flex flex-col items-center justify-center gap-2 rounded-2xl p-4"><div className="flex flex-col-reverse items-center gap-2 text-center"><div className="dashboard-stat-label">{label}</div><span className="icon-tile size-9"><Icon aria-hidden="true" className="size-4" /></span></div><bdi dir="auto" className="text-base font-bold leading-snug tabular-nums">{value}</bdi></div>)}</div>
                            {memberProfile.currentMembershipAttendance ? <div className="space-y-3 rounded-xl border border-[var(--gym-border)] p-4"><h5 className="text-sm font-bold">{t('members.currentMembershipAttendance')}</h5><div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">{[
                              { label: t('members.currentMembershipStart'), value: formatDigits(memberProfile.currentMembershipAttendance.startDate, digitStyle), icon: CalendarDays },
                              { label: t('members.currentMembershipAttendedDays'), value: formatDigits(memberProfile.currentMembershipAttendance.attendedDays, digitStyle), icon: UserCheck },
                              { label: t('members.currentMembershipAbsenceDays'), value: memberProfile.permissions.classes || memberProfile.permissions.pt ? formatDigits(memberProfile.currentMembershipAttendance.recordedNoShowDays, digitStyle) : '—', icon: UserX },
                              { label: t('members.remainingDays'), value: formatDigits(Math.max(0, profileDaysRemaining ?? 0), digitStyle), icon: Clock3 },
                            ].map(({ label, value, icon: Icon }) => <div key={label} className="dashboard-stat dashboard-stat-compact surface-card flex flex-col items-center justify-center gap-2 rounded-2xl p-3"><div className="flex flex-col-reverse items-center gap-2 text-center"><div className="dashboard-stat-label">{label}</div><span className="icon-tile size-8"><Icon aria-hidden="true" className="size-4" /></span></div><bdi dir="auto" className="text-xl font-extrabold tabular-nums">{value}</bdi></div>)}</div></div> : null}
                            {memberProfile.attendance.rows.length ? <div className="overflow-x-auto rounded-lg border border-[var(--gym-border)]"><table className="w-full min-w-[38rem] text-start text-xs"><thead><tr><th className="px-3 py-2 text-center"><TableSelectionCheckbox label={locale === 'ar' ? 'تحديد كل سجلات الحضور المعروضة' : 'Select all visible attendance records'} checked={tableSelectAllChecked('memberProfileAttendance', memberProfile.attendance.rows.map((row) => row.id))} indeterminate={tableSelectAllMixed('memberProfileAttendance', memberProfile.attendance.rows.map((row) => row.id))} onChange={(checked) => toggleAllTableRows('memberProfileAttendance', memberProfile.attendance.rows.map((row) => row.id), checked)} /></th><th className="px-3 py-2">{t('memberships.period')}</th><th className="px-3 py-2">{t('members.totalMinutes')}</th><th className="px-3 py-2">{t('members.attendanceMethod')}</th></tr></thead><tbody>{memberProfile.attendance.rows.map((entry) => <tr key={entry.id} className="border-t border-[var(--gym-border)]"><td className="px-3 py-2 text-center"><TableSelectionCheckbox label={`${locale === 'ar' ? 'تحديد سجل حضور' : 'Select attendance record'} ${memberProfile.member.fullName}`} checked={isTableRowSelected('memberProfileAttendance', entry.id)} onChange={(checked) => toggleTableRow('memberProfileAttendance', entry.id, checked)} /></td><td dir="ltr" className="px-3 py-2 text-start">{formatLocalDateTime(entry.checkInAt, locale, tz, digitStyle)}</td><td className="px-3 py-2">{entry.durationMinutes == null ? '—' : formatDigits(entry.durationMinutes, digitStyle)}</td><td className="px-3 py-2">{memberProfileLabel(entry.method, locale)}</td></tr>)}</tbody></table></div> : <p className="text-sm text-[var(--gym-text-muted)]">{t('members.noAttendanceHistory')}</p>}
                            {memberProfile.attendance.rows.length < memberProfile.attendance.total ? <Button type="button" variant="secondary" loading={memberProfileLoadingMore} onClick={() => void loadMoreMemberAttendance()}>{t('members.loadMoreAttendance')} ({formatDigits(memberProfile.attendance.rows.length, digitStyle)} / {formatDigits(memberProfile.attendance.total, digitStyle)})</Button> : null}
                          </section> : null}

                          {memberProfile.permissions.finance ? <section className="space-y-4 rounded-2xl border border-[var(--gym-border)] bg-[var(--gym-surface)] p-4 sm:p-5"><h4 className="border-s-4 border-[var(--gym-primary)] ps-3 text-base font-bold">{t('members.financialSummary')}</h4>
                            {memberProfile.financeTotals.length ? <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">{memberProfile.financeTotals.flatMap((total) => [
                              { key: 'invoiced', label: t('members.billed'), value: fmtProfileMoney(total.invoicedMinor, total.currencyCode), icon: Wallet },
                              { key: 'paid', label: t('members.paid'), value: fmtProfileMoney(total.paidMinor, total.currencyCode), icon: ShoppingCart },
                              { key: 'balance', label: t('members.balance'), value: fmtProfileMoney(total.outstandingMinor, total.currencyCode), icon: Database },
                            ].map(({ key, label, value, icon: Icon }) => <div key={`${total.currencyCode}-${key}`} className="dashboard-stat surface-card flex min-h-44 flex-col items-center justify-center gap-2.5 rounded-2xl p-4 sm:p-5"><div className="flex flex-col-reverse items-center gap-2 text-center"><div className="dashboard-stat-label">{label}</div><span className="icon-tile size-9"><Icon aria-hidden="true" className="size-4" /></span></div><div dir="auto" className="text-2xl font-extrabold leading-tight tabular-nums">{value}</div><div className="dashboard-stat-detail"><bdi dir="ltr">{total.currencyCode}</bdi></div></div>))}</div> : null}
                            {!memberProfile.financeTotals.length && !memberProfile.invoices.length && !memberProfile.payments.length ? <p className="rounded-xl border border-dashed border-[var(--gym-border)] bg-[var(--gym-surface-alt)]/40 p-4 text-sm text-[var(--gym-text-muted)]">{t('members.noFinanceRecords')}</p> : null}
                            {memberProfile.invoices.length ? <div className="space-y-2"><h5 className="text-sm font-semibold">{t('members.invoicesHistory')}</h5>{memberProfile.invoices.slice(0, 10).map((invoice) => <div key={invoice.id} className="flex flex-wrap justify-between gap-2 rounded-lg border border-[var(--gym-border)] p-3 text-xs"><span>{invoice.invoiceNo} · {memberProfileLabel(invoice.kind, locale)} · {formatDigits(invoice.issueDate, digitStyle)}</span><bdi dir="ltr">{fmtProfileMoney(invoice.paidMinor, invoice.currencyCode)} / {fmtProfileMoney(invoice.totalMinor, invoice.currencyCode)}</bdi></div>)}</div> : null}
                            {memberProfile.payments.length ? <div className="space-y-2"><h5 className="text-sm font-semibold">{t('members.paymentsHistory')}</h5>{memberProfile.payments.slice(0, 10).map((payment) => <div key={payment.id} className="flex flex-wrap justify-between gap-2 rounded-lg border border-[var(--gym-border)] p-3 text-xs"><span>{payment.receiptNo} · {memberProfileLabel(payment.purpose, locale)} · {formatLocalDateTime(payment.paidAt, locale, tz, digitStyle)}</span><bdi dir="ltr">{fmtProfileMoney(payment.amountMinor, payment.currencyCode)}</bdi></div>)}</div> : null}
                          </section> : null}

                          {memberProfile.permissions.pt ? <section className="space-y-4 rounded-2xl border border-[var(--gym-border)] bg-[var(--gym-surface)] p-4 sm:p-5"><h4 className="border-s-4 border-[var(--gym-primary)] ps-3 text-base font-bold">{t('members.ptHistory')}</h4>
                            {memberProfile.ptPackages.map((pkg) => <div key={pkg.id} className="rounded-xl border border-[var(--gym-border)] p-4"><div className="flex flex-wrap items-start justify-between gap-2"><div><b className="text-sm">{pkg.name}</b><p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('members.trainer')}: {pkg.trainerName}</p></div><Badge tone={pkg.status === 'active' ? 'success' : pkg.status === 'completed' ? 'neutral' : 'warning'}>{memberProfileLabel(pkg.status, locale)}</Badge></div><p className="mt-3 border-t border-[var(--gym-border)] pt-3 text-sm">{t('members.sessions')}: <b>{formatDigits(pkg.usedSessions, digitStyle)} / {formatDigits(pkg.totalSessions, digitStyle)}</b></p><p className="mt-2 text-xs text-[var(--gym-text-muted)]">{t('memberships.period')}: <bdi dir="ltr" className="font-semibold">{formatDigits(pkg.startDate, digitStyle)} – {pkg.expiryDate ? formatDigits(pkg.expiryDate, digitStyle) : '—'}</bdi></p></div>)}
                            {memberProfile.ptSessions.map((session) => <div key={session.id} className="rounded-xl border border-[var(--gym-border)] p-4"><div className="flex flex-wrap items-start justify-between gap-2"><b className="text-sm">{t('members.trainer')}: {session.trainerName}</b><Badge tone={session.status === 'completed' ? 'success' : session.status === 'no_show' || session.status === 'cancelled' ? 'neutral' : 'warning'}>{memberProfileLabel(session.status, locale)}</Badge></div><p className="mt-2 text-xs text-[var(--gym-text-muted)]"><bdi dir="ltr">{formatLocalDateTime(session.scheduledStart, locale, tz, digitStyle)}</bdi> · {formatDigits(session.durationMinutes, digitStyle)} {t('members.minutes')}</p>{session.trainerNotes ? <p className="mt-3 whitespace-pre-wrap border-t border-[var(--gym-border)] pt-3 text-sm">{session.trainerNotes}</p> : null}</div>)}
                            {!memberProfile.ptPackages.length && !memberProfile.ptSessions.length ? <p className="rounded-xl border border-dashed border-[var(--gym-border)] bg-[var(--gym-surface-alt)]/40 p-4 text-sm text-[var(--gym-text-muted)]">{t('members.noPtRecords')}</p> : null}
                          </section> : null}
                        </> : null}
                      </div>
                    </Card>
                  </div>
                ) : null}
                {memberDeleteTarget ? (
                  <div className="fixed inset-0 z-[1100] flex items-center justify-center overflow-y-auto bg-black/65 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget && !memberDeleting) setMemberDeleteTarget(null); }}>
                    <Card role="alertdialog" aria-modal="true" aria-labelledby="member-delete-title" aria-describedby="member-delete-description" className="w-full max-w-lg space-y-5 border-[var(--gym-danger)] p-5 shadow-2xl sm:p-6">
                      <div className="flex items-start gap-3">
                        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--gym-danger-soft)] text-[var(--gym-danger)]"><Trash2 aria-hidden="true" className="size-5" /></span>
                        <div className="min-w-0 space-y-2">
                          <h3 id="member-delete-title" className="text-lg font-bold">{t('members.confirmDeleteTitle')}</h3>
                          <p id="member-delete-description" className="text-sm leading-6 text-[var(--gym-text-muted)]">{t('members.confirmDelete', { name: memberDeleteTarget.fullName })}</p>
                          <p className="rounded-lg border border-[var(--gym-danger)] bg-[var(--gym-danger-soft)] p-3 text-sm font-semibold leading-6">{t('members.deleteWarning')}</p>
                        </div>
                      </div>
                      {memberDeleteError ? <p role="alert" className="rounded-lg border border-[var(--gym-danger)] bg-[var(--gym-danger-soft)] p-3 text-sm leading-6 text-[var(--gym-danger)]">{memberDeleteError}</p> : null}
                      <div dir="ltr" className="flex flex-col-reverse gap-2 border-t border-[var(--gym-border)] pt-4 sm:flex-row sm:justify-end">
                        <Button type="button" variant="outline" className="w-full sm:w-auto" disabled={memberDeleting} onClick={() => setMemberDeleteTarget(null)}>{t('common.cancel')}</Button>
                        <Button type="button" variant="danger" size="lg" className="w-full sm:w-auto" loading={memberDeleting} onClick={() => void confirmDeleteMember()}><Trash2 aria-hidden="true" className="size-4" />{t('members.delete')}</Button>
                      </div>
                    </Card>
                  </div>
                ) : null}
                {memberQrCard ? (
                  <div className="fixed inset-0 z-[1000] flex items-center justify-center overflow-y-auto bg-black/55 p-3 backdrop-blur-sm print:static print:block print:overflow-visible print:bg-transparent print:p-0">
                    <style>{`@page { size: A4; margin: 0; } @media print { html:root body, html:root #root { position: static !important; inset: auto !important; width: 100% !important; min-height: 100% !important; height: auto !important; max-height: none !important; margin: 0 !important; overflow: visible !important; background: white !important; } body *:has(#member-id-card-print):not(#member-id-card-print) { display: contents !important; } body *:not(:has(#member-id-card-print)):not(#member-id-card-print):not(#member-id-card-print *) { display: none !important; } body * { visibility: hidden !important; } #member-id-card-print, #member-id-card-print * { visibility: visible !important; } html body #root #member-id-card-print { position: absolute !important; top: 0 !important; left: 0 !important; right: auto !important; bottom: auto !important; inset: auto !important; display: flex !important; width: 100% !important; min-height: 100vh !important; height: 100vh !important; max-width: none !important; align-items: center !important; justify-content: center !important; margin: 0 !important; padding: 0 !important; border: 0 !important; background: white !important; box-shadow: none !important; break-inside: avoid; } .member-id-card-content { display: flex !important; width: 100mm !important; height: 65mm !important; max-width: none !important; flex-direction: column !important; justify-content: space-between !important; gap: 2mm !important; margin: 0 !important; padding: 3mm !important; overflow: hidden !important; box-sizing: border-box !important; border: 1px solid black !important; border-radius: 2mm !important; background: white !important; color: black !important; box-shadow: none !important; break-inside: avoid; } .member-id-card-content > * { margin-block: 0 !important; } .member-id-card-controls { display: none !important; } }`}</style>
                    <Card id="member-id-card-print" role="dialog" aria-modal="true" aria-labelledby="member-id-card-title" dir={locale === 'ar' ? 'rtl' : 'ltr'} className="w-full max-w-lg space-y-4 p-5 print:border-0 print:bg-white print:p-3">
                      <div className="member-id-card-content mx-auto flex w-full max-w-lg flex-col justify-between gap-3 rounded-xl border border-slate-300 bg-white p-4 text-slate-950 shadow-sm">
                      <div className="text-center">
                        <h3 id="member-id-card-title" className="text-lg font-bold">{t('members.cardTitle')}</h3>
                        <p className="mt-1 text-base font-semibold">{memberQrCard.memberName}</p>
                        <bdi dir="ltr" className="font-mono text-sm text-[var(--gym-text-muted)]">{memberQrCard.memberNo}</bdi>
                      </div>
                      <div className="mx-auto w-full max-w-xs space-y-3 rounded-xl border border-[var(--gym-border)] p-4 text-center">
                        {memberQrCard.codeMode === 'qr'
                          ? <><h4 className="text-sm font-bold">QR</h4><QRCodeDisplay value={`gym-member:${memberQrCard.memberId}`} alt={`${t('members.memberQrAlt')} ${memberQrCard.memberNo}`} size={128} /></>
                          : <><h4 className="text-sm font-bold">{t('members.memberBarcode')}</h4><BarcodeDisplay value={memberQrCard.memberNo} alt={`${t('members.memberBarcodeAlt')} ${memberQrCard.memberNo}`} height={48} /></>}
                      </div>
                      <p className="text-sm text-[var(--gym-text-muted)]">{memberQrCard.codeMode === 'qr' ? (locale === 'ar' ? 'امسح رمز QR للعثور على العضو واشتراكه الساري.' : 'Scan the QR code to find the member and their active membership.') : (locale === 'ar' ? 'امسح باركود رقم العضو للعثور عليه والتحقق من اشتراكه الساري.' : 'Scan the member-number barcode to find them and check their active membership.')}</p>
                      </div>
                      <div dir={locale === 'ar' ? 'rtl' : 'ltr'} className={`member-id-card-controls flex flex-col-reverse gap-2 border-t border-[var(--gym-border)] pt-4 sm:flex-row ${locale === 'ar' ? 'sm:justify-start' : 'sm:justify-end'} print:hidden`}>
                        {locale === 'ar' ? <>
                          <Button type="button" variant="primary" size="lg" className="w-full sm:w-auto" onClick={() => window.print()}><Printer aria-hidden="true" className="size-4" />{t('members.printCard')}</Button>
                          <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => setMemberQrCard(null)}>{t('common.cancel')}</Button>
                        </> : <>
                          <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => setMemberQrCard(null)}>{t('common.cancel')}</Button>
                          <Button type="button" variant="primary" size="lg" className="w-full sm:w-auto" onClick={() => window.print()}><Printer aria-hidden="true" className="size-4" />{t('members.printCard')}</Button>
                        </>}
                      </div>
                    </Card>
                  </div>
                ) : null}
              </section>
            ) : null}

            {activeSection === 'memberships' ? (
              <section aria-labelledby="memberships-title" className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div><h2 id="memberships-title" className="text-lg font-bold">{t('memberships.title')}</h2><p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('memberships.subtitle')}</p></div>
                  <div className="flex gap-2"><Button type="button" variant="outline" onClick={() => setPlanDialogOpen(true)}><Plus aria-hidden="true" className="size-4" />{t('memberships.addPlan')}</Button><Button type="button" disabled={!membershipPlans.length || !memberRows.length} onClick={() => { setMembershipSelectedMember(null); setMembershipInitialPayment('0'); setPaymentReference(''); void loadPayments(); setMembershipDialogOpen(true); }}><Plus aria-hidden="true" className="size-4" />{t('memberships.new')}</Button></div>
                </div>
                <Card className="space-y-4 p-4 sm:p-5">
                  <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px_auto] sm:items-end">
                    <Field label={t('memberships.search')} htmlFor="membership-search"><TextInput id="membership-search" value={membershipSearch} onChange={(event) => setMembershipSearch(event.currentTarget.value)} placeholder={t('memberships.searchPlaceholder')} /></Field>
                    <Field label={t('memberships.status')} htmlFor="membership-status"><SelectInput id="membership-status" value={membershipStatus} onChange={(event) => setMembershipStatus(event.currentTarget.value)}><option value="all">{t('memberships.status.all')}</option>{(['pending', 'active', 'frozen', 'expiring_soon', 'expired', 'cancelled', 'suspended'] as const).map((status) => <option key={status} value={status}>{t(`memberships.status.${status}` as MessageKey)}</option>)}</SelectInput></Field>
                    <Button type="button" variant="ghost" size="sm" loading={membershipLoading} onClick={() => void loadMembershipWorkspace()}>{t('common.refresh')}</Button>
                  </div>
                  {membershipPlans.length === 0 ? <Alert tone="warning" title={t('memberships.noPlans')}>{t('memberships.noPlansHint')}</Alert> : null}
                  {membershipLoading && membershipRows.length === 0 ? <div aria-label={t('common.loading')} className="space-y-3"><div className="skeleton-line w-2/3" /><div className="skeleton-line w-5/6" /></div> : membershipRows.length === 0 ? <div className="border-t border-[var(--gym-border)] py-8 text-center text-sm text-[var(--gym-text-muted)]">{t('memberships.empty')}</div> : (
                    <div className="overflow-x-auto border-t border-[var(--gym-border)]"><table className="membership-table w-full min-w-[78rem] text-start text-sm text-[var(--gym-text)]"><thead className="text-[var(--gym-text-muted)]"><tr className="border-b border-[var(--gym-border)]"><th className="px-4 py-3 text-center"><TableSelectionCheckbox label={locale === 'ar' ? 'تحديد كل الاشتراكات المعروضة' : 'Select all visible memberships'} checked={tableSelectAllChecked('memberships', membershipRows.map((row) => row.id))} indeterminate={tableSelectAllMixed('memberships', membershipRows.map((row) => row.id))} onChange={(checked) => toggleAllTableRows('memberships', membershipRows.map((row) => row.id), checked)} /></th><th className="px-4 py-3 font-bold">{t('memberships.number')}</th><th className="px-4 py-3 font-bold">{t('memberships.member')}</th><th className="px-4 py-3 font-bold">{t('memberships.plan')}</th><th className="px-4 py-3 font-bold">{t('memberships.period')}</th><th className="px-4 py-3 font-bold">{t('memberships.status')}</th><th className="px-4 py-3 font-bold">{t('memberships.amount')}</th><th className="px-4 py-3 font-bold">{locale === 'ar' ? 'البطاقة' : 'Card'}</th></tr></thead><tbody className="divide-y divide-[var(--gym-border)]">{membershipRows.map((row) => <tr key={row.id}><td className="px-4 py-3 text-center"><TableSelectionCheckbox label={`${locale === 'ar' ? 'تحديد الاشتراك' : 'Select membership'} ${row.membershipNo}`} checked={isTableRowSelected('memberships', row.id)} onChange={(checked) => toggleTableRow('memberships', row.id, checked)} /></td><td dir="ltr" className="px-4 py-3 text-start font-mono">{row.membershipNo}</td><td className="px-4 py-3 font-bold">{row.memberName}</td><td className="px-4 py-3">{row.planName}</td><td dir="ltr" className="px-4 py-3 text-start font-mono">{formatDigits(row.startDate, digitStyle)} – {formatDigits(row.endDate, digitStyle)}</td><td className="px-4 py-3"><Badge dot className="px-2.5 py-1 text-xs leading-5" tone={row.status === 'active' ? 'success' : row.status === 'expired' || row.status === 'cancelled' ? 'neutral' : 'warning'}>{t(`memberships.status.${row.status}` as MessageKey)}</Badge></td><td dir="ltr" className="px-4 py-3 text-start font-mono">{new Intl.NumberFormat(numberLocale, { style: 'currency', currency: 'EGP' }).format(row.totalAmountMinor / 100)}</td><td className="px-4 py-3"><div className="min-w-[10rem]">
                      <div className="flex min-w-[10rem] flex-col gap-1.5">
                        <Button type="button" variant="primary" size="sm" className="w-full min-w-0 whitespace-normal px-2 text-[0.8125rem] leading-tight" onClick={() => setMembershipCodesTarget(row)}>{locale === 'ar' ? 'إدارة البطاقة' : 'Manage card'}</Button>
                        {row.lifecycle === 'active' || row.lifecycle === 'suspended' ? <Button type="button" variant="danger" size="sm" className="w-full min-w-0 whitespace-normal px-2 text-[0.8125rem] leading-tight" onClick={() => { setMembershipCancelTarget(row); setMembershipCancelReason(''); }}>{locale === 'ar' ? 'إلغاء الاشتراك' : 'Cancel membership'}</Button> : null}
                      </div>
                    </div></td></tr>)}</tbody></table></div>
                  )}
                </Card>
                {membershipCodesTarget ? (
                  <div className="fixed inset-0 z-[1050] flex items-center justify-center overflow-y-auto bg-black/60 p-3 backdrop-blur-sm sm:p-5">
                    <Card role="dialog" aria-modal="true" aria-labelledby="membership-codes-title" dir={locale === 'ar' ? 'rtl' : 'ltr'} className="w-full max-w-lg space-y-5 p-5 shadow-2xl">
                      <div className="border-b border-[var(--gym-border)] pb-3">
                        <h3 id="membership-codes-title" className="text-lg font-bold">{locale === 'ar' ? 'بطاقة الاشتراك' : 'Membership card'}</h3>
                        <p className="mt-1 text-sm font-semibold">{membershipCodesTarget.memberName}</p>
                        <bdi dir="ltr" className="font-mono text-xs text-[var(--gym-text-muted)]">{membershipCodesTarget.membershipNo}</bdi>
                      </div>
                      {memberCodeMode === 'barcode' ? <section className="space-y-2" aria-labelledby="membership-barcode-actions-title">
                        <h4 id="membership-barcode-actions-title" className="text-sm font-bold">{locale === 'ar' ? 'الباركود' : 'Barcode'}</h4>
                        <div className="grid grid-cols-2 gap-2">
                          <Button type="button" variant="primary" size="sm" disabled={!membershipCodesTarget.barcodeValue || !membershipCodesTarget.activeBarcodeId} onClick={() => openBarcodeCard(membershipCodesTarget)}>{locale === 'ar' ? 'عرض / طباعة' : 'View / print'}</Button>
                          <Button type="button" variant="secondary" size="sm" onClick={() => void reissueMembershipBarcode(membershipCodesTarget)}>{locale === 'ar' ? 'استبدال' : 'Replace'}</Button>
                          <Button type="button" variant="secondary" size="sm" onClick={() => { const target = membershipCodesTarget; setMembershipCodesTarget(null); void loadMembershipBarcodeHistory(target); }}>{locale === 'ar' ? 'السجل' : 'History'}</Button>
                          {membershipCodesTarget.activeBarcodeId ? <Button type="button" variant="outline" size="sm" onClick={() => { setBarcodeCancelTarget({ barcodeId: membershipCodesTarget.activeBarcodeId!, membershipNo: membershipCodesTarget.membershipNo }); setBarcodeCancelReason(''); setMembershipCodesTarget(null); }}>{locale === 'ar' ? 'إلغاء' : 'Cancel'}</Button> : null}
                        </div>
                      </section> : null}
                      {memberCodeMode === 'qr' ? <section className="space-y-2 border-t border-[var(--gym-border)] pt-4" aria-labelledby="membership-qr-actions-title">
                        <h4 id="membership-qr-actions-title" className="text-sm font-bold">QR</h4>
                        <div className="grid grid-cols-2 gap-2">
                          <Button type="button" variant="secondary" size="sm" disabled={!membershipCodesTarget.qrPayload} onClick={() => { const target = membershipCodesTarget; setMembershipCodesTarget(null); if (target.qrPayload) setMembershipQr({ memberName: target.memberName, membershipNo: target.membershipNo, qrPayload: target.qrPayload }); }}>{locale === 'ar' ? 'عرض / طباعة' : 'View / print'}</Button>
                          <Button type="button" variant="secondary" size="sm" onClick={() => void reissueMembershipQr(membershipCodesTarget)}>{locale === 'ar' ? 'إعادة الإصدار' : 'Reissue'}</Button>
                        </div>
                      </section> : null}
                      <div className="flex justify-start border-t border-[var(--gym-border)] pt-3">
                        <Button type="button" variant="outline" onClick={() => setMembershipCodesTarget(null)}>{t('common.cancel')}</Button>
                      </div>
                    </Card>
                  </div>
                ) : null}
                {membershipDialogOpen ? (
                  <div className="fixed inset-0 z-[1000] flex items-center justify-center overflow-y-auto bg-black/60 p-3 backdrop-blur-sm sm:p-5">
                    <Card role="dialog" aria-modal="true" aria-labelledby="membership-dialog-title" className="max-h-[92dvh] w-full max-w-xl overflow-y-auto p-0 shadow-2xl">
                      <form onSubmit={(event) => void createMembership(event)} className="space-y-0">
                        <h3 id="membership-dialog-title" className="sticky top-0 z-10 border-b border-[var(--gym-border)] bg-[var(--gym-surface)] px-5 py-4 text-lg font-bold">{t('memberships.new')}</h3>
                        <div className="space-y-4 p-5">
                          <Field label={t('memberships.member')} htmlFor="sale-member"><SelectInput id="sale-member" required value={membershipMemberId} onChange={(event) => setMembershipMemberId(event.currentTarget.value)}>{membershipSelectedMember && !memberRows.some((member) => member.id === membershipSelectedMember.id) ? <option value={membershipSelectedMember.id}>{membershipSelectedMember.fullName} · {membershipSelectedMember.memberNo}</option> : null}{memberRows.map((member) => <option key={member.id} value={member.id}>{member.fullName} · {member.memberNo}</option>)}</SelectInput></Field>
                          <Field label={t('memberships.plan')} htmlFor="sale-plan"><SelectInput id="sale-plan" required value={membershipPlanId} onChange={(event) => setMembershipPlanId(event.currentTarget.value)}>{membershipPlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} · {new Intl.NumberFormat(numberLocale, { style: 'currency', currency: plan.currencyCode }).format(plan.priceMinor / 100)}</option>)}</SelectInput></Field>
                          <Field label={t('memberships.startDate')} htmlFor="sale-start-date"><TextInput id="sale-start-date" type="date" required value={membershipStartDate} onChange={(event) => setMembershipStartDate(event.currentTarget.value)} /></Field>
                          <section className="rounded-xl border border-[var(--gym-border)] bg-[var(--gym-surface-alt)]/40 p-3 space-y-3" aria-label={locale === 'ar' ? 'الدفع الأولي للاشتراك' : 'Initial membership payment'}>
                            <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm">{locale === 'ar' ? 'الدفع الأولي للاشتراك' : 'Initial membership payment'}</b><span className="text-xs text-[var(--gym-text-muted)]">{locale === 'ar' ? 'الإجمالي' : 'Total'}: {fmtMoney(membershipPlans.find((plan) => plan.id === membershipPlanId)?.priceMinor ?? 0)} · {locale === 'ar' ? 'المتبقي' : 'Due'}: {fmtMoney(Math.max(0, (membershipPlans.find((plan) => plan.id === membershipPlanId)?.priceMinor ?? 0) - Math.round(Number(membershipInitialPayment || 0) * (10 ** currencyDigits))))}</span></div>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <Field label={locale === 'ar' ? 'المبلغ المدفوع الآن' : 'Paid now'} htmlFor="sale-initial-payment"><TextInput id="sale-initial-payment" type="number" min="0" max={((membershipPlans.find((plan) => plan.id === membershipPlanId)?.priceMinor ?? 0) / (10 ** currencyDigits)).toFixed(currencyDigits)} step={1 / (10 ** currencyDigits)} value={membershipInitialPayment} onChange={(event) => setMembershipInitialPayment(event.currentTarget.value)} /></Field>
                              <Field label={locale === 'ar' ? 'طريقة الدفع' : 'Payment method'} htmlFor="sale-payment-method"><SelectInput id="sale-payment-method" required={Number(membershipInitialPayment) > 0} value={paymentMethodId} onChange={(event) => setPaymentMethodId(event.currentTarget.value)}><option value="">{locale === 'ar' ? 'اختر طريقة الدفع' : 'Select method'}</option>{paymentsData?.paymentMethods.map((method) => <option key={method.id} value={method.id}>{locale === 'ar' ? method.name : method.nameEn}</option>)}</SelectInput></Field>
                              <Field label={locale === 'ar' ? 'الخزينة' : 'Cashbox'} htmlFor="sale-payment-cashbox"><SelectInput id="sale-payment-cashbox" required={Number(membershipInitialPayment) > 0} value={paymentCashboxId} onChange={(event) => setPaymentCashboxId(event.currentTarget.value)}><option value="">{locale === 'ar' ? 'اختر الخزينة' : 'Select cashbox'}</option>{paymentsData?.cashboxes.map((box) => <option key={box.id} value={box.id}>{locale === 'ar' ? box.name : box.nameEn || box.name}</option>)}</SelectInput></Field>
                            </div>
                            {Number(membershipInitialPayment) > 0 && paymentsData?.paymentMethods.find((method) => method.id === paymentMethodId)?.requiresReference ? <Field label={locale === 'ar' ? 'رقم مرجعي' : 'Reference'} htmlFor="sale-payment-reference" required><TextInput id="sale-payment-reference" required value={paymentReference} onChange={(event) => setPaymentReference(event.currentTarget.value)} /></Field> : null}
                            {paymentsLoading ? <p className="text-xs text-[var(--gym-text-muted)]">{locale === 'ar' ? 'جارٍ تحميل طرق الدفع والخزائن…' : 'Loading payment methods and cashboxes…'}</p> : null}
                            <p className="text-xs text-[var(--gym-text-muted)]">{locale === 'ar' ? 'اترك المبلغ صفرًا لتسجيل الاشتراك كغير مدفوع؛ ويمكن تحصيله لاحقًا من قسم المدفوعات.' : 'Leave the amount at zero to keep the invoice unpaid; collect it later from Payments.'}</p>
                          </section>
                          <p className="rounded-lg border border-[var(--gym-border)] bg-[var(--gym-surface-alt)] px-3 py-2.5 text-xs leading-relaxed text-[var(--gym-text-muted)]">{t('memberships.invoiceNotice')}</p>
                        </div>
                        <div dir="ltr" className="sticky bottom-0 z-10 flex flex-wrap justify-end gap-2 border-t border-[var(--gym-border)] bg-[var(--gym-surface)] px-5 py-3">
                          <Button type="button" variant="outline" disabled={membershipSaving} onClick={() => setMembershipDialogOpen(false)}>{t('common.cancel')}</Button>
                          <Button type="submit" loading={membershipSaving}>{t('memberships.createInvoice')}</Button>
                        </div>
                      </form>
                    </Card>
                  </div>
                ) : null}
                {membershipQr ? <div className="fixed inset-0 z-[1000] flex items-center justify-center overflow-y-auto bg-black/55 p-3 backdrop-blur-sm print:static print:block print:overflow-visible print:bg-transparent print:p-0">
                  <style>{`@media print { html:root body, html:root #root { position: static !important; inset: auto !important; width: 100% !important; min-height: 100% !important; height: auto !important; max-height: none !important; margin: 0 !important; overflow: visible !important; background: white !important; } body *:has(#membership-qr-card):not(#membership-qr-card) { display: contents !important; } body *:not(:has(#membership-qr-card)):not(#membership-qr-card):not(#membership-qr-card *) { display: none !important; } body * { visibility: hidden !important; } #membership-qr-card, #membership-qr-card * { visibility: visible !important; } html body #root #membership-qr-card { position: absolute !important; top: 0 !important; left: 0 !important; right: auto !important; bottom: auto !important; inset: auto !important; margin: 0 !important; box-shadow: none !important; break-inside: avoid; } .membership-qr-controls { display: none !important; } }`}</style>
                  <Card id="membership-qr-card" role="dialog" aria-modal="true" aria-labelledby="membership-qr-title" dir={locale === 'ar' ? 'rtl' : 'ltr'} className="w-full max-w-sm space-y-4 p-5 text-center print:border-0 print:bg-white print:p-3">
                    <div><h3 id="membership-qr-title" className="text-lg font-bold">{locale === 'ar' ? 'بطاقة QR للاشتراك' : 'Membership QR card'}</h3><p className="mt-1 text-base font-semibold">{membershipQr.memberName}</p><bdi dir="ltr" className="text-sm font-mono text-[var(--gym-text-muted)]">{membershipQr.membershipNo}</bdi></div>
                    <QRCodeDisplay value={membershipQr.qrPayload} alt={locale === 'ar' ? `رمز QR لاشتراك ${membershipQr.membershipNo}` : `QR code for membership ${membershipQr.membershipNo}`} />
                    <p className="text-sm text-[var(--gym-text-muted)]">{locale === 'ar' ? 'الرمز عشوائي ولا يحتوي على بيانات شخصية؛ يتم التحقق من صلاحيته من قاعدة البيانات عند المسح.' : 'Opaque QR token; access is always verified against the local database.'}</p>
                    <div dir={locale === 'ar' ? 'rtl' : 'ltr'} className={`membership-qr-controls flex flex-col-reverse gap-2 border-t border-[var(--gym-border)] pt-4 sm:flex-row ${locale === 'ar' ? 'sm:justify-start' : 'sm:justify-end'} print:hidden`}>
                      <Button type="button" variant="primary" size="lg" className="w-full sm:w-auto" onClick={() => window.print()}><Printer aria-hidden="true" className="size-4" />{locale === 'ar' ? 'طباعة البطاقة' : 'Print card'}</Button>
                      <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => setMembershipQr(null)}>{t('common.cancel')}</Button>
                    </div>
                  </Card>
                </div> : null}
                {membershipBarcodeCard ? <div className="fixed inset-0 z-[1000] flex items-center justify-center overflow-y-auto bg-black/55 p-3 backdrop-blur-sm print:static print:block print:overflow-visible print:bg-transparent print:p-0">
                  <style>{`@page { size: A4; margin: 0; } @media print { html:root body, html:root #root { position: static !important; inset: auto !important; width: 100% !important; min-height: 100% !important; height: auto !important; max-height: none !important; margin: 0 !important; overflow: visible !important; background: white !important; } body *:has(#membership-card-print):not(#membership-card-print) { display: contents !important; } body *:not(:has(#membership-card-print)):not(#membership-card-print):not(#membership-card-print *) { display: none !important; } body * { visibility: hidden !important; } #membership-card-print, #membership-card-print * { visibility: visible !important; } html body #root #membership-card-print { position: absolute !important; top: 0 !important; left: 0 !important; right: auto !important; bottom: auto !important; inset: auto !important; display: flex !important; width: 100% !important; min-height: 100vh !important; height: 100vh !important; max-width: none !important; align-items: center !important; justify-content: center !important; transform: none !important; margin: 0 !important; padding: 0 !important; border: 0 !important; background: white !important; box-shadow: none !important; break-inside: avoid; } #membership-card-print > * { margin: 0 !important; } .membership-card-controls { display: none !important; } .membership-print-card { filter: grayscale(1) !important; border-color: black !important; } }`}</style>
                  <Card id="membership-card-print" role="dialog" aria-modal="true" aria-labelledby="membership-card-title" dir={locale === 'ar' ? 'rtl' : 'ltr'} className="w-full max-w-2xl space-y-4 bg-[var(--gym-surface)] p-5 print:border-0 print:bg-white print:p-0">
                    <div className="membership-card-controls space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div><h3 id="membership-card-title" className="font-bold">{locale === 'ar' ? 'معاينة بطاقة العضوية' : 'Membership card preview'}</h3><p className="text-xs text-[var(--gym-text-muted)]">{locale === 'ar' ? 'نسّق البطاقة ثم اطبعها بالحجم المناسب.' : 'Customize the card, then print at your preferred size.'}</p></div>
                        <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:max-w-xl sm:grid-cols-4">
                          <Field label={locale === 'ar' ? 'العرض (مم)' : 'Width (mm)'} htmlFor="barcode-card-width"><TextInput id="barcode-card-width" type="number" min="50" max="210" step="0.1" value={barcodeCardWidth} onChange={(event) => setBarcodeCardWidth(event.currentTarget.value)} /></Field>
                          <Field label={locale === 'ar' ? 'الارتفاع (مم)' : 'Height (mm)'} htmlFor="barcode-card-height"><TextInput id="barcode-card-height" type="number" min="35" max="100" step="0.1" value={barcodeCardHeight} onChange={(event) => setBarcodeCardHeight(event.currentTarget.value)} /></Field>
                          <Field label={locale === 'ar' ? 'ارتفاع الباركود' : 'Barcode height'} htmlFor="barcode-code-height"><TextInput id="barcode-code-height" type="number" min="48" max="140" step="1" value={barcodeCardCodeHeight} onChange={(event) => setBarcodeCardCodeHeight(event.currentTarget.value)} /></Field>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-x-5 gap-y-2">
                        <Checkbox label={locale === 'ar' ? 'إظهار شعار النادي' : 'Show club logo'} checked={barcodeCardShowLogo} onChange={(event) => setBarcodeCardShowLogo(event.currentTarget.checked)} />
                        <Checkbox label={locale === 'ar' ? 'إظهار اسم الخطة' : 'Show plan'} checked={barcodeCardShowPlan} onChange={(event) => setBarcodeCardShowPlan(event.currentTarget.checked)} />
                        <Checkbox label={locale === 'ar' ? 'إظهار تاريخ الانتهاء' : 'Show expiry date'} checked={barcodeCardShowExpiry} onChange={(event) => setBarcodeCardShowExpiry(event.currentTarget.checked)} />
                      </div>
                    </div>
                    <div className="membership-print-card mx-auto flex flex-col justify-between overflow-hidden rounded-xl border bg-white p-3 text-slate-950 shadow-lg grayscale print:rounded-none print:shadow-none" style={{ width: `${Math.max(50, Math.min(210, Number(barcodeCardWidth) || 100))}mm`, height: `${Math.max(35, Math.min(100, Number(barcodeCardHeight) || 65))}mm`, borderColor: membershipCardAccent }}>
                      <div className="flex items-center justify-between gap-2 border-b pb-2" style={{ borderColor: `${membershipCardAccent}55` }}>
                        <div className="flex min-w-0 items-center gap-2">
                          {barcodeCardShowLogo ? (clubLogoPreview ? <img src={clubLogoPreview} alt="" className="size-9 shrink-0 rounded-lg object-contain" /> : <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-lg text-sm font-extrabold text-white" style={{ backgroundColor: membershipCardAccent }}>{gymDisplayName.trim().slice(0, 1)}</span>) : null}
                          <div className="min-w-0"><div className="break-words text-sm font-extrabold leading-tight" style={{ color: membershipCardAccent }}>{gymDisplayName}</div><div className="mt-0.5 text-[0.625rem] font-semibold uppercase tracking-wide text-slate-500">{locale === 'ar' ? 'بطاقة عضوية' : 'MEMBERSHIP CARD'}</div></div>
                        </div>
                        <bdi dir="ltr" className="shrink-0 font-mono text-[0.6875rem] font-bold">{membershipBarcodeCard.membershipNo}</bdi>
                      </div>
                      <div className="min-w-0 py-1 text-center">
                        <div className="break-words text-base font-extrabold leading-tight">{membershipBarcodeCard.memberName}</div>
                        {barcodeCardShowPlan ? <div className="mt-0.5 break-words text-[0.6875rem] font-medium text-slate-600">{membershipBarcodeCard.planName}</div> : null}
                        {barcodeCardShowExpiry ? <div className="mt-0.5 text-[0.6875rem] text-slate-600">{locale === 'ar' ? 'ينتهي في' : 'Expires'}: <bdi dir="ltr">{formatDigits(membershipBarcodeCard.endDate, digitStyle)}</bdi></div> : null}
                      </div>
                      <div className="min-w-0 border-t pt-1" style={{ borderColor: `${membershipCardAccent}55` }}>
                        <BarcodeDisplay value={membershipBarcodeCard.barcodeValue} alt={`${locale === 'ar' ? 'باركود الاشتراك' : 'Membership barcode'} ${membershipBarcodeCard.membershipNo}`} height={Math.max(48, Math.min(140, Number(barcodeCardCodeHeight) || 82))} lineColor={membershipBarcodeInk} />
                      </div>
                    </div>
                    <div dir={locale === 'ar' ? 'rtl' : 'ltr'} className={`membership-card-controls flex flex-wrap gap-2 ${locale === 'ar' ? 'justify-start' : 'justify-end'}`}>{locale === 'ar' ? <><Button type="button" variant="primary" size="lg" onClick={() => void printMembershipBarcodeCard()}><Printer aria-hidden="true" className="size-4" />طباعة / إعادة طباعة</Button><Button type="button" variant="outline" onClick={() => setMembershipBarcodeCard(null)}>{t('common.cancel')}</Button></> : <><Button type="button" variant="outline" onClick={() => setMembershipBarcodeCard(null)}>{t('common.cancel')}</Button><Button type="button" variant="primary" size="lg" onClick={() => void printMembershipBarcodeCard()}><Printer aria-hidden="true" className="size-4" />Print / reprint</Button></>}</div>
                  </Card>
                </div> : null}
                {membershipBarcodeHistory ? <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm"><Card role="dialog" aria-modal="true" aria-labelledby="barcode-history-title" className="max-h-[85vh] w-full max-w-2xl space-y-4 overflow-auto p-5"><div className="flex items-center justify-between"><h3 id="barcode-history-title" className="font-bold">{locale === 'ar' ? 'سجل الباركود' : 'Barcode history'} · {membershipBarcodeHistory.membershipNo}</h3><Button type="button" variant="outline" onClick={() => setMembershipBarcodeHistory(null)}>{t('common.cancel')}</Button></div>{membershipBarcodeHistory.rows.length === 0 ? <p className="text-sm text-[var(--gym-text-muted)]">{locale === 'ar' ? 'لا توجد سجلات باركود.' : 'No barcode records.'}</p> : membershipBarcodeHistory.rows.map((barcode) => <div key={barcode.id} className="history-record space-y-2 rounded-lg border border-[var(--gym-border)] p-3"><div className="history-record-heading flex flex-wrap items-center justify-between gap-2"><bdi dir="ltr" className="font-mono tabular-nums text-xs">{barcode.barcodeValue}</bdi><Badge tone={barcode.status === 'active' ? 'success' : 'neutral'}>{barcode.status}</Badge></div><div className="history-record-date text-xs text-[var(--gym-text-muted)]">{formatDigits(barcode.issuedAt, digitStyle)}{barcode.cancelledAt ? ` · ${formatDigits(barcode.cancelledAt, digitStyle)}` : ''}{barcode.cancellationReason ? ` · ${barcode.cancellationReason}` : ''}</div>{barcode.events.map((event, index) => <div key={`${barcode.id}-${index}`} className="history-timeline-item border-s-2 border-[var(--gym-border)] ps-2 text-xs">{event.eventType} · {formatDigits(event.createdAt, digitStyle)}{event.detail ? ` · ${event.detail}` : ''}</div>)}</div>)}</Card></div> : null}
                {membershipCancelTarget ? <div className="fixed inset-0 z-[1050] flex items-center justify-center overflow-y-auto bg-black/60 p-3 backdrop-blur-sm"><Card role="dialog" aria-modal="true" aria-labelledby="membership-cancel-title" dir={locale === 'ar' ? 'rtl' : 'ltr'} className="w-full max-w-lg p-5"><form onSubmit={(event) => void submitMembershipCancellation(event)} className="space-y-4"><h3 id="membership-cancel-title" className="font-bold">{locale === 'ar' ? 'تأكيد إلغاء الاشتراك' : 'Confirm membership cancellation'}</h3><p className="text-sm leading-6">{membershipCancelTarget.membershipNo} · {locale === 'ar' ? 'سيُمنع استخدام الاشتراك. لا يؤدي هذا الإجراء تلقائيًا إلى رد المبلغ أو إلغاء الفاتورة؛ سجّل أي رد مالي منفصلًا.' : 'Access will be disabled. This does not automatically refund or void the invoice; record any refund separately.'}</p><Field label={locale === 'ar' ? 'سبب الإلغاء' : 'Cancellation reason'} htmlFor="membership-cancel-reason" required><TextareaInput id="membership-cancel-reason" rows={3} minLength={3} maxLength={300} required value={membershipCancelReason} onChange={(event) => setMembershipCancelReason(event.currentTarget.value)} /></Field><div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={membershipCancelling} onClick={() => setMembershipCancelTarget(null)}>{t('common.cancel')}</Button><Button type="submit" variant="danger" loading={membershipCancelling}>{locale === 'ar' ? 'تأكيد إلغاء الاشتراك' : 'Confirm cancellation'}</Button></div></form></Card></div> : null}
                {barcodeCancelTarget ? <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm"><Card role="dialog" aria-modal="true" aria-labelledby="barcode-cancel-title" className="w-full max-w-lg p-5"><form onSubmit={(event) => void submitBarcodeCancellation(event)} className="space-y-4"><h3 id="barcode-cancel-title" className="font-bold">{locale === 'ar' ? 'إلغاء الباركود الحالي' : 'Cancel current barcode'}</h3><p className="text-sm">{barcodeCancelTarget.membershipNo} · {locale === 'ar' ? 'سيُرفض هذا الرمز فورًا وسيبقى محفوظًا في السجل.' : 'This code will be rejected immediately and retained in history.'}</p><Field label={locale === 'ar' ? 'سبب الإلغاء' : 'Cancellation reason'} htmlFor="barcode-cancel-reason" required><TextInput id="barcode-cancel-reason" minLength={3} maxLength={300} required value={barcodeCancelReason} onChange={(event) => setBarcodeCancelReason(event.currentTarget.value)} /></Field><div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setBarcodeCancelTarget(null)}>{t('common.cancel')}</Button><Button type="submit">{locale === 'ar' ? 'تأكيد الإلغاء' : 'Confirm cancel'}</Button></div></form></Card></div> : null}
                {planDialogOpen ? <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm"><Card role="dialog" aria-modal="true" aria-labelledby="plan-dialog-title" className="w-full max-w-xl p-5"><form onSubmit={(event) => void createPlan(event)} className="space-y-4"><h3 id="plan-dialog-title" className="text-lg font-bold">{t('memberships.addPlan')}</h3><Field label={t('memberships.planCode')} htmlFor="plan-code" required><TextInput id="plan-code" required value={planCode} onChange={(event) => setPlanCode(event.currentTarget.value.toUpperCase())} /></Field><Field label={t('memberships.planName')} htmlFor="plan-name" required><TextInput id="plan-name" required value={planName} onChange={(event) => setPlanName(event.currentTarget.value)} /></Field><Field label={t('memberships.monthlyPrice')} htmlFor="plan-price" required><TextInput id="plan-price" type="number" min="0" step="0.01" required value={planPrice} onChange={(event) => setPlanPrice(event.currentTarget.value)} /></Field><p className="text-xs text-[var(--gym-text-muted)]">{t('memberships.planDefaultDetails')}</p><div className="flex justify-end gap-2 border-t border-[var(--gym-border)] pt-4"><Button type="button" variant="outline" disabled={planSaving} onClick={() => setPlanDialogOpen(false)}>{t('common.cancel')}</Button><Button type="submit" loading={planSaving}>{t('common.save')}</Button></div></form></Card></div> : null}
              </section>
            ) : null}

            {activeSection === 'attendance' ? (
              <section aria-labelledby="attendance-title" className="space-y-4">
                <div><h2 id="attendance-title" className="text-lg font-bold">{t('attendance.title')}</h2><p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('attendance.subtitle')}</p></div>
                <Card className="space-y-4 p-4 sm:p-5">
                  <form onSubmit={(event) => void submitCheckIn(event)} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
                    <Field label={t('attendance.lookup')} htmlFor="attendance-lookup"><TextInput id="attendance-lookup" ref={attendanceInputRef} autoFocus autoComplete="off" required minLength={2} value={attendanceLookup} onChange={(event) => setAttendanceLookup(event.currentTarget.value)} onKeyDown={handleScanKeyDown} placeholder={locale === 'ar' ? 'امسح الباركود هنا — Enter أو Tab للتسجيل' : 'Scan barcode here — Enter or Tab to check in'} /></Field>
                    <Button type="submit" loading={attendanceSaving}><Check aria-hidden="true" className="size-4" />{t('attendance.checkIn')}</Button>
                    <Button type="button" variant="outline" onClick={() => setCameraQrOpen(true)}>{locale === 'ar' ? 'مسح Barcode / QR بالكاميرا' : 'Scan barcode / QR with camera'}</Button>
                  </form>
                  {attendanceScanResult ? <div role={attendanceScanResult.allowed ? 'status' : 'alert'} className={cn('rounded-xl border p-4', attendanceScanResult.allowed ? (attendanceScanResult.scanDetails?.status === 'expiring_soon' ? 'border-[rgb(var(--gym-warning-rgb)/0.45)] bg-[var(--gym-warning-soft)]' : 'border-[rgb(var(--gym-success-rgb)/0.35)] bg-[var(--gym-success-soft)]') : attendanceScanResult.reasonCode === 'EXPIRED' ? 'border-[rgb(var(--gym-danger-rgb)/0.4)] bg-[var(--gym-danger-soft)]' : ['FROZEN', 'INVALID_BARCODE', 'CANCELLED'].includes(attendanceScanResult.reasonCode) ? 'border-[var(--gym-border-strong)] bg-[var(--gym-surface-alt)]' : 'border-[rgb(var(--gym-warning-rgb)/0.35)] bg-[var(--gym-warning-soft)]')}>
                    <div className="font-bold">{attendanceScanResult.allowed ? (attendanceScanResult.scanDetails?.status === 'expiring_soon' ? (locale === 'ar' ? `تم تسجيل الحضور — ينتهي الاشتراك خلال ${attendanceScanResult.scanDetails.daysRemaining} يوم` : `Check-in recorded — membership expires in ${attendanceScanResult.scanDetails.daysRemaining} days`) : (locale === 'ar' ? 'تم تسجيل الدخول بنجاح' : 'Check-in successful')) : (locale === 'ar' ? attendanceScanResult.messageAr : attendanceScanResult.messageEn)}</div>
                    {attendanceScanResult.scanDetails ? (
                      <div className="mt-3 flex items-start gap-3 rounded-lg border border-current/10 bg-[var(--gym-surface)]/70 p-3">
                        <div aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[var(--gym-primary-soft)] text-lg font-bold text-[var(--gym-primary)]">
                          {attendanceScanResult.scanDetails.memberName.trim().slice(0, 1)}
                        </div>
                        <div className="grid min-w-0 flex-1 gap-1 text-sm sm:grid-cols-2">
                          <div className="font-semibold">{attendanceScanResult.scanDetails.memberName} · <bdi dir="ltr">{attendanceScanResult.scanDetails.memberNo}</bdi></div>
                          <div>{attendanceScanResult.scanDetails.planName || (locale === 'ar' ? 'لا يوجد اشتراك نشط' : 'No active membership')}</div>
                          <div>{locale === 'ar' ? 'الفترة' : 'Period'}: {attendanceScanResult.scanDetails.startDate ? formatDigits(attendanceScanResult.scanDetails.startDate, digitStyle) : '—'} – {attendanceScanResult.scanDetails.endDate ? formatDigits(attendanceScanResult.scanDetails.endDate, digitStyle) : '—'}</div>
                          <div>{locale === 'ar' ? 'الأيام المتبقية' : 'Days remaining'}: {attendanceScanResult.scanDetails.daysRemaining == null ? '—' : fmtNumber(attendanceScanResult.scanDetails.daysRemaining)}</div>
                          {attendanceScanResult.scanDetails.visitsRemaining != null ? <div>{locale === 'ar' ? 'الزيارات المتبقية' : 'Visits remaining'}: {fmtNumber(attendanceScanResult.scanDetails.visitsRemaining)}</div> : null}
                          <div>{locale === 'ar' ? 'آخر حضور' : 'Last visit'}: {attendanceScanResult.scanDetails.lastAttendanceAt ? fmt(attendanceScanResult.scanDetails.lastAttendanceAt) : (locale === 'ar' ? 'لا يوجد' : 'None')}</div>
                          <Badge tone={attendanceScanResult.scanDetails.status === 'active' ? 'success' : attendanceScanResult.scanDetails.status === 'expiring_soon' ? 'warning' : 'neutral'}>
                            {locale === 'ar' ? ({ active: 'نشط', expiring_soon: 'قارب على الانتهاء', expired: 'منتهٍ', frozen: 'مجمّد', none: 'غير صالح' } as const)[attendanceScanResult.scanDetails.status] : attendanceScanResult.scanDetails.status.replace('_', ' ')}
                          </Badge>
                          <div className="flex flex-wrap items-center gap-2">
                            <span>{t('attendance.paymentStatus')}:</span>
                            <Badge tone={attendanceScanResult.scanDetails.paymentStatus === 'paid' ? 'success' : attendanceScanResult.scanDetails.paymentStatus === 'partial' ? 'warning' : attendanceScanResult.scanDetails.paymentStatus === 'unpaid' ? 'danger' : 'neutral'}>
                              {t(({ paid: 'attendance.paymentPaid', partial: 'attendance.paymentPartial', unpaid: 'attendance.paymentUnpaid', unknown: 'attendance.paymentUnknown' } as const)[attendanceScanResult.scanDetails.paymentStatus])}
                            </Badge>
                          </div>
                          {attendanceScanResult.scanDetails.totalAmountMinor != null ? <div>{t('attendance.paymentTotal')}: {fmtMoney(attendanceScanResult.scanDetails.totalAmountMinor)}</div> : null}
                          {attendanceScanResult.scanDetails.paidAmountMinor != null ? <div>{t('attendance.paymentPaidAmount')}: {fmtMoney(attendanceScanResult.scanDetails.paidAmountMinor)}</div> : null}
                          {attendanceScanResult.scanDetails.outstandingAmountMinor != null ? <div>{t('attendance.paymentOutstanding')}: {fmtMoney(attendanceScanResult.scanDetails.outstandingAmountMinor)}</div> : null}
                          <div className="sm:col-span-2">
                            {t('attendance.paymentMethods')}: {attendanceScanResult.scanDetails.paymentMethods.length > 0
                              ? attendanceScanResult.scanDetails.paymentMethods.map((method) => `${locale === 'ar' ? method.name : method.nameEn} (${fmtMoney(method.amountMinor)})`).join(' · ')
                              : t('attendance.noPaymentMethods')}
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div> : null}
                  <div className="flex flex-wrap items-end justify-between gap-3 border-t border-[var(--gym-border)] pt-3">
                    <Field label={t('attendance.businessDate')} htmlFor="attendance-date"><TextInput id="attendance-date" type="date" value={attendanceDate} onChange={(event) => setAttendanceDate(event.currentTarget.value)} /></Field>
                    <Field label={locale === 'ar' ? 'بحث في سجل الحضور' : 'Search attendance'} htmlFor="attendance-log-search"><TextInput id="attendance-log-search" value={attendanceQuery} onChange={(event) => setAttendanceQuery(event.currentTarget.value)} placeholder={locale === 'ar' ? 'اسم العضو أو رقم العضوية' : 'Member name or number'} /></Field>
                    <Button type="button" variant="ghost" size="sm" loading={attendanceLoading} onClick={() => void loadAttendance()}>{t('common.refresh')}</Button>
                  </div>
                  {attendanceLoading && attendanceRows.length === 0 ? <div aria-label={t('common.loading')} className="space-y-3"><div className="skeleton-line w-2/3" /><div className="skeleton-line w-5/6" /></div> : attendanceRows.length === 0 ? <div className="border-t border-[var(--gym-border)] py-8 text-center text-sm text-[var(--gym-text-muted)]">{t('attendance.empty')}</div> : (
                    <div className="overflow-x-auto border-t border-[var(--gym-border)]">{selectedVisibleIds('attendance', attendanceRows.map((row) => row.id)).length > 0 ? <div className="my-3 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--gym-border)] bg-[var(--gym-surface-alt)] p-3 text-xs"><strong>{locale === 'ar' ? `المحدد: ${selectedVisibleIds('attendance', attendanceRows.map((row) => row.id)).length}` : `Selected: ${selectedVisibleIds('attendance', attendanceRows.map((row) => row.id)).length}`}</strong>{auth.user.permissions.includes('attendance:update') && attendanceRows.some((row) => !row.checkOutAt && isTableRowSelected('attendance', row.id)) ? <Button type="button" size="sm" loading={bulkActionLoading} onClick={() => void applyBulkCheckOut()}>{locale === 'ar' ? 'تسجيل خروج المحددين الموجودين' : 'Check out selected members who are inside'}</Button> : null}</div> : null}<table className="w-full min-w-[680px] text-start text-xs"><thead className="text-[var(--gym-text-muted)]"><tr className="border-b border-[var(--gym-border)]"><th className="px-3 py-3 text-center"><TableSelectionCheckbox label={locale === 'ar' ? 'تحديد كل سجلات الحضور المعروضة' : 'Select all visible attendance records'} checked={tableSelectAllChecked('attendance', attendanceRows.map((row) => row.id))} indeterminate={tableSelectAllMixed('attendance', attendanceRows.map((row) => row.id))} onChange={(checked) => toggleAllTableRows('attendance', attendanceRows.map((row) => row.id), checked)} /></th><th className="px-3 py-3 font-semibold">{t('members.member')}</th><th className="px-3 py-3 font-semibold">{t('attendance.checkInAt')}</th><th className="px-3 py-3 font-semibold">{t('attendance.checkOutAt')}</th><th className="px-3 py-3 font-semibold">{t('attendance.duration')}</th><th className="px-3 py-3 font-semibold">{t('members.actions')}</th></tr></thead><tbody className="divide-y divide-[var(--gym-border)]">{attendanceRows.map((row) => <tr key={row.id}><td className="px-3 py-3 text-center"><TableSelectionCheckbox label={`${locale === 'ar' ? 'تحديد سجل حضور' : 'Select attendance record'} ${row.memberName}`} checked={isTableRowSelected('attendance', row.id)} onChange={(checked) => toggleTableRow('attendance', row.id, checked)} /></td><td className="px-3 py-3"><div className="font-semibold">{row.memberName}</div><bdi dir="ltr" className="mt-1 block font-mono text-[0.75rem] text-[var(--gym-text-muted)]">{row.memberNo}</bdi></td><td dir="ltr" className="px-3 py-3 text-start font-mono">{new Date(row.checkInAt).toLocaleTimeString(numberLocale, { hour: '2-digit', minute: '2-digit', hourCycle: clubProfileSettings.timeFormat === '12h' ? 'h12' : 'h23' })}</td><td dir="ltr" className="px-3 py-3 text-start font-mono">{row.checkOutAt ? new Date(row.checkOutAt).toLocaleTimeString(numberLocale, { hour: '2-digit', minute: '2-digit', hourCycle: clubProfileSettings.timeFormat === '12h' ? 'h12' : 'h23' }) : <Badge tone="success">{t('attendance.inside')}</Badge>}</td><td className="px-3 py-3">{row.durationMinutes == null ? '—' : t('attendance.durationMinutes', { count: row.durationMinutes })}</td><td className="px-3 py-3">{!row.checkOutAt ? <Button type="button" variant="outline" size="sm" onClick={() => void submitCheckOut(row)}>{t('attendance.checkOut')}</Button> : '—'}</td></tr>)}</tbody></table></div>
                  )}
                </Card>
                {cameraQrOpen ? <CameraQrScanner locale={locale} onDecoded={handleCameraQrDecoded} onClose={() => setCameraQrOpen(false)} /> : null}
              </section>
            ) : null}

            {activeSection === 'payments' ? (
              <section aria-labelledby="payments-title" className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 id="payments-title" className="text-lg font-bold">{locale === 'ar' ? 'المدفوعات والمستحقات' : 'Payments & receivables'}</h2><p className="mt-1 text-xs text-[var(--gym-text-muted)]">{locale === 'ar' ? 'تحصيل كامل أو جزئي مع إيصالات وسجل مالي موثق.' : 'Full or partial invoice collection with receipts and an auditable ledger.'}</p></div><Button type="button" variant="ghost" size="sm" loading={paymentsLoading} onClick={() => void loadPayments()}>{t('common.refresh')}</Button></div>
                {paymentsData ? <>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[{ label: locale === 'ar' ? 'التحصيل ضمن الفترة' : 'Received in period', value: fmtMoney(paymentsData.summary.receivedMinor) }, { label: locale === 'ar' ? 'عدد الدفعات' : 'Payment count', value: fmtNumber(paymentsData.summary.paymentCount) }, { label: locale === 'ar' ? 'المبالغ المتبقية' : 'Outstanding', value: fmtMoney(paymentsData.summary.outstandingMinor) }, { label: locale === 'ar' ? 'الفواتير المفتوحة' : 'Open invoices', value: fmtNumber(paymentsData.summary.openInvoiceCount) }].map((item) => <Card key={item.label} className="space-y-2 p-4"><div className="text-xs text-[var(--gym-text-muted)]">{item.label}</div><div className="text-xl font-bold tabular-nums">{typeof item.value === 'number' ? fmtNumber(item.value) : item.value}</div></Card>)}</div>
                  <Card className="space-y-4 p-4 sm:p-5"><div className="flex flex-wrap items-end gap-3"><Field label={locale === 'ar' ? 'بحث في الفواتير' : 'Search invoices'} htmlFor="payments-search"><TextInput id="payments-search" value={paymentsQuery} onChange={(event) => setPaymentsQuery(event.currentTarget.value)} placeholder={locale === 'ar' ? 'اسم العضو أو الكود أو رقم الفاتورة' : 'Member, code, or invoice number'} /></Field><Button type="button" variant="outline" loading={paymentsLoading} onClick={() => void loadPayments()}>{locale === 'ar' ? 'بحث' : 'Search'}</Button></div>
                    <h3 className="font-bold">{locale === 'ar' ? 'الفواتير والمبالغ المتبقية' : 'Invoices and balances due'}</h3>{paymentsData.outstandingInvoices.length === 0 ? <div className="border-t border-[var(--gym-border)] py-6 text-center text-sm text-[var(--gym-text-muted)]">{locale === 'ar' ? 'لا توجد مستحقات مفتوحة.' : 'No open receivables.'}</div> : <div className="overflow-x-auto border-t border-[var(--gym-border)]"><table className="w-full min-w-[760px] text-start text-xs"><thead className="text-[var(--gym-text-muted)]"><tr className="border-b border-[var(--gym-border)]"><th className="px-3 py-3 text-center"><TableSelectionCheckbox label={locale === 'ar' ? 'تحديد كل الفواتير المعروضة' : 'Select all visible invoices'} checked={tableSelectAllChecked('outstandingInvoices', paymentsData.outstandingInvoices.map((row) => row.id))} indeterminate={tableSelectAllMixed('outstandingInvoices', paymentsData.outstandingInvoices.map((row) => row.id))} onChange={(checked) => toggleAllTableRows('outstandingInvoices', paymentsData.outstandingInvoices.map((row) => row.id), checked)} /></th><th className="px-3 py-3">{locale === 'ar' ? 'الفاتورة' : 'Invoice'}</th><th className="px-3 py-3">{locale === 'ar' ? 'العضو' : 'Member'}</th><th className="px-3 py-3">{locale === 'ar' ? 'الإجمالي' : 'Total'}</th><th className="px-3 py-3">{locale === 'ar' ? 'المدفوع' : 'Paid'}</th><th className="px-3 py-3">{locale === 'ar' ? 'المتبقي' : 'Due'}</th><th className="px-3 py-3">{locale === 'ar' ? 'الإجراء' : 'Action'}</th></tr></thead><tbody className="divide-y divide-[var(--gym-border)]">{paymentsData.outstandingInvoices.map((invoice) => <tr key={invoice.id}><td className="px-3 py-3 text-center"><TableSelectionCheckbox label={`${locale === 'ar' ? 'تحديد الفاتورة' : 'Select invoice'} ${invoice.invoiceNo}`} checked={isTableRowSelected('outstandingInvoices', invoice.id)} onChange={(checked) => toggleTableRow('outstandingInvoices', invoice.id, checked)} /></td><td className="px-3 py-3 font-mono" dir="ltr">{invoice.invoiceNo}</td><td className="px-3 py-3">{invoice.memberName}<bdi dir="ltr" className="ms-1 text-[0.75rem] text-[var(--gym-text-muted)]">{invoice.memberNo}</bdi></td><td className="px-3 py-3">{fmtMoney(invoice.totalMinor)}</td><td className="px-3 py-3">{fmtMoney(invoice.paidMinor)}</td><td className="px-3 py-3 font-bold">{fmtMoney(invoice.outstandingMinor)}</td><td className="px-3 py-3"><Button type="button" size="sm" onClick={() => openPaymentDialog(invoice)}>{locale === 'ar' ? 'استلام دفعة' : 'Collect payment'}</Button></td></tr>)}</tbody></table></div>}
                  </Card>
                  <Card className="space-y-3 p-4 sm:p-5"><h3 className="font-bold">{locale === 'ar' ? 'آخر الإيصالات' : 'Recent receipts'}</h3>{paymentsData.recentPayments.length === 0 ? <p className="border-t border-[var(--gym-border)] py-5 text-center text-sm text-[var(--gym-text-muted)]">{locale === 'ar' ? 'لا توجد دفعات خلال الفترة.' : 'No payments in this period.'}</p> : <div className="overflow-x-auto border-t border-[var(--gym-border)]"><table className="w-full min-w-[680px] text-start text-xs"><thead><tr className="border-b border-[var(--gym-border)] text-[var(--gym-text-muted)]"><th className="px-3 py-3 text-center"><TableSelectionCheckbox label={locale === 'ar' ? 'تحديد كل الإيصالات المعروضة' : 'Select all visible receipts'} checked={tableSelectAllChecked('recentPayments', paymentsData.recentPayments.map((row) => row.id))} indeterminate={tableSelectAllMixed('recentPayments', paymentsData.recentPayments.map((row) => row.id))} onChange={(checked) => toggleAllTableRows('recentPayments', paymentsData.recentPayments.map((row) => row.id), checked)} /></th><th className="px-3 py-3">{locale === 'ar' ? 'الإيصال' : 'Receipt'}</th><th className="px-3 py-3">{locale === 'ar' ? 'العضو' : 'Member'}</th><th className="px-3 py-3">{locale === 'ar' ? 'الفاتورة' : 'Invoice'}</th><th className="px-3 py-3">{locale === 'ar' ? 'الطريقة' : 'Method'}</th><th className="px-3 py-3">{locale === 'ar' ? 'المبلغ' : 'Amount'}</th><th className="px-3 py-3">{locale === 'ar' ? 'التاريخ' : 'Date'}</th></tr></thead><tbody className="divide-y divide-[var(--gym-border)]">{paymentsData.recentPayments.map((payment) => <tr key={payment.id}><td className="px-3 py-3 text-center"><TableSelectionCheckbox label={`${locale === 'ar' ? 'تحديد الإيصال' : 'Select receipt'} ${payment.receiptNo}`} checked={isTableRowSelected('recentPayments', payment.id)} onChange={(checked) => toggleTableRow('recentPayments', payment.id, checked)} /></td><td dir="ltr" className="px-3 py-3 font-mono">{payment.receiptNo}</td><td className="px-3 py-3">{payment.memberName}</td><td dir="ltr" className="px-3 py-3 font-mono">{payment.invoiceNo}</td><td className="px-3 py-3">{payment.methodName}</td><td className="px-3 py-3 font-bold">{fmtMoney(payment.amountMinor)}</td><td dir="ltr" className="px-3 py-3">{payment.businessDate}</td></tr>)}</tbody></table></div>}</Card>
                </> : paymentsLoading ? <Card className="space-y-3 p-5"><div className="skeleton-line w-2/3" /><div className="skeleton-line w-5/6" /></Card> : null}
                {paymentInvoice ? <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm"><Card role="dialog" aria-modal="true" aria-labelledby="payment-dialog-title" className="w-full max-w-lg p-5"><form onSubmit={(event) => void collectPayment(event)} className="space-y-4"><h3 id="payment-dialog-title" className="text-lg font-bold">{locale === 'ar' ? 'استلام دفعة' : 'Collect payment'}</h3><p className="text-sm">{paymentInvoice.memberName} · {paymentInvoice.invoiceNo}</p><p className="text-xs text-[var(--gym-text-muted)]">{locale === 'ar' ? 'المتبقي' : 'Outstanding'}: {fmtMoney(paymentInvoice.outstandingMinor)}</p><Field label={locale === 'ar' ? 'المبلغ المدفوع' : 'Amount paid'} htmlFor="payment-amount" required><TextInput id="payment-amount" type="number" min="0.01" max={(paymentInvoice.outstandingMinor / (10 ** currencyDigits)).toFixed(currencyDigits)} step="0.01" required value={paymentAmount} onChange={(event) => setPaymentAmount(event.currentTarget.value)} /></Field><Field label={locale === 'ar' ? 'طريقة الدفع' : 'Payment method'} htmlFor="payment-method"><SelectInput id="payment-method" required value={paymentMethodId} onChange={(event) => setPaymentMethodId(event.currentTarget.value)}>{paymentsData?.paymentMethods.map((method) => <option key={method.id} value={method.id}>{locale === 'ar' ? method.name : method.nameEn}</option>)}</SelectInput></Field><Field label={locale === 'ar' ? 'الخزينة' : 'Cashbox'} htmlFor="payment-cashbox"><SelectInput id="payment-cashbox" required value={paymentCashboxId} onChange={(event) => setPaymentCashboxId(event.currentTarget.value)}>{paymentsData?.cashboxes.map((box) => <option key={box.id} value={box.id}>{locale === 'ar' ? box.name : box.nameEn || box.name}</option>)}</SelectInput></Field>{paymentsData?.paymentMethods.find((method) => method.id === paymentMethodId)?.requiresReference ? <Field label={locale === 'ar' ? 'رقم مرجعي' : 'Reference'} htmlFor="payment-reference" required><TextInput id="payment-reference" required value={paymentReference} onChange={(event) => setPaymentReference(event.currentTarget.value)} /></Field> : null}<div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setPaymentInvoice(null)}>{t('common.cancel')}</Button><Button type="submit" loading={paymentSaving}>{locale === 'ar' ? 'تسجيل وطباعة الإيصال' : 'Record & print receipt'}</Button></div></form></Card></div> : null}
                {paymentReceipt ? <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-3"><Card id="payment-receipt" role="dialog" aria-modal="true" aria-labelledby="payment-receipt-title" className="w-full max-w-sm space-y-4 p-5 text-center"><h3 id="payment-receipt-title" className="text-lg font-bold">{locale === 'ar' ? 'إيصال استلام دفعة' : 'Payment receipt'}</h3><bdi dir="ltr" className="block font-mono">{paymentReceipt.receiptNo}</bdi><div>{paymentReceipt.memberName}</div><div>{locale === 'ar' ? 'الفاتورة' : 'Invoice'}: <bdi dir="ltr">{paymentReceipt.invoiceNo}</bdi></div><div className="text-2xl font-extrabold">{fmtMoney(paymentReceipt.amountMinor)}</div><div className="flex justify-center gap-2 print:hidden"><Button type="button" variant="outline" onClick={() => window.print()}>{locale === 'ar' ? 'طباعة' : 'Print'}</Button><Button variant="outline" type="button" onClick={() => setPaymentReceipt(null)}>{t('common.cancel')}</Button></div></Card></div> : null}
              </section>
            ) : null}

            {activeSection === 'reports' ? (
              <section aria-labelledby="reports-title" className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 id="reports-title" className="text-lg font-bold">{locale === 'ar' ? 'التقارير' : 'Reports'}</h2><p className="mt-1 text-xs text-[var(--gym-text-muted)]">{locale === 'ar' ? 'ملخص الأعضاء والاشتراكات والحضور والتحصيل والمستحقات.' : 'Members, memberships, attendance, collections, and receivables.'}</p></div><div className="flex gap-2"><Button type="button" variant="outline" onClick={exportReportsCsv} disabled={!reportsData}>{locale === 'ar' ? 'تصدير CSV' : 'Export CSV'}</Button><Button type="button" variant="ghost" onClick={() => window.print()}>{locale === 'ar' ? 'طباعة' : 'Print'}</Button><Button type="button" variant="ghost" size="sm" loading={reportsLoading} onClick={() => void loadReports()}>{t('common.refresh')}</Button></div></div>
                <Card className="space-y-3 p-4">
                  <Field label={locale === 'ar' ? 'بحث في التقارير' : 'Search reports'} htmlFor="reports-search">
                    <TextInput id="reports-search" value={reportsQuery} onChange={(event) => setReportsQuery(event.currentTarget.value)} placeholder={locale === 'ar' ? 'اسم العضو أو رقم العضوية أو الباقة' : 'Member, membership number, or plan'} />
                  </Field>
                </Card>
                <Card className="flex flex-wrap items-end gap-3 p-4">{dashboardRangePreset === 'allTime' ? <><p className="me-auto text-sm text-[var(--gym-text-muted)]">{t('home.dashboardAllTimeApplied')}</p><Button type="button" variant="outline" onClick={() => setActiveSection('overview')}>{t('home.dashboardEditRange')}</Button></> : <><Field label={locale === 'ar' ? 'من تاريخ' : 'From'} htmlFor="report-from"><TextInput id="report-from" type="date" value={dashboardRange.fromDate} onChange={(event) => { const fromDate = event.currentTarget.value; setDashboardRange({ ...dashboardRange, fromDate }); setDashboardRangeDraft((current) => ({ ...current, fromDate })); setDashboardRangePreset('custom'); }} /></Field><Field label={locale === 'ar' ? 'إلى تاريخ' : 'To'} htmlFor="report-to"><TextInput id="report-to" type="date" value={dashboardRange.toDate} onChange={(event) => { const toDate = event.currentTarget.value; setDashboardRange({ ...dashboardRange, toDate }); setDashboardRangeDraft((current) => ({ ...current, toDate })); setDashboardRangePreset('custom'); }} /></Field></>}</Card>
                {reportsData ? <>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[{ label: locale === 'ar' ? 'إجمالي الأعضاء' : 'Total members', value: reportsData.summary.totalMembers }, { label: locale === 'ar' ? 'الأعضاء النشطون' : 'Active members', value: reportsData.summary.activeMembers }, { label: locale === 'ar' ? 'الاشتراكات النشطة' : 'Active memberships', value: reportsData.summary.activeMemberships }, { label: locale === 'ar' ? 'الاشتراكات المنتهية' : 'Expired memberships', value: reportsData.summary.expiredMemberships }, { label: locale === 'ar' ? 'تنتهي خلال 7 أيام' : 'Expires in 7 days', value: reportsData.summary.expiringIn7Days }, { label: locale === 'ar' ? 'تنتهي خلال 30 يومًا' : 'Expires in 30 days', value: reportsData.summary.expiringIn30Days }, { label: locale === 'ar' ? 'الحضور بالفترة' : 'Attendance in range', value: reportsData.summary.attendanceCount }, { label: locale === 'ar' ? 'التحصيل بالفترة' : 'Collections in range', value: fmtMoney(reportsData.summary.collectedMinor) }, { label: locale === 'ar' ? 'المستحقات' : 'Outstanding receivables', value: fmtMoney(reportsData.summary.outstandingMinor) }].map((item) => <Card key={item.label} className="space-y-2 p-4"><div className="text-xs text-[var(--gym-text-muted)]">{item.label}</div><div className="text-xl font-bold tabular-nums">{typeof item.value === 'number' ? fmtNumber(item.value) : item.value}</div></Card>)}</div>
                  <Card className="space-y-3 p-4 sm:p-5"><h3 className="font-bold">{locale === 'ar' ? 'تنبيهات الاشتراكات القريبة من الانتهاء' : 'Membership expiry alerts'}</h3>{filteredExpiryAlerts.length ? <div className="overflow-x-auto"><table className="w-full min-w-[620px] text-start text-xs"><thead><tr className="border-b border-[var(--gym-border)] text-[var(--gym-text-muted)]"><th className="px-3 py-3">{locale === 'ar' ? 'العضو' : 'Member'}</th><th className="px-3 py-3">{locale === 'ar' ? 'الباقة' : 'Plan'}</th><th className="px-3 py-3">{locale === 'ar' ? 'الانتهاء' : 'Expires'}</th><th className="px-3 py-3">{locale === 'ar' ? 'المتبقي' : 'Balance due'}</th></tr></thead><tbody className="divide-y divide-[var(--gym-border)]">{filteredExpiryAlerts.map((row) => <tr key={row.membershipNo}><td className="px-3 py-3">{row.memberName} · {row.memberNo}</td><td className="px-3 py-3">{row.planName}</td><td dir="ltr" className="px-3 py-3">{formatDigits(row.endDate, digitStyle)}</td><td className="px-3 py-3">{fmtMoney(row.totalMinor - row.paidMinor)}</td></tr>)}</tbody></table></div> : <p className="py-4 text-center text-sm text-[var(--gym-text-muted)]">{reportsQuery ? (locale === 'ar' ? 'لا توجد نتائج مطابقة للبحث.' : 'No matching search results.') : (locale === 'ar' ? 'لا توجد اشتراكات تنتهي خلال 30 يومًا.' : 'No memberships expire in the next 30 days.')}</p>}</Card>
                  <div className="grid gap-4 xl:grid-cols-2"><Card className="space-y-3 p-4"><h3 className="font-bold">{locale === 'ar' ? 'أحدث الأعضاء' : 'Latest members'}</h3>{filteredRecentMembers.map((row) => <div key={row.id} className="flex justify-between border-t border-[var(--gym-border)] py-2 text-sm"><span>{row.fullName} · {row.memberNo}</span><bdi dir="ltr">{formatDigits(row.joinDate, digitStyle)}</bdi></div>)}{!filteredRecentMembers.length ? <p className="text-sm text-[var(--gym-text-muted)]">{reportsQuery ? (locale === 'ar' ? 'لا توجد نتائج مطابقة للبحث.' : 'No matching search results.') : (locale === 'ar' ? 'لا يوجد أعضاء ضمن الفترة.' : 'No members in range.')}</p> : null}</Card><Card className="space-y-3 p-4"><h3 className="font-bold">{locale === 'ar' ? 'آخر التجديدات' : 'Recent renewals'}</h3>{filteredRecentRenewals.map((row) => <div key={row.membershipNo} className="flex justify-between border-t border-[var(--gym-border)] py-2 text-sm"><span>{row.memberName} · {row.planName}</span><bdi dir="ltr">{formatDigits(row.startDate, digitStyle)}</bdi></div>)}{!filteredRecentRenewals.length ? <p className="text-sm text-[var(--gym-text-muted)]">{reportsQuery ? (locale === 'ar' ? 'لا توجد نتائج مطابقة للبحث.' : 'No matching search results.') : (locale === 'ar' ? 'لا توجد تجديدات ضمن الفترة.' : 'No renewals in range.')}</p> : null}</Card></div>
                </> : reportsLoading ? <Card className="space-y-3 p-5"><div className="skeleton-line w-2/3" /><div className="skeleton-line w-5/6" /></Card> : null}
              </section>
            ) : null}

            {activeSection === 'classes' ? (
              <section aria-labelledby="classes-title" className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 id="classes-title" className="text-lg font-bold">{t('classes.title')}</h2><p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('classes.subtitle')}</p></div><Button type="button" onClick={() => setClassCreateOpen(true)}><Plus aria-hidden="true" className="size-4" />{t('classes.add')}</Button></div>
                <Card className="space-y-4 p-4 sm:p-5"><h3 className="font-semibold">{t('classes.catalog')}</h3>{groupClasses.length === 0 ? <div className="border-t border-[var(--gym-border)] py-6 text-center text-sm text-[var(--gym-text-muted)]">{t('classes.empty')}</div> : <div className="overflow-x-auto border-t border-[var(--gym-border)]"><table className="w-full min-w-[620px] text-start text-xs"><thead className="text-[var(--gym-text-muted)]"><tr className="border-b border-[var(--gym-border)]"><th className="px-3 py-3 text-center"><TableSelectionCheckbox label={locale === 'ar' ? 'تحديد كل الحصص المعروضة' : 'Select all visible classes'} checked={tableSelectAllChecked('groupClasses', groupClasses.map((row) => row.id))} indeterminate={tableSelectAllMixed('groupClasses', groupClasses.map((row) => row.id))} onChange={(checked) => toggleAllTableRows('groupClasses', groupClasses.map((row) => row.id), checked)} /></th><th className="px-3 py-3">{t('classes.className')}</th><th className="px-3 py-3">{t('classes.duration')}</th><th className="px-3 py-3">{t('classes.capacity')}</th><th className="px-3 py-3">{t('classes.price')}</th><th className="px-3 py-3">{t('members.actions')}</th></tr></thead><tbody className="divide-y divide-[var(--gym-border)]">{groupClasses.map((row) => <tr key={row.id}><td className="px-3 py-3 text-center"><TableSelectionCheckbox label={`${locale === 'ar' ? 'تحديد الحصة' : 'Select class'} ${row.name}`} checked={isTableRowSelected('groupClasses', row.id)} onChange={(checked) => toggleTableRow('groupClasses', row.id, checked)} /></td><td className="px-3 py-3">{row.name}<bdi dir="ltr" className="mt-1 block font-mono text-[0.75rem] text-[var(--gym-text-muted)]">{row.code}</bdi></td><td className="px-3 py-3">{fmtNumber(row.durationMinutes)} {t('pt.duration').toLowerCase()}</td><td className="px-3 py-3">{fmtNumber(row.capacity)}</td><td className="px-3 py-3">{new Intl.NumberFormat(numberLocale, { style: 'currency', currency: 'EGP' }).format(row.dropInPriceMinor / 100)}</td><td className="px-3 py-3"><Button type="button" variant="outline" size="sm" onClick={() => { setClassScheduleId(row.id); setClassScheduleStart(''); }}>{t('classes.schedule')}</Button></td></tr>)}</tbody></table></div>}</Card>
                <Card className="space-y-4 p-4 sm:p-5"><div className="flex items-center justify-between"><h3 className="font-semibold">{t('classes.upcoming')}</h3><Button type="button" variant="ghost" size="sm" loading={classLoading} onClick={() => void loadClassWorkspace()}>{t('common.refresh')}</Button></div>{classSchedules.length === 0 ? <div className="border-t border-[var(--gym-border)] py-6 text-center text-sm text-[var(--gym-text-muted)]">{t('classes.noSchedules')}</div> : <div className="overflow-x-auto border-t border-[var(--gym-border)]"><table className="w-full min-w-[680px] text-start text-xs"><thead className="text-[var(--gym-text-muted)]"><tr className="border-b border-[var(--gym-border)]"><th className="px-3 py-3 text-center"><TableSelectionCheckbox label={locale === 'ar' ? 'تحديد كل مواعيد الحصص المعروضة' : 'Select all visible class schedules'} checked={tableSelectAllChecked('classSchedules', classSchedules.map((row) => row.id))} indeterminate={tableSelectAllMixed('classSchedules', classSchedules.map((row) => row.id))} onChange={(checked) => toggleAllTableRows('classSchedules', classSchedules.map((row) => row.id), checked)} /></th><th className="px-3 py-3">{t('classes.scheduleTime')}</th><th className="px-3 py-3">{t('classes.className')}</th><th className="px-3 py-3">{t('classes.trainer')}</th><th className="px-3 py-3">{t('classes.booked')}</th><th className="px-3 py-3">{t('members.actions')}</th></tr></thead><tbody className="divide-y divide-[var(--gym-border)]">{classSchedules.map((row) => <tr key={row.id}><td className="px-3 py-3 text-center"><TableSelectionCheckbox label={`${locale === 'ar' ? 'تحديد الموعد' : 'Select schedule'} ${row.className}`} checked={isTableRowSelected('classSchedules', row.id)} onChange={(checked) => toggleTableRow('classSchedules', row.id, checked)} /></td><td dir="ltr" className="px-3 py-3 text-start font-mono">{new Date(row.startAt).toLocaleString(numberLocale)}</td><td className="px-3 py-3">{row.className}</td><td className="px-3 py-3">{row.trainerName}</td><td className="px-3 py-3">{fmtNumber(row.bookedCount)} / {fmtNumber(row.capacity)}</td><td className="px-3 py-3"><Button type="button" variant="outline" size="sm" onClick={() => void openClassRoster(row.id)}>{t('classes.roster')}</Button></td></tr>)}</tbody></table></div>}</Card>
                {classCreateOpen ? <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm"><Card role="dialog" aria-modal="true" aria-labelledby="class-create-title" className="w-full max-w-xl p-5"><form onSubmit={(event) => void createGroupClass(event)} className="space-y-4"><h3 id="class-create-title" className="text-lg font-bold">{t('classes.add')}</h3><Field label={t('classes.code')} htmlFor="class-code"><TextInput id="class-code" required value={classCode} onChange={(event) => setClassCode(event.currentTarget.value.toUpperCase())} /></Field><Field label={t('classes.className')} htmlFor="class-name"><TextInput id="class-name" required value={className} onChange={(event) => setClassName(event.currentTarget.value)} /></Field><div className="grid gap-3 sm:grid-cols-3"><Field label={t('classes.durationMinutes')} htmlFor="class-duration"><TextInput id="class-duration" type="number" min="15" max="240" value={classDuration} onChange={(event) => setClassDuration(event.currentTarget.value)} /></Field><Field label={t('classes.capacity')} htmlFor="class-capacity"><TextInput id="class-capacity" type="number" min="1" max="500" value={classCapacity} onChange={(event) => setClassCapacity(event.currentTarget.value)} /></Field><Field label={t('classes.price')} htmlFor="class-price"><TextInput id="class-price" type="number" min="0" step="0.01" value={classPrice} onChange={(event) => setClassPrice(event.currentTarget.value)} /></Field></div><Field label={t('classes.trainer')} htmlFor="class-default-trainer"><SelectInput id="class-default-trainer" value={classTrainerId} onChange={(event) => setClassTrainerId(event.currentTarget.value)}><option value="">{t('common.notSet')}</option>{trainerRows.map((trainer) => <option key={trainer.id} value={trainer.id}>{trainer.fullName}</option>)}</SelectInput></Field><div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setClassCreateOpen(false)}>{t('common.cancel')}</Button><Button type="submit" loading={classSaving}>{t('common.save')}</Button></div></form></Card></div> : null}
                {classScheduleId ? <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm"><Card role="dialog" aria-modal="true" aria-labelledby="class-schedule-title" className="w-full max-w-lg p-5"><form onSubmit={(event) => void scheduleGroupClass(event)} className="space-y-4"><h3 id="class-schedule-title" className="text-lg font-bold">{t('classes.schedule')}</h3><Field label={t('classes.trainer')} htmlFor="class-schedule-trainer"><SelectInput id="class-schedule-trainer" required value={classTrainerId} onChange={(event) => setClassTrainerId(event.currentTarget.value)}>{trainerRows.map((trainer) => <option key={trainer.id} value={trainer.id}>{trainer.fullName}</option>)}</SelectInput></Field><Field label={t('classes.scheduleTime')} htmlFor="class-start-at"><TextInput id="class-start-at" type="datetime-local" required value={classScheduleStart} onChange={(event) => setClassScheduleStart(event.currentTarget.value)} /></Field><div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setClassScheduleId(null)}>{t('common.cancel')}</Button><Button type="submit" loading={classSaving}>{t('classes.schedule')}</Button></div></form></Card></div> : null}
                {classRosterId ? <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm"><Card role="dialog" aria-modal="true" aria-labelledby="class-roster-title" className="max-h-[90dvh] w-full max-w-xl space-y-4 overflow-y-auto p-5"><div className="flex items-center justify-between"><h3 id="class-roster-title" className="text-lg font-bold">{t('classes.roster')}</h3><Button type="button" variant="outline" size="sm" onClick={() => setClassRosterId(null)}>{t('common.cancel')}</Button></div><form onSubmit={(event) => void bookMemberInClass(event)} className="flex gap-2"><SelectInput aria-label={t('classes.member')} value={classMemberId} onChange={(event) => setClassMemberId(event.currentTarget.value)}>{memberRows.map((member) => <option key={member.id} value={member.id}>{member.fullName}</option>)}</SelectInput><Button type="submit" loading={classSaving}>{t('classes.book')}</Button></form>{classBookings.length === 0 ? <p className="text-sm text-[var(--gym-text-muted)]">{t('classes.noBookings')}</p> : <ul className="divide-y divide-[var(--gym-border)]">{classBookings.map((booking) => <li key={booking.id} className="flex items-center justify-between gap-3 py-2 text-sm"><span>{booking.memberName} · {t(`classes.bookingStatus.${booking.status}` as MessageKey)}{booking.waitlistPosition ? ` #${booking.waitlistPosition}` : ''}</span>{booking.status === 'booked' ? <Button type="button" variant="outline" size="sm" onClick={() => void markClassAttendance(booking)}>{t('classes.markAttendance')}</Button> : null}</li>)}</ul>}</Card></div> : null}
              </section>
            ) : null}

            {activeSection === 'pt' ? (
              <section aria-labelledby="pt-title" className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 id="pt-title" className="text-lg font-bold">{t('pt.title')}</h2><p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('pt.subtitle')}</p></div><Button type="button" disabled={!memberRows.length || !trainerRows.some((row) => row.status === 'active')} onClick={() => setPtPackageDialogOpen(true)}><Plus aria-hidden="true" className="size-4" />{t('pt.newPackage')}</Button></div>
                <Card className="space-y-4 p-4 sm:p-5"><h3 className="font-semibold">{t('pt.packages')}</h3>{ptLoading && ptPackages.length === 0 ? <div aria-label={t('common.loading')} className="skeleton-line w-2/3" /> : ptPackages.length === 0 ? <div className="border-t border-[var(--gym-border)] py-6 text-center text-sm text-[var(--gym-text-muted)]">{t('pt.noPackages')}</div> : <div className="overflow-x-auto border-t border-[var(--gym-border)]"><table className="w-full min-w-[720px] text-start text-xs"><thead className="text-[var(--gym-text-muted)]"><tr className="border-b border-[var(--gym-border)]"><th className="px-3 py-3 text-center"><TableSelectionCheckbox label={locale === 'ar' ? 'تحديد كل باقات التدريب الشخصي المعروضة' : 'Select all visible personal training packages'} checked={tableSelectAllChecked('ptPackages', ptPackages.map((row) => row.id))} indeterminate={tableSelectAllMixed('ptPackages', ptPackages.map((row) => row.id))} onChange={(checked) => toggleAllTableRows('ptPackages', ptPackages.map((row) => row.id), checked)} /></th><th className="px-3 py-3 font-semibold">{t('pt.package')}</th><th className="px-3 py-3 font-semibold">{t('pt.member')}</th><th className="px-3 py-3 font-semibold">{t('pt.trainer')}</th><th className="px-3 py-3 font-semibold">{t('pt.sessionsUsed')}</th><th className="px-3 py-3 font-semibold">{t('pt.amount')}</th><th className="px-3 py-3 font-semibold">{t('members.actions')}</th></tr></thead><tbody className="divide-y divide-[var(--gym-border)]">{ptPackages.map((pkg) => <tr key={pkg.id}><td className="px-3 py-3 text-center"><TableSelectionCheckbox label={`${locale === 'ar' ? 'تحديد باقة' : 'Select package'} ${pkg.name}`} checked={isTableRowSelected('ptPackages', pkg.id)} onChange={(checked) => toggleTableRow('ptPackages', pkg.id, checked)} /></td><td className="px-3 py-3 font-semibold">{pkg.name}<div className="mt-1"><Badge dot tone={pkg.status === 'active' ? 'success' : pkg.status === 'cancelled' ? 'danger' : pkg.status === 'expired' ? 'warning' : 'neutral'}>{t(`pt.packageStatus.${pkg.status}` as MessageKey)}</Badge></div></td><td className="px-3 py-3">{pkg.memberName}</td><td className="px-3 py-3">{pkg.trainerName}</td><td className="px-3 py-3">{fmtNumber(pkg.usedSessions)} / {fmtNumber(pkg.totalSessions)}</td><td dir="ltr" className="px-3 py-3 text-start font-mono">{new Intl.NumberFormat(numberLocale, { style: 'currency', currency: 'EGP' }).format(pkg.priceMinor / 100)}</td><td className="px-3 py-3">{pkg.status === 'active' && pkg.usedSessions < pkg.totalSessions ? <Button type="button" variant="outline" size="sm" onClick={() => { setPtSessionPackageId(pkg.id); setPtScheduledStart(''); }}>{t('pt.schedule')}</Button> : '—'}</td></tr>)}</tbody></table></div>}</Card>
                <Card className="space-y-4 p-4 sm:p-5"><div className="flex items-center justify-between"><h3 className="font-semibold">{t('pt.schedule')}</h3><Button type="button" variant="ghost" size="sm" loading={ptLoading} onClick={() => void loadPTWorkspace()}>{t('common.refresh')}</Button></div>{ptSessions.length === 0 ? <div className="border-t border-[var(--gym-border)] py-6 text-center text-sm text-[var(--gym-text-muted)]">{t('pt.noSessions')}</div> : <div className="overflow-x-auto border-t border-[var(--gym-border)]">{selectedVisibleIds('ptSessions', ptSessions.map((row) => row.id)).length > 0 ? <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--gym-border)] bg-[var(--gym-surface-alt)] p-3 text-xs"><strong>{locale === 'ar' ? `المحدد: ${selectedVisibleIds('ptSessions', ptSessions.map((row) => row.id)).length}` : `Selected: ${selectedVisibleIds('ptSessions', ptSessions.map((row) => row.id)).length}`}</strong>{auth.user.permissions.includes('pt:update') && ptSessions.some((row) => ['scheduled', 'checked_in'].includes(row.status) && isTableRowSelected('ptSessions', row.id)) ? <Button type="button" size="sm" loading={bulkActionLoading} onClick={() => void applyBulkCompletePTSessions()}>{locale === 'ar' ? 'إكمال الجلسات المحددة' : 'Complete selected sessions'}</Button> : null}{auth.user.permissions.includes('pt:cancel') && ptSessions.some((row) => ['scheduled', 'checked_in'].includes(row.status) && isTableRowSelected('ptSessions', row.id)) ? <Button type="button" variant="outline" size="sm" disabled={bulkActionLoading} onClick={() => { setBulkReason(''); setBulkDialog('cancelPTSessions'); }}>{locale === 'ar' ? 'إلغاء الجلسات المحددة' : 'Cancel selected sessions'}</Button> : null}</div> : null}<table className="w-full min-w-[720px] text-start text-xs"><thead className="text-[var(--gym-text-muted)]"><tr className="border-b border-[var(--gym-border)]"><th className="px-3 py-3 text-center"><TableSelectionCheckbox label={locale === 'ar' ? 'تحديد كل مواعيد التدريب الشخصي المعروضة' : 'Select all visible personal training sessions'} checked={tableSelectAllChecked('ptSessions', ptSessions.map((row) => row.id))} indeterminate={tableSelectAllMixed('ptSessions', ptSessions.map((row) => row.id))} onChange={(checked) => toggleAllTableRows('ptSessions', ptSessions.map((row) => row.id), checked)} /></th><th className="px-3 py-3 font-semibold">{t('pt.sessionTime')}</th><th className="px-3 py-3 font-semibold">{t('pt.member')}</th><th className="px-3 py-3 font-semibold">{t('pt.trainer')}</th><th className="px-3 py-3 font-semibold">{t('pt.sessionStatus')}</th><th className="px-3 py-3 font-semibold">{t('members.actions')}</th></tr></thead><tbody className="divide-y divide-[var(--gym-border)]">{ptSessions.map((session) => <tr key={session.id}><td className="px-3 py-3 text-center"><TableSelectionCheckbox label={`${locale === 'ar' ? 'تحديد جلسة' : 'Select session'} ${session.memberName}`} checked={isTableRowSelected('ptSessions', session.id)} onChange={(checked) => toggleTableRow('ptSessions', session.id, checked)} /></td><td dir="ltr" className="px-3 py-3 text-start font-mono">{new Date(session.scheduledStart).toLocaleString(numberLocale)}</td><td className="px-3 py-3">{session.memberName}</td><td className="px-3 py-3">{session.trainerName}</td><td className="px-3 py-3"><Badge dot tone={session.status === 'completed' || session.status === 'checked_in' ? 'success' : session.status === 'cancelled' || session.status === 'no_show' ? 'danger' : session.status === 'rescheduled' ? 'warning' : 'info'}>{t(`pt.sessionStatus.${session.status}` as MessageKey)}</Badge></td><td className="px-3 py-3"><div className="flex gap-1">{['scheduled', 'checked_in'].includes(session.status) ? <><Button type="button" variant="outline" size="sm" onClick={() => void completePTSession(session)}>{t('pt.complete')}</Button><Button type="button" variant="ghost" size="sm" onClick={() => { setPtCancelId(session.id); setPtCancelReason(''); }}>{t('pt.cancel')}</Button></> : '—'}</div></td></tr>)}</tbody></table></div>}</Card>
                {ptPackageDialogOpen ? <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm"><Card role="dialog" aria-modal="true" aria-labelledby="pt-package-title" className="w-full max-w-xl p-5"><form onSubmit={(event) => void createPTPackage(event)} className="space-y-4"><h3 id="pt-package-title" className="text-lg font-bold">{t('pt.newPackage')}</h3><Field label={t('pt.member')} htmlFor="pt-member"><SelectInput id="pt-member" value={ptMemberId} onChange={(event) => setPtMemberId(event.currentTarget.value)}>{memberRows.map((member) => <option key={member.id} value={member.id}>{member.fullName} · {member.memberNo}</option>)}</SelectInput></Field><Field label={t('pt.trainer')} htmlFor="pt-trainer"><SelectInput id="pt-trainer" value={ptTrainerId} onChange={(event) => setPtTrainerId(event.currentTarget.value)}>{trainerRows.filter((row) => row.status === 'active').map((trainer) => <option key={trainer.id} value={trainer.id}>{trainer.fullName} · {trainer.trainerNo}</option>)}</SelectInput></Field><Field label={t('pt.packageName')} htmlFor="pt-name"><TextInput id="pt-name" required value={ptPackageName} onChange={(event) => setPtPackageName(event.currentTarget.value)} /></Field><div className="grid gap-3 sm:grid-cols-2"><Field label={t('pt.totalSessions')} htmlFor="pt-session-count"><TextInput id="pt-session-count" type="number" min="1" max="500" required value={ptSessionCount} onChange={(event) => setPtSessionCount(event.currentTarget.value)} /></Field><Field label={t('pt.amount')} htmlFor="pt-package-price"><TextInput id="pt-package-price" type="number" min="0" step="0.01" required value={ptPackagePrice} onChange={(event) => setPtPackagePrice(event.currentTarget.value)} /></Field></div><Field label={t('pt.startDate')} htmlFor="pt-start-date"><TextInput id="pt-start-date" type="date" required value={ptStartDate} onChange={(event) => setPtStartDate(event.currentTarget.value)} /></Field><p className="text-xs text-[var(--gym-text-muted)]">{t('pt.invoiceNotice')}</p><div className="flex justify-end gap-2 border-t border-[var(--gym-border)] pt-4"><Button type="button" variant="outline" disabled={ptSaving} onClick={() => setPtPackageDialogOpen(false)}>{t('common.cancel')}</Button><Button type="submit" loading={ptSaving}>{t('pt.createPackage')}</Button></div></form></Card></div> : null}
                {ptSessionPackageId ? <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm"><Card role="dialog" aria-modal="true" aria-labelledby="pt-session-title" className="w-full max-w-lg p-5"><form onSubmit={(event) => void schedulePTSession(event)} className="space-y-4"><h3 id="pt-session-title" className="text-lg font-bold">{t('pt.schedule')}</h3><Field label={t('pt.sessionTime')} htmlFor="pt-scheduled-start"><TextInput id="pt-scheduled-start" type="datetime-local" required value={ptScheduledStart} onChange={(event) => setPtScheduledStart(event.currentTarget.value)} /></Field><Field label={t('pt.duration')} htmlFor="pt-duration"><TextInput id="pt-duration" type="number" min="15" max="240" step="15" required value={ptDuration} onChange={(event) => setPtDuration(event.currentTarget.value)} /></Field><div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setPtSessionPackageId(null)}>{t('common.cancel')}</Button><Button type="submit" loading={ptSaving}>{t('pt.schedule')}</Button></div></form></Card></div> : null}
                {ptCancelId ? <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm"><Card role="dialog" aria-modal="true" aria-labelledby="pt-cancel-title" className="w-full max-w-lg p-5"><form onSubmit={(event) => void cancelPTSession(event)} className="space-y-4"><h3 id="pt-cancel-title" className="text-lg font-bold">{t('pt.cancel')}</h3><Field label={t('pt.cancelReason')} htmlFor="pt-cancel-reason" required><TextInput id="pt-cancel-reason" minLength={3} required value={ptCancelReason} onChange={(event) => setPtCancelReason(event.currentTarget.value)} /></Field><div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setPtCancelId(null)}>{t('common.cancel')}</Button><Button type="submit">{t('pt.cancel')}</Button></div></form></Card></div> : null}
              </section>
            ) : null}

            {activeSection === 'trainers' ? (
              <section aria-labelledby="trainers-title" className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 id="trainers-title" className="text-lg font-bold">{t('trainers.title')}</h2><p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('trainers.subtitle')}</p></div><Button type="button" onClick={openCreateTrainer}><Plus aria-hidden="true" className="size-4" />{t('trainers.add')}</Button></div>
                <Card className="space-y-4 p-4 sm:p-5"><div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"><Field label={t('trainers.search')} htmlFor="trainer-search"><TextInput id="trainer-search" value={trainerQuery} onChange={(event) => setTrainerQuery(event.currentTarget.value)} placeholder={t('trainers.searchPlaceholder')} /></Field><Button type="button" variant="ghost" size="sm" loading={trainerLoading} onClick={() => void loadTrainers()}>{t('common.refresh')}</Button></div><Checkbox label={<span className="text-xs">{t('trainers.includeArchived')}</span>} checked={trainerIncludeArchived} onChange={(event) => setTrainerIncludeArchived(event.currentTarget.checked)} />
                  {trainerLoading && trainerRows.length === 0 ? <div aria-label={t('common.loading')} className="space-y-3"><div className="skeleton-line w-2/3" /><div className="skeleton-line w-5/6" /></div> : trainerRows.length === 0 ? <div className="border-t border-[var(--gym-border)] py-8 text-center text-sm text-[var(--gym-text-muted)]">{t('trainers.empty')}</div> : <div className="overflow-x-auto border-t border-[var(--gym-border)]">{selectedVisibleIds('trainers', trainerRows.map((row) => row.id)).length > 0 ? <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--gym-border)] bg-[var(--gym-surface-alt)] p-3 text-xs"><strong>{locale === 'ar' ? `المحدد: ${selectedVisibleIds('trainers', trainerRows.map((row) => row.id)).length}` : `Selected: ${selectedVisibleIds('trainers', trainerRows.map((row) => row.id)).length}`}</strong>{trainerRows.some((row) => !row.archivedAt && isTableRowSelected('trainers', row.id)) && auth.user.permissions.includes('trainers:update') ? <><SelectInput aria-label={locale === 'ar' ? 'الحالة الجديدة للمدربين المحددين' : 'New status for selected trainers'} className="w-auto min-w-36" value={bulkTrainerStatus} onChange={(event) => setBulkTrainerStatus(event.currentTarget.value as TrainerDto['status'])}><option value="active">{t('trainers.status.active')}</option><option value="on_leave">{t('trainers.status.on_leave')}</option><option value="inactive">{t('trainers.status.inactive')}</option></SelectInput><Button type="button" size="sm" loading={bulkActionLoading} onClick={() => void applyBulkTrainerStatus()}>{locale === 'ar' ? 'تطبيق الحالة' : 'Apply status'}</Button></> : null}{trainerRows.some((row) => !row.archivedAt && isTableRowSelected('trainers', row.id)) && auth.user.permissions.includes('trainers:archive') ? <Button type="button" variant="outline" size="sm" disabled={bulkActionLoading} onClick={() => { setBulkReason(''); setBulkDialog('archiveTrainers'); }}>{locale === 'ar' ? 'أرشفة المحددين' : 'Archive selected'}</Button> : null}{trainerRows.some((row) => row.archivedAt && isTableRowSelected('trainers', row.id)) && auth.user.permissions.includes('trainers:archive') ? <Button type="button" variant="outline" size="sm" loading={bulkActionLoading} onClick={() => void applyBulkRestoreTrainers()}>{locale === 'ar' ? 'استعادة المحددين' : 'Restore selected'}</Button> : null}</div> : null}<table className="w-full min-w-[680px] text-start text-xs"><thead className="text-[var(--gym-text-muted)]"><tr className="border-b border-[var(--gym-border)]"><th className="px-3 py-3 text-center"><TableSelectionCheckbox label={locale === 'ar' ? 'تحديد كل المدربين المعروضين' : 'Select all visible trainers'} checked={tableSelectAllChecked('trainers', trainerRows.map((row) => row.id))} indeterminate={tableSelectAllMixed('trainers', trainerRows.map((row) => row.id))} onChange={(checked) => toggleAllTableRows('trainers', trainerRows.map((row) => row.id), checked)} /></th><th className="px-3 py-3 font-semibold">{t('trainers.trainer')}</th><th className="px-3 py-3 font-semibold">{t('members.phone')}</th><th className="px-3 py-3 font-semibold">{t('trainers.specialties')}</th><th className="px-3 py-3 font-semibold">{t('trainers.hireDate')}</th><th className="px-3 py-3 font-semibold">{t('trainers.status')}</th><th className="px-3 py-3 font-semibold">{t('members.actions')}</th></tr></thead><tbody className="divide-y divide-[var(--gym-border)]">{trainerRows.map((trainer) => <tr key={trainer.id} className={trainer.archivedAt ? 'opacity-60' : undefined}><td className="px-3 py-3 text-center"><TableSelectionCheckbox label={`${locale === 'ar' ? 'تحديد المدرب' : 'Select trainer'} ${trainer.fullName}`} checked={isTableRowSelected('trainers', trainer.id)} onChange={(checked) => toggleTableRow('trainers', trainer.id, checked)} /></td><td className="px-3 py-3"><div className="font-semibold">{trainer.fullName}</div><bdi dir="ltr" className="mt-1 block font-mono text-[0.75rem] text-[var(--gym-text-muted)]">{trainer.trainerNo}</bdi></td><td dir="ltr" className="px-3 py-3 text-start font-mono">{trainer.phone}</td><td className="px-3 py-3">{trainer.specialties.join('، ') || '—'}</td><td dir="ltr" className="px-3 py-3 text-start font-mono">{formatDigits(trainer.hireDate, digitStyle)}</td><td className="px-3 py-3"><Badge tone={trainer.status === 'active' ? 'success' : 'neutral'}>{t(`trainers.status.${trainer.status}` as MessageKey)}</Badge></td><td className="px-3 py-3"><div className="flex gap-1.5">{trainer.archivedAt ? <Button type="button" variant="ghost" size="sm" onClick={() => void restoreTrainer(trainer.id)}>{t('trainers.restore')}</Button> : <><Button type="button" variant="outline" size="sm" onClick={() => openEditTrainer(trainer)}>{t('members.edit')}</Button><Button type="button" variant="ghost" size="sm" onClick={() => { setTrainerArchiveId(trainer.id); setTrainerArchiveReason(''); }}>{t('trainers.archive')}</Button></>}</div></td></tr>)}</tbody></table></div>}
                </Card>
                {trainerDialogOpen ? <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm"><Card role="dialog" aria-modal="true" aria-labelledby="trainer-dialog-title" className="w-full max-w-xl p-5"><form onSubmit={(event) => void saveTrainer(event)} className="space-y-4"><h3 id="trainer-dialog-title" className="text-lg font-bold">{editingTrainerId ? t('trainers.editTitle') : t('trainers.add')}</h3><Field label={t('trainers.fullName')} htmlFor="trainer-name" required><TextInput id="trainer-name" required value={trainerName} onChange={(event) => setTrainerName(event.currentTarget.value)} /></Field><Field label={t('members.phone')} htmlFor="trainer-phone" required><TextInput id="trainer-phone" type="tel" required value={trainerPhone} onChange={(event) => setTrainerPhone(event.currentTarget.value)} /></Field><Field label={t('trainers.hireDate')} htmlFor="trainer-hire-date" required><TextInput id="trainer-hire-date" type="date" required value={trainerHireDate} onChange={(event) => setTrainerHireDate(event.currentTarget.value)} /></Field><Field label={t('trainers.employmentType')} htmlFor="trainer-employment"><SelectInput id="trainer-employment" value={trainerEmploymentType} onChange={(event) => setTrainerEmploymentType(event.currentTarget.value as typeof trainerEmploymentType)}><option value="full_time">{t('trainers.employment.fullTime')}</option><option value="part_time">{t('trainers.employment.partTime')}</option><option value="freelance">{t('trainers.employment.freelance')}</option></SelectInput></Field><Field label={t('trainers.specialties')} htmlFor="trainer-specialties"><TextInput id="trainer-specialties" value={trainerSpecialties} onChange={(event) => setTrainerSpecialties(event.currentTarget.value)} placeholder={t('trainers.specialtiesPlaceholder')} /></Field><div className="flex justify-end gap-2 border-t border-[var(--gym-border)] pt-4"><Button type="button" variant="outline" disabled={trainerSaving} onClick={() => setTrainerDialogOpen(false)}>{t('common.cancel')}</Button><Button type="submit" loading={trainerSaving}>{t('common.save')}</Button></div></form></Card></div> : null}
                {trainerArchiveId ? <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm"><Card role="dialog" aria-modal="true" aria-labelledby="trainer-archive-title" className="w-full max-w-lg p-5"><form onSubmit={(event) => void archiveTrainer(event)} className="space-y-4"><h3 id="trainer-archive-title" className="text-lg font-bold">{t('trainers.archive')}</h3><Field label={t('trainers.archiveReason')} htmlFor="trainer-archive-reason" required><TextInput id="trainer-archive-reason" required minLength={3} maxLength={300} value={trainerArchiveReason} onChange={(event) => setTrainerArchiveReason(event.currentTarget.value)} /></Field><div className="flex justify-end gap-2 border-t border-[var(--gym-border)] pt-4"><Button type="button" variant="outline" onClick={() => setTrainerArchiveId(null)}>{t('common.cancel')}</Button><Button type="submit">{t('trainers.archive')}</Button></div></form></Card></div> : null}
              </section>
            ) : null}

            {activeSection === 'backups' ? <Card id="home-backups" className="scroll-mt-24 space-y-4 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2"><span className="icon-tile size-8"><Archive aria-hidden="true" className="size-4" /></span><h2 className="text-base font-bold">{t('home.backupCard')}</h2></div>
                  <bdi dir="ltr" className="block max-w-full ps-10 font-mono text-[0.8125rem] break-all text-[var(--gym-text-muted)] [overflow-wrap:anywhere]">{info.defaultBackupDir}</bdi>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Checkbox label={<span className="text-xs font-medium">{t('home.pinBackup')}</span>} className="me-1.5 gap-2" checked={pin} onChange={(e) => setPin(e.target.checked)} />
                  <Button type="button" variant="ghost" size="sm" loading={loadingList} onClick={() => void refresh()}>
                    {!loadingList ? <RefreshCw aria-hidden="true" className="size-3.5" /> : null}<span>{t('common.refresh')}</span>
                  </Button>
                  <Button type="button" size="sm" loading={creating} onClick={() => void createBackup()}>
                    {!creating ? <Plus aria-hidden="true" className="size-3.5" /> : null}<span>{t('home.createBackup')}</span>
                  </Button>
                </div>
              </div>

              {created ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[calc(var(--gym-radius-input)-2px)] border border-[rgb(var(--gym-success-rgb)/0.35)] bg-[var(--gym-success-soft)] px-3.5 py-3 text-xs">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 font-bold text-[var(--gym-success)]"><FileCheck2 aria-hidden="true" className="size-3.5" /><span>{t('setup.backupHash')}</span></div>
                    <div dir="ltr" data-testid="manual-backup-sha256" className="break-all text-start font-mono text-[0.8125rem] text-[var(--gym-text)] [overflow-wrap:anywhere]">{created.sha256}</div>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => void copyDigest(created.sha256)}>
                    {copiedHash === created.sha256 ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
                    <span>{copiedHash === created.sha256 ? t('home.hashCopied') : t('home.copyHash')}</span>
                  </Button>
                </div>
              ) : null}

              {records.length === 0 && !loadingList ? (
                <div className="border-t border-[var(--gym-border)] py-6 text-center text-sm text-[var(--gym-text-muted)]">{t('home.noBackups')}</div>
              ) : loadingList && records.length === 0 ? (
                <div aria-label={t('common.loading')} className="space-y-3 border-t border-[var(--gym-border)] pt-4">
                  <div className="skeleton-line w-2/3" /><div className="skeleton-line w-1/2" /><div className="skeleton-line w-5/6" />
                </div>
              ) : (
                <ul className="divide-y divide-[var(--gym-border)] border-t border-[var(--gym-border)]">
                  {records.map((row) => {
                    const meta = STATUS_META[row.status];
                    return (
                      <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-3.5 last:pb-0.5">
                        <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            {row.isPinned ? <Pin aria-hidden="true" className="size-3.5 shrink-0 text-[var(--gym-primary-text)]" /> : null}
                            <span dir="ltr" className="font-mono font-semibold break-all text-[var(--gym-text)]">{row.fileName}</span>
                            <Badge tone={meta.tone} dot>{t(meta.labelKey)}</Badge>
                            <span className="text-[0.8125rem] text-[var(--gym-text-muted)]">{t(TRIGGER_LABEL_KEYS[row.triggerType])}</span>
                            {row.isPinned ? <Badge tone="info">{t('home.badgePinned')}</Badge> : null}
                            {!row.existsOnDisk ? <Badge tone="warning">{t('home.badgeMissingDisk')}</Badge> : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[0.8125rem] text-[var(--gym-text-muted)]">
                            <bdi dir="ltr" className="font-mono tabular-nums">{(row.sizeBytes / 1024).toFixed(1)} KiB · v{row.dbSchemaVersion}</bdi>
                            <bdi dir="auto" className="font-mono">{fmt(row.completedAt ?? row.verifiedAt)}</bdi>
                            {row.sha256 ? <bdi dir="ltr" className="font-mono">SHA-256 {row.sha256.slice(0, 12)}…</bdi> : null}
                          </div>
                          {row.errorSafe ? <div className="font-medium text-[var(--gym-danger)]">{row.errorSafe}</div> : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {row.sha256 ? <Button type="button" variant="ghost" size="sm" className="px-2" aria-label={`${t('home.copyHash')} ${row.fileName}`} title={copiedHash === row.sha256 ? t('home.hashCopied') : t('home.copyHash')} onClick={() => void copyDigest(row.sha256!)}>
                            {copiedHash === row.sha256 ? <Check aria-hidden="true" className="size-3.5 text-[var(--gym-success)]" /> : <Copy aria-hidden="true" className="size-3.5" />}
                          </Button> : null}
                          <Button type="button" variant="outline" size="sm" loading={verifyingId === row.id} onClick={() => void verifyBackup(row.id)}>
                            {verifyingId !== row.id ? <ShieldCheck aria-hidden="true" className="size-3.5" /> : null}<span>{t('home.verifyRow')}</span>
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card> : null}

            {activeSection === 'session' ? <Card id="home-session" className="scroll-mt-24 p-4 sm:p-5">
              <div className="max-w-3xl space-y-3">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2"><span className="icon-tile size-8"><ShieldCheck aria-hidden="true" className="size-4" /></span><h2 className="text-sm font-bold">{t('home.sessionCard')}</h2></div>
                    <bdi dir="ltr" className="font-mono text-[0.8125rem] text-[var(--gym-text-muted)]">#{auth.session.id.slice(0, 8)}</bdi>
                  </div>
                  <dl className="divide-y divide-[var(--gym-border)] text-xs">
                    {[
                      { label: t('home.lastActivity'), value: fmt(auth.session.lastActivityAt), warn: false },
                      { label: t('home.idleExpiresAt'), value: fmt(auth.session.idleExpiresAt), warn: true },
                      { label: t('home.expiresAt'), value: fmt(auth.session.expiresAt), warn: false },
                    ].map(({ label, value, warn }) => <div key={label} className="flex flex-wrap items-center justify-between gap-2 py-2"><dt className={cn(warn ? 'font-medium text-[var(--gym-warning)]' : 'text-[var(--gym-text-muted)]')}>{label}</dt><dd><bdi dir="auto" className="font-mono text-[0.8125rem] font-semibold">{value}</bdi></dd></div>)}
                  </dl>
                  <p className="flex items-start gap-2 text-[0.8125rem] leading-relaxed text-[var(--gym-text-muted)]"><ShieldCheck aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-[var(--gym-success)]" /><span>{t('home.auditNote')}</span></p>
                </div>
              </div>
            </Card> : null}

            {activeSection === 'settings' ? (
              <section className="space-y-4" aria-label={t('home.controlCenter')}>
                <div>
                  <h2 className="text-lg font-bold">{t('home.controlCenter')}</h2>
                  <p className="mt-1 text-sm text-[var(--gym-text-muted)]">{t('home.settingsSubtitle')}</p>
                </div>
                <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
                  <nav aria-label={t('home.settingsSections')} className="settings-section-nav flex gap-2 overflow-x-auto rounded-2xl border border-[var(--gym-border)] bg-[var(--gym-surface)] p-2 lg:flex-col lg:self-start">
                    {([
                      { key: 'profile', label: t('home.settingsProfile'), Icon: Building2 },
                      { key: 'design', label: t('home.settingsDesign'), Icon: Palette },
                      { key: 'backups', label: t('home.settingsBackups'), Icon: Archive },
                      { key: 'codes', label: t('home.settingsCodes'), Icon: QrCode },
                      { key: 'language', label: t('home.settingsLanguage'), Icon: Languages },
                      { key: 'updates', label: t('home.settingsUpdates'), Icon: Download },
                      ...(auth.user.roleKey === 'owner' ? [{ key: 'data' as const, label: locale === 'ar' ? 'إدارة البيانات' : 'Data management', Icon: ShieldAlert }] : []),
                    ] as const).map(({ key, label, Icon }) => (
                      <Button key={key} type="button" variant={settingsTab === key ? 'primary' : 'ghost'} className="shrink-0 justify-start lg:w-full" aria-pressed={settingsTab === key} onClick={() => setSettingsTab(key)}>
                        <Icon aria-hidden="true" className="size-4" /><span>{label}</span>
                      </Button>
                    ))}
                  </nav>
                  <div className="min-w-0 space-y-4">
                  {settingsTab === 'data' && auth.user.roleKey === 'owner' ? <Card className="space-y-4 border-[var(--gym-danger)] p-4 sm:p-5">
                    <div className="flex items-start gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[var(--gym-danger-soft)] text-[var(--gym-danger)]"><ShieldAlert aria-hidden="true" className="size-5" /></span><div><h3 className="text-base font-bold">{locale === 'ar' ? 'إدارة البيانات الحساسة' : 'Sensitive data management'}</h3><p className="mt-1 text-sm text-[var(--gym-text-muted)]">{locale === 'ar' ? 'كل إجراء يتطلب كلمة مرور المالك وكتابة عبارة التأكيد حرفيًا. تُنشأ نسخة احتياطية موثقة قبل أي تغيير؛ النسخ القديمة تظل محتفظة بالبيانات السابقة ولا تُحذف تلقائيًا.' : 'Every action requires the Owner password and exact confirmation phrase. A verified backup is created first; older backups retain the previous data and are never deleted automatically.'}</p></div></div>
                    <div className="grid gap-3 xl:grid-cols-3">
                      {([
                        { key: 'customers' as const, title: locale === 'ar' ? 'مسح بيانات العملاء فقط' : 'Clear customer data only', description: locale === 'ar' ? 'يحذف سجلات العملاء وما يرتبط بها من سجلات وملفات مرفقة؛ لا يمسح حساب المالك أو إعدادات النادي. النسخة الجديدة وأرشيف المرفقات سيحتفظان بنسخة قابلة للاسترجاع اليدوي؛ والنسخ القديمة قد تظل محتفظة ببياناتهم.' : 'Deletes customer records, dependent history, and linked files; keeps the Owner account and club settings. The new backup and separate attachment archive retain copies for manual recovery; older backups may also contain their data.', Icon: Users },
                        { key: 'settings' as const, title: locale === 'ar' ? 'استعادة الإعدادات الافتراضية' : 'Restore default settings', description: locale === 'ar' ? 'يعيد وضع رموز الأعضاء وتنسيق الوقت إلى الافتراضي دون حذف العملاء أو الحسابات أو مسار النسخ الاحتياطي.' : 'Resets member-code mode and time format without deleting customers, accounts, or the backup location.', Icon: RotateCcw },
                        { key: 'factory' as const, title: locale === 'ar' ? 'ضبط المصنع' : 'Factory reset', description: locale === 'ar' ? 'يمسح سجلات قاعدة التطبيق ويعيده إلى الإعداد الأولي. يحتفظ بالنسخ الاحتياطية وأرشيف المرفقات المنفصل، ويتطلب إعادة التشغيل.' : 'Clears app database records and returns to first-run setup. Keeps backup files and a separate attachment archive; requires a restart.', Icon: Database },
                      ]).map(({ key, title, description, Icon }) => (
                        <div key={key} className="flex flex-col gap-3 rounded-xl border border-[var(--gym-border)] bg-[var(--gym-surface-alt)] p-3">
                          <div className="flex items-center gap-2 font-semibold"><Icon aria-hidden="true" className="size-4 text-[var(--gym-danger)]" />{title}</div>
                          <p className="flex-1 text-xs leading-5 text-[var(--gym-text-muted)]">{description}</p>
                          <Button type="button" size="sm" variant={key === 'settings' ? 'outline' : 'danger'} onClick={() => { setDataManagementAction(key); setDataManagementPassword(''); setDataManagementConfirmation(''); }}>
                            {locale === 'ar' ? 'اختيار هذا الإجراء' : 'Choose this action'}
                          </Button>
                        </div>
                      ))}
                    </div>
                    {dataManagementAction ? <div className="space-y-3 rounded-xl border border-[var(--gym-danger)]/50 bg-[var(--gym-danger-soft)] p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2"><div><h4 className="font-bold text-[var(--gym-danger)]">{locale === 'ar' ? 'تأكيد إجراء حساس' : 'Confirm sensitive action'}</h4><p className="mt-1 text-xs text-[var(--gym-text-muted)]">{locale === 'ar' ? 'لا يمكن التراجع عن المسح بعد اكتماله. تحقق من النسخة الاحتياطية قبل المتابعة.' : 'Deletion cannot be undone after completion. Verify the backup before proceeding.'}</p></div><Button type="button" variant="ghost" size="sm" onClick={() => { setDataManagementAction(null); setDataManagementPassword(''); setDataManagementConfirmation(''); }}>{locale === 'ar' ? 'إلغاء' : 'Cancel'}</Button></div>
                      <p className="text-sm">{locale === 'ar' ? 'اكتب العبارة التالية حرفيًا:' : 'Type this exact phrase:'} <bdi dir="rtl" className="rounded bg-[var(--gym-surface)] px-2 py-1 font-mono font-bold">{DATA_MANAGEMENT_ACTIONS[dataManagementAction].confirmation}</bdi></p>
                      <div className="grid gap-3 md:grid-cols-2">
                        <Field label={locale === 'ar' ? 'كلمة مرور المالك' : 'Owner password'} htmlFor="data-management-password"><TextInput id="data-management-password" type="password" autoComplete="current-password" value={dataManagementPassword} onChange={(event) => setDataManagementPassword(event.currentTarget.value)} /></Field>
                        <Field label={locale === 'ar' ? 'عبارة التأكيد' : 'Confirmation phrase'} htmlFor="data-management-confirmation"><TextInput id="data-management-confirmation" dir="rtl" value={dataManagementConfirmation} onChange={(event) => setDataManagementConfirmation(event.currentTarget.value)} /></Field>
                      </div>
                      <div className="flex justify-end"><Button type="button" variant="danger" loading={dataManagementBusy} disabled={dataManagementConfirmation !== DATA_MANAGEMENT_ACTIONS[dataManagementAction].confirmation || !dataManagementPassword} onClick={() => void executeDataManagement()}><ShieldAlert aria-hidden="true" className="size-4" />{locale === 'ar' ? 'تنفيذ الإجراء' : 'Perform action'}</Button></div>
                    </div> : null}
                  </Card> : null}
                  {settingsTab === 'codes' ? <Card className="space-y-4 p-4 sm:p-5">
                    <div className="flex items-center gap-3"><span className="icon-tile size-10"><QrCode aria-hidden="true" className="size-5" /></span><div><h3 className="text-sm font-bold">{t('home.settingsCodes')}</h3><p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('home.codeSettingsHint')}</p></div></div>
                    <Field label={t('home.memberCodeMode')} htmlFor="member-code-mode">
                      <SelectInput id="member-code-mode" value={memberCodeMode} disabled={!canManageProfile || memberCodeModeSaving} onChange={(event) => setMemberCodeMode(event.currentTarget.value as MemberCodeMode)}>
                        <option value="barcode">{t('home.memberCodeBarcode')}</option>
                        <option value="qr">{t('home.memberCodeQr')}</option>
                      </SelectInput>
                    </Field>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--gym-border)] pt-3">
                      <p className="text-xs text-[var(--gym-text-muted)]">{canManageProfile ? t('home.clubProfilePermission') : t('home.clubProfileReadOnly')}</p>
                      {canManageProfile ? <Button type="button" size="sm" loading={memberCodeModeSaving} onClick={() => void saveMemberCodeMode()}><Check aria-hidden="true" className="size-4" />{t('common.save')}</Button> : null}
                    </div>
                  </Card> : null}
                  {settingsTab === 'updates' ? <Card className="space-y-4 p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-center gap-3"><span className="icon-tile size-10"><Download aria-hidden="true" className="size-5" /></span><div><h3 className="text-base font-bold">{t('home.updateTitle')}</h3><p className="mt-1 text-sm text-[var(--gym-text-muted)]">{t('home.updateDescription')}</p></div></div>
                      <Badge dot tone={appUpdateState?.status === 'available' || appUpdateState?.status === 'downloaded' ? 'success' : appUpdateState?.status === 'error' ? 'danger' : appUpdateState?.status === 'checking' || appUpdateState?.status === 'downloading' ? 'warning' : 'neutral'}>{t(APP_UPDATE_STATUS_KEYS[appUpdateState?.status ?? 'idle'])}</Badge>
                    </div>
                    <div className="grid gap-2 rounded-xl bg-[var(--gym-surface-alt)] p-3 text-sm sm:grid-cols-2">
                      <p><span className="text-[var(--gym-text-muted)]">{t('home.updateCurrentVersion')}: </span><bdi dir="ltr" className="font-mono">{appUpdateState?.currentVersion ?? info.appVersion}</bdi></p>
                      {appUpdateState?.availableVersion ? <p><span className="text-[var(--gym-text-muted)]">{t('home.updateAvailableVersion')}: </span><bdi dir="ltr" className="font-mono">{appUpdateState.availableVersion}</bdi></p> : null}
                    </div>
                    {appUpdateState?.status === 'downloading' && appUpdateState.percent !== null ? <div className="space-y-1"><progress className="h-2 w-full accent-[var(--gym-primary)]" max={100} value={appUpdateState.percent} aria-label={t('home.updateDownload')} /><p className="text-xs text-[var(--gym-text-muted)]">{Math.round(appUpdateState.percent)}%</p></div> : null}
                    {appUpdateState?.status === 'error' ? <UpdateErrorNotice /> : appUpdateState?.message ? <p className="rounded-lg border border-[var(--gym-border)] p-3 text-sm text-[var(--gym-text-muted)]">{appUpdateState.message}</p> : null}
                    <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--gym-border)] pt-3">
                      {appUpdateState?.status === 'downloaded' ? <Button type="button" loading={appUpdateBusy} onClick={() => void runAppUpdateAction('install')}>{t('home.updateInstall')}</Button> : null}
                      <Button type="button" variant="outline" disabled={!window.gym?.updates || appUpdateBusy || appUpdateState?.status === 'installing'} loading={appUpdateBusy && appUpdateState?.status !== 'downloading'} onClick={() => void runAppUpdateAction('check')}><RefreshCw aria-hidden="true" className="size-4" />{t('home.updateCheck')}</Button>
                    </div>
                  </Card> : null}
                  {settingsTab === 'backups' ? <Card className="backup-schedule-card space-y-4 p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="icon-tile size-10"><Archive aria-hidden="true" className="size-5" /></span>
                        <div className="min-w-0">
                          <h3 className="text-base font-bold">{t('home.backupScheduleTitle')}</h3>
                          <p className="mt-1 text-sm text-[var(--gym-text-muted)]">{t('home.backupScheduleDescription')}</p>
                        </div>
                      </div>
                      <Badge dot tone={backupPolicyDraft?.dailyEnabled ? 'success' : 'neutral'}>
                        {backupPolicyDraft?.dailyEnabled ? t('home.backupScheduleEnabled') : t('home.backupScheduleDisabled')}
                      </Badge>
                    </div>
                    {backupPolicyLoading && !backupPolicySettings ? (
                      <div className="space-y-3" aria-label={t('common.loading')}><div className="skeleton-line w-1/2" /><div className="skeleton-line w-3/4" /></div>
                    ) : backupPolicySettings && backupPolicyDraft ? (
                      <>
                        <div className="grid gap-4 border-t border-[var(--gym-border)] pt-4 sm:grid-cols-2 sm:items-end">
                          <Checkbox
                            label={<span className="font-semibold">{t('home.backupScheduleToggle')}</span>}
                            checked={backupPolicyDraft.dailyEnabled}
                            disabled={!canManageBackup || backupPolicySaving}
                            onChange={(event) => { const dailyEnabled = event.currentTarget.checked; setBackupPolicyDraft((current) => current ? { ...current, dailyEnabled } : current); }}
                          />
                          <Field label={t('home.backupScheduleTime')} htmlFor="backup-daily-time">
                            <TextInput
                              id="backup-daily-time"
                              type="time"
                              value={backupPolicyDraft.dailyTime}
                              disabled={!canManageBackup || backupPolicySaving || !backupPolicyDraft.dailyEnabled}
                              onChange={(event) => { const dailyTime = event.currentTarget.value; setBackupPolicyDraft((current) => current ? { ...current, dailyTime } : current); }}
                            />
                          </Field>
                        </div>
                        <p className="rounded-xl bg-[var(--gym-surface-alt)] px-3 py-2 text-sm leading-relaxed text-[var(--gym-text-muted)]">{t('home.backupScheduleTimezone', { timezone: info.defaults.timezone })}</p>
                        <div className="grid gap-3 border-t border-[var(--gym-border)] pt-4 sm:grid-cols-2">
                          <div className="min-w-0 space-y-1">
                            <div className="text-sm font-semibold">{t('home.backupDestination')}</div>
                            <bdi dir="ltr" className="block break-all font-mono text-sm text-[var(--gym-text-muted)]">{info.defaultBackupDir}</bdi>
                          </div>
                          <div className="space-y-1">
                            <div className="text-sm font-semibold">{t('home.backupLastScheduled')}</div>
                            {backupPolicySettings.lastScheduledBackup ? (
                              <div className="flex flex-wrap items-center gap-2 text-sm">
                                <Badge dot tone={backupPolicySettings.lastScheduledBackup.status === 'verified' ? 'success' : backupPolicySettings.lastScheduledBackup.status === 'failed' || backupPolicySettings.lastScheduledBackup.status === 'corrupted' ? 'danger' : 'warning'}>
                                  {t(`home.backupStatus.${backupPolicySettings.lastScheduledBackup.status}` as MessageKey)}
                                </Badge>
                                <bdi dir="auto" className="font-mono font-semibold">{fmt(backupPolicySettings.lastScheduledBackup.completedAt)}</bdi>
                              </div>
                            ) : <span className="text-sm text-[var(--gym-text-muted)]">{t('home.backupNeverScheduled')}</span>}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--gym-border)] pt-4">
                          <p className="text-sm text-[var(--gym-text-muted)]">{canManageBackup ? t('home.backupSchedulePermission') : t('home.backupSettingsReadOnly')}</p>
                          <div className="flex flex-wrap gap-2">
                            <Button type="button" variant="outline" size="sm" loading={backupPolicyLoading} onClick={() => void loadBackupPolicy()}>
                              <RefreshCw aria-hidden="true" className="size-4" /><span>{t('common.refresh')}</span>
                            </Button>
                            {canManageBackup ? <Button type="button" size="sm" loading={backupPolicySaving} disabled={!backupPolicyDirty || backupPolicyLoading} onClick={() => void saveBackupPolicy()}>
                              <Check aria-hidden="true" className="size-4" /><span>{t('home.backupScheduleSave')}</span>
                            </Button> : null}
                          </div>
                        </div>
                      </>
                    ) : null}
                  </Card> : null}
                  {settingsTab === 'design' ? <>
                    <Card className="space-y-4 p-4 sm:p-5">
                      <div className="flex items-center gap-2"><span className="icon-tile size-8"><Palette aria-hidden="true" className="size-4" /></span><h3 className="text-sm font-bold">{t('home.personalization')}</h3></div>
                      <Field label={t('setup.theme')} htmlFor="workspace-theme">
                        <SelectInput id="workspace-theme" value={themeKey} onChange={(event) => setThemeKey(event.target.value)}>
                          {info.catalogs.themes.map((theme) => <option key={theme.key} value={theme.key}>{locale === 'ar' ? theme.nameAr : theme.name}</option>)}
                        </SelectInput>
                      </Field>
                      <Field label={t('setup.density')} htmlFor="workspace-density">
                        <SelectInput id="workspace-density" value={density} onChange={(event) => setDensity(event.target.value as DensityKey)}>
                          <option value="compact">{t('setup.density.compact')}</option>
                          <option value="comfortable">{t('setup.density.comfortable')}</option>
                          <option value="spacious">{t('setup.density.spacious')}</option>
                        </SelectInput>
                      </Field>
                      <Checkbox
                        framed
                        checked={mouseEffectsEnabled}
                        label={t('home.mouseEffects')}
                        description={t('home.mouseEffectsHint')}
                        onChange={(event) => setMouseEffectsEnabled(event.currentTarget.checked)}
                      />
                    </Card>
                  </> : null}

                  {settingsTab === 'profile' ? <Card className="space-y-4 p-4 sm:p-5">
                    <div className="flex items-center gap-2"><span className="icon-tile size-8"><Building2 aria-hidden="true" className="size-4" /></span><div><h3 className="text-sm font-bold">{t('home.clubProfile')}</h3><p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('home.clubProfileHint')}</p></div></div>
                    <div className="grid gap-4 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
                      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-[var(--gym-border)] bg-[var(--gym-surface)] p-5 text-center">
                        {clubLogoPreview ? <img src={clubLogoPreview} alt={t('home.clubLogoAlt')} className="size-24 rounded-2xl object-contain" /> : <span className="flex size-24 items-center justify-center rounded-2xl bg-[var(--gym-primary-soft)]"><BrandMark size={60} /></span>}
                        <div className="space-y-1"><div className="text-sm font-bold">{t('home.clubLogo')}</div><p className="max-w-xs text-xs text-[var(--gym-text-muted)]">{t('home.clubLogoHint')}</p></div>
                        <div className="flex flex-wrap justify-center gap-2">
                          <label htmlFor="club-profile-logo" className="gym-button relative inline-flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-[calc(var(--gym-radius-button)-2px)] border border-[var(--gym-border)] px-3 text-sm font-bold hover:bg-[var(--gym-surface-alt)]"><ImagePlus aria-hidden="true" className="size-4" />{t('home.clubLogoChoose')}</label>
                          {clubLogoPreview ? <Button type="button" variant="outline" size="sm" disabled={!canManageProfile || clubProfileSaving} onClick={clearClubLogo}>{t('home.clubLogoRemove')}</Button> : null}
                        </div>
                        <input id="club-profile-logo" className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" disabled={!canManageProfile || clubProfileSaving} onChange={(event) => { saveClubLogo(event.currentTarget.files?.[0]); event.currentTarget.value = ''; }} />
                      </div>
                      <div className="grid content-start gap-3 2xl:grid-cols-2">
                        <Field label={t('home.clubName')} htmlFor="club-profile-name"><TextInput id="club-profile-name" value={clubProfileDraft.name} disabled={!canManageProfile || clubProfileSaving} onChange={(event) => { const name = event.currentTarget.value; setClubProfileDraft((current) => ({ ...current, name })); }} /></Field>
                        <Field label={t('setup.phone')} htmlFor="club-profile-phone"><TextInput id="club-profile-phone" dir="ltr" type="tel" value={clubProfileDraft.phone} disabled={!canManageProfile || clubProfileSaving} onChange={(event) => { const phone = event.currentTarget.value; setClubProfileDraft((current) => ({ ...current, phone })); }} /></Field>
                        <Field label={t('setup.currency')} htmlFor="club-profile-currency"><SelectInput id="club-profile-currency" value={clubProfileDraft.defaultCurrencyCode} disabled={!canManageProfile || clubProfileSaving} onChange={(event) => { const defaultCurrencyCode = event.currentTarget.value; setClubProfileDraft((current) => ({ ...current, defaultCurrencyCode })); }}>{info.catalogs.currencies.filter((currency) => currency.isActive).map((currency) => <option key={currency.code} value={currency.code}>{currency.code} — {locale === 'ar' ? currency.nameAr : currency.nameEn}</option>)}</SelectInput></Field>
                        <Field label={t('home.timeFormat')} htmlFor="club-profile-time-format"><SelectInput id="club-profile-time-format" value={clubProfileDraft.timeFormat} disabled={!canManageProfile || clubProfileSaving} onChange={(event) => { const timeFormat = event.currentTarget.value as ClubProfileSettingsDto['timeFormat']; setClubProfileDraft((current) => ({ ...current, timeFormat })); }}><option value="12h">{t('home.timeFormat12')}</option><option value="24h">{t('home.timeFormat24')}</option></SelectInput></Field>
                        <Field label={t('setup.dateFormat')} htmlFor="club-profile-date-format"><SelectInput id="club-profile-date-format" value={clubProfileDraft.dateFormat} disabled={!canManageProfile || clubProfileSaving} onChange={(event) => { const dateFormat = event.currentTarget.value as ClubProfileSettingsDto['dateFormat']; setClubProfileDraft((current) => ({ ...current, dateFormat })); }}><option value="yyyy-MM-dd">yyyy-MM-dd</option><option value="dd/MM/yyyy">dd/MM/yyyy</option><option value="dd-MM-yyyy">dd-MM-yyyy</option><option value="MM/dd/yyyy">MM/dd/yyyy</option></SelectInput></Field>
                      </div>
                    </div>
                    <section className="space-y-3 rounded-2xl border border-[var(--gym-border)] bg-[var(--gym-surface)] p-4">
                      <div><h4 className="text-sm font-bold">{t('setup.scheduleAndHolidays')}</h4><p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('setup.workingHoursDesc')}</p></div>
                      <div className="grid gap-2">
                        {(['0', '1', '2', '3', '4', '5', '6'] as const).map((dayKey) => {
                          const day = clubProfileDraft.workingHours[dayKey];
                          const dayLabelKey = `setup.day${dayKey}` as MessageKey;
                          return <div key={dayKey} className="grid items-center gap-2 rounded-xl border border-[var(--gym-border)] p-3 sm:grid-cols-[minmax(6rem,0.7fr)_auto_minmax(9rem,1.3fr)]">
                            <span className="text-sm font-semibold">{t(dayLabelKey)}</span>
                            <Checkbox label={t('setup.closed')} checked={day.closed} disabled={!canManageProfile || clubProfileSaving} onChange={(event) => { const closed = event.currentTarget.checked; setClubProfileDraft((current) => ({ ...current, workingHours: { ...current.workingHours, [dayKey]: { ...current.workingHours[dayKey], closed } } })); }} />
                            <div className="grid min-w-0 grid-cols-2 gap-2" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
                              <div className="min-w-0 space-y-1"><span className="block text-[0.6875rem] font-medium text-[var(--gym-text-muted)]">{t('setup.openTime')}</span><TextInput type="time" timeFormat={clubProfileDraft.timeFormat} aria-label={`${t(dayLabelKey)} ${t('setup.openTime')}`} className="min-h-9 w-full min-w-0 px-1 text-xs" value={day.open} disabled={!canManageProfile || clubProfileSaving || day.closed} onChange={(event) => { const open = event.currentTarget.value; setClubProfileDraft((current) => ({ ...current, workingHours: { ...current.workingHours, [dayKey]: { ...current.workingHours[dayKey], open } } })); }} /></div>
                              <div className="min-w-0 space-y-1"><span className="block text-[0.6875rem] font-medium text-[var(--gym-text-muted)]">{t('setup.closeTime')}</span><TextInput type="time" timeFormat={clubProfileDraft.timeFormat} aria-label={`${t(dayLabelKey)} ${t('setup.closeTime')}`} className="min-h-9 w-full min-w-0 px-1 text-xs" value={day.close} disabled={!canManageProfile || clubProfileSaving || day.closed} onChange={(event) => { const close = event.currentTarget.value; setClubProfileDraft((current) => ({ ...current, workingHours: { ...current.workingHours, [dayKey]: { ...current.workingHours[dayKey], close } } })); }} /></div>
                            </div>
                          </div>;
                        })}
                      </div>
                      <Field label={t('setup.holidays')} htmlFor="club-profile-holidays" hint={t('setup.holidaysFormat')}>
                        <TextareaInput id="club-profile-holidays" dir="ltr" rows={2} disabled={!canManageProfile || clubProfileSaving} className="min-h-16 py-2 font-mono text-xs" placeholder="2027-01-07, 2027-04-25" value={clubProfileDraft.holidays.join('\n')} onChange={(event) => { const holidays = event.currentTarget.value.split(/[\\n,]+/).map((date) => date.trim()).filter(Boolean); setClubProfileDraft((current) => ({ ...current, holidays })); }} />
                      </Field>
                    </section>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--gym-border)] pt-3">
                      <p className="text-xs text-[var(--gym-text-muted)]">{canManageProfile ? t('home.clubProfilePermission') : t('home.clubProfileReadOnly')}</p>
                      {canManageProfile ? <Button type="button" size="sm" loading={clubProfileSaving} disabled={!clubProfileDirty} onClick={() => void saveClubProfile()}><Check aria-hidden="true" className="size-4" /><span>{t('home.clubProfileSave')}</span></Button> : null}
                    </div>
                  </Card> : null}

                  {settingsTab === 'language' ? <Card className="space-y-4 p-4 sm:p-5">
                    <div className="flex items-center gap-2"><span className="icon-tile size-8"><Languages aria-hidden="true" className="size-4" /></span><div><h3 className="text-sm font-bold">{t('home.settingsLanguage')}</h3><p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('home.settingsLanguageHint')}</p></div></div>
                    <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--gym-border)] bg-[var(--gym-surface)] p-4"><span className="font-semibold">{t('setup.uiLanguage')}</span><LanguageToggle /></div>
                  </Card> : null}

                  {settingsTab === 'backups' ? <Card className="space-y-4 p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div><div className="flex items-center gap-2"><span className="icon-tile size-8"><ShieldCheck aria-hidden="true" className="size-4" /></span><h3 className="text-sm font-bold">{t('home.settingsSecurityTitle')}</h3></div><p className="mt-2 text-sm text-[var(--gym-text-muted)]">{t('home.settingsSecurityHint')}</p></div>
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={() => setActiveSection('backups')}><Archive aria-hidden="true" className="size-4" /><span>{t('home.backupCard')}</span></Button>
                        <Button type="button" variant="outline" size="sm" onClick={() => setActiveSection('session')}><ShieldCheck aria-hidden="true" className="size-4" /><span>{t('home.sessionCard')}</span></Button>
                      </div>
                    </div>
                  </Card> : null}

                  {settingsTab === 'design' ? <Card className="space-y-4 p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-center gap-2"><span className="icon-tile size-8"><Type aria-hidden="true" className="size-4" /></span><div><h3 className="text-sm font-bold">{t('home.typography')}</h3><p className="mt-1 text-xs text-[var(--gym-text-muted)]">{t('home.typographyHint')}</p></div></div>
                      <Button type="button" size="sm" variant="outline" onClick={resetTypography}>{t('home.typographyReset')}</Button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      <Field label={t('home.fontArabic')} htmlFor="font-arabic"><SelectInput id="font-arabic" value={typography.arabicFont} onChange={(event) => setTypography('arabicFont', event.currentTarget.value as 'cairo' | 'tajawal' | 'almarai' | 'noto-sans-arabic' | 'system')}><option value="cairo">Cairo</option><option value="tajawal">Tajawal</option><option value="almarai">Almarai</option><option value="noto-sans-arabic">Noto Sans Arabic</option><option value="system">{t('home.fontSystem')}</option></SelectInput></Field>
                      <Field label={t('home.fontEnglish')} htmlFor="font-english"><SelectInput id="font-english" value={typography.englishFont} onChange={(event) => setTypography('englishFont', event.currentTarget.value as 'inter' | 'roboto' | 'manrope' | 'lato' | 'cairo' | 'system')}><option value="inter">Inter</option><option value="roboto">Roboto</option><option value="manrope">Manrope</option><option value="lato">Lato</option><option value="cairo">Cairo</option><option value="system">{t('home.fontSystem')}</option></SelectInput></Field>
                      <Field label={t('home.fontNumbers')} htmlFor="font-numbers"><SelectInput id="font-numbers" value={typography.numericFont} onChange={(event) => setTypography('numericFont', event.currentTarget.value as 'inter' | 'roboto' | 'manrope' | 'roboto-mono' | 'ibm-plex-mono' | 'system')}><option value="inter">Inter</option><option value="roboto">Roboto</option><option value="manrope">Manrope</option><option value="roboto-mono">Roboto Mono</option><option value="ibm-plex-mono">IBM Plex Mono</option><option value="system">{t('home.fontSystem')}</option></SelectInput></Field>
                      <Field label={t('home.digitStyle')} htmlFor="digit-style"><SelectInput id="digit-style" value={typography.digitStyle} onChange={(event) => setTypography('digitStyle', event.currentTarget.value as 'arabic' | 'english')}><option value="english">{t('home.digitStyle.english')}</option><option value="arabic">{t('home.digitStyle.arabic')}</option></SelectInput></Field>
                      <Field label={<span className="flex items-center justify-between gap-2"><span>{t('home.fontSizeLarge')}</span><bdi dir="ltr" className="font-mono tabular-nums">{typography.fontSizeLargePx}px</bdi></span>} htmlFor="font-size-large"><input id="font-size-large" type="range" min="16" max="24" step="1" value={typography.fontSizeLargePx} onChange={(event) => setTypography('fontSizeLargePx', Number(event.currentTarget.value))} className="h-11 w-full cursor-pointer accent-[var(--gym-primary)]" aria-valuetext={`${typography.fontSizeLargePx} px`} /></Field>
                      <Field label={<span className="flex items-center justify-between gap-2"><span>{t('home.fontSizeSmall')}</span><bdi dir="ltr" className="font-mono tabular-nums">{typography.fontSizeSmallPx}px</bdi></span>} htmlFor="font-size-small"><input id="font-size-small" type="range" min="12" max="15" step="1" value={typography.fontSizeSmallPx} onChange={(event) => setTypography('fontSizeSmallPx', Number(event.currentTarget.value))} className="h-11 w-full cursor-pointer accent-[var(--gym-primary)]" aria-valuetext={`${typography.fontSizeSmallPx} px`} /></Field>
                      <Field label={t('home.lineHeight')} htmlFor="line-height"><SelectInput id="line-height" value={typography.lineHeight} onChange={(event) => setTypography('lineHeight', event.currentTarget.value as 'compact' | 'comfortable' | 'relaxed')}><option value="compact">{t('home.lineHeight.compact')}</option><option value="comfortable">{t('home.lineHeight.comfortable')}</option><option value="relaxed">{t('home.lineHeight.relaxed')}</option></SelectInput></Field>
                      <Field label={t('home.tableStyle')} htmlFor="table-style"><SelectInput id="table-style" value={typography.tableStyle} onChange={(event) => setTypography('tableStyle', event.currentTarget.value as 'plain' | 'striped' | 'grid')}><option value="plain">{t('home.tableStyle.plain')}</option><option value="striped">{t('home.tableStyle.striped')}</option><option value="grid">{t('home.tableStyle.grid')}</option></SelectInput></Field>
                      <Field label={t('home.tableAlign')} htmlFor="table-align"><SelectInput id="table-align" value={typography.tableAlign} onChange={(event) => setTypography('tableAlign', event.currentTarget.value as 'start' | 'center')}><option value="start">{t('home.tableAlign.start')}</option><option value="center">{t('home.tableAlign.center')}</option></SelectInput></Field>
                    </div>
                    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                      <div className="soft-panel space-y-2 p-4" aria-label={t('home.typographyPreview')}>
                        <div className="text-[0.75rem] font-bold text-[var(--gym-text-muted)]">{t('home.typographyPreview')}</div>
                        <p lang="ar" dir="rtl" className="text-base font-bold">{t('home.previewArabic')}</p>
                        <p lang="en" dir="ltr" className="text-sm">{t('home.previewEnglish')}</p>
                        <bdi dir="ltr" className="font-mono tabular-nums text-sm font-semibold">0123456789 · ١٢٣٤٥٦٧٨٩٠ · 12/10/2026</bdi>
                      </div>
                      <div className="soft-panel overflow-hidden" aria-label={t('home.tablePreview')}>
                        <div className="border-b border-[var(--gym-border)] px-3 py-2 text-[0.75rem] font-bold text-[var(--gym-text-muted)]">{t('home.tablePreview')}</div>
                        <table className="w-full text-xs"><thead><tr><th className="px-3 py-2">{t('members.member')}</th><th className="px-3 py-2">{t('home.dashboardActiveMemberships')}</th><th className="px-3 py-2">{t('members.joinDate')}</th></tr></thead><tbody><tr className="data-row"><td className="px-3 py-2">{locale === 'ar' ? 'أحمد محمد' : 'Ahmed Mohamed'}</td><td className="px-3 py-2 tabular-nums">24</td><td className="px-3 py-2 font-mono">{formatDigits('2026-12-10', digitStyle)}</td></tr><tr className="data-row"><td className="px-3 py-2">{locale === 'ar' ? 'سارة علي' : 'Sara Ali'}</td><td className="px-3 py-2 tabular-nums">18</td><td className="px-3 py-2 font-mono">{formatDigits('2026-12-09', digitStyle)}</td></tr></tbody></table>
                      </div>
                    </div>
                  </Card> : null}
                  </div>
                </div>
              </section>
            ) : null}
          </div>
        </main>

        {bulkActionDialogView}

        <aside dir={locale === 'ar' ? 'rtl' : 'ltr'} className="order-first flex min-h-0 flex-col border-b border-[var(--gym-border)] bg-[var(--gym-sidebar-bg)] text-[var(--gym-sidebar-text)] min-[680px]:order-none min-[680px]:sticky min-[680px]:top-0 min-[680px]:h-screen min-[680px]:border-b-0 min-[680px]:border-s">
          <div className="relative flex min-h-[76px] items-center justify-center border-b border-[var(--gym-sidebar-border)] px-3 py-3 sm:px-4 sm:py-4">
            <div className="flex min-w-0 flex-col items-center justify-center gap-2 text-center">
              {clubLogoPreview ? <img src={clubLogoPreview} alt="" aria-hidden="true" className="size-[38px] shrink-0 rounded-xl object-contain" /> : <BrandMark size={38} />}
              {!sidebarCollapsed ? <div className="max-w-full break-words text-center text-sm font-extrabold tracking-wide text-[var(--gym-primary)]">{gymDisplayName}</div> : null}
            </div>
            <Button type="button" variant="ghost" size="sm" className="absolute end-3 top-3 hidden shrink-0 px-2 text-[var(--gym-sidebar-muted)] hover:bg-white/10 hover:text-white min-[680px]:inline-flex" aria-label={sidebarCollapsed ? t('home.expandSidebar') : t('home.collapseSidebar')} title={sidebarCollapsed ? t('home.expandSidebar') : t('home.collapseSidebar')} onClick={() => setSidebarCollapsed((value) => !value)}>
              {sidebarCollapsed ? <PanelRightOpen aria-hidden="true" className="size-4" /> : <PanelRightClose aria-hidden="true" className="size-4" />}
            </Button>
          </div>

          <nav aria-label={t('home.activeSections')} className={cn('flex gap-1.5 overflow-x-auto p-3 min-[680px]:flex-1 min-[680px]:flex-col min-[680px]:gap-3 min-[680px]:overflow-x-hidden min-[680px]:overflow-y-auto', sidebarCollapsed && 'min-[680px]:px-2')}>
            {WORKSPACE_NAV_GROUPS.map((group) => (
              <section key={group.labelKey} className="min-w-max min-[680px]:w-full min-[680px]:min-w-0">
                <h2 className={cn('hidden px-2 pb-1 pt-3 text-xs font-bold tracking-wide text-[var(--gym-sidebar-muted)] min-[680px]:block', sidebarCollapsed && 'min-[680px]:sr-only')}>
                  {t(group.labelKey)}
                </h2>
                <div className="flex gap-1.5 min-[680px]:w-full min-[680px]:flex-col">
                  {group.items.map(({ route, number, labelKey, icon: Icon, available }) => {
                    const label = t(labelKey);
                    const active = route === activeSection;
                    const itemClass = cn(
                      'gym-nav-item group flex shrink-0 items-center gap-3 rounded-xl border px-3 py-2.5 text-start text-sm font-bold transition-[background,color,border-color] duration-150 focus-visible:outline-offset-[-2px] min-[680px]:w-full min-[680px]:min-w-0 min-[680px]:shrink',
                      active ? 'border-[rgb(var(--gym-primary-rgb)/0.16)] bg-[var(--gym-sidebar-active-bg)] text-[var(--gym-sidebar-active-text)]' : 'border-transparent text-[var(--gym-sidebar-muted)]',
                      available && 'hover:border-white/5 hover:bg-white/[0.06] hover:text-[var(--gym-sidebar-text)]',
                      !available && 'cursor-default opacity-45',
                      sidebarCollapsed && 'min-[680px]:justify-center min-[680px]:px-0',
                    );
                    const contents = (
                      <>
                        {number ? <span className={cn('w-5 shrink-0 text-xs font-mono font-bold opacity-80', sidebarCollapsed && 'min-[680px]:hidden')}>{number}</span> : null}
                        <Icon aria-hidden="true" className={cn('size-[18px] shrink-0 transition-colors', active && 'text-[var(--gym-primary)]')} />
                        <span className={cn('min-w-0 flex-1 whitespace-nowrap min-[680px]:whitespace-normal min-[680px]:break-words', sidebarCollapsed && 'min-[680px]:hidden')}>{label}</span>
                        {!available ? <span className={cn('ms-auto rounded-full bg-white/5 px-1.5 py-0.5 text-xs font-semibold text-[var(--gym-sidebar-muted)]', sidebarCollapsed && 'min-[680px]:hidden')}>{t('home.comingSoon')}</span> : null}
                        {active ? <span className={cn('ms-auto size-1.5 rounded-full bg-[var(--gym-primary)]', sidebarCollapsed && 'min-[680px]:hidden')} /> : null}
                      </>
                    );
                    return available && route ? (
                      <button key={labelKey} type="button" aria-label={label} aria-current={active ? 'page' : undefined} title={sidebarCollapsed ? label : undefined} onClick={() => setActiveSection(route)} className={itemClass}>
                        {contents}
                      </button>
                    ) : (
                      <div key={labelKey} aria-disabled="true" title={`${label} · ${t('home.comingSoon')}`} className={itemClass}>
                        {contents}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-3 border-t border-[var(--gym-sidebar-border)] p-3 min-[680px]:flex-col min-[680px]:items-stretch min-[680px]:p-4">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--gym-primary)] text-sm font-extrabold text-[var(--gym-primary-foreground)]">{initialsOf(auth.user.displayName)}</span>
            <div className={cn('min-w-0 flex-1 min-[680px]:block', sidebarCollapsed && 'min-[680px]:hidden')}>
              <div className="break-words text-sm font-bold text-[var(--gym-sidebar-text)]">{auth.user.displayName}</div>
              <div className="mt-0.5 whitespace-normal break-words text-xs font-medium text-[var(--gym-sidebar-muted)]">{roleLabel} · <bdi dir="ltr" className="break-all">{auth.user.username}</bdi></div>
              <span className="sr-only">{auth.user.roleKey === 'owner' ? t('home.ownerAllPermissions') : t('home.permissionCount', { count: auth.user.permissions.length })}</span>
            </div>
            {showSessionControls ? (
              <div className={cn('ms-auto flex items-center gap-1 min-[680px]:ms-0', sidebarCollapsed && 'min-[680px]:flex-col min-[680px]:pt-1')}>
                <Button type="button" variant="ghost" size="sm" className="px-2 text-[var(--gym-sidebar-muted)] hover:bg-white/10 hover:text-white" aria-label={t('home.lock')} title={t('home.lock')} onClick={() => void lockNow()}><LockKeyhole aria-hidden="true" className="size-4" /><span className={cn('sr-only', !sidebarCollapsed && 'min-[680px]:not-sr-only')}>{t('home.lock')}</span></Button>
                <Button type="button" variant="ghost" size="sm" className="px-2 text-[var(--gym-sidebar-muted)] hover:bg-white/10 hover:text-[var(--gym-danger)]" aria-label={t('home.logout')} title={t('home.logout')} onClick={() => void logoutNow()}><LogOut aria-hidden="true" className="size-4 rtl-flip" /><span className={cn('sr-only', !sidebarCollapsed && 'min-[680px]:not-sr-only')}>{t('home.logout')}</span></Button>
              </div>
            ) : null}
          </div>
        </aside>
      </div>
    </div>
  );
}
