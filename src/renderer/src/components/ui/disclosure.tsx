import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@renderer/lib/cn';

/**
 * Native <details> wrapper for secondary/optional settings.
 * Opens automatically (and never auto-closes) when it holds entered values or a validation error.
 */
export function Disclosure({
  title,
  summary,
  defaultOpen = false,
  hasError = false,
  errorCount = 0,
  children,
  className,
}: {
  title: ReactNode;
  summary?: ReactNode;
  defaultOpen?: boolean;
  hasError?: boolean;
  errorCount?: number;
  children: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(Boolean(defaultOpen || hasError));

  useEffect(() => {
    if (defaultOpen || hasError) setOpen(true);
  }, [defaultOpen, hasError]);

  return (
    <details
      open={open}
      className={cn(
        'disclosure',
        hasError && 'border-[rgb(var(--gym-danger-rgb)/0.55)]',
        className,
      )}
    >
      <summary
        onClick={(e) => {
          // Single source of truth for mouse, Enter, and Space activation of <summary>.
          e.preventDefault();
          setOpen((v) => !v);
        }}
      >
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <span>{title}</span>
          {hasError ? (
            <span className="text-[0.8125rem] font-semibold text-[var(--gym-danger)]">
              {errorCount > 1 ? `(${errorCount})` : '•'}
            </span>
          ) : summary ? (
            <span className="min-w-0 whitespace-normal break-words text-[0.8125rem] font-normal text-[var(--gym-text-muted)]">{summary}</span>
          ) : null}
        </span>
        <ChevronDown aria-hidden="true" className="disclosure-chevron size-4" />
      </summary>
      <div className="disclosure-body">{children}</div>
    </details>
  );
}

/** Counts client/server field errors belonging to an optional group (supports nested paths like workingHours.0.open). */
export function countGroupErrors(
  errors: Record<string, string | undefined>,
  keys: readonly string[],
): number {
  let count = 0;
  for (const [path, message] of Object.entries(errors)) {
    if (!message) continue;
    if (keys.some((key) => path === key || path.startsWith(`${key}.`))) count += 1;
  }
  return count;
}
