import { createSeedData } from '../shared/seedData.ts';
import type {
  BusinessSettings,
  Category,
  ConsentRecord,
  Coupon,
  CouponRedemption,
  CustomerProfile,
  FoodItem,
  FoodSource,
  ParentOrder,
  PaymentRecord,
  ReferralRecord,
  SupportTicket,
  UserAddress,
  UserPersonalization,
  WalletTransaction,
} from '../shared/types.ts';
import type { AuthService } from './auth.ts';

export interface StoredUser {
  id: string;
  firebaseUid?: string;
  name: string;
  phone: string;
  normalizedPhone: string;
  email: string;
  passwordHash: string;
  role: 'customer';
  isAdmin?: boolean;
  referralCode: string;
  referredByUserId: string | null;
  referredByCode?: string | null;
  referralRewardPending: boolean;
  referralsCount: number;
  referralEarnedPaise: number;
  walletBalancePaise: number;
  walletEarnedPaise: number;
  walletUsedPaise: number;
  promotionalConsent: boolean;
  termsAcceptedVersion: string | null;
  personalization: UserPersonalization;
  accountStatus: CustomerProfile['accountStatus'];
  createdAt: string;
}

export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) {
    return digits.slice(-10);
  }
  return digits.slice(-10);
}

export function formatIndianPhone(phone: string): string {
  const ten = normalizePhone(phone);
  if (ten.length !== 10) return phone.trim();
  return `+91 ${ten.slice(0, 5)} ${ten.slice(5)}`;
}

export function toPublicProfile(user: StoredUser): CustomerProfile {
  return {
    id: user.id,
    name: user.name,
    phone: user.phone,
    email: user.email,
    role: 'customer',
    ...(user.isAdmin ? { isAdmin: true } : {}),
    referralCode: user.referralCode,
    referredByCode: user.referredByCode ?? null,
    referralRewardPending: user.referralRewardPending,
    referralsCount: user.referralsCount,
    referralEarnedPaise: user.referralEarnedPaise,
    walletBalancePaise: user.walletBalancePaise,
    walletEarnedPaise: user.walletEarnedPaise,
    walletUsedPaise: user.walletUsedPaise,
    promotionalConsent: user.promotionalConsent,
    termsAcceptedVersion: user.termsAcceptedVersion,
    personalization: user.personalization,
    accountStatus: user.accountStatus,
  };
}

export class ServerStore {
  readonly users = new Map<string, StoredUser>();
  readonly userIdByPhone = new Map<string, string>();
  readonly userIdByFirebaseUid = new Map<string, string>();
  readonly addressesByUser = new Map<string, UserAddress[]>();
  readonly orders = new Map<string, ParentOrder>();
  readonly payments = new Map<string, PaymentRecord>();
  readonly processedWebhookEvents = new Set<string>();
  readonly consentsByUser = new Map<string, ConsentRecord[]>();
  readonly walletTxnsByUser = new Map<string, WalletTransaction[]>();
  readonly referrals: ReferralRecord[] = [];
  readonly supportTicketsByUser = new Map<string, SupportTicket[]>();
  readonly couponRedemptions: CouponRedemption[] = [];
  readonly idempotencyOrders = new Map<string, ParentOrder>();

  readonly categories: Category[];
  readonly sources: FoodSource[];
  readonly catalogue: FoodItem[];
  readonly coupons: Coupon[];
  readonly settings: BusinessSettings;

  orderSequence = 1043;

  private lockTail: Promise<void> = Promise.resolve();

  constructor(_auth?: AuthService) {
    const seed = createSeedData();
    this.categories = seed.categories;
    this.sources = seed.sources;
    this.catalogue = seed.catalogue;
    this.coupons = seed.coupons;
    this.settings = seed.settings;
  }

  async withLock<T>(fn: () => Promise<T> | T): Promise<T> {
    const previous = this.lockTail;
    let release!: () => void;
    this.lockTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  async runTransaction<T>(userId: string, fn: () => Promise<T> | T): Promise<T> {
    return this.withLock(async () => {
      const user = this.users.get(userId);
      const userSnapshot = user ? structuredClone(user) : null;
      const walletSnapshot = structuredClone(this.walletTxnsByUser.get(userId) ?? []);
      const referralsSnapshot = structuredClone(this.referrals);
      const redemptionsLen = this.couponRedemptions.length;
      const ordersBefore = new Set(this.orders.keys());
      const paymentsBefore = new Set(this.payments.keys());
      const idempotencyBefore = new Set(this.idempotencyOrders.keys());
      const seqBefore = this.orderSequence;

      try {
        return await fn();
      } catch (err) {
        if (userSnapshot) {
          this.users.set(userId, userSnapshot);
        }
        this.walletTxnsByUser.set(userId, walletSnapshot);
        this.referrals.splice(0, this.referrals.length, ...referralsSnapshot);
        this.couponRedemptions.length = redemptionsLen;
        for (const key of Array.from(this.orders.keys())) {
          if (!ordersBefore.has(key)) this.orders.delete(key);
        }
        for (const key of Array.from(this.payments.keys())) {
          if (!paymentsBefore.has(key)) this.payments.delete(key);
        }
        for (const key of Array.from(this.idempotencyOrders.keys())) {
          if (!idempotencyBefore.has(key)) this.idempotencyOrders.delete(key);
        }
        this.orderSequence = seqBefore;
        throw err;
      }
    });
  }

  getReferralsForUser(userId: string): ReferralRecord[] {
    return this.referrals
      .filter((r) => r.referrerUserId === userId || r.referredUserId === userId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  getOrdersForUser(userId: string): ParentOrder[] {
    return Array.from(this.orders.values())
      .filter((o) => o.customerId === userId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  countActiveCouponRedemptions(couponId: string, userId: string): {
    userRedemptions: number;
    totalRedemptions: number;
  } {
    let userRedemptions = 0;
    let totalRedemptions = 0;
    for (const r of this.couponRedemptions) {
      if (r.couponId !== couponId || r.restoredAt) continue;
      totalRedemptions += 1;
      if (r.userId === userId) {
        userRedemptions += 1;
      }
    }
    return { userRedemptions, totalRedemptions };
  }
}
