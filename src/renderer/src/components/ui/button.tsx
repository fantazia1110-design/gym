import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@renderer/lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'border border-[rgb(var(--gym-primary-rgb)/0.4)] text-[var(--gym-primary-foreground)] ' +
    'bg-[linear-gradient(180deg,rgb(255_255_255/0.14),transparent_55%),linear-gradient(135deg,var(--gym-primary),var(--gym-primary-active))] ' +
    'shadow-[0_8px_20px_-10px_rgb(var(--gym-primary-rgb)/0.7),inset_0_1px_0_rgb(255_255_255/0.18)] ' +
    'hover:brightness-105 hover:shadow-[0_12px_26px_-10px_rgb(var(--gym-primary-rgb)/0.8)] active:brightness-95',
  secondary:
    'bg-[var(--gym-secondary)] text-[var(--gym-secondary-foreground)] border border-[var(--gym-border)] ' +
    'hover:bg-[var(--gym-secondary-hover)] hover:border-[var(--gym-border-strong)] shadow-[0_1px_2px_rgb(0_0_0/0.06)]',
  outline:
    'bg-[rgb(var(--gym-surface-rgb)/0.65)] text-[var(--gym-text)] border border-[var(--gym-border-strong)] ' +
    'hover:bg-[var(--gym-surface-alt)] hover:border-[var(--gym-primary)]',
  ghost:
    'bg-transparent text-[var(--gym-text-muted)] hover:text-[var(--gym-text)] hover:bg-[var(--gym-surface-alt)] border border-transparent',
  danger:
    'bg-[var(--gym-danger-solid)] text-[var(--gym-on-danger)] border border-transparent ' +
    'shadow-[0_8px_18px_-10px_rgb(var(--gym-danger-rgb)/0.65)] hover:brightness-105 active:brightness-95',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'min-h-9 px-3.5 text-xs gap-1.5',
  md: 'min-h-[var(--gym-control-height)] px-4 text-sm gap-2',
  lg: 'min-h-12 px-6 text-[0.95rem] gap-2.5',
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
      className={cn(
        'relative inline-flex cursor-pointer select-none items-center justify-center font-semibold whitespace-nowrap',
        'rounded-[var(--gym-radius-button)] transition-[background-color,color,border-color,box-shadow,transform,filter] duration-(--gym-duration-fast) ease-out',
        'hover:-translate-y-px active:translate-y-0',
        'disabled:translate-y-0 disabled:cursor-not-allowed disabled:border-[var(--gym-border)] disabled:bg-none disabled:bg-[var(--gym-button-disabled-bg)] disabled:text-[var(--gym-button-disabled-text)] disabled:opacity-80 disabled:shadow-none disabled:brightness-100',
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
