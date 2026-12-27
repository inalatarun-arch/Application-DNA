import { describe, expect, it } from 'vitest';
import { approvedRoles, missingRoles } from '@/lib/approvals';
import type { DeliveryApproval } from '@/db/types';

let n = 0;
const entry = (role: DeliveryApproval['role'], decision: DeliveryApproval['decision'], version = 2) => ({ role, decision, version, createdAt: `2026-01-01T00:00:0${n++}.000Z` }) as DeliveryApproval;

describe('sign-off', () => {
  it('waits for every required role', () => {
    n = 0;
    const got = approvedRoles([entry('business-analyst', 'pending'), entry('business-owner', 'approved')], 2);
    expect(missingRoles(['business-owner', 'project-sponsor'], got)).toEqual(['project-sponsor']);
  });
  it('ignores approvals of an older version or an earlier round', () => {
    n = 0;
    const list = [entry('business-owner', 'approved', 1), entry('project-sponsor', 'approved'), entry('business-owner', 'rejected'), entry('business-analyst', 'pending')];
    expect(approvedRoles(list, 2).size).toBe(0);
  });
});
