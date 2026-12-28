import { describe, expect, it } from 'vitest';
import { pickSpecialist } from '@/lib/specialists';

describe('pickSpecialist', () => {
  it.each([
    ['Write UAT test cases for supplier approval', 'tester'],
    ['Which API writes to the invoice table?', 'developer'],
    ['Turn this change request into user stories with acceptance criteria', 'analyst'],
    ['What should I fix first?', 'delivery'],
    ['Is the release on track?', 'delivery'],
    ['Find the root cause of this bug in the payment service', 'developer'],
    ['Hello there', 'general'],
    ['Who owns SAP?', 'general'],
  ])('%s -> %s', (q, mode) => expect(pickSpecialist(q)).toBe(mode));
});
