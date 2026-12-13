import { describe, expect, it } from 'vitest';
import { IPC_COMMANDS } from '../../src/shared/ipc/contracts';

describe('IPC command contracts', () => {
  it('accepts stable bootstrap membership plan IDs when creating a subscription', () => {
    const result = IPC_COMMANDS['memberships.create'].safeParse({
      sessionToken: 'session-token-for-contract-test',
      memberId: '42c8ae35-42aa-4ea4-96c0-49324e95e691',
      planId: 'plan-init-monthly',
    });

    expect(result.success).toBe(true);
  });
});
