import type { HTMLAttributes, ReactNode } from 'react';
import { CheckCircle2, Info, ShieldAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import { cn } from '@renderer/lib/cn';

export function Card({
  className,
  interactive = false,
  glass = false,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { interactive?: boolean; glass?: boolean }) {
  return (
    <div
      className={cn(glass ? 'glass-panel' : 'surface-card', 'density-pad min-w-0', interactive && 'card-interactive', className)}
      {...rest}
    />
  );
}

export type Tone = 'info' | 'success' | 'warning' | 'danger' | 'neutral';

const ALERT_TONES: Record<Exclude<Tone, 'neutral'>, { box: string; icon: LucideIcon }> = {
  info: {
    box: 'border-[rgb(var(--gym-info-rgb)/0.35)] bg-[var(--gym-info-soft)] text-[var(--gym-info)]',
    icon: Info,
  },
  success: {
    box: 'border-[rgb(var(--gym-success-rgb)/0.35)] bg-[var(--gym-success-soft)] text-[var(--gym-success)]',
    icon: CheckCircle2,
  },
  warning: {
    box: 'border-[rgb(var(--gym-warning-rgb)/0.4)] bg-[var(--gym-warning-soft)] text-[var(--gym-warning)]',
    icon: TriangleAlert,
  },
  danger: {
    box: 'border-[rgb(var(--gym-danger-rgb)/0.4)] bg-[var(--gym-danger-soft)] text-[var(--gym-danger)]',
    icon: ShieldAlert,
  },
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
  const spec = tone === 'neutral' ? null : ALERT_TONES[tone];
  const Icon = spec?.icon ?? Info;
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-3 rounded-[var(--gym-radius-input)] border px-3.5 py-3 text-sm animate-fade-in',
        spec ? spec.box : 'border-[var(--gym-border-strong)] bg-[var(--gym-surface-alt)] text-[var(--gym-text)]',
        className,
      )}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-[18px] shrink-0" />
      <div className="min-w-0 flex-1">
        {title ? <div className="font-bold leading-snug">{title}</div> : null}
        {children ? (
          <div className={cn('leading-relaxed [&_code]:text-[var(--gym-text)]', title && 'mt-1 text-[0.82rem]')}>{children}</div>
        ) : null}
      </div>
    </div>
  );
}

const BADGE_TONES: Record<Tone, string> = {
  info: 'bg-[var(--gym-info-soft)] text-[var(--gym-info)] border-[rgb(var(--gym-info-rgb)/0.32)]',
  success: 'bg-[var(--gym-success-soft)] text-[var(--gym-success)] border-[rgb(var(--gym-success-rgb)/0.32)]',
  warning: 'bg-[var(--gym-warning-soft)] text-[var(--gym-warning)] border-[rgb(var(--gym-warning-rgb)/0.35)]',
  danger: 'bg-[var(--gym-danger-soft)] text-[var(--gym-danger)] border-[rgb(var(--gym-danger-rgb)/0.35)]',
  neutral: 'bg-[var(--gym-surface-alt)] text-[var(--gym-text-muted)] border-[var(--gym-border)]',
};

export function Badge({
  tone = 'neutral',
  dot = false,
  children,
  className,
}: {
  tone?: Tone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-5 whitespace-nowrap',
        BADGE_TONES[tone],
        className,
      )}
    >
      {dot ? <span aria-hidden="true" className="size-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}

export function IconTile({
  icon: Icon,
  className,
  size = 'md',
}: {
  icon: LucideIcon;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'icon-tile',
        size === 'sm' && 'size-8',
        size === 'md' && 'size-10',
        size === 'lg' && 'size-12',
        className,
      )}
    >
      <Icon className={cn(size === 'sm' ? 'size-4' : size === 'lg' ? 'size-[22px]' : 'icon-token')} />
    </span>
  );
}

export function FormSection({
  icon,
  title,
  description,
  action,
  children,
  className,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('soft-panel p-3.5 sm:p-4', className)}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-start gap-2.5">
          {icon ? <IconTile icon={icon} size="sm" /> : null}
          <div className="min-w-0">
            <h3 className="text-sm font-bold leading-snug text-[var(--gym-text)]">{title}</h3>
            {description ? <p className="mt-0.5 text-[11.5px] leading-relaxed text-[var(--gym-text-muted)]">{description}</p> : null}
          </div>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function StatusDot({ tone = 'success', pulse = false, className }: { tone?: Tone; pulse?: boolean; className?: string }) {
  const color =
    tone === 'success'
      ? 'bg-[var(--gym-success)]'
      : tone === 'danger'
        ? 'bg-[var(--gym-danger)]'
        : tone === 'warning'
          ? 'bg-[var(--gym-warning)]'
          : tone === 'info'
            ? 'bg-[var(--gym-info)]'
            : 'bg-[var(--gym-text-muted)]';
  return <span aria-hidden="true" className={cn('inline-block size-2 shrink-0 rounded-full', color, pulse && 'animate-pulse-dot', className)} />;
}
