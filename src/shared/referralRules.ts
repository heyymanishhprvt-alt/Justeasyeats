export type ReferralTrackingStatus =
  | 'LINKED_PENDING_ORDER'
  | 'ORDER_IN_PROGRESS'
  | 'CREDITED'
  | 'CANCELLED';

export interface ReferralRecord {
  id: string;
  referralCode: string;
  referrerUserId: string;
  referrerName: string;
  referredUserId: string;
  referredUserName: string;
  referredPhoneMasked: string;
  status: ReferralTrackingStatus;
  rewardPaise: number;
  minOrderPaise: number;
  qualifyingOrderId?: string;
  qualifyingOrderNumber?: string;
  createdAt: string;
  updatedAt: string;
  creditedAt?: string;
}

export interface ReferralRuleItem {
  id: string;
  title: string;
  detail: string;
}

export const REFERRAL_CONFIG = {
  REWARD_PAISE: 7500, // ₹75 each for referrer and friend
  MIN_QUALIFYING_ORDER_PAISE: 19900, // ₹199 minimum items subtotal
  MAX_CREDITED_REFERRALS_PER_USER: 25,
  CODE_REGEX: /^[A-Z0-9]{4,20}$/,
} as const;

export const REFERRAL_PROGRAM_RULES: readonly ReferralRuleItem[] = [
  {
    id: 'dual-reward',
    title: '₹75 Wallet Credit for Both',
    detail:
      'You and your friend each receive ₹75 in EasyEats Wallet once their first qualifying order is delivered.',
  },
  {
    id: 'min-order',
    title: '₹199 Minimum Qualifying Order',
    detail:
      'Your friend’s first delivered order must have an item subtotal of ₹199 or more to unlock the reward.',
  },
  {
    id: 'one-per-account',
    title: 'One Referral Code per New Account',
    detail:
      'Each customer can link one friend’s referral code during sign-up or before their first completed delivery.',
  },
  {
    id: 'no-self-referral',
    title: 'Fair-Use Protection',
    detail:
      'Self-referrals are automatically blocked, cancelled orders do not qualify, and up to 25 referrals can be earned per account.',
  },
  {
    id: 'wallet-reflection',
    title: 'Direct Wallet Ledger Reflection',
    detail:
      'Every linked referral code appears immediately in Coins & Wallet as a pending credit and converts into spendable balance on delivery.',
  },
];

export function normalizeReferralCode(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 20);
}

export function validateReferralCodeFormat(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = normalizeReferralCode(raw);
  if (!REFERRAL_CONFIG.CODE_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Referral code must be 4–20 letters and numbers (e.g. EASY75AB12).',
    };
  }
  return { valid: true, normalized };
}

export interface EvaluateReferralApplicationInput {
  codeRaw: string;
  applicantUserId: string;
  applicantOwnCode: string;
  applicantAlreadyReferredBy: string | null;
  referrerExists: boolean;
  referrerUserId?: string;
  referrerCreditedCount?: number;
}

export type EvaluateReferralApplicationResult =
  | { ok: true; normalizedCode: string }
  | {
      ok: false;
      code:
        | 'INVALID_REFERRAL_FORMAT'
        | 'REFERRAL_ALREADY_USED'
        | 'SELF_REFERRAL_DENIED'
        | 'REFERRAL_NOT_FOUND'
        | 'REFERRER_CAP_REACHED';
      error: string;
    };

export function evaluateReferralApplication(
  input: EvaluateReferralApplicationInput,
): EvaluateReferralApplicationResult {
  const fmt = validateReferralCodeFormat(input.codeRaw);
  if (!fmt.valid) {
    return { ok: false, code: 'INVALID_REFERRAL_FORMAT', error: fmt.error! };
  }
  if (input.applicantAlreadyReferredBy) {
    return {
      ok: false,
      code: 'REFERRAL_ALREADY_USED',
      error: 'You have already applied a referral code on this account.',
    };
  }
  if (normalizeReferralCode(input.applicantOwnCode) === fmt.normalized) {
    return {
      ok: false,
      code: 'SELF_REFERRAL_DENIED',
      error: 'You cannot apply your own referral code.',
    };
  }
  if (!input.referrerExists || !input.referrerUserId) {
    return {
      ok: false,
      code: 'REFERRAL_NOT_FOUND',
      error: 'Referral code not found. Please check the code and try again.',
    };
  }
  if (input.referrerUserId === input.applicantUserId) {
    return {
      ok: false,
      code: 'SELF_REFERRAL_DENIED',
      error: 'You cannot apply your own referral code.',
    };
  }
  if ((input.referrerCreditedCount ?? 0) >= REFERRAL_CONFIG.MAX_CREDITED_REFERRALS_PER_USER) {
    return {
      ok: false,
      code: 'REFERRER_CAP_REACHED',
      error: 'This referral code has reached its maximum reward limit.',
    };
  }
  return { ok: true, normalizedCode: fmt.normalized };
}

export function doesOrderQualifyForReferral(
  itemsSubtotalPaise: number,
  minOrderPaise: number = REFERRAL_CONFIG.MIN_QUALIFYING_ORDER_PAISE,
): boolean {
  return Number.isFinite(itemsSubtotalPaise) && itemsSubtotalPaise >= minOrderPaise;
}

export function summarizeReferralTracking(
  records: ReferralRecord[],
  userId: string,
): {
  outgoing: ReferralRecord[];
  incoming: ReferralRecord | null;
  pendingCount: number;
  creditedCount: number;
  pendingEarningsPaise: number;
  creditedEarningsPaise: number;
} {
  const outgoing = records.filter((r) => r.referrerUserId === userId);
  const incoming = records.find((r) => r.referredUserId === userId) ?? null;

  let pendingCount = 0;
  let creditedCount = 0;
  let pendingEarningsPaise = 0;
  let creditedEarningsPaise = 0;

  for (const r of outgoing) {
    if (r.status === 'CREDITED') {
      creditedCount += 1;
      creditedEarningsPaise += r.rewardPaise;
    } else if (r.status === 'LINKED_PENDING_ORDER' || r.status === 'ORDER_IN_PROGRESS') {
      pendingCount += 1;
      pendingEarningsPaise += r.rewardPaise;
    }
  }

  return {
    outgoing,
    incoming,
    pendingCount,
    creditedCount,
    pendingEarningsPaise,
    creditedEarningsPaise,
  };
}
