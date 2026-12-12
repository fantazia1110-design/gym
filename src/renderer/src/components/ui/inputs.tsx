import {
  Children,
  forwardRef,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ChangeEventHandler,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, CircleAlert } from 'lucide-react';
import { cn } from '@renderer/lib/cn';
import { DateTimeInput } from './DateTimeInput';

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { timeFormat?: '12h' | '24h' }>(function TextInput(
  { className, type, timeFormat, ...rest },
  ref,
) {
  if (type === 'date' || type === 'time' || type === 'datetime-local') {
    return <DateTimeInput ref={ref} type={type as 'date' | 'time' | 'datetime-local'} timeFormat={timeFormat} className={className} {...rest} />;
  }
  return <input ref={ref} type={type} className={cn('control-base', className)} {...rest} />;
});

interface DropdownOption {
  value: string;
  label: ReactNode;
  searchText: string;
  disabled: boolean;
  group?: string;
}

interface SelectInputProps {
  id?: string;
  name?: string;
  form?: string;
  value?: string | number;
  defaultValue?: string | number;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  children?: ReactNode;
  title?: string;
  dir?: 'ltr' | 'rtl' | 'auto';
  tabIndex?: number;
  autoFocus?: boolean;
  onChange?: ChangeEventHandler<HTMLSelectElement>;
  onBlur?: React.FocusEventHandler<HTMLButtonElement>;
  onFocus?: React.FocusEventHandler<HTMLButtonElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLButtonElement>;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean | 'true' | 'false';
  'aria-required'?: boolean | 'true' | 'false';
}

interface OptionElementProps {
  value?: string | number;
  label?: string;
  disabled?: boolean;
  children?: ReactNode;
}

function plainText(node: ReactNode): string {
  return Children.toArray(node)
    .map((child) => typeof child === 'string' || typeof child === 'number' ? String(child) : '')
    .join('')
    .trim();
}

function readOptions(children: ReactNode): DropdownOption[] {
  const out: DropdownOption[] = [];
  const append = (nodes: ReactNode, group?: string) => {
    Children.forEach(nodes, (child) => {
      if (!isValidElement<OptionElementProps>(child)) return;
      if (child.type === 'optgroup') {
        const label = String(child.props['label'] ?? '');
        append(child.props.children, label || group);
        return;
      }
      if (child.type !== 'option') return;
      const label = child.props.label ?? plainText(child.props.children);
      const value = String(child.props.value ?? label);
      out.push({ value, label: child.props.children ?? label, searchText: label, disabled: Boolean(child.props.disabled), ...(group ? { group } : {}) });
    });
  };
  append(children);
  return out;
}

type PopupPosition = { top: number; left: number; width: number; maxHeight: number; placement: 'below' | 'above' };

function popupPosition(anchor: HTMLElement, optionCount: number, direction?: 'ltr' | 'rtl' | 'auto'): PopupPosition {
  const rect = anchor.getBoundingClientRect();
  const resolvedDirection = direction === 'auto' || !direction
    ? (window.getComputedStyle(anchor).direction || document.documentElement.dir || (document.documentElement.lang.startsWith('ar') ? 'rtl' : 'ltr'))
    : direction;
  const margin = 10;
  const gap = 6;
  const availableBelow = Math.max(0, window.innerHeight - rect.bottom - margin - gap);
  const availableAbove = Math.max(0, rect.top - margin - gap);
  const preferredHeight = Math.min(360, Math.max(120, optionCount * 40 + 62));
  const placement: PopupPosition['placement'] =
    availableBelow >= Math.min(preferredHeight, 180) || availableBelow >= availableAbove ? 'below' : 'above';
  const maxHeight = Math.max(56, Math.min(320, placement === 'below' ? availableBelow : availableAbove));
  const width = Math.min(rect.width, window.innerWidth - margin * 2);
  const alignedLeft = resolvedDirection === 'rtl' ? rect.right - width : rect.left;
  const left = Math.max(margin, Math.min(alignedLeft, window.innerWidth - width - margin));
  const top = placement === 'below'
    ? Math.min(window.innerHeight - margin - Math.min(preferredHeight, maxHeight), rect.bottom + gap)
    : Math.max(margin, rect.top - Math.min(preferredHeight, maxHeight) - gap);
  return { top, left, width, maxHeight, placement };
}

export const SelectInput = forwardRef<HTMLSelectElement, SelectInputProps>(function SelectInput(
  {
    id,
    name,
    form,
    value,
    defaultValue,
    disabled = false,
    required,
    className,
    children,
    title,
    dir,
    tabIndex,
    autoFocus,
    onChange,
    onBlur,
    onFocus,
    onKeyDown,
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledBy,
    'aria-describedby': ariaDescribedBy,
    'aria-invalid': ariaInvalid,
    'aria-required': ariaRequired,
  },
  forwardedRef,
) {
  const generatedId = useId();
  const selectId = id ?? `gym-select-${generatedId}`;
  const listboxId = `${selectId}-listbox`;
  const optionIdPrefix = `${selectId}-option`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const nativeSelectRef = useRef<HTMLSelectElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const options = useMemo(() => readOptions(children), [children]);
  const initialValue = String(defaultValue ?? options[0]?.value ?? '');
  const [uncontrolledValue, setUncontrolledValue] = useState(initialValue);
  const selectedValue = value === undefined ? uncontrolledValue : String(value);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === selectedValue));
  const selectedOption = options.find((option) => option.value === selectedValue) ?? options[selectedIndex];
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(selectedIndex);
  const [searchTerm, setSearchTerm] = useState('');
  const [position, setPosition] = useState<PopupPosition | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const normalizedSearchTerm = searchTerm.trim().toLocaleLowerCase();
  const filteredOptions = useMemo(() => options
    .map((option, index) => ({ option, index }))
    .filter(({ option }) => !normalizedSearchTerm || option.searchText.toLocaleLowerCase().includes(normalizedSearchTerm)),
  [normalizedSearchTerm, options]);

  useImperativeHandle(forwardedRef, () => nativeSelectRef.current as HTMLSelectElement, []);

  const refreshPosition = useCallback(() => {
    if (triggerRef.current) setPosition(popupPosition(triggerRef.current, options.length, dir));
  }, [dir, options.length]);

  const openMenu = () => {
    if (disabled) return;
    setSearchTerm('');
    setActiveIndex(selectedIndex);
    refreshPosition();
    setOpen(true);
  };

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!open) return;
    refreshPosition();
    searchInputRef.current?.focus();
    const onOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && (triggerRef.current?.contains(target) || popupRef.current?.contains(target))) return;
      closeMenu();
    };
    document.addEventListener('pointerdown', onOutsidePointer);
    document.addEventListener('scroll', refreshPosition, true);
    window.addEventListener('resize', refreshPosition);
    return () => {
      document.removeEventListener('pointerdown', onOutsidePointer);
      document.removeEventListener('scroll', refreshPosition, true);
      window.removeEventListener('resize', refreshPosition);
    };
  }, [open, closeMenu, refreshPosition]);

  useEffect(() => {
    if (autoFocus) triggerRef.current?.focus();
  }, [autoFocus]);

  const chooseOption = (option: DropdownOption) => {
    if (option.disabled || disabled) return;
    if (value === undefined) setUncontrolledValue(option.value);
    const nativeSelect = nativeSelectRef.current;
    if (nativeSelect) {
      const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
      if (nativeValueSetter) nativeValueSetter.call(nativeSelect, option.value);
      else nativeSelect.value = option.value;
      nativeSelect.dispatchEvent(new Event('change', { bubbles: true }));
    }
    closeMenu(true);
  };

  const onTriggerBlur = (event: React.FocusEvent<HTMLButtonElement>) => {
    if (event.relatedTarget instanceof Node && popupRef.current?.contains(event.relatedTarget)) return;
    onBlur?.(event);
    closeMenu();
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    const enabled = filteredOptions.filter(({ option }) => !option.disabled).map(({ index }) => index);
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        openMenu();
        return;
      }
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      if (enabled.length === 0) return;
      const currentPosition = enabled.indexOf(activeIndex);
      const nextPosition = currentPosition < 0
        ? (direction > 0 ? 0 : enabled.length - 1)
        : (currentPosition + direction + enabled.length) % enabled.length;
      setActiveIndex(enabled[nextPosition] ?? selectedIndex);
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      if (!open) openMenu();
      setActiveIndex(event.key === 'Home' ? (enabled[0] ?? 0) : (enabled.at(-1) ?? 0));
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (open) {
        const option = options[activeIndex];
        if (option) chooseOption(option);
      } else {
        openMenu();
      }
    }
  };

  const popupDirection = open && position && typeof window !== 'undefined'
    ? (dir === 'ltr' || dir === 'rtl'
      ? dir
      : (window.getComputedStyle(triggerRef.current!).direction || document.documentElement.dir || (document.documentElement.lang.startsWith('ar') ? 'rtl' : 'ltr')) as 'ltr' | 'rtl')
    : undefined;
  let previousGroup: string | undefined;
  const searchLabel = typeof document !== 'undefined' && document.documentElement.lang.startsWith('ar') ? 'بحث في الخيارات' : 'Search options';
  const noOptionsLabel = typeof document !== 'undefined' && document.documentElement.lang.startsWith('ar') ? 'لا توجد خيارات مطابقة' : 'No matching options';
  const popup = open && position && typeof document !== 'undefined'
    ? createPortal(
        <div
          ref={popupRef}
          dir={popupDirection}
          className="gym-select-popup"
          data-placement={position.placement}
          style={{ top: position.top, left: position.left, width: position.width, maxHeight: position.maxHeight }}
        >
          <input
            ref={searchInputRef}
            type="search"
            role="searchbox"
            aria-label={searchLabel}
            autoComplete="off"
            className="gym-select-search control-base"
            placeholder={searchLabel}
            value={searchTerm}
            onChange={(event) => {
              const nextSearch = event.currentTarget.value;
              setSearchTerm(nextSearch);
              const normalized = nextSearch.trim().toLocaleLowerCase();
              const firstMatch = options.findIndex((option) => !option.disabled && (!normalized || option.searchText.toLocaleLowerCase().includes(normalized)));
              setActiveIndex(firstMatch >= 0 ? firstMatch : selectedIndex);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                closeMenu(true);
                return;
              }
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const enabled = filteredOptions.filter(({ option }) => !option.disabled).map(({ index }) => index);
                if (!enabled.length) return;
                const direction = event.key === 'ArrowDown' ? 1 : -1;
                const currentPosition = enabled.indexOf(activeIndex);
                const nextPosition = currentPosition < 0
                  ? (direction > 0 ? 0 : enabled.length - 1)
                  : (currentPosition + direction + enabled.length) % enabled.length;
                setActiveIndex(enabled[nextPosition] ?? selectedIndex);
                return;
              }
              if (event.key === 'Enter') {
                event.preventDefault();
                const option = options[activeIndex];
                if (option && filteredOptions.some(({ index }) => index === activeIndex)) chooseOption(option);
              }
            }}
          />
          <div id={listboxId} role="listbox" aria-label={ariaLabel} aria-labelledby={ariaLabelledBy} dir={popupDirection}>
            {filteredOptions.length > 0 ? filteredOptions.map(({ option, index }) => {
              const showGroup = option.group && option.group !== previousGroup;
              previousGroup = option.group;
              return (
                <div key={`${option.value}-${index}`}>
                  {showGroup ? <div className="gym-select-group-label">{option.group}</div> : null}
                  <div
                    id={`${optionIdPrefix}-${index}`}
                    role="option"
                    aria-selected={option.value === selectedValue}
                    aria-disabled={option.disabled || undefined}
                    data-active={index === activeIndex || undefined}
                    className={cn('gym-select-option', option.value === selectedValue && 'is-selected', option.disabled && 'is-disabled')}
                    onPointerMove={() => { if (!option.disabled) setActiveIndex(index); }}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => chooseOption(option)}
                  >
                    <span className="min-w-0 flex-1 whitespace-normal break-words">{option.label}</span>
                    {option.value === selectedValue ? <Check aria-hidden="true" className="size-4 shrink-0" /> : null}
                  </div>
                </div>
              );
            }) : <div className="gym-select-no-results" role="status">{noOptionsLabel}</div>}
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <span className={cn('relative block w-full', className)}>
      <button
        ref={triggerRef}
        id={selectId}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        aria-required={ariaRequired ?? required ?? undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open ? `${optionIdPrefix}-${activeIndex}` : undefined}
        aria-valuetext={plainText(selectedOption?.label ?? selectedValue)}
        disabled={disabled}
        title={title}
        dir={dir}
        tabIndex={tabIndex}
        autoFocus={autoFocus}
        onBlur={onTriggerBlur}
        onFocus={onFocus}
        onKeyDown={onTriggerKeyDown}
        onClick={() => open ? closeMenu() : openMenu()}
        className={cn(
          'gym-select-trigger control-base flex cursor-pointer items-center justify-between gap-3 text-start hover:border-[rgb(var(--gym-primary-rgb)/0.55)] hover:bg-[var(--gym-elevated)] focus-visible:border-[var(--gym-primary)] disabled:cursor-not-allowed disabled:opacity-70',
          open && 'is-open border-[var(--gym-primary)] shadow-[0_0_0_3px_rgb(var(--gym-primary-rgb)/0.12)]',
          ariaInvalid && 'border-[var(--gym-danger-solid)]',
        )}
      >
        <span className="min-w-0 flex-1 whitespace-normal break-words leading-snug">{selectedOption?.label ?? selectedValue}</span>
        <span className={cn('gym-select-caret', open && 'is-open')} aria-hidden="true">
          <ChevronDown className="size-4" />
        </span>
      </button>
      <select
        ref={nativeSelectRef}
        aria-hidden="true"
        tabIndex={-1}
        className="gym-select-native"
        style={{ display: 'none' }}
        name={name}
        form={form}
        required={required}
        disabled={disabled}
        value={selectedValue}
        onChange={onChange ?? (() => undefined)}
      >
        {children}
      </select>
      {popup}
    </span>
  );
});

export const TextareaInput = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function TextareaInput({ className, rows = 3, ...rest }, ref) {
    return <textarea ref={ref} rows={rows} className={cn('control-base min-h-22 resize-y py-2.5', className)} {...rest} />;
  },
);

export function Checkbox({
  label,
  description,
  className,
  id,
  framed = false,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & {
  label: ReactNode;
  description?: ReactNode;
  framed?: boolean;
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <label
      htmlFor={inputId}
      className={cn(
        'group flex cursor-pointer items-start gap-3 select-none',
        framed &&
          'rounded-[var(--gym-radius-input)] border border-[var(--gym-border)] bg-[var(--gym-surface-alt)] px-3 py-2.5 transition-[border-color,background-color,box-shadow] duration-(--gym-duration-fast) hover:border-[var(--gym-border-strong)] has-checked:border-[var(--gym-primary)] has-checked:bg-[var(--gym-primary-soft)]',
        rest.disabled && 'cursor-not-allowed opacity-65',
        className,
      )}
    >
      <input id={inputId} type="checkbox" className="gym-checkbox mt-0.5" {...rest} />
      <span className="min-w-0 text-sm leading-relaxed">
        <span className="block font-semibold text-[var(--gym-text)]">{label}</span>
        {description ? <span className="mt-0.5 block text-xs text-[var(--gym-text-muted)]">{description}</span> : null}
      </span>
    </label>
  );
}

export function Field({
  label,
  htmlFor,
  required,
  optionalBadge,
  labelAside,
  error,
  hint,
  children,
  className,
}: {
  label: ReactNode;
  htmlFor?: string;
  required?: boolean;
  /** Rendered OUTSIDE <label> so accessible input names stay exact. */
  optionalBadge?: ReactNode;
  labelAside?: ReactNode;
  error?: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const autoId = useId();
  const errId = `err-${autoId}`;
  const labelClass = cn(
    'text-[0.82rem] font-semibold text-[var(--gym-text)]',
    required && "after:ms-1 after:text-[var(--gym-danger)] after:content-['*']",
  );
  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      <div className="flex min-h-[1.15rem] items-center justify-between gap-2">
        {htmlFor ? (
          <label htmlFor={htmlFor} className={cn('cursor-pointer', labelClass)}>
            {label}
          </label>
        ) : (
          <div className={labelClass}>{label}</div>
        )}
        {labelAside ?? (optionalBadge ? <span className="text-[0.8125rem] font-medium text-[var(--gym-text-muted)]">{optionalBadge}</span> : null)}
      </div>
      {children}
      {error ? (
        <p id={errId} role="alert" className="flex items-start gap-1.5 text-xs font-semibold text-[var(--gym-danger)]">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p className="text-xs leading-relaxed text-[var(--gym-text-muted)]">{hint}</p>
      ) : null}
    </div>
  );
}
