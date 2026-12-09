import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@renderer/lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--gym-primary)] text-[var(--gym-primary-foreground)] hover:bg-[var(--gym-primary-hover)] active:bg-[var(--gym-primary-active)] border border-transparent',
  secondary:
    'bg-[var(--gym-secondary)] text-[var(--gym-secondary-foreground)] hover:bg-[var(--gym-secondary-hover)] border border-[var(--gym-border)]',
  outline:
    'bg-transparent text-[var(--gym-text)] border border-[var(--gym-border-strong)] hover:bg-[var(--gym-surface-alt)]',
  ghost:
    'bg-transparent text-[var(--gym-text-muted)] hover:text-[var(--gym-text)] hover:bg-[var(--gym-surface-alt)] border border-transparent',
  danger:
    'bg-[var(--gym-danger-solid)] text-[var(--gym-on-danger)] hover:opacity-92 border border-transparent',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'min-h-8 px-3 text-xs gap-1.5',
  md: 'min-h-[var(--gym-control-height)] px-4 text-sm gap-2',
  lg: 'min-h-11 px-5 text-base gap-2.5',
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
        'inline-flex cursor-pointer select-none items-center justify-center font-semibold whitespace-nowrap',
        'rounded-[var(--gym-radius-button)] transition-[background-color,color,border-color,opacity] duration-(--gym-duration-fast)',
        'disabled:cursor-not-allowed disabled:border-transparent disabled:bg-[var(--gym-button-disabled-bg)] disabled:text-[var(--gym-button-disabled-text)] disabled:opacity-90',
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
