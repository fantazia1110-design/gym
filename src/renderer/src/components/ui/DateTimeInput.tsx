import { forwardRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type InputHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3 } from 'lucide-react';
import { cn } from '@renderer/lib/cn';
import { useI18n } from '@renderer/i18n/I18nProvider';
import { useTheme } from '@renderer/theme/ThemeProvider';

type DateTimeType = 'date' | 'time' | 'datetime-local';
type DateTimeInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { type: DateTimeType; timeFormat?: '12h' | '24h' };
type PopupPosition = { top: number; left: number; width: number; maxHeight: number };

const pad = (value: number) => String(value).padStart(2, '0');
const toDateKey = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const parseDateKey = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
};
const isoFromDate = (date: Date) => toDateKey(date);

function currentNumberLocale(language: 'ar' | 'en', digitStyle: 'arabic' | 'english'): string {
  const locale = language === 'ar' ? 'ar-EG' : 'en-US';
  const numbering = digitStyle === 'arabic' ? 'arab' : 'latn';
  return `${locale}-u-nu-${numbering}`;
}

export const DateTimeInput = forwardRef<HTMLInputElement, DateTimeInputProps>(function DateTimeInput(
  { type, timeFormat = '12h', value, defaultValue, min, max, disabled, required, className, onChange, onClick, onKeyDown, ...rest },
  forwardedRef,
) {
  const { locale: language } = useI18n();
  const { typography } = useTheme();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<PopupPosition>({ top: 0, left: 0, width: 320, maxHeight: 420 });
  const controlledValue = value == null ? String(defaultValue ?? '') : String(value);
  const dateValue = type === 'datetime-local' ? controlledValue.slice(0, 10) : type === 'date' ? controlledValue : '';
  const timeValue = type === 'date' ? '' : (type === 'datetime-local' ? controlledValue.slice(11, 16) : controlledValue.slice(0, 5));
  const pickedDate = parseDateKey(dateValue);
  const [visibleMonth, setVisibleMonth] = useState(() => pickedDate ?? new Date());
  const [hour, setHour] = useState(Number(timeValue.slice(0, 2)) || 0);
  const [minute, setMinute] = useState(Number(timeValue.slice(3, 5)) || 0);
  const locale = language === 'ar' ? 'ar-EG' : 'en-US';
  const localeTag = currentNumberLocale(language, typography.digitStyle);
  const isTimeOnly = type === 'time';
  const dayFormatter = useMemo(() => new Intl.DateTimeFormat(localeTag, { weekday: 'short' }), [localeTag]);
  const monthFormatter = useMemo(() => new Intl.DateTimeFormat(localeTag, { month: 'long', year: 'numeric' }), [localeTag]);
  const inputId = rest.id;
  const pickerLabel = locale.startsWith('ar') ? (type === 'time' ? 'اختيار الوقت' : type === 'date' ? 'اختيار التاريخ' : 'اختيار التاريخ والوقت') : (type === 'time' ? 'Choose time' : type === 'date' ? 'Choose date' : 'Choose date and time');

  useEffect(() => {
    if (!pickedDate) return;
    setVisibleMonth(new Date(pickedDate.getFullYear(), pickedDate.getMonth(), 1));
  }, [dateValue]);

  useEffect(() => {
    if (!timeValue) return;
    setHour(Number(timeValue.slice(0, 2)) || 0);
    setMinute(Number(timeValue.slice(3, 5)) || 0);
  }, [timeValue]);

  const refreshPosition = useCallback(() => {
    const anchor = inputRef.current;
    const panel = popupRef.current;
    if (!anchor || !panel) return;
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(Math.max(rect.width, 296), isTimeOnly ? 360 : 420, window.innerWidth - 16);
    const panelHeight = panel.getBoundingClientRect().height;
    const belowSpace = Math.max(0, window.innerHeight - rect.bottom - 20);
    const aboveSpace = Math.max(0, rect.top - 20);
    const openAbove = panelHeight > belowSpace && aboveSpace > belowSpace;
    const availableHeight = isTimeOnly
      ? Math.max(1, window.innerHeight - 24)
      : Math.max(1, Math.min(window.innerHeight - 24, openAbove ? aboveSpace : belowSpace));
    const maxHeight = Math.min(panelHeight || (isTimeOnly ? 180 : 420), availableHeight);
    const candidateTop = openAbove ? rect.top - maxHeight - 8 : rect.bottom + 8;
    const top = Math.max(12, Math.min(candidateTop, window.innerHeight - maxHeight - 12));
    const leftCandidate = language === 'ar' ? rect.right - width : rect.left;
    const left = Math.max(12, Math.min(leftCandidate, window.innerWidth - width - 12));
    setPosition({ top, left, width, maxHeight });
  }, [language, isTimeOnly]);

  useLayoutEffect(() => {
    if (open) refreshPosition();
  }, [open, refreshPosition, visibleMonth, timeValue]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!inputRef.current?.parentElement?.contains(target) && !popupRef.current?.contains(target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        inputRef.current?.focus();
      }
    };
    window.addEventListener('resize', refreshPosition);
    window.addEventListener('scroll', refreshPosition, true);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', refreshPosition);
      window.removeEventListener('scroll', refreshPosition, true);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, refreshPosition]);

  const openPicker = () => {
    if (!disabled) setOpen((current) => !current);
  };

  const commitValue = (next: string) => {
    const input = inputRef.current;
    if (!input) return;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, next);
    const event = { currentTarget: input, target: input } as ChangeEvent<HTMLInputElement>;
    onChange?.(event);
  };

  const chooseDay = (date: Date) => {
    if (disabledDate(date, min, max)) return;
    const nextDate = isoFromDate(date);
    const next = type === 'datetime-local' ? `${nextDate}T${pad(hour)}:${pad(minute)}` : nextDate;
    commitValue(next);
    if (type === 'date') setOpen(false);
  };

  const updateTime = (nextHour: number, nextMinute: number) => {
    const safeHour = Math.max(0, Math.min(23, nextHour));
    const safeMinute = Math.max(0, Math.min(59, nextMinute));
    setHour(safeHour);
    setMinute(safeMinute);
    if (type === 'datetime-local') {
      const baseDate = dateValue || toDateKey(new Date());
      commitValue(`${baseDate}T${pad(safeHour)}:${pad(safeMinute)}`);
    } else {
      commitValue(`${pad(safeHour)}:${pad(safeMinute)}`);
    }
  };

  const firstDay = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
  const daysInMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 0).getDate();
  const offset = firstDay.getDay();
  const days = Array.from({ length: offset + daysInMonth }, (_, index) => index < offset ? null : index - offset + 1);
  const weekdays = Array.from({ length: 7 }, (_, index) => dayFormatter.format(new Date(2024, 0, 7 + index)));
  const monthTitle = monthFormatter.format(visibleMonth);
  const displayValue = useMemo(() => {
    const options: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit' };
    if (type === 'time') {
      if (!timeValue) return '';
      const time = new Date(2000, 0, 1, hour, minute);
      return new Intl.DateTimeFormat(localeTag, {
        hour: '2-digit', minute: '2-digit', hourCycle: timeFormat === '12h' ? 'h12' : 'h23',
        ...(timeFormat === '12h' && language === 'ar' ? { dayPeriod: 'long' } : {}),
      }).format(time);
    }
    if (!pickedDate) return '';
    const date = new Date(pickedDate.getFullYear(), pickedDate.getMonth(), pickedDate.getDate());
    if (type === 'datetime-local') {
      date.setHours(hour, minute);
      options.hour = '2-digit';
      options.minute = '2-digit';
      options.hourCycle = timeFormat === '12h' ? 'h12' : 'h23';
      if (timeFormat === '12h' && language === 'ar') options.dayPeriod = 'long';
    }
    return new Intl.DateTimeFormat(localeTag, options).format(date);
  }, [type, timeFormat, timeValue, dateValue, hour, minute, localeTag, language]);
  const previousLabel = locale.startsWith('ar') ? 'الشهر السابق' : 'Previous month';
  const nextLabel = locale.startsWith('ar') ? 'الشهر التالي' : 'Next month';
  const DateIcon = isTimeOnly ? Clock3 : CalendarDays;
  const setRef = (element: HTMLInputElement | null) => {
    inputRef.current = element;
    if (typeof forwardedRef === 'function') forwardedRef(element);
    else if (forwardedRef) forwardedRef.current = element;
  };

  return (
    <div dir={language === 'ar' ? 'rtl' : 'ltr'} className={cn('relative grid w-full', className)}>
      <input
        {...rest}
        ref={setRef}
        type={type}
        lang={localeTag}
        value={value}
        defaultValue={defaultValue}
        min={min}
        max={max}
        disabled={disabled}
        required={required}
        readOnly
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? `${inputId ?? 'date-time'}-popup` : undefined}
        className={cn('control-base date-time-native-value col-start-1 row-start-1 min-w-0', language === 'ar' ? 'ps-11 pe-3' : 'pe-11 ps-3', className)}
        onClick={(event) => { event.preventDefault(); onClick?.(event); openPicker(); }}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') { event.preventDefault(); openPicker(); }
        }}
      />
      {displayValue ? <span
        aria-hidden="true"
        dir={isTimeOnly && language === 'ar' ? 'rtl' : type === 'time' ? 'ltr' : language === 'ar' ? 'rtl' : 'ltr'}
        className={cn('date-time-display-value pointer-events-none absolute inset-y-0 z-[1] flex items-center justify-start text-[var(--gym-input-text)]', isTimeOnly ? 'gap-1 whitespace-nowrap text-[0.6875rem]' : 'text-sm')}
        style={{ insetInlineStart: '0.65rem', insetInlineEnd: isTimeOnly ? '2.25rem' : '3rem' }}
      >{isTimeOnly && language === 'ar' ? <>
        <bdi dir="ltr">{new Intl.NumberFormat(localeTag, { minimumIntegerDigits: 2, useGrouping: false }).format(timeFormat === '12h' ? (hour % 12 || 12) : hour)}:{new Intl.NumberFormat(localeTag, { minimumIntegerDigits: 2, useGrouping: false }).format(minute)}</bdi>
        {timeFormat === '12h' ? <span dir="rtl">{hour >= 12 ? 'مساءً' : 'صباحًا'}</span> : null}
      </> : displayValue}</span> : null}
      <button type="button" className={cn('icon-tile col-start-1 row-start-1 z-10 me-1 self-center justify-self-end rounded-lg transition hover:scale-105 active:scale-95 focus-visible:outline-none disabled:opacity-50', isTimeOnly ? 'size-7' : 'size-8')} aria-label={pickerLabel} aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={openPicker}>
        <DateIcon aria-hidden="true" className="size-4" />
      </button>
      {open ? createPortal(
        <div
          ref={popupRef}
          id={`${inputId ?? 'date-time'}-popup`}
          role="dialog"
          aria-label={pickerLabel}
          dir={language.startsWith('ar') ? 'rtl' : 'ltr'}
          className={cn('fixed z-[1200] max-h-[min(70vh,28rem)] overflow-x-hidden overflow-y-auto rounded-2xl border border-[var(--gym-border)] bg-[var(--gym-surface)] text-[var(--gym-text)] shadow-[0_22px_70px_rgb(0_0_0/0.42)] ring-1 ring-black/5', isTimeOnly ? 'p-3' : 'p-4')}
          style={{ top: position.top, left: position.left, width: position.width, maxHeight: position.maxHeight }}
        >
          {!isTimeOnly ? <>
            <div className="mb-3 flex items-center justify-between gap-2">
              <button type="button" title={previousLabel} className="icon-tile size-10 shrink-0 rounded-xl transition hover:-translate-y-0.5 hover:scale-105 active:translate-y-0 focus-visible:outline-none" aria-label={previousLabel} onClick={() => setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
                {locale.startsWith('ar') ? <ChevronRight aria-hidden="true" className="size-5" /> : <ChevronLeft aria-hidden="true" className="size-5" />}
              </button>
              <div className="min-w-0 flex-1 text-center text-base font-bold">{monthTitle}</div>
              <button type="button" title={nextLabel} className="icon-tile size-10 shrink-0 rounded-xl transition hover:-translate-y-0.5 hover:scale-105 active:translate-y-0 focus-visible:outline-none" aria-label={nextLabel} onClick={() => setVisibleMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
                {locale.startsWith('ar') ? <ChevronLeft aria-hidden="true" className="size-5" /> : <ChevronRight aria-hidden="true" className="size-5" />}
              </button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-[var(--gym-text-muted)]" dir="ltr" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}>
              {weekdays.map((day, index) => <span key={`${day}-${index}`} className="py-1">{day}</span>)}
            </div>
            <div className="grid grid-cols-7 gap-1" dir="ltr" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))' }}>
              {days.map((day, index) => {
                if (day === null) return <span key={`empty-${index}`} />;
                const date = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), day);
                const selected = dateValue === toDateKey(date);
                const unavailable = disabledDate(date, min, max);
                return <button key={day} type="button" disabled={unavailable} aria-pressed={selected} onClick={() => chooseDay(date)} className={cn('grid aspect-square place-items-center rounded-xl text-sm tabular-nums transition hover:bg-[var(--gym-primary-soft)] hover:text-[var(--gym-primary)] disabled:cursor-not-allowed disabled:opacity-30', selected && 'bg-[var(--gym-primary)] font-bold text-[var(--gym-primary-foreground)] hover:text-[var(--gym-primary-foreground)]')}>
                  {new Intl.NumberFormat(localeTag, { useGrouping: false }).format(day)}
                </button>;
              })}
            </div>
          </> : null}
          {type !== 'date' ? <div className={cn(isTimeOnly ? 'space-y-2' : 'mt-4 border-t border-[var(--gym-border)] pt-4')}>
            {type === 'datetime-local' ? <div className="mb-3 text-xs font-semibold text-[var(--gym-text-muted)]">{locale.startsWith('ar') ? 'الوقت' : 'Time'}</div> : null}
            {isTimeOnly ? <div className="grid grid-cols-2 gap-3" dir="ltr">
              <div className="min-w-0 space-y-1">
                <div className="text-center text-xs font-semibold text-[var(--gym-text-muted)]">{locale.startsWith('ar') ? 'الساعة' : 'Hour'}</div>
                <div className="flex items-center justify-center gap-1">
                  <button type="button" className="grid size-7 shrink-0 place-items-center rounded-lg border border-[var(--gym-border)] hover:bg-[var(--gym-primary-soft)]" aria-label={locale.startsWith('ar') ? 'تقليل الساعة' : 'Decrease hour'} onClick={() => updateTime(hour - 1, minute)}>−</button>
                  <input aria-label={locale.startsWith('ar') ? 'الساعة' : 'Hour'} type="number" min={timeFormat === '12h' ? '1' : '0'} max={timeFormat === '12h' ? '12' : '23'} value={pad(timeFormat === '12h' ? (hour % 12 || 12) : hour)} onChange={(event) => { const enteredHour = Number(event.currentTarget.value); const nextHour = timeFormat === '12h' ? (enteredHour % 12) + (hour >= 12 ? 12 : 0) : enteredHour; updateTime(nextHour, minute); }} className="control-base h-8 min-h-0 min-w-0 w-12 px-1 text-center font-mono tabular-nums" />
                  <button type="button" className="grid size-7 shrink-0 place-items-center rounded-lg border border-[var(--gym-border)] hover:bg-[var(--gym-primary-soft)]" aria-label={locale.startsWith('ar') ? 'زيادة الساعة' : 'Increase hour'} onClick={() => updateTime(hour + 1, minute)}>+</button>
                </div>
              </div>
              <div className="min-w-0 space-y-1">
                <div className="text-center text-xs font-semibold text-[var(--gym-text-muted)]">{locale.startsWith('ar') ? 'الدقيقة' : 'Minute'}</div>
                <div className="flex items-center justify-center gap-1">
                  <button type="button" className="grid size-7 shrink-0 place-items-center rounded-lg border border-[var(--gym-border)] hover:bg-[var(--gym-primary-soft)]" aria-label={locale.startsWith('ar') ? 'تقليل الدقيقة' : 'Decrease minute'} onClick={() => updateTime(hour, minute - 1)}>−</button>
                  <input aria-label={locale.startsWith('ar') ? 'الدقيقة' : 'Minute'} type="number" min="0" max="59" value={pad(minute)} onChange={(event) => updateTime(hour, Number(event.currentTarget.value))} className="control-base h-8 min-h-0 min-w-0 w-12 px-1 text-center font-mono tabular-nums" />
                  <button type="button" className="grid size-7 shrink-0 place-items-center rounded-lg border border-[var(--gym-border)] hover:bg-[var(--gym-primary-soft)]" aria-label={locale.startsWith('ar') ? 'زيادة الدقيقة' : 'Increase minute'} onClick={() => updateTime(hour, minute + 1)}>+</button>
                </div>
              </div>
            </div> : <div className="flex items-center justify-center gap-3" dir="ltr">
              <div className="flex items-center gap-2">
                <button type="button" className="grid size-8 place-items-center rounded-lg border border-[var(--gym-border)] hover:bg-[var(--gym-primary-soft)]" aria-label={locale.startsWith('ar') ? 'تقليل الساعة' : 'Decrease hour'} onClick={() => updateTime(hour - 1, minute)}>−</button>
                <input aria-label={locale.startsWith('ar') ? 'الساعة' : 'Hour'} type="number" min={timeFormat === '12h' ? '1' : '0'} max={timeFormat === '12h' ? '12' : '23'} value={pad(timeFormat === '12h' ? (hour % 12 || 12) : hour)} onChange={(event) => { const enteredHour = Number(event.currentTarget.value); const nextHour = timeFormat === '12h' ? (enteredHour % 12) + (hour >= 12 ? 12 : 0) : enteredHour; updateTime(nextHour, minute); }} className="control-base w-16 text-center font-mono tabular-nums" />
                <button type="button" className="grid size-8 place-items-center rounded-lg border border-[var(--gym-border)] hover:bg-[var(--gym-primary-soft)]" aria-label={locale.startsWith('ar') ? 'زيادة الساعة' : 'Increase hour'} onClick={() => updateTime(hour + 1, minute)}>+</button>
              </div>
              <span className="text-lg font-bold">:</span>
              <div className="flex items-center gap-2">
                <button type="button" className="grid size-8 place-items-center rounded-lg border border-[var(--gym-border)] hover:bg-[var(--gym-primary-soft)]" aria-label={locale.startsWith('ar') ? 'تقليل الدقيقة' : 'Decrease minute'} onClick={() => updateTime(hour, minute - 1)}>−</button>
                <input aria-label={locale.startsWith('ar') ? 'الدقيقة' : 'Minute'} type="number" min="0" max="59" value={pad(minute)} onChange={(event) => updateTime(hour, Number(event.currentTarget.value))} className="control-base w-16 text-center font-mono tabular-nums" />
                <button type="button" className="grid size-8 place-items-center rounded-lg border border-[var(--gym-border)] hover:bg-[var(--gym-primary-soft)]" aria-label={locale.startsWith('ar') ? 'زيادة الدقيقة' : 'Decrease minute'} onClick={() => updateTime(hour, minute + 1)}>+</button>
              </div>
            </div>}
          </div> : null}
          <div className={cn('flex items-center gap-2', isTimeOnly ? 'mt-2 justify-between' : 'mt-4 justify-end border-t border-[var(--gym-border)] pt-3')}>
            {timeFormat === '12h' ? <button type="button" className="min-h-8 rounded-lg border border-[var(--gym-border)] px-3 text-xs font-bold hover:bg-[var(--gym-primary-soft)]" aria-label={locale.startsWith('ar') ? 'تبديل صباحًا ومساءً' : 'Toggle AM/PM'} onClick={() => updateTime(hour >= 12 ? hour - 12 : hour + 12, minute)}>{locale.startsWith('ar') ? (hour >= 12 ? 'مساءً' : 'صباحًا') : (hour >= 12 ? 'PM' : 'AM')}</button> : null}
            <button type="button" className="rounded-lg px-3 py-2 text-xs font-semibold text-[var(--gym-primary)] hover:bg-[var(--gym-primary-soft)]" onClick={() => setOpen(false)}>{locale.startsWith('ar') ? 'تم' : 'Done'}</button>
          </div>
        </div>, document.body,
      ) : null}
    </div>
  );
});

function disabledDate(date: Date, min?: string | number, max?: string | number): boolean {
  const key = toDateKey(date);
  const minKey = min == null ? undefined : String(min).slice(0, 10);
  const maxKey = max == null ? undefined : String(max).slice(0, 10);
  return Boolean((minKey && key < minKey) || (maxKey && key > maxKey));
}
