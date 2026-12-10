import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { ChevronDown, CircleAlert } from 'lucide-react';
import { cn } from '@renderer/lib/cn';

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextInput(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cn('control-base', className)} {...rest} />;
});

export const SelectInput = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function SelectInput(
  { className, children, ...rest },
  ref,
) {
  return (
    <span className={cn('relative block w-full', className)}>
      <select ref={ref} className="control-base cursor-pointer pe-9" {...rest}>
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-[var(--gym-text-muted)]"
      />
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
        {labelAside ?? (optionalBadge ? <span className="text-[11px] font-medium text-[var(--gym-text-muted)]">{optionalBadge}</span> : null)}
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
