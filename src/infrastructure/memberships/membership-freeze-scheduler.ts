import type { ServiceRuntime } from '../../application/context';
import { expireDueMembershipFreezes } from '../../application/memberships/freeze-expiry';
import { SYSTEM_ACTOR } from '../../security/rbac';

const CHECK_INTERVAL_MS = 60_000;

/** Reconciles elapsed freeze windows on startup and periodically while the desktop app is running. */
export class MembershipFreezeScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly runtime: ServiceRuntime) {}

  runOnce(): number {
    return this.runtime.db.tx((tx) => expireDueMembershipFreezes(this.runtime, tx, SYSTEM_ACTOR, this.runtime.today(tx)));
  }

  start(): void {
    if (this.timer) return;
    const run = () => {
      try {
        this.runOnce();
      } catch (error) {
        console.error('[membership-freeze-scheduler] Failed to expire scheduled freezes.', error);
      }
    };
    run();
    this.timer = setInterval(run, CHECK_INTERVAL_MS);
    this.timer.unref?.();
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }
}
