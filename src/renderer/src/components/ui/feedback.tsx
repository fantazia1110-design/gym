import type { HTMLAttributes, ReactNode } from 'react';
import { CheckCircle2, Info, ShieldAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import { cn } from '@renderer/lib/cn';

export function Card({
  className,
  interactive = false,
  ...rest
}: HTMLAttributes<HTMLDivElement> & { interactive?: boolean }) {
  return (
    <div
      className={cn('surface-card density-pad min-w-0', interactive && 'card-interactive', className)}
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
        'flex items-start gap-2.5 rounded-[calc(var(--gym-radius-input)-2px)] border px-3 py-2.5 text-sm',
        spec ? spec.box : 'border-[var(--gym-border)] bg-[var(--gym-surface-alt)] text-[var(--gym-text)]',
        className,
      )}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        {title ? <div className="font-semibold leading-snug">{title}</div> : null}
        {children ? (
          <div className={cn('leading-relaxed [&_code]:text-[var(--gym-text)]', title && 'mt-0.5 text-[0.82rem]')}>{children}</div>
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
      data-tone={tone}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2 py-px text-[0.8125rem] font-semibold leading-[1.35rem] whitespace-nowrap',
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
        size === 'sm' && 'size-7',
        size === 'md' && 'size-9',
        size === 'lg' && 'size-11',
        className,
      )}
    >
      <Icon className={cn(size === 'sm' ? 'size-3.5' : size === 'lg' ? 'size-5' : 'size-4')} />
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
  framed = false,
}: {
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Opt-in bordered panel; default is a quiet section without box-in-box chrome. */
  framed?: boolean;
}) {
  return (
    <section className={cn(framed ? 'soft-panel p-3.5 sm:p-4' : 'py-1', className)}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-start gap-2">
          {icon ? <IconTile icon={icon} size="sm" /> : null}
          <div className="min-w-0">
            <h3 className="text-[0.85rem] font-bold leading-snug text-[var(--gym-text)]">{title}</h3>
            {description ? <p className="mt-0.5 text-xs leading-relaxed text-[var(--gym-text-muted)]">{description}</p> : null}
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
