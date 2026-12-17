import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BUILT_IN_THEMES } from '@shared/design-tokens';
import { fail, ok } from '@shared/errors';
import type { AuthResultDto, BackupRecordDto, BootstrapInfoDto, ClubProfileSettingsDto, GymBridge, MemberCodeMode, MemberDto, MemberProfileDto, MembershipDto, MembershipPlanDto, AttendanceEntryDto, TrainerDto, PTPackageDto, PTSessionDto, GroupClassDto, ClassScheduleDto, ClassBookingDto } from '@shared/ipc/contracts';
import {
  BrandLockup,
  BrandMark,
  Button,
  Checkbox,
  Field,
  LanguageToggle,
  PasswordChecklist,
  PasswordStrengthBar,
  SelectInput,
  TextInput,
} from '@renderer/components/ui';
import { FirstRunWizard } from '@renderer/features/setup/FirstRunWizard';
import { StepAppearance } from '@renderer/features/setup/steps/StepAppearance';
import { WorkspaceHome } from '@renderer/features/home/WorkspaceHome';
import { I18nProvider } from '@renderer/i18n/I18nProvider';
import { ThemeProvider } from '@renderer/theme/ThemeProvider';

function makeInfo(completed: boolean): BootstrapInfoDto {
  return {
    appVersion: '1.0.0-test',
    platform: 'browser-preview',
    gymName: 'نادي القوة',
    gymNameEn: 'Strength Club',
    clubProfile: {
      name: 'نادي القوة', nameEn: 'Strength Club', legalName: null, logoRelativePath: null,
      address: '', city: null, country: 'EG', phone: '+201000000000', phoneAlt: null, email: null,
      website: null, taxRegistrationNo: null, commercialRegistrationNo: null, defaultCurrencyCode: 'EGP',
      timezone: 'Africa/Cairo', timeFormat: '12h', dateFormat: 'yyyy-MM-dd', numberFormat: 'latn', weekStartsOn: 6,
      workingHours: Object.fromEntries(Array.from({ length: 7 }, (_, day) => [String(day), { closed: false, open: '08:00', close: '23:00' }])) as ClubProfileSettingsDto['workingHours'],
      holidays: [], contactLinks: {},
    },
    setup: {
      setupCompleted: completed,
      setupCompletedAt: completed ? '2026-12-09T20:00:00.000Z' : null,
      hasOwner: completed,
      pendingFirstBackup: false,
      nextStep: completed ? 5 : 1,
      database: { currentVersion: 9, latestVersion: 9, upToDate: true, integrityOk: true, foreignKeysOk: true },
      firstVerifiedBackupId: completed ? 'b-1' : null,
    },
    defaultBackupDir: '/backups',
    defaults: { currencyCode: 'EGP', timezone: 'Africa/Cairo', dateFormat: 'yyyy-MM-dd', locale: 'ar', themeKey: 'dark-professional', density: 'comfortable' },
    catalogs: {
      currencies: [{ code: 'EGP', nameAr: 'جنيه مصري', nameEn: 'Egyptian Pound', symbol: 'EGP', symbolAr: 'ج.م', fractionDigits: 2, isBase: true, isActive: true }],
      paymentMethods: [],
      incomeCategories: [],
      expenseCategories: [],
      themes: BUILT_IN_THEMES.map((t) => ({ key: t.key, name: t.name, nameAr: t.nameAr, mode: t.mode, isDefault: t.key === 'dark-professional' })),
    },
  };
}

const BACKUPS: BackupRecordDto[] = [
  {
    id: 'b-2', fileName: 'gym-backup-manual.sqlite', filePath: '/backups/gym-backup-manual.sqlite', directory: '/backups',
    triggerType: 'manual', status: 'verified', sizeBytes: 2_048_000, sha256: 'b'.repeat(64), dbSchemaVersion: 3,
    integrityOk: true, foreignKeysOk: true, isPinned: true, verifiedAt: '2026-12-09T21:00:00.000Z',
    completedAt: '2026-12-09T21:00:00.000Z', errorSafe: null, existsOnDisk: true,
  },
  {
    id: 'b-1', fileName: 'gym-backup-first.sqlite', filePath: '/backups/gym-backup-first.sqlite', directory: '/backups',
    triggerType: 'first_run', status: 'verified', sizeBytes: 1_800_000, sha256: 'a'.repeat(64), dbSchemaVersion: 3,
    integrityOk: true, foreignKeysOk: true, isPinned: false, verifiedAt: '2026-12-09T20:00:00.000Z',
    completedAt: '2026-12-09T20:00:00.000Z', errorSafe: null, existsOnDisk: true,
  },
];

function makeAuth(): AuthResultDto {
  return {
    token: 'tok-design-system',
    session: {
      id: 'sess-design-1', createdAt: '2026-12-09T20:30:00.000Z', lastActivityAt: '2026-12-09T20:30:00.000Z',
      idleExpiresAt: '2026-12-09T20:50:00.000Z', expiresAt: '2026-12-10T08:30:00.000Z', persistent: false, locked: false,
    },
    user: { id: 'u-1', username: 'gym.owner', displayName: 'مالك النادي', roleKey: 'owner', roleNameAr: 'المالك', roleNameEn: 'Owner', permissions: ['members:view', 'members:update', 'members:archive', 'memberships:view', 'attendance:view', 'finance:view', 'reports:view', 'trainers:update', 'trainers:archive', 'attendance:update', 'pt:update', 'pt:cancel'], mustChangePassword: false },
  };
}

describe('Modern design system primitives & shell integrity', () => {
  it('keeps accessible names exact with aside badges, hides decorative icons, and toggles real controls', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <div>
            <BrandLockup title="نظام إدارة الجيم" subtitle="محلي" />
            <BrandMark />
            <LanguageToggle />
            <Field label="الاسم بالإنجليزية" htmlFor="ds-name" optionalBadge="اختياري">
              <TextInput id="ds-name" />
            </Field>
            <Field label="هاتف النادي" htmlFor="ds-phone" required labelAside={<span>hint-icon</span>} error="رقم غير صالح">
              <TextInput id="ds-phone" aria-invalid="true" />
            </Field>
            <Checkbox framed label="تثبيت النسخة ضد التهذيب" defaultChecked={false} />
            <SelectInput aria-label="كثافة العرض" defaultValue="comfortable">
              <option value="compact">مدمجة</option>
              <option value="comfortable">مريحة</option>
              <option value="spacious">كثافة عرض مريحة وواضحة مع مساحة أكبر للنصوص الطويلة</option>
            </SelectInput>
          </div>
        </ThemeProvider>
      </I18nProvider>,
    );

    // Optional/aside affordances live outside <label>: accessible name stays exact.
    expect(screen.getByLabelText('الاسم بالإنجليزية')).toBeInTheDocument();
    expect(screen.getByText('اختياري')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('رقم غير صالح');

    const pin = screen.getByRole('checkbox', { name: 'تثبيت النسخة ضد التهذيب' });
    expect(pin).toHaveClass('gym-checkbox');
    await user.click(pin);
    expect(pin).toBeChecked();

    await user.click(screen.getByRole('combobox', { name: 'كثافة العرض' }));
    expect(screen.getByRole('listbox', { name: 'كثافة العرض' })).toBeInTheDocument();
    const longDensityLabel = 'كثافة عرض مريحة وواضحة مع مساحة أكبر للنصوص الطويلة';
    const longDensityOption = screen.getByRole('option', { name: longDensityLabel });
    expect(longDensityOption.querySelector('span')).not.toHaveClass('truncate');
    await user.click(longDensityOption);
    const densitySelect = screen.getByRole('combobox', { name: 'كثافة العرض' });
    expect(densitySelect).toHaveTextContent(longDensityLabel);
    expect(densitySelect.querySelector('span')).not.toHaveClass('truncate');
    await user.click(densitySelect);
    await user.click(screen.getByRole('option', { name: 'مدمجة' }));
    expect(densitySelect).toHaveAttribute('aria-valuetext', 'مدمجة');
    expect(container.querySelector('select.gym-select-native')).toHaveStyle({ display: 'none' });
    await waitFor(() => expect(densitySelect).toHaveFocus());
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(densitySelect).toHaveAttribute('aria-valuetext', 'مريحة');

    await user.click(screen.getByRole('button', { name: 'English' }));
    expect(document.documentElement.dir).toBe('ltr');
    expect(screen.getByRole('button', { name: 'العربية' })).toBeInTheDocument();
  });

  it('adds text search to every dropdown and filters options as you type', async () => {
    const user = userEvent.setup();
    render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <Field label="وسيلة الدفع" htmlFor="searchable-payment-method">
            <SelectInput id="searchable-payment-method" defaultValue="cash">
              <option value="cash">نقدي</option>
              <option value="wallet">محفظة إلكترونية</option>
              <option value="instapay">إنستاباي</option>
            </SelectInput>
          </Field>
        </ThemeProvider>
      </I18nProvider>,
    );
    await user.click(screen.getByRole('combobox', { name: 'وسيلة الدفع' }));
    const search = screen.getByRole('searchbox', { name: 'بحث في الخيارات' });
    await user.type(search, 'إنستا');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await user.click(screen.getByRole('option', { name: 'إنستاباي' }));
    expect(screen.getByRole('combobox', { name: 'وسيلة الدفع' })).toHaveAttribute('aria-valuetext', 'إنستاباي');
  });

  it('shows only simple password length and matching-confirmation requirements', () => {
    function Probe() {
      return (
        <I18nProvider initialLocale="ar">
          <PasswordStrengthBar password="N7!kQ9-vR2-mX4" confirm="N7!kQ9-vR2-mX4" />
          <PasswordChecklist password="N7!kQ9-vR2-mX4" confirm="N7!kQ9-vR2-mX4" />
          <Button loading>حفظ</Button>
        </I18nProvider>
      );
    }
    render(<Probe />);
    const list = screen.getByRole('list', { name: 'شروط كلمة المرور' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    for (const item of items) expect(item.className).toContain('success-soft');
    const busyBtn = screen.getByRole('button', { name: /حفظ/ });
    expect(busyBtn).toBeDisabled();
    expect(busyBtn).toHaveAttribute('aria-busy', 'true');
    expect(busyBtn).toHaveClass('text-[length:var(--gym-font-size)]', 'font-bold');
  });

  it('renders a single wizard stepper & single step h2 (no duplicate hidden mobile/desktop controls)', () => {
    window.gym = { platform: 'browser-preview', invoke: vi.fn(), onEvent: () => () => undefined } as unknown as GymBridge;
    const { container } = render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <FirstRunWizard info={makeInfo(false)} onCompleted={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );
    const lists = screen.getAllByRole('list', { name: 'الإعداد الأول للنظام' });
    expect(lists).toHaveLength(1);
    const stepButtons = within(lists[0]!).getAllByRole('button');
    expect(stepButtons).toHaveLength(5);
    expect(stepButtons.filter((b) => b.getAttribute('aria-current') === 'step')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'التالي' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'English' })).toHaveLength(1);
    expect(container.querySelectorAll('h2')).toHaveLength(1);
  });

  it('shares the saved mouse-effects preference with the first-run appearance step', async () => {
    window.localStorage.removeItem('gym.ui-mouse-effects.v1');
    const user = userEvent.setup();
    const info = makeInfo(false);
    render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <StepAppearance themes={info.catalogs.themes} />
        </ThemeProvider>
      </I18nProvider>,
    );
    const toggle = screen.getByRole('checkbox', { name: /تأثيرات الماوس/ });
    expect(toggle).toBeChecked();
    await user.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(window.localStorage.getItem('gym.ui-mouse-effects.v1')).toBe('false');
  });

  it('shows a focused dashboard and switches among real workspace sections from the sidebar', async () => {
    window.localStorage.removeItem('gym.ui-mouse-effects.v1');
    const user = userEvent.setup();
    const memberRecords: MemberDto[] = [];
    const plans: MembershipPlanDto[] = [{ id: 'plan-ui-default', code: 'DEFAULT', name: 'اشتراك تجريبي', nameEn: 'Test membership', kind: 'monthly', durationDays: null, durationMonths: 1, visitCount: null, priceMinor: 50000, currencyCode: 'EGP', taxRateBps: 0, maxFreezeDays: 30, maxFreezesPerTerm: 1, minFreezeDays: 1, isActive: true }];
    const subscriptions: MembershipDto[] = [];
    const attendanceEntries: AttendanceEntryDto[] = [];
    const trainerRecords: TrainerDto[] = [];
    const ptPackages: PTPackageDto[] = [];
    const ptSessions: PTSessionDto[] = [];
    const classRecords: GroupClassDto[] = [];
    const classScheduleRecords: ClassScheduleDto[] = [];
    const classBookingRecords: ClassBookingDto[] = [];
    let backupPolicyMock = { dailyEnabled: true, dailyTime: '23:30', lastScheduledBackup: null };
    let memberCodeModeMock: MemberCodeMode = 'barcode';
    let memberCodeSettingsUpdateUnavailable = false;
    let clubProfileMock: Record<string, unknown> = {
      name: 'نادي القوة', nameEn: 'Strength Club', legalName: null, logoRelativePath: null, address: '', city: null,
      country: 'EG', phone: '+201000000000', phoneAlt: null, email: null, website: null, taxRegistrationNo: null,
      commercialRegistrationNo: null, defaultCurrencyCode: 'EGP', timezone: 'Africa/Cairo', timeFormat: '12h', dateFormat: 'yyyy-MM-dd',
      numberFormat: 'latn', weekStartsOn: 6,
      workingHours: Object.fromEntries(Array.from({ length: 7 }, (_, day) => [String(day), { closed: false, open: '08:00', close: '23:00' }])),
      holidays: [], contactLinks: {},
    };
    const invokeMock = vi.fn(async (cmd: string, payload?: Record<string, unknown>) => {
        if (cmd === 'backups.list') return ok(BACKUPS);
        if (cmd === 'settings.dataManagement.execute') return ok({ action: payload?.['action'] as 'customers', affectedMembers: 1, attachmentFilesRemoved: 0, attachmentFileCleanupFailures: 0, attachmentArchiveName: null, backupFileName: 'safety.sqlite', restartRequired: false });
        if (cmd === 'members.codeSettings.get') return ok({ mode: memberCodeModeMock });
        if (cmd === 'members.codeSettings.update') {
          if (memberCodeSettingsUpdateUnavailable) return fail({ code: 'UNKNOWN_COMMAND', message: 'IPC command "members.codeSettings.update" is not in the application allowlist.' });
          memberCodeModeMock = payload?.['mode'] as MemberCodeMode;
          return ok({ mode: memberCodeModeMock });
        }
        if (cmd === 'backups.policy.get') return ok(backupPolicyMock);
        if (cmd === 'backups.policy.update') {
          backupPolicyMock = { ...backupPolicyMock, dailyEnabled: Boolean(payload?.['dailyEnabled']), dailyTime: String(payload?.['dailyTime']) };
          return ok(backupPolicyMock);
        }
        if (cmd === 'club.profile.update') {
          clubProfileMock = {
            ...clubProfileMock,
            name: String(payload?.['name']),
            phone: String(payload?.['phone']),
            logoRelativePath: String(payload?.['logoRelativePath'] ?? '') || null,
            defaultCurrencyCode: String(payload?.['defaultCurrencyCode']),
            timeFormat: String(payload?.['timeFormat']), dateFormat: String(payload?.['dateFormat']),
            workingHours: payload?.['workingHours'], holidays: payload?.['holidays'],
          };
          return ok(clubProfileMock);
        }
        if (cmd === 'members.list') return ok({ rows: [...memberRecords], total: memberRecords.length, limit: 100, offset: 0 });
        if (cmd === 'members.profile') {
          const member = memberRecords.find((row) => row.id === payload?.['id']) ?? memberRecords[0]!;
          const membershipsForMember = subscriptions.filter((row) => row.memberId === member.id);
          const attendanceForMember = attendanceEntries.filter((row) => row.memberId === member.id);
          const offset = Number(payload?.['attendanceOffset'] ?? 0); const limit = Number(payload?.['attendanceLimit'] ?? 50);
          const profile: MemberProfileDto = {
            member, today: '2026-12-10', memberships: membershipsForMember, membershipEvents: [], freezes: [],
            attendance: { rows: attendanceForMember.slice(offset, offset + limit), total: attendanceForMember.length, offset, limit },
            attendanceSummary: { checkIns: attendanceForMember.length, attendedDays: new Set(attendanceForMember.map((row) => row.businessDate)).size, totalMinutes: attendanceForMember.reduce((sum, row) => sum + (row.durationMinutes ?? 0), 0), firstCheckInAt: attendanceForMember[0]?.checkInAt ?? null, lastCheckInAt: attendanceForMember[0]?.checkInAt ?? null, classNoShows: 0, ptNoShows: 0, classAttendance: 0, recordedNoShowDays: 0 },
            currentMembershipAttendance: membershipsForMember[0] ? { membershipId: membershipsForMember[0].id, startDate: membershipsForMember[0].startDate, endDate: membershipsForMember[0].endDate, attendedDays: new Set(attendanceForMember.filter((row) => row.businessDate >= membershipsForMember[0]!.startDate && row.businessDate <= membershipsForMember[0]!.endDate).map((row) => row.businessDate)).size, recordedNoShowDays: 0 } : null,
            financeTotals: [{ currencyCode: 'EGP', invoicedMinor: 25000, paidMinor: 0, outstandingMinor: 25000 }], invoices: [], payments: [], ptPackages: [], ptSessions: [],
            permissions: { memberships: true, attendance: true, finance: true, coaching: true, classes: true, pt: true },
          };
          return ok(profile);
        }
        if (cmd === 'members.delete') {
          const index = memberRecords.findIndex((member) => member.id === payload?.['id']);
          if (index >= 0) memberRecords.splice(index, 1);
          return ok({ deleted: true });
        }
        if (cmd === 'classes.list') return ok([...classRecords]);
        if (cmd === 'classes.schedules.list') return ok([...classScheduleRecords]);
        if (cmd === 'classes.create') {
          const fields = payload as { code: string; name: string; durationMinutes: number; capacity: number; dropInPriceMinor: number };
          const record: GroupClassDto = { id: 'class-ui', code: fields.code, name: fields.name, nameEn: null, durationMinutes: fields.durationMinutes, capacity: fields.capacity, dropInPriceMinor: fields.dropInPriceMinor, isActive: true };
          classRecords.push(record); return ok(record);
        }
        if (cmd === 'classes.schedule') {
          const fields = payload as { classId: string; trainerId: string; startAt: string };
          const cls = classRecords[0]!; const trainer = trainerRecords[0]!;
          const record: ClassScheduleDto = { id: 'class-schedule-ui', classId: cls.id, className: cls.name, trainerId: fields.trainerId, trainerName: trainer.fullName, startAt: fields.startAt, endAt: new Date(new Date(fields.startAt).getTime() + cls.durationMinutes * 60000).toISOString(), capacity: cls.capacity, bookedCount: 0, attendedCount: 0, status: 'scheduled', room: null };
          classScheduleRecords.push(record); return ok(record);
        }
        if (cmd === 'classes.bookings.list') return ok([...classBookingRecords]);
        if (cmd === 'classes.book') {
          const member = memberRecords[0]!; const schedule = classScheduleRecords[0]!;
          const record: ClassBookingDto = { id: 'class-booking-ui', scheduleId: schedule.id, classId: schedule.classId, memberId: member.id, memberName: member.fullName, status: 'booked', waitlistPosition: null, priceMinor: 0, paidMinor: 0 };
          classBookingRecords.push(record); schedule.bookedCount += 1; return ok(record);
        }
        if (cmd === 'classes.attendance.mark') {
          const record = classBookingRecords[0]!; record.status = 'attended'; const schedule = classScheduleRecords[0]!; schedule.attendedCount += 1; return ok(record);
        }
        if (cmd === 'pt.packages.list') return ok([...ptPackages]);
        if (cmd === 'pt.sessions.list') return ok([...ptSessions]);
        if (cmd === 'pt.packages.create') {
          const fields = payload as { memberId: string; trainerId: string; name: string; totalSessions: number; priceMinor: number; startDate: string };
          const member = memberRecords[0]!; const trainer = trainerRecords[0]!;
          const pkg: PTPackageDto = { id: 'pt-package-ui', memberId: fields.memberId, memberName: member.fullName, trainerId: fields.trainerId, trainerName: trainer.fullName, name: fields.name, totalSessions: fields.totalSessions, usedSessions: 0, priceMinor: fields.priceMinor, paidMinor: 0, startDate: fields.startDate, expiryDate: null, status: 'active', invoiceId: 'pt-invoice-ui' };
          ptPackages.push(pkg); return ok(pkg);
        }
        if (cmd === 'pt.sessions.schedule') {
          const fields = payload as { packageId: string; scheduledStart: string; durationMinutes: number };
          const pkg = ptPackages[0]!;
          const session: PTSessionDto = { id: 'pt-session-ui', packageId: pkg.id, memberId: pkg.memberId, memberName: pkg.memberName, trainerId: pkg.trainerId, trainerName: pkg.trainerName, scheduledStart: fields.scheduledStart, scheduledEnd: new Date(new Date(fields.scheduledStart).getTime() + fields.durationMinutes * 60000).toISOString(), durationMinutes: fields.durationMinutes, status: 'scheduled', priceMinor: 5000, trainerNotes: null };
          ptSessions.push(session); return ok(session);
        }
        if (cmd === 'pt.sessions.complete') { const session = ptSessions[0]!; session.status = 'completed'; return ok(session); }
        if (cmd === 'pt.sessions.cancel') { const session = ptSessions[0]!; session.status = 'cancelled'; return ok(session); }
        if (cmd === 'trainers.list') return ok({ rows: [...trainerRecords], total: trainerRecords.length, limit: 100, offset: 0 });
        if (cmd === 'trainers.create' || cmd === 'trainers.update') {
          const fields = payload?.['fields'] as Pick<TrainerDto, 'fullName' | 'phone' | 'hireDate' | 'employmentType' | 'specialties' | 'status'>;
          const trainer: TrainerDto = { id: 'trainer-ui', trainerNo: 'TRN-000001', fullName: fields.fullName, fullNameEn: null, phone: fields.phone,
            email: null, hireDate: fields.hireDate, employmentType: fields.employmentType, specialties: fields.specialties, certifications: null, notes: null,
            status: fields.status, archivedAt: null, baseSalaryMinor: null, currencyCode: 'EGP', createdAt: '2026-12-10T10:00:00Z' };
          if (trainerRecords.length) trainerRecords[0] = trainer; else trainerRecords.push(trainer);
          return ok(trainer);
        }
        if (cmd === 'attendance.list') return ok([...attendanceEntries]);
        if (cmd === 'attendance.checkIn') {
          if (String(payload?.['lookup']).startsWith('INVALID-CODE-')) return ok({ allowed: false, reasonCode: 'INVALID_BARCODE', messageAr: 'الباركود غير صالح.', messageEn: 'Invalid barcode.' });
          const member = memberRecords[0]!;
          const entry: AttendanceEntryDto = { id: `attendance-ui-${attendanceEntries.length + 1}`, memberId: member.id, memberName: member.fullName, memberNo: member.memberNo, membershipId: 'membership-ui', checkInAt: '2026-12-10T12:00:00.000Z', checkOutAt: null, businessDate: '2026-12-10', method: String(payload?.['method'] ?? 'search'), durationMinutes: null, isManualOverride: false };
          attendanceEntries.unshift(entry);
          return ok({ allowed: true, entry, warnings: [], scanDetails: { memberName: member.fullName, memberNo: member.memberNo, planName: 'الأساسية', startDate: '2026-12-10', endDate: '2027-01-09', daysRemaining: 30, visitsRemaining: null, status: 'active', lastAttendanceAt: null, paymentStatus: 'partial', totalAmountMinor: 50000, paidAmountMinor: 25000, outstandingAmountMinor: 25000, paymentMethods: [{ name: 'محفظة إلكترونية', nameEn: 'Mobile wallet', amountMinor: 25000 }] } });
        }
        if (cmd === 'attendance.checkOut') {
          const entry = attendanceEntries[0]!;
          entry.checkOutAt = '2026-12-10T13:00:00.000Z';
          entry.durationMinutes = 60;
          return ok(entry);
        }
        if (cmd === 'memberships.plans.list') return ok([...plans]);
        if (cmd === 'memberships.list') return ok({ rows: [...subscriptions], total: subscriptions.length, limit: 100, offset: 0 });
        if (cmd === 'memberships.plans.create') {
          const fields = payload?.['fields'] as Omit<MembershipPlanDto, 'id' | 'currencyCode' | 'isActive'>;
          const plan: MembershipPlanDto = { ...fields, id: 'plan-ui', currencyCode: 'EGP', isActive: true };
          plans.push(plan);
          return ok(plan);
        }
        if (cmd === 'memberships.cancel') {
          const subscription = subscriptions.find((row) => row.id === payload?.['membershipId']);
          if (subscription) { subscription.lifecycle = 'cancelled'; subscription.status = 'cancelled'; }
          return ok({ membershipId: String(payload?.['membershipId']), membershipNo: subscription?.membershipNo ?? 'SUB-000001', status: 'cancelled' });
        }
        if (cmd === 'memberships.freeze') {
          const subscription = subscriptions.find((row) => row.id === payload?.['membershipId']);
          if (subscription) subscription.status = 'frozen';
          return ok({ membershipId: String(payload?.['membershipId']), membershipNo: subscription?.membershipNo ?? 'SUB-000001', status: 'frozen', endDate: '2026-12-16' });
        }
        if (cmd === 'memberships.unfreeze') {
          const subscription = subscriptions.find((row) => row.id === payload?.['membershipId']);
          if (subscription) subscription.status = 'active';
          return ok({ membershipId: String(payload?.['membershipId']), membershipNo: subscription?.membershipNo ?? 'SUB-000001', status: 'active', appliedDays: 2, endDate: '2027-01-11' });
        }
        if (cmd === 'memberships.create') {
          const member = memberRecords.find((row) => row.id === payload?.['memberId']) ?? memberRecords[0]!;
          const plan = plans.find((row) => row.id === payload?.['planId']) ?? plans[0]!;
          const sequence = subscriptions.length + 1;
          const subscription: MembershipDto = {
            id: `membership-ui-${sequence}`, membershipNo: `SUB-${String(sequence).padStart(6, '0')}`, memberId: member.id, memberName: member.fullName,
            planId: plan.id, planName: plan.name, startDate: '2026-12-10', endDate: '2027-01-09',
            totalVisits: null, usedVisits: 0, lifecycle: 'active', status: 'active', totalAmountMinor: plan.priceMinor,
            paidAmountMinor: 0, invoiceId: 'invoice-ui', createdAt: '2026-12-10T10:00:00Z', qrPayload: null, barcodeValue: null, activeBarcodeId: null,
          };
          subscriptions.push(subscription);
          return ok(subscription);
        }
        if (cmd === 'memberships.barcode.printed') return ok({ barcodeId: 'barcode-ui', printedAt: '2026-12-10T12:00:00.000Z' });
        if (cmd === 'memberships.barcode.reissue') { const subscription = subscriptions.find((row) => row.id === payload?.['membershipId']) ?? subscriptions[0]!; return ok({ membershipId: subscription.id, membershipNo: subscription.membershipNo, barcodeId: 'barcode-ui-reissued', barcodeValue: 'GMB-REISSUED0123456789ABCDEF0123456789ABCDEF0123456789' }); }
        if (cmd === 'memberships.qr.reissue') { const subscription = subscriptions.find((row) => row.id === payload?.['membershipId']) ?? subscriptions[0]!; return ok({ membershipId: subscription.id, membershipNo: subscription.membershipNo, qrPayload: 'gym-membership:v1:rotated-qr-token-ui' }); }
        if (cmd === 'memberships.barcode.cancel') return ok({ barcodeId: 'barcode-ui', status: 'cancelled' });
        if (cmd === 'memberships.barcode.history') return ok([]);
        if (cmd === 'members.create') {
          const fields = payload?.['fields'] as Omit<MemberDto, 'id' | 'memberNo' | 'archivedAt' | 'createdAt' | 'updatedAt'>;
          const member: MemberDto = {
            ...fields, id: 'member-created-ui', memberNo: 'MEM-000001', archivedAt: null,
            createdAt: '2026-12-10T10:00:00.000Z', updatedAt: '2026-12-10T10:00:00.000Z',
          };
          memberRecords.push(member);
          return ok(member);
        }
        if (cmd === 'payments.overview') return ok({
          range: { fromDate: '2026-12-01', toDate: '2026-12-10' },
          summary: { receivedMinor: 15000, paymentCount: 2, outstandingMinor: 50000, openInvoiceCount: 1 },
          outstandingInvoices: [{ id: 'invoice-ui', invoiceNo: 'INV-000001', kind: 'membership', memberId: 'member-created-ui', memberName: 'مريم صلاح', memberNo: 'MEM-000001', issueDate: '2026-12-10', currencyCode: 'EGP', totalMinor: 50000, paidMinor: 0, outstandingMinor: 50000, status: 'posted' }],
          recentPayments: [],
          cashboxes: [{ id: 'cashbox-ui', name: 'الخزينة الرئيسية', nameEn: 'Main cashbox', currencyCode: 'EGP', isDefault: true }],
          paymentMethods: [{ id: 'cash-ui', code: 'cash', name: 'نقدي', nameEn: 'Cash', requiresReference: false }],
        });
        if (cmd === 'payments.collect') return ok({ paymentId: 'payment-ui', receiptNo: 'RCP-000001', invoiceId: 'invoice-ui', paidMinor: 10000, status: 'partially_paid' });
        if (cmd === 'reports.overview') return ok({ range: { fromDate: '2026-12-01', toDate: '2026-12-10', today: '2026-12-10' }, summary: { totalMembers: 1, activeMembers: 1, activeMemberships: 1, expiredMemberships: 0, expiringIn7Days: 0, expiringIn30Days: 1, attendanceCount: 1, collectedMinor: 10000, outstandingMinor: 40000 }, recentMembers: [{ id: 'member-created-ui', memberNo: 'MEM-000001', fullName: 'مريم صلاح', joinDate: '2026-12-10' }], recentRenewals: [], expiryAlerts: [] });
        if (cmd === 'dashboard.summary') return ok({
          range: { fromDate: '2026-12-01', toDate: '2026-12-10', today: '2026-12-10' },
          trends: [{ date: '2026-12-10', newMembers: 2, attendance: 7, cashInMinor: 4000, cashOutMinor: 500 }],
          members: { total: 2, active: 1, inactive: 1, newInRange: 1 },
          memberRoster: [{ memberId: 'member-created-ui', memberNo: 'MEM-000001', fullName: 'مريم صلاح', planName: 'اشتراك شهري', planNameEn: 'Monthly membership', membershipNo: 'SUB-000001', startDate: '2026-12-01', endDate: '2026-12-15', daysRemaining: 5, membershipStatus: 'active' }],
          attendance: { today: 1, insideNow: 1 },
          memberships: { active: 1, expiringIn7Days: 0, expired: 0 },
          finance: { cashInMinor: 10000, cashOutMinor: 2500, netCashMovementMinor: 7500, outstandingReceivablesMinor: 3000 },
        });
        return ok({});
      });
    const dashboardIntervalSpy = vi.spyOn(window, 'setInterval');
    window.gym = { platform: 'browser-preview', invoke: invokeMock, onEvent: () => () => undefined } as unknown as GymBridge;
    const { container } = render(
      <I18nProvider initialLocale="ar">
        <ThemeProvider initialThemeKey="dark-professional">
          <WorkspaceHome info={makeInfo(true)} auth={makeAuth()} onLocked={vi.fn()} onLoggedOut={vi.fn()} />
        </ThemeProvider>
      </I18nProvider>,
    );

    const nav = screen.getByRole('navigation', { name: 'مساحات العمل' });
    const navButtons = within(nav).getAllByRole('button');
    expect(navButtons).toHaveLength(7);
    expect(navButtons[0]).toHaveClass('text-sm', 'font-bold');
    expect(navButtons[6]).toHaveClass('min-[680px]:w-full', 'min-[680px]:min-w-0');
    expect(within(nav).getByText('الإعدادات')).toHaveClass('min-[680px]:whitespace-normal', 'min-[680px]:break-words');
    expect(within(nav).queryByText('قريبًا')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'لوحة التحكم' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'النسخ الاحتياطية الموثّقة' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'الجلسة والأمان' })).not.toBeInTheDocument();
    expect(await screen.findByText('إجمالي الأعضاء')).toBeInTheDocument();
    expect(dashboardIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 15_000);
    dashboardIntervalSpy.mockRestore();
    expect(screen.queryByText('UNKNOWN_COMMAND')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'مؤشرات الأعضاء والاشتراكات والحضور' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'قائمة العملاء والاشتراكات' })).toBeInTheDocument();
    const activityTrend = screen.getByRole('heading', { name: 'اتجاه النشاط خلال آخر 14 يومًا' }).closest('section');
    expect(activityTrend).toBeInTheDocument();
    expect(within(activityTrend!).getByRole('listitem', { name: /حضور: .* جدد: .*/ })).toBeInTheDocument();
    expect(screen.getByText('مريم صلاح')).toBeInTheDocument();
    expect(screen.getByText(/متبقي .* يوم/)).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'انتقال سريع للتفاصيل' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'المؤشرات المالية' })).toBeInTheDocument();
    expect(screen.getByText('المقبوضات')).toBeInTheDocument();
    expect(screen.getByText('أرصدة غير محصلة')).toBeInTheDocument();
    expect(screen.getByText('صافي الحركة النقدية')).toBeInTheDocument();
    const financeHeading = screen.getByRole('heading', { name: 'المؤشرات المالية' });
    const trendHeading = screen.getByRole('heading', { name: 'اتجاه النشاط خلال آخر 14 يومًا' });
    expect(financeHeading.compareDocumentPosition(trendHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const financeSection = financeHeading.closest('section');
    expect(financeSection?.querySelectorAll('.dashboard-stat')).toHaveLength(4);
    expect(screen.getByText(/منتهية: 0/)).toBeInTheDocument();
    const quickRanges = screen.getByRole('group', { name: 'فترات سريعة' });
    expect(quickRanges).toBeInTheDocument();
    expect(within(quickRanges).getAllByRole('button')[0]).toHaveAccessibleName('كل الوقت');
    expect(screen.getByRole('button', { name: 'كل الوقت' })).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByText('عرض جميع السجلات من بداية البيانات حتى اليوم.')).toBeInTheDocument();
    expect(invokeMock).toHaveBeenCalledWith('dashboard.summary', expect.objectContaining({ fromDate: '0001-01-01' }));
    expect(screen.queryByRole('button', { name: 'تطبيق الفترة' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'اليوم' }));
    const fromDate = screen.getByLabelText('من تاريخ') as HTMLInputElement;
    const toDate = screen.getByLabelText('إلى تاريخ') as HTMLInputElement;
    expect(fromDate.value).toBe(toDate.value);
    expect(screen.getByRole('button', { name: 'اليوم' })).toHaveAttribute('aria-pressed', 'true');
    expect(container.querySelector('.dashboard-range-applied')).toHaveTextContent('الفترة المطبقة');
    expect(container.querySelector('.dashboard-range-applied-date')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'كل الوقت' }));
    expect(await screen.findByText('عرض جميع السجلات من بداية البيانات حتى اليوم.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'كل الوقت' })).toHaveAttribute('aria-pressed', 'true');
    expect(container.querySelector('#home-session')).toBeNull();
    expect(screen.queryByText('المستخدمون والأدوار')).not.toBeInTheDocument();

    await user.click(within(nav).getByRole('button', { name: 'الأعضاء' }));
    expect(await screen.findByRole('heading', { name: 'الأعضاء' })).toBeInTheDocument();
    const backToDashboard = screen.getByRole('button', { name: 'الرجوع إلى لوحة التحكم' });
    expect(backToDashboard).toBeInTheDocument();
    await user.click(backToDashboard);
    expect(await screen.findByRole('heading', { name: 'لوحة التحكم' })).toBeInTheDocument();
    await user.click(within(nav).getByRole('button', { name: 'الأعضاء' }));
    expect(await screen.findByText('لا يوجد أعضاء حتى الآن.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'إضافة عضو' }));
    const addMemberDialog = screen.getByRole('dialog', { name: 'إضافة عضو جديد' });
    expect(within(addMemberDialog).getByText('يُنشأ كود العضوية تلقائيًا عند الحفظ.')).toBeInTheDocument();
    for (const label of ['الاسم الكامل', 'الهاتف', 'النوع', 'تاريخ التسجيل', 'الحالة', 'العنوان', 'ملاحظات داخلية']) {
      expect(within(addMemberDialog).getByLabelText(label)).toBeInTheDocument();
    }
    expect(within(addMemberDialog).queryByLabelText('هاتف إضافي')).not.toBeInTheDocument();
    const internalNotes = within(addMemberDialog).getByLabelText('ملاحظات داخلية');
    expect(internalNotes).toHaveAttribute('rows', '4');
    expect(internalNotes).toHaveClass('min-h-28');
    expect(within(addMemberDialog).getByText('للاستخدام الإداري في متابعة العضو داخل النادي.')).toBeInTheDocument();
    const memberPlanSelector = within(addMemberDialog).getByLabelText('الاشتراك');
    expect(memberPlanSelector).toHaveTextContent('اشتراك تجريبي');
    await user.click(memberPlanSelector);
    expect(screen.queryByRole('option', { name: 'اختر الاشتراك' })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: /اشتراك تجريبي/ })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    for (const removedLabel of ['الاسم بالإنجليزية', 'البريد الإلكتروني', 'تاريخ الميلاد', 'اسم جهة الطوارئ', 'هاتف الطوارئ', 'صلة القرابة']) {
      expect(within(addMemberDialog).queryByLabelText(removedLabel)).not.toBeInTheDocument();
    }
    await user.click(within(addMemberDialog).getByLabelText('النوع'));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['غير محدد', 'أنثى', 'ذكر', 'آخر']);
    await user.click(screen.getByRole('option', { name: 'غير محدد' }));
    await user.click(within(addMemberDialog).getByLabelText('الحالة'));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['نشط', 'متوقف', 'مميز', 'محظور']);
    await user.click(screen.getByRole('option', { name: 'نشط' }));
    await user.type(screen.getByLabelText('الاسم الكامل'), 'مريم صلاح');
    await user.type(screen.getByLabelText('الهاتف'), '01001234567');
    const initialPaymentSummary = within(addMemberDialog).getByRole('group', { name: 'ملخص قيمة الاشتراك' });
    expect(initialPaymentSummary).toHaveTextContent('إجمالي قيمة الاشتراك');
    expect(initialPaymentSummary).toHaveTextContent('المدفوع الآن');
    expect(initialPaymentSummary).toHaveTextContent('المبلغ المتبقي بعد الدفع');
    expect(initialPaymentSummary).toHaveTextContent('500.00');
    await user.clear(within(addMemberDialog).getByLabelText('المبلغ المدفوع الآن'));
    await user.type(within(addMemberDialog).getByLabelText('المبلغ المدفوع الآن'), '100');
    const initialPaymentMethod = within(addMemberDialog).getByLabelText('طريقة الدفع');
    await user.click(initialPaymentMethod);
    expect(await screen.findByRole('option', { name: 'نقدي' })).toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'نقدي' }));
    const initialPaymentCashbox = within(addMemberDialog).getByLabelText('الخزينة');
    await user.click(initialPaymentCashbox);
    await user.click(screen.getByRole('option', { name: 'الخزينة الرئيسية' }));
    expect(initialPaymentSummary).toHaveTextContent('400.00');
    await user.type(within(addMemberDialog).getByLabelText('باركود العميل (اختياري)'), 'MY-OWN-CODE-001');
    await user.click(within(addMemberDialog).getByRole('button', { name: 'امسح' }));
    const cameraDialog = await screen.findByRole('dialog', { name: 'قراءة الباركود بالكاميرا' });
    expect(cameraDialog).toBeInTheDocument();
    await user.click(within(cameraDialog).getByRole('button', { name: 'إغلاق' }));
    await user.click(screen.getByRole('button', { name: 'حفظ' }));
    const notificationRegion = await screen.findByRole('region', { name: 'الإشعارات' });
    expect(notificationRegion.parentElement).toHaveClass('fixed', 'z-[2147483000]');
    expect(invokeMock).toHaveBeenCalledWith('members.create', expect.objectContaining({ fields: expect.objectContaining({ barcode: 'MY-OWN-CODE-001' }) }));
    expect(within(notificationRegion).getByRole('status')).toHaveTextContent('تم حفظ ملف العضو');
    expect(within(notificationRegion).getByRole('status')).toHaveTextContent('إجمالي قيمة الاشتراك');
    expect(within(notificationRegion).getByRole('status')).toHaveTextContent('المتبقي بعد الدفعة');
    await user.click(within(notificationRegion).getByRole('button', { name: 'إغلاق الإشعار' }));
    expect(screen.queryByRole('region', { name: 'الإشعارات' })).not.toBeInTheDocument();
    expect(await screen.findByText('مريم صلاح')).toBeInTheDocument();
    expect(screen.getByText('MEM-000001')).toBeInTheDocument();
    expect(invokeMock).toHaveBeenCalledWith('memberships.create', expect.objectContaining({ memberId: 'member-created-ui', planId: 'plan-ui-default' }));
    expect(invokeMock).toHaveBeenCalledWith('payments.collect', expect.objectContaining({ invoiceId: 'invoice-ui', amountMinor: 10000, paymentMethodId: 'cash-ui', cashboxId: 'cashbox-ui' }));
    const membersTable = screen.getByText('مريم صلاح').closest('table');
    expect(membersTable?.querySelector('thead th:nth-child(2)')).toHaveTextContent('العضو / الكود');
    const selectAllMembers = within(membersTable as HTMLElement).getByRole('checkbox', { name: 'تحديد كل الأعضاء المعروضين' });
    await user.click(selectAllMembers);
    expect(selectAllMembers).toBeChecked();
    expect(screen.getByRole('button', { name: 'تطبيق الحالة' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'أرشفة المحددين' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'حذف المحددين نهائيًا' })).toBeInTheDocument();
    const memberRow = screen.getByText('مريم صلاح').closest('tr');
    expect(within(memberRow as HTMLElement).getByRole('checkbox', { name: 'تحديد العضو مريم صلاح' })).toBeChecked();
    expect(memberRow?.querySelector('td:last-child')).toHaveClass('text-center');
    expect(within(memberRow as HTMLElement).getByRole('button', { name: 'تعديل' })).toHaveClass('bg-[var(--gym-primary)]');
    expect(within(memberRow as HTMLElement).queryByRole('button', { name: 'أرشفة' })).not.toBeInTheDocument();
    expect(within(memberRow as HTMLElement).getByRole('button', { name: 'حذف مريم صلاح' })).toHaveAttribute('data-variant', 'danger');
    await user.click(screen.getByRole('button', { name: 'أرشفة المحددين' }));
    const bulkArchiveDialog = screen.getByRole('dialog', { name: 'أرشفة الأعضاء المحددين' });
    expect(within(bulkArchiveDialog).getByLabelText('سبب الأرشفة')).toBeRequired();
    await user.click(within(bulkArchiveDialog).getByRole('button', { name: 'إلغاء' }));
    await user.click(screen.getByRole('button', { name: 'حذف المحددين نهائيًا' }));
    const bulkDeleteDialog = screen.getByRole('dialog', { name: 'تأكيد حذف الأعضاء المحددين' });
    expect(within(bulkDeleteDialog).getByText(/لا يمكن التراجع عن ذلك/)).toBeInTheDocument();
    await user.click(within(bulkDeleteDialog).getByRole('button', { name: 'إلغاء' }));
    memberRecords.push({ ...memberRecords[0]!, id: 'member-bulk-ui', memberNo: 'MEM-000002', fullName: 'عضو اختبار الحذف الجماعي', phone: '01009998877' });

    await user.click(within(nav).getByRole('button', { name: 'الاشتراكات' }));
    expect(await screen.findByRole('heading', { name: 'الاشتراكات والباقات' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'تحديث' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'إضافة باقة شهرية' }));
    await user.clear(screen.getByLabelText('رمز الباقة'));
    await user.type(screen.getByLabelText('رمز الباقة'), 'BASIC');
    await user.clear(screen.getByLabelText('اسم الباقة'));
    await user.type(screen.getByLabelText('اسم الباقة'), 'الأساسية');
    await user.type(screen.getByLabelText('السعر الشهري (جنيه)'), '500');
    await user.click(screen.getByRole('button', { name: 'حفظ' }));
    expect(await screen.findByText('تم إنشاء الباقة')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'اشتراك جديد' }));
    await user.click(screen.getByRole('button', { name: 'إنشاء الاشتراك والفاتورة' }));
    expect(await screen.findByText('SUB-000001', { selector: 'td' })).toBeInTheDocument();
    expect(screen.getAllByText('مريم صلاح').length).toBeGreaterThanOrEqual(1);
    const membershipRow = screen.getByText('SUB-000001', { selector: 'td' }).closest('tr') as HTMLElement;
    expect(membershipRow.closest('table')).toHaveClass('membership-table', 'min-w-[90rem]');
    expect(membershipRow.cells).toHaveLength(8);
    expect(within(membershipRow).getByText('نشط').closest('span')).toHaveAttribute('data-tone', 'success');
    expect(within(membershipRow).queryByRole('button', { name: 'إدارة البطاقة' })).not.toBeInTheDocument();
    expect(within(membershipRow).getAllByRole('button')).toHaveLength(2);
    expect(within(membershipRow).getByRole('button', { name: 'تجميد مؤقت' })).toBeInTheDocument();
    expect(within(membershipRow).getByRole('button', { name: 'إلغاء الاشتراك' })).toHaveAttribute('data-variant', 'danger');
    expect(within(membershipRow).getByRole('button', { name: 'إلغاء الاشتراك' })).toHaveClass('w-full', 'font-bold');
    await user.click(within(membershipRow).getByRole('button', { name: 'تجميد مؤقت' }));
    const freezeDialog = screen.getByRole('dialog', { name: 'تجميد الاشتراك مؤقتًا' });
    expect(within(freezeDialog).getByLabelText('عدد أيام التجميد')).toHaveValue(7);
    expect(within(freezeDialog).getByLabelText('السبب')).toBeRequired();
    await user.type(within(freezeDialog).getByLabelText('السبب'), 'إجازة مؤقتة');
    await user.click(within(freezeDialog).getByRole('button', { name: 'تأكيد التجميد' }));
    expect(invokeMock).toHaveBeenCalledWith('memberships.freeze', expect.objectContaining({ membershipId: 'membership-ui-1', requestedDays: 7, reason: 'إجازة مؤقتة' }));
    const frozenResumeButton = await screen.findByRole('button', { name: 'إنهاء التجميد' });
    await user.click(frozenResumeButton);
    const resumeDialog = screen.getByRole('dialog', { name: 'إنهاء تجميد الاشتراك' });
    await user.type(within(resumeDialog).getByLabelText('السبب'), 'انتهاء الإجازة');
    await user.click(within(resumeDialog).getByRole('button', { name: 'إنهاء التجميد' }));
    expect(invokeMock).toHaveBeenCalledWith('memberships.unfreeze', expect.objectContaining({ membershipId: 'membership-ui-1', reason: 'انتهاء الإجازة' }));
    const resumedMembershipRow = screen.getByText('SUB-000001', { selector: 'td' }).closest('tr') as HTMLElement;
    expect(await within(resumedMembershipRow).findByRole('button', { name: 'تجميد مؤقت' })).toBeInTheDocument();
    const refreshedMembershipRow = resumedMembershipRow;
    await user.click(within(refreshedMembershipRow).getByRole('button', { name: 'إلغاء الاشتراك' }));
    const membershipCancelDialog = screen.getByRole('dialog', { name: 'تأكيد إلغاء الاشتراك' });
    expect(within(membershipCancelDialog).getByText(/لا يؤدي هذا الإجراء تلقائيًا إلى رد المبلغ/)).toBeInTheDocument();
    await user.type(within(membershipCancelDialog).getByLabelText('سبب الإلغاء'), 'طلب العضو');
    await user.click(within(membershipCancelDialog).getByRole('button', { name: 'تأكيد إلغاء الاشتراك' }));
    expect(invokeMock).toHaveBeenCalledWith('memberships.cancel', expect.objectContaining({ membershipId: 'membership-ui-1', reason: 'طلب العضو' }));
    expect(await screen.findByText('تم إلغاء الاشتراك')).toBeInTheDocument();

    await user.click(within(nav).getByRole('button', { name: 'الحضور والانصراف' }));
    expect(await screen.findByRole('heading', { name: 'الحضور والانصراف' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'قراءة الباركود بالكاميرا' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('بحث العضو أو مسح الرمز'), 'MY-OWN-CODE-001{Enter}');
    expect(invokeMock).toHaveBeenCalledWith('attendance.checkIn', expect.objectContaining({ method: 'search', lookup: 'MY-OWN-CODE-001' }));
    expect(await screen.findByText('تم تسجيل الحضور')).toBeInTheDocument();
    expect(screen.getByText('داخل الجيم')).toBeInTheDocument();
    expect(screen.getByText('مدفوع جزئيًا')).toBeInTheDocument();
    expect(screen.getByText(/محفظة إلكترونية/)).toBeInTheDocument();
    expect(screen.getByText(/المبلغ المدفوع/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('بحث العضو أو مسح الرمز'), 'INVALID-CODE-001{Tab}');
    expect(invokeMock).toHaveBeenCalledWith('attendance.checkIn', expect.objectContaining({ method: 'search', lookup: 'INVALID-CODE-001' }));
    expect((await screen.findAllByText('الباركود غير صالح.')).length).toBeGreaterThanOrEqual(1);
    expect(attendanceEntries).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'تسجيل انصراف' }));
    expect(await screen.findByText('تم تسجيل الانصراف')).toBeInTheDocument();
    await user.type(screen.getByLabelText('بحث العضو أو مسح الرمز'), 'gym-member:member-created-ui{Enter}');
    expect(invokeMock).toHaveBeenCalledWith('attendance.checkIn', expect.objectContaining({ method: 'qr', lookup: 'gym-member:member-created-ui' }));
    expect(screen.getAllByText(/الأيام المتبقية/).length).toBeGreaterThan(0);
    expect(attendanceEntries).toHaveLength(2);

    await user.click(within(nav).getByRole('button', { name: 'الأعضاء' }));
    const clickableMemberRow = screen.getByText('مريم صلاح').closest('tr') as HTMLElement;
    await user.click(within(clickableMemberRow).getByText('01001234567'));
    const profileDialog = await screen.findByRole('dialog', { name: 'مريم صلاح' });
    const memberInformationHeading = within(profileDialog).getByText('بيانات العضو');
    expect(memberInformationHeading.closest('section')).toHaveAttribute('dir', 'rtl');
    expect(within(profileDialog).getByText('الهاتف').closest('.card-interactive')?.querySelector('.icon-tile svg')).toBeInTheDocument();
    const attendanceMetric = within(profileDialog).getByText('أيام الحضور').closest('.dashboard-stat');
    expect(attendanceMetric).toBeInTheDocument();
    expect(attendanceMetric?.querySelector('.icon-tile svg')).toBeInTheDocument();
    expect(attendanceMetric?.closest('section')).toHaveAttribute('dir', 'rtl');
    expect(within(profileDialog).getByText('إجمالي مرات الحضور').closest('.dashboard-stat')).toBeInTheDocument();
    expect(within(profileDialog).getByText('الحضور خلال الاشتراك الحالي')).toBeInTheDocument();
    expect(within(profileDialog).getByText('أيام الحضور في الاشتراك')).toBeInTheDocument();
    expect(within(profileDialog).getByText('أيام الغياب المسجلة في الاشتراك')).toBeInTheDocument();
    expect(within(profileDialog).getByText(/لا يُعد غيابًا/)).toBeInTheDocument();
    expect(within(profileDialog).getByText('الملخص المالي').closest('section')?.querySelectorAll('.dashboard-stat').length).toBe(3);
    expect(within(profileDialog).getByText('سجل الاشتراكات')).toBeInTheDocument();
    expect(within(profileDialog).getByText('لا توجد باقات أو جلسات تدريب شخصي مسجلة.')).toBeInTheDocument();
    expect(within(profileDialog).getByRole('button', { name: 'تجديد الاشتراك' })).toBeInTheDocument();
    await user.click(within(profileDialog).getByRole('button', { name: 'تجديد الاشتراك' }));
    const renewalDialog = await screen.findByRole('dialog', { name: 'اشتراك جديد' });
    expect(within(renewalDialog).getByLabelText('العضو')).toHaveAttribute('aria-valuetext', 'مريم صلاح · MEM-000001');
    const renewalPaymentSummary = within(renewalDialog).getByRole('group', { name: 'ملخص قيمة الاشتراك' });
    expect(renewalPaymentSummary).toHaveTextContent('إجمالي قيمة الاشتراك');
    expect(renewalPaymentSummary).toHaveTextContent('المدفوع الآن');
    expect(renewalPaymentSummary).toHaveTextContent('المبلغ المتبقي بعد الدفع');
    expect(renewalPaymentSummary).toHaveTextContent('500.00');
    await user.clear(within(renewalDialog).getByLabelText('المبلغ المدفوع الآن'));
    await user.type(within(renewalDialog).getByLabelText('المبلغ المدفوع الآن'), '50');
    await user.click(within(renewalDialog).getByRole('button', { name: 'إنشاء الاشتراك والفاتورة' }));
    expect(invokeMock).toHaveBeenCalledWith('memberships.create', expect.objectContaining({ memberId: 'member-created-ui', planId: 'plan-ui-default' }));
    expect(invokeMock).toHaveBeenCalledWith('payments.collect', expect.objectContaining({ invoiceId: 'invoice-ui', amountMinor: 5000, paymentMethodId: 'cash-ui', cashboxId: 'cashbox-ui' }));

    await user.click(within(nav).getByRole('button', { name: 'المدفوعات' }));
    expect(await screen.findByRole('heading', { name: 'المدفوعات والمستحقات' })).toBeInTheDocument();
    expect(await screen.findByText('المبالغ المتبقية')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'استلام دفعة' }));
    await user.clear(screen.getByLabelText('المبلغ المدفوع'));
    await user.type(screen.getByLabelText('المبلغ المدفوع'), '100');
    await user.click(screen.getByRole('button', { name: 'تسجيل وطباعة الإيصال' }));
    expect((await screen.findAllByText('RCP-000001')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('إيصال استلام دفعة')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'إلغاء' }));

    await user.click(within(nav).getByRole('button', { name: 'التقارير والتحليلات' }));
    expect(await screen.findByRole('heading', { name: 'التقارير' })).toBeInTheDocument();
    expect(await screen.findByText('تنتهي خلال 30 يومًا')).toBeInTheDocument();
    expect(screen.getByText('تنبيهات الاشتراكات القريبة من الانتهاء')).toBeInTheDocument();
    await user.click(within(nav).getByRole('button', { name: 'لوحة التحكم' }));

    await user.click(within(nav).getByRole('button', { name: 'الإعدادات' }));
    const settingsNav = screen.getByRole('navigation', { name: 'أقسام الإعدادات' });
    const settingsSectionButtons = within(settingsNav).getAllByRole('button');
    expect(settingsSectionButtons[0]).toHaveTextContent('البروفايل');
    expect(settingsSectionButtons[0]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'البروفايل' })).toBeInTheDocument();
    expect(screen.getByLabelText('اسم النادي')).toHaveValue('نادي القوة');
    expect(screen.getByLabelText('هاتف النادي')).toHaveValue('+201000000000');
    expect(screen.queryByLabelText('اسم النادي بالإنجليزية')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('الاسم القانوني')).not.toBeInTheDocument();
    expect(screen.getByLabelText('العملة الافتراضية')).toBeInTheDocument();
    expect(screen.queryByLabelText('المنطقة الزمنية')).not.toBeInTheDocument();
    expect(screen.getByLabelText('تنسيق الوقت')).toHaveTextContent('12 ساعة');
    expect(screen.getByLabelText('تنسيق الوقت')).not.toHaveTextContent('صباحًا');
    expect(screen.getByLabelText('تنسيق الوقت')).not.toHaveTextContent('مساءً');
    expect(screen.getByLabelText('تنسيق التاريخ')).toBeInTheDocument();
    expect(screen.getByText('صورة شعار النادي')).toBeInTheDocument();
    expect(screen.getByLabelText('أيام الإجازات السنوية')).toBeInTheDocument();
    expect(screen.getAllByLabelText('مغلق')).toHaveLength(7);
    const sundayOpenTime = screen.getByLabelText('الأحد من');
    expect(sundayOpenTime.closest('[dir]')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByLabelText('الأحد إلى')).toBeInTheDocument();
    expect(document.getElementById('club-profile-logo')).toHaveAttribute('accept', 'image/png,image/jpeg,image/webp');
    await user.clear(screen.getByLabelText('أيام الإجازات السنوية'));
    await user.type(screen.getByLabelText('أيام الإجازات السنوية'), '2027-01-07');
    await user.click(screen.getAllByLabelText('مغلق')[0]!);
    await user.click(screen.getByLabelText('تنسيق الوقت'));
    expect(screen.getByRole('listbox')).toHaveAttribute('dir', 'rtl');
    expect(screen.getAllByRole('option')).toHaveLength(2);
    expect(screen.getByRole('option', { name: '12 ساعة' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '24 ساعة' })).toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: '24 ساعة' }));
    await user.click(screen.getByRole('button', { name: 'حفظ' }));
    expect(invokeMock).toHaveBeenCalledWith('club.profile.update', expect.objectContaining({ name: 'نادي القوة', phone: '+201000000000', logoRelativePath: '', logoImageDataUrl: '', defaultCurrencyCode: 'EGP', timeFormat: '24h', dateFormat: 'yyyy-MM-dd', holidays: ['2027-01-07'], workingHours: expect.objectContaining({ '0': expect.objectContaining({ closed: true }) }) }));
    expect(invokeMock.mock.calls.find(([command]) => command === 'club.profile.update')?.[1]).not.toHaveProperty('timezone');
    expect(await screen.findByText('تم الحفظ')).toBeInTheDocument();

    await user.click(within(settingsNav).getByRole('button', { name: 'التصميم والخطوط' }));
    expect(screen.getByText('المظهر والثيم')).toBeInTheDocument();
    const mouseEffectsToggle = screen.getByRole('checkbox', { name: /تأثيرات الماوس/ });
    expect(mouseEffectsToggle).toBeChecked();
    await user.click(mouseEffectsToggle);
    expect(mouseEffectsToggle).not.toBeChecked();
    expect(window.localStorage.getItem('gym.ui-mouse-effects.v1')).toBe('false');
    await user.click(mouseEffectsToggle);
    expect(mouseEffectsToggle).toBeChecked();
    expect(window.localStorage.getItem('gym.ui-mouse-effects.v1')).toBe('true');
    expect(screen.getByText('الخطوط وتنسيق القراءة والجداول')).toBeInTheDocument();
    expect(screen.getByText('معاينة الخطوط')).toBeInTheDocument();
    expect(screen.getByLabelText('خط النص العربي')).toBeInTheDocument();
    expect(screen.getByLabelText(/حجم النص الكبير/)).toHaveValue('16');
    expect(screen.getByLabelText(/حجم النص الصغير/)).toHaveValue('13');
    expect(screen.getByLabelText('خط النص الإنجليزي')).toBeInTheDocument();
    expect(screen.getByLabelText('خط الأرقام والتواريخ')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'النسخ الاحتياطي التلقائي' })).not.toBeInTheDocument();

    await user.click(within(settingsNav).getByRole('button', { name: 'النسخ الاحتياطي' }));
    expect(await screen.findByRole('heading', { name: 'النسخ الاحتياطي التلقائي' })).toBeInTheDocument();
    const autoBackupToggle = await screen.findByRole('checkbox', { name: 'تفعيل النسخ الاحتياطي اليومي' });
    expect(autoBackupToggle).toBeChecked();
    expect(screen.getByLabelText('وقت النسخ اليومي')).toHaveValue('23:30');
    expect(screen.getByText('مجلد حفظ النسخ')).toBeInTheDocument();
    expect(screen.queryByLabelText('خط النص العربي')).not.toBeInTheDocument();
    await user.click(autoBackupToggle);
    await user.click(screen.getByRole('button', { name: 'حفظ إعدادات النسخ' }));
    expect(invokeMock).toHaveBeenCalledWith('backups.policy.update', expect.objectContaining({ dailyEnabled: false, dailyTime: '23:30' }));
    expect(await screen.findByText('تم حفظ إعدادات النسخ الاحتياطي')).toBeInTheDocument();

    await user.click(within(settingsNav).getByRole('button', { name: 'رموز الأعضاء' }));
    expect(screen.getByRole('heading', { name: 'قراءة باركود العملاء' })).toBeInTheDocument();

    await user.click(within(settingsNav).getByRole('button', { name: 'اللغة' }));
    expect(screen.getByText('لغة الواجهة')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'English' })).toBeInTheDocument();
    await user.click(within(settingsNav).getByRole('button', { name: 'تحديث التطبيق' }));
    expect(screen.getByRole('heading', { name: 'تحديث البرنامج للمستخدمين' })).toBeInTheDocument();
    expect(await screen.findByText('متاح في التطبيق المثبّت فقط')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'تحقق من التحديث' })).toBeDisabled();

    await user.click(within(settingsNav).getByRole('button', { name: 'إدارة البيانات' }));
    expect(screen.getByRole('heading', { name: 'إدارة البيانات الحساسة' })).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'اختيار هذا الإجراء' })[0]!);
    expect(screen.getByText('مسح بيانات العملاء بالكامل')).toBeInTheDocument();
    await user.type(screen.getByLabelText('كلمة مرور المالك'), 'OwnerPassword!');
    await user.type(screen.getByLabelText('عبارة التأكيد'), 'مسح بيانات العملاء بالكامل');
    await user.click(screen.getByRole('button', { name: 'تنفيذ الإجراء' }));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('settings.dataManagement.execute', expect.objectContaining({ action: 'customers', password: 'OwnerPassword!', confirmation: 'مسح بيانات العملاء بالكامل' })));
    expect(await screen.findByText(/تم مسح بيانات 1 عميل/)).toBeInTheDocument();

    await user.click(within(settingsNav).getByRole('button', { name: 'النسخ الاحتياطي' }));

    await user.click(screen.getByRole('button', { name: 'النسخ الاحتياطية الموثّقة' }));
    expect(await screen.findByText('gym-backup-manual.sqlite')).toBeInTheDocument();
    // Backup rows use localized labels rather than raw enum tokens.
    expect(screen.getAllByText('موثّقة').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('يدوية')).toBeInTheDocument();
    expect(screen.getByText('الإعداد الأول')).toBeInTheDocument();
    expect(screen.getByText('مثبّتة')).toBeInTheDocument();
    expect(screen.queryByText('not on disk')).not.toBeInTheDocument();
    expect(screen.queryByText('pinned')).not.toBeInTheDocument();

    await user.click(within(nav).getByRole('button', { name: 'الإعدادات' }));
    await user.click(screen.getByRole('button', { name: 'الجلسة والأمان' }));
    expect(screen.getByRole('heading', { name: 'الجلسة والأمان' })).toBeInTheDocument();
    expect(container.querySelector('#home-session')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'طي القائمة الجانبية' }));
    expect(screen.getByRole('button', { name: 'توسيع القائمة الجانبية' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'توسيع القائمة الجانبية' }));
    expect(screen.getByRole('button', { name: 'طي القائمة الجانبية' })).toBeInTheDocument();

    await user.click(within(nav).getByRole('button', { name: 'الأعضاء' }));
    const originalMemberRow = await screen.findByText('مريم صلاح').then((element) => element.closest('tr') as HTMLElement);
    const originalMemberCheckbox = within(originalMemberRow).getByRole('checkbox', { name: 'تحديد العضو مريم صلاح' });
    if ((originalMemberCheckbox as HTMLInputElement).checked) await user.click(originalMemberCheckbox);
    const bulkMemberRow = await screen.findByText('عضو اختبار الحذف الجماعي').then((element) => element.closest('tr') as HTMLElement);
    await user.click(within(bulkMemberRow).getByRole('checkbox', { name: 'تحديد العضو عضو اختبار الحذف الجماعي' }));
    await user.click(screen.getByRole('button', { name: 'حذف المحددين نهائيًا' }));
    const confirmBulkDelete = screen.getByRole('dialog', { name: 'تأكيد حذف الأعضاء المحددين' });
    await user.click(within(confirmBulkDelete).getByRole('button', { name: 'حذف نهائي' }));
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('members.delete', expect.objectContaining({ id: 'member-bulk-ui' })));
    expect(await screen.findByText('مريم صلاح')).toBeInTheDocument();
    expect(screen.queryByText('عضو اختبار الحذف الجماعي')).not.toBeInTheDocument();

    const browserConfirmation = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await user.click(await screen.findByRole('button', { name: 'حذف مريم صلاح' }));
    const deleteDialog = await screen.findByRole('alertdialog', { name: 'تأكيد حذف العضو' });
    expect(within(deleteDialog).getByText('سيُحذف ملف العضو نهائيًا مع جميع سجلاته المرتبطة وسجلات التدقيق الخاصة به، ولا يمكن التراجع عن ذلك.')).toBeInTheDocument();
    expect(within(deleteDialog).getByRole('button', { name: 'إلغاء' })).toHaveAttribute('data-variant', 'outline');
    expect(invokeMock).not.toHaveBeenCalledWith('members.delete', expect.objectContaining({ id: 'member-created-ui' }));
    expect(browserConfirmation).not.toHaveBeenCalled();
    await user.click(within(deleteDialog).getByRole('button', { name: 'حذف' }));
    expect(invokeMock).toHaveBeenCalledWith('members.delete', expect.objectContaining({ id: 'member-created-ui' }));
    expect(await screen.findByText('لا يوجد أعضاء حتى الآن.')).toBeInTheDocument();
    browserConfirmation.mockRestore();
  }, 30_000);
});
