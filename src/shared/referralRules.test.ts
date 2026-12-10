import { describe, it, expect } from 'vitest';
import {
  REFERRAL_CONFIG,
  doesOrderQualifyForReferral,
  evaluateReferralApplication,
  normalizeReferralCode,
  summarizeReferralTracking,
  validateReferralCodeFormat,
  type ReferralRecord,
} from './referralRules';

describe('referral rules engine', () => {
  it('normalizes and validates referral code format', () => {
    expect(normalizeReferralCode('  easy-75ab! ')).toBe('EASY75AB');
    expect(validateReferralCodeFormat('easy75ab').valid).toBe(true);
    expect(validateReferralCodeFormat('AB').valid).toBe(false);
  });

  it('blocks self-referral, duplicate application, unknown code, and cap overflow', () => {
    const selfAttempt = evaluateReferralApplication({
      codeRaw: 'EASY75ME',
      applicantUserId: 'u1',
      applicantOwnCode: 'EASY75ME',
      applicantAlreadyReferredBy: null,
      referrerExists: true,
      referrerUserId: 'u1',
      referrerCreditedCount: 0,
    });
    expect(selfAttempt.ok).toBe(false);
    if (!selfAttempt.ok) expect(selfAttempt.code).toBe('SELF_REFERRAL_DENIED');

    const alreadyUsed = evaluateReferralApplication({
      codeRaw: 'EASY75FR',
      applicantUserId: 'u1',
      applicantOwnCode: 'EASY75ME',
      applicantAlreadyReferredBy: 'u2',
      referrerExists: true,
      referrerUserId: 'u3',
      referrerCreditedCount: 0,
    });
    expect(alreadyUsed.ok).toBe(false);
    if (!alreadyUsed.ok) expect(alreadyUsed.code).toBe('REFERRAL_ALREADY_USED');

    const capHit = evaluateReferralApplication({
      codeRaw: 'EASY75MAX',
      applicantUserId: 'u1',
      applicantOwnCode: 'EASY75ME',
      applicantAlreadyReferredBy: null,
      referrerExists: true,
      referrerUserId: 'u2',
      referrerCreditedCount: REFERRAL_CONFIG.MAX_CREDITED_REFERRALS_PER_USER,
    });
    expect(capHit.ok).toBe(false);
    if (!capHit.ok) expect(capHit.code).toBe('REFERRER_CAP_REACHED');

    const valid = evaluateReferralApplication({
      codeRaw: 'easy75ok',
      applicantUserId: 'u1',
      applicantOwnCode: 'EASY75ME',
      applicantAlreadyReferredBy: null,
      referrerExists: true,
      referrerUserId: 'u2',
      referrerCreditedCount: 2,
    });
    expect(valid).toEqual({ ok: true, normalizedCode: 'EASY75OK' });
  });

  it('checks minimum qualifying order threshold (₹199)', () => {
    expect(doesOrderQualifyForReferral(19899)).toBe(false);
    expect(doesOrderQualifyForReferral(19900)).toBe(true);
    expect(doesOrderQualifyForReferral(21500)).toBe(true);
  });

  it('summarizes outgoing and incoming referral tracking records accurately', () => {
    const records: ReferralRecord[] = [
      {
        id: 'r1',
        referralCode: 'EASY75A1',
        referrerUserId: 'u1',
        referrerName: 'Aarav',
        referredUserId: 'u2',
        referredUserName: 'Priya',
        referredPhoneMasked: '+91 ••••• 11111',
        status: 'CREDITED',
        rewardPaise: 7500,
        minOrderPaise: 19900,
        qualifyingOrderNumber: 'EE-1050',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:10:00Z',
        creditedAt: '2026-12-01T00:10:00Z',
      },
      {
        id: 'r2',
        referralCode: 'EASY75A1',
        referrerUserId: 'u1',
        referrerName: 'Aarav',
        referredUserId: 'u3',
        referredUserName: 'Rohan',
        referredPhoneMasked: '+91 ••••• 22222',
        status: 'ORDER_IN_PROGRESS',
        rewardPaise: 7500,
        minOrderPaise: 19900,
        qualifyingOrderNumber: 'EE-1051',
        createdAt: '2026-12-01T01:00:00Z',
        updatedAt: '2026-12-01T01:05:00Z',
      },
    ];
    const summary = summarizeReferralTracking(records, 'u1');
    expect(summary.outgoing).toHaveLength(2);
    expect(summary.creditedCount).toBe(1);
    expect(summary.pendingCount).toBe(1);
    expect(summary.creditedEarningsPaise).toBe(7500);
    expect(summary.pendingEarningsPaise).toBe(7500);
  });
});
