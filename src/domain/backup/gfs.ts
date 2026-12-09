export interface RetentionPolicy {
  daily: number;
  weekly: number;
  monthly: number;
}

export interface BackupRetentionCandidate {
  id: string;
  createdAt: string; // ISO UTC
  verified: boolean;
  pinned?: boolean;
  triggerType?: string;
  gfsBucket?: 'daily' | 'weekly' | 'monthly' | 'pinned';
}

export interface RetentionDecision {
  keepIds: Set<string>;
  deleteIds: string[];
  assignments: Record<string, 'daily' | 'weekly' | 'monthly' | 'pinned' | 'protected'>;
}

function isoDay(iso: string): string {
  return iso.slice(0, 10);
}

function isoWeekKey(iso: string): string {
  const d = new Date(`${isoDay(iso)}T00:00:00.000Z`);
  const day = d.getUTCDay();
  const mondayOffset = (day + 6) % 7;
  d.setUTCDate(d.getUTCDate() - mondayOffset);
  return d.toISOString().slice(0, 10);
}

/**
 * Grandfather-Father-Son pruning decision:
 * - Never deletes unverified, pinned, pre-restore/pre-destructive backups, or the newest verified backup.
 * - Keeps newest N distinct days, newest M distinct ISO weeks, newest K distinct months (by newest backup in each bucket).
 * - Caller MUST only invoke pruning after a new backup has been created and verified.
 */
export function planGfsRetention(
  candidates: readonly BackupRetentionCandidate[],
  policy: RetentionPolicy,
  newestVerifiedId: string,
): RetentionDecision {
  const sorted = [...candidates].sort((a, b) => (a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1));
  const keep = new Set<string>([newestVerifiedId]);
  const assignments: Record<string, RetentionDecision['assignments'][string]> = {};
  const eligible: BackupRetentionCandidate[] = [];

  for (const c of sorted) {
    if (c.pinned || c.gfsBucket === 'pinned') {
      keep.add(c.id);
      assignments[c.id] = 'pinned';
    } else if (!c.verified || c.triggerType === 'pre_restore' || c.triggerType === 'pre_destructive') {
      keep.add(c.id);
      assignments[c.id] = 'protected';
    } else {
      eligible.push(c);
    }
  }
  if (eligible.length > 0) keep.add(eligible[0]!.id);

  const pickBuckets = (
    keyFn: (c: BackupRetentionCandidate) => string,
    limit: number,
    label: 'daily' | 'weekly' | 'monthly',
  ) => {
    const seen = new Set<string>();
    let count = 0;
    for (const c of eligible) {
      const k = keyFn(c);
      if (seen.has(k)) continue;
      seen.add(k);
      count += 1;
      if (count <= limit) {
        keep.add(c.id);
        assignments[c.id] ??= label;
      }
    }
  };

  pickBuckets((c) => isoDay(c.createdAt), Math.max(1, policy.daily), 'daily');
  pickBuckets((c) => isoWeekKey(c.createdAt), Math.max(1, policy.weekly), 'weekly');
  pickBuckets((c) => isoDay(c.createdAt).slice(0, 7), Math.max(1, policy.monthly), 'monthly');

  const deleteIds = eligible.filter((c) => !keep.has(c.id)).map((c) => c.id);
  return { keepIds: keep, deleteIds, assignments };
}
