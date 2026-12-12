import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@renderer/lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'border border-transparent bg-[var(--gym-primary)] text-[var(--gym-primary-foreground)] ' +
    'hover:bg-[var(--gym-primary-active)] active:bg-[var(--gym-primary-active)]',
  secondary:
    'border border-[var(--gym-border)] bg-[var(--gym-secondary)] text-[var(--gym-secondary-foreground)] ' +
    'hover:border-[var(--gym-border-strong)] hover:bg-[var(--gym-secondary-hover)]',
  outline:
    'border border-[var(--gym-border-strong)] bg-transparent text-[var(--gym-text)] ' +
    'hover:border-[var(--gym-primary)] hover:bg-[var(--gym-surface-alt)]',
  ghost:
    'border border-transparent bg-transparent text-[var(--gym-text-muted)] hover:bg-[var(--gym-surface-alt)] hover:text-[var(--gym-text)]',
  danger:
    'border border-transparent bg-[var(--gym-danger-solid)] text-[var(--gym-on-danger)] ' +
    'hover:brightness-105 active:brightness-95',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'min-h-8 px-3 text-[length:var(--gym-font-size)] gap-1.5',
  md: 'min-h-[var(--gym-control-height)] px-4 text-[length:var(--gym-font-size)] gap-2',
  lg: 'min-h-11 px-5 text-[length:var(--gym-font-size)] gap-2',
};

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cn('inline-block size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent', className)}
    />
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading = false, disabled, className, type = 'button', children, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-variant={variant}
      className={cn(
        'gym-button relative inline-flex cursor-pointer select-none items-center justify-center font-bold whitespace-nowrap',
        'rounded-[calc(var(--gym-radius-button)-2px)] transition-[background-color,color,border-color,filter] duration-(--gym-duration-fast) ease-out',
        'disabled:cursor-not-allowed disabled:border-[var(--gym-border)] disabled:bg-[var(--gym-button-disabled-bg)] disabled:bg-none disabled:text-[var(--gym-button-disabled-text)] disabled:opacity-75 disabled:brightness-100',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner /> : null}
      {children}
    </button>
  );
});
