import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@renderer/lib/cn';

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('surface-card density-pad min-w-0', className)} {...rest} />;
}

export type Tone = 'info' | 'success' | 'warning' | 'danger' | 'neutral';

const ALERT_TONES: Record<Exclude<Tone, 'neutral'>, string> = {
  info: 'border-[var(--gym-info-solid)] bg-[var(--gym-info-soft)] text-[var(--gym-info)]',
  success: 'border-[var(--gym-success-solid)] bg-[var(--gym-success-soft)] text-[var(--gym-success)]',
  warning: 'border-[var(--gym-warning-solid)] bg-[var(--gym-warning-soft)] text-[var(--gym-warning)]',
  danger: 'border-[var(--gym-danger-solid)] bg-[var(--gym-danger-soft)] text-[var(--gym-danger)]',
};

export function Alert({
  tone = 'info',
  title,
  children,
  className,
}: {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn(
        'rounded-[var(--gym-radius-card)] border-s-4 px-4 py-3 text-sm',
        tone === 'neutral'
          ? 'border-[var(--gym-border-strong)] bg-[var(--gym-surface-alt)] text-[var(--gym-text)]'
          : ALERT_TONES[tone],
        className,
      )}
    >
      {title ? <div className="mb-1 font-bold">{title}</div> : null}
      {children ? <div className="leading-relaxed [&_code]:text-[var(--gym-text)]">{children}</div> : null}
    </div>
  );
}

const BADGE_TONES: Record<Tone, string> = {
  info: 'bg-[var(--gym-info-soft)] text-[var(--gym-info)] border-[var(--gym-info-solid)]',
  success: 'bg-[var(--gym-success-soft)] text-[var(--gym-success)] border-[var(--gym-success-solid)]',
  warning: 'bg-[var(--gym-warning-soft)] text-[var(--gym-warning)] border-[var(--gym-warning-solid)]',
  danger: 'bg-[var(--gym-danger-soft)] text-[var(--gym-danger)] border-[var(--gym-danger-solid)]',
  neutral: 'bg-[var(--gym-surface-alt)] text-[var(--gym-text-muted)] border-[var(--gym-border)]',
};

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold', BADGE_TONES[tone], className)}>
      {children}
    </span>
  );
}
