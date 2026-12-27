/** Sign-off rules: a document is approved only when every required role has approved the current round. */
import type { DeliveryApproval, DeliveryApprovalRole } from '@/db/types';

/** Roles that have approved `version` since it was last submitted or rejected. */
export function approvedRoles(approvals: DeliveryApproval[], version: number): Set<DeliveryApprovalRole> {
  const roles = new Set<DeliveryApprovalRole>();
  const round = approvals.filter((a) => a.version === version).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const a of round) {
    if (a.decision === 'approved') roles.add(a.role);
    else roles.clear(); // a submission ('pending') or a rejection starts a new round
  }
  return roles;
}

export const missingRoles = (required: DeliveryApprovalRole[], approved: Set<DeliveryApprovalRole>) => required.filter((r) => !approved.has(r));
