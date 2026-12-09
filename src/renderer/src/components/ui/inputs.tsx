import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '@renderer/lib/cn';

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextInput(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cn('control-base w-full text-sm', className)} {...rest} />;
});

export const SelectInput = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function SelectInput(
  { className, children, ...rest },
  ref,
) {
  return (
    <select
      ref={ref}
      className={cn('control-base w-full cursor-pointer text-sm [&>option]:bg-[var(--gym-dropdown-bg)] [&>option]:text-[var(--gym-text)]', className)}
      {...rest}
    >
      {children}
    </select>
  );
});

export const TextareaInput = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function TextareaInput({ className, rows = 3, ...rest }, ref) {
    return <textarea ref={ref} rows={rows} className={cn('control-base min-h-20 w-full resize-y py-2 text-sm', className)} {...rest} />;
  },
);

export function Checkbox({
  label,
  description,
  className,
  id,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; description?: ReactNode }) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <label htmlFor={inputId} className={cn('flex cursor-pointer items-start gap-2.5 select-none', rest.disabled && 'cursor-not-allowed opacity-70', className)}>
      <input
        id={inputId}
        type="checkbox"
        className="mt-1 size-4 shrink-0 cursor-pointer accent-[var(--gym-primary)] disabled:cursor-not-allowed"
        {...rest}
      />
      <span className="min-w-0 text-sm leading-relaxed">
        <span className="block font-medium text-[var(--gym-text)]">{label}</span>
        {description ? <span className="mt-0.5 block text-xs text-[var(--gym-text-muted)]">{description}</span> : null}
      </span>
    </label>
  );
}

export function Field({
  label,
  htmlFor,
  required,
  error,
  hint,
  children,
  className,
}: {
  label: ReactNode;
  htmlFor?: string;
  required?: boolean;
  error?: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const autoId = useId();
  const errId = `err-${autoId}`;
  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      {htmlFor ? (
        <label
          htmlFor={htmlFor}
          className={cn(
            'flex items-center gap-1.5 text-sm font-semibold text-[var(--gym-text)]',
            required && "after:text-[var(--gym-danger)] after:content-['*']",
          )}
        >
          <span>{label}</span>
        </label>
      ) : (
        <div className="text-sm font-semibold text-[var(--gym-text)]">{label}</div>
      )}
      {children}
      {error ? (
        <p id={errId} role="alert" className="text-xs font-medium text-[var(--gym-danger)]">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-[var(--gym-text-muted)]">{hint}</p>
      ) : null}
    </div>
  );
}
