import crypto from 'crypto';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import { buildMultiSourceOrderDraft, checkServiceability } from '../shared/orderEngine.ts';
import { DEFAULT_PERSONALIZATION } from '../shared/personalization.ts';
import { formatPaise, validateCoupon } from '../shared/pricing.ts';
import {
  REFERRAL_CONFIG,
  doesOrderQualifyForReferral,
  evaluateReferralApplication,
} from '../shared/referralRules.ts';
import { CURRENT_TERMS_VERSION } from '../shared/seedData.ts';
import type {
  AppBootstrapData,
  CartSelection,
  ConsentRecord,
  ConsentType,
  NotificationLogEntry,
  OrderStatus,
  ParentOrder,
  PaymentMethod,
  PaymentRecord,
  PublicCatalogData,
  ReferralRecord,
  UserAddress,
  UserPersonalization,
  WalletTransaction,
} from '../shared/types.ts';
import type { AuthService } from './auth.ts';
import { NotificationService } from './notifications.ts';
import { AppError, sanitizeText } from './security.ts';
import {
  formatIndianPhone,
  normalizePhone,
  ServerStore,
  toPublicProfile,
  type StoredUser,
} from './store.ts';

const STAGES: { status: OrderStatus; atSec: number; note: string }[] = [
  { status: 'CONFIRMED', atSec: 10, note: 'Order confirmed' },
  { status: 'PREPARING', atSec: 25, note: 'Kitchens started preparing your food' },
  { status: 'OUT_FOR_DELIVERY', atSec: 90, note: 'Your order is on the way' },
  { status: 'DELIVERED', atSec: 150, note: 'Delivered. Enjoy your meal!' },
];

const STAGE_RANK: Record<OrderStatus, number> = {
  PENDING_PAYMENT: -2,
  PLACED: 0,
  PENDING: 0,
  CONFIRMED: 1,
  PREPARING: 2,
  OUT_FOR_DELIVERY: 3,
  DELIVERED: 4,
  CANCELLED: -1,
};

const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING_PAYMENT: ['PLACED', 'PENDING', 'CONFIRMED', 'CANCELLED'],
  PLACED: ['CONFIRMED', 'CANCELLED'],
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['OUT_FOR_DELIVERY'],
  OUT_FOR_DELIVERY: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_ORDER_TRANSITIONS[from].includes(to);
}

const PAYMENT_EXPIRY_MS = 15 * 60 * 1000; // 15 minutes

function nowIso(): string {
  return new Date().toISOString();
}

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 5) return '+91 ••••• •••••';
  return `+91 ••••• ${digits.slice(-5)}`;
}

async function fetchWithTimeoutAndRetry(
  url: string,
  init: RequestInit,
  options: { timeoutMs?: number; maxRetries?: number } = {},
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? 7000;
  const maxRetries = options.maxRetries ?? 2;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status >= 500 && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 150 * 2 ** attempt));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 150 * 2 ** attempt));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('External service request timed out.');
}

function verifyUploadedImageDataUrl(dataUrl: string): boolean {
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) return false;
  const kind = match[1].toLowerCase();
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length < 8 || buf.length > 265_000) return false;
  if (kind === 'png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (kind === 'jpeg' || kind === 'jpg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (kind === 'webp') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

export interface RequestMeta {
  ip: string;
  userAgent: string;
}

export class EasyEatsService {
  readonly store: ServerStore;
  readonly auth: AuthService;
  readonly notifications: NotificationService;
  private readonly orderSpeed: number;
  private readonly razorpayKeyId: string | null;
  private readonly razorpaySecret: string;
  private readonly razorpayWebhookSecret: string;
  private readonly hasLiveRazorpayConfig: boolean;

  constructor(
    store: ServerStore,
    auth: AuthService,
    orderSpeedOverride?: number,
    options?: {
      notifications?: NotificationService;
      razorpayKeyId?: string;
      razorpaySecret?: string;
      razorpayWebhookSecret?: string;
    },
  ) {
    this.store = store;
    this.auth = auth;
    this.notifications = options?.notifications ?? new NotificationService();
    const rawSpeed = orderSpeedOverride ?? Number(process.env.ORDER_SPEED || 1);
    this.orderSpeed = Number.isFinite(rawSpeed) && rawSpeed > 0 ? Math.max(0.1, rawSpeed) : 1;

    const envKeyId = (options?.razorpayKeyId ?? process.env.RAZORPAY_KEY_ID ?? '').trim();
    const envSecret = (options?.razorpaySecret ?? process.env.RAZORPAY_KEY_SECRET ?? '').trim();
    const envWebhookSecret = (
      options?.razorpayWebhookSecret ??
      process.env.RAZORPAY_WEBHOOK_SECRET ??
      ''
    ).trim();

    this.hasLiveRazorpayConfig = Boolean(envKeyId && envSecret);
    this.razorpayKeyId = envKeyId || null;
    // Never hardcode literal secrets in source code; use ephemeral random bytes if unconfigured outside production
    this.razorpaySecret = envSecret || crypto.randomBytes(32).toString('hex');
    this.razorpayWebhookSecret = envWebhookSecret || crypto.randomBytes(32).toString('hex');
  }

  private transitionOrderStatus(order: ParentOrder, nextStatus: OrderStatus): void {
    if (!canTransitionOrderStatus(order.status, nextStatus)) {
      throw new AppError(
        409,
        'INVALID_ORDER_TRANSITION',
        `Cannot transition order from ${order.status} to ${nextStatus}.`,
      );
    }
    order.status = nextStatus;
  }

  private requireUser(userId: string): StoredUser {
    const user = this.store.users.get(userId);
    if (!user) {
      throw new AppError(401, 'UNAUTHORIZED', 'Please sign in to continue.');
    }
    return user;
  }

  private settlePendingReferralReward(userId: string, order: ParentOrder, ts: string): void {
    const user = this.store.users.get(userId);
    if (!user || !user.referredByUserId || !user.referralRewardPending) return;
    if (!doesOrderQualifyForReferral(order.bill.itemsSubtotalPaise)) return;
    const referrer = this.store.users.get(user.referredByUserId);
    if (!referrer) {
      user.referralRewardPending = false;
      return;
    }

    const reward = this.store.settings.referralRewardPaise;
    const appliedCode = user.referredByCode || referrer.referralCode;
    user.referralRewardPending = false;

    user.walletBalancePaise += reward;
    user.walletEarnedPaise += reward;
    const userTxns = this.store.walletTxnsByUser.get(user.id) ?? [];
    userTxns.unshift({
      id: `wtx_ref_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      type: 'CREDIT',
      category: 'referral',
      amountPaise: reward,
      title: `Referral welcome credit (${appliedCode} · ${order.orderNumber})`,
      referralCode: appliedCode,
      referenceId: appliedCode,
      orderId: order.id,
      createdAt: ts,
    });
    this.store.walletTxnsByUser.set(user.id, userTxns);

    referrer.referralsCount += 1;
    referrer.referralEarnedPaise += reward;
    referrer.walletBalancePaise += reward;
    referrer.walletEarnedPaise += reward;
    const refTxns = this.store.walletTxnsByUser.get(referrer.id) ?? [];
    refTxns.unshift({
      id: `wtx_ref_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      type: 'CREDIT',
      category: 'referral',
      amountPaise: reward,
      title: `Referral reward — ${user.name} used ${appliedCode}`,
      referralCode: appliedCode,
      referenceId: appliedCode,
      orderId: order.id,
      createdAt: ts,
    });
    this.store.walletTxnsByUser.set(referrer.id, refTxns);

    const record = this.store.referrals.find(
      (r) => r.referredUserId === user.id && r.referrerUserId === referrer.id,
    );
    if (record) {
      record.status = 'CREDITED';
      record.qualifyingOrderId = order.id;
      record.qualifyingOrderNumber = order.orderNumber;
      record.updatedAt = ts;
      record.creditedAt = ts;
    }
  }

  /**
   * Advances non-terminal orders strictly one step forward at a time based on elapsed time
   * scaled by ORDER_SPEED. Also auto-expires unpaid PENDING_PAYMENT orders after 15 minutes.
   */
  advanceOrders(nowMs: number = Date.now()): void {
    const ts = new Date(nowMs).toISOString();
    for (const order of this.store.orders.values()) {
      if (order.status === 'DELIVERED' || order.status === 'CANCELLED') continue;

      if (order.status === 'PENDING_PAYMENT') {
        if (order.manualVerificationStatus === 'PENDING_VERIFICATION') {
          continue;
        }
        const expMs = order.paymentExpiresAt ? new Date(order.paymentExpiresAt).getTime() : 0;
        if (expMs > 0 && nowMs >= expMs) {
          this.expireUnpaidOrder(order, ts);
        }
        continue;
      }

      const createdMs = new Date(order.createdAt).getTime();
      const elapsedSec = Math.max(0, ((nowMs - createdMs) / 1000) * this.orderSpeed);

      for (const stage of STAGES) {
        if (elapsedSec < stage.atSec) break;
        if (STAGE_RANK[order.status] >= STAGE_RANK[stage.status]) continue;
        if (!canTransitionOrderStatus(order.status, stage.status)) break;

        this.transitionOrderStatus(order, stage.status);
        order.updatedAt = ts;

        if (stage.status === 'PREPARING') {
          order.fulfilmentGroups.forEach((g) => {
            g.status = 'PREPARING';
          });
        } else if (stage.status === 'OUT_FOR_DELIVERY' || stage.status === 'DELIVERED') {
          order.fulfilmentGroups.forEach((g) => {
            g.status = 'READY';
          });
        }

        if (stage.status === 'DELIVERED') {
          if (order.paymentStatus === 'COD_PENDING') {
            order.paymentStatus = 'PAID';
          }
          this.settlePendingReferralReward(order.customerId, order, ts);
        }

        order.statusHistory.push({
          id: `ev_${nowMs}_${crypto.randomBytes(3).toString('hex')}`,
          status: stage.status,
          note: stage.note,
          actorRole: 'system',
          actorName: 'Easy Eats',
          timestamp: ts,
        });
      }
    }
  }

  private expireUnpaidOrder(order: ParentOrder, ts: string): void {
    if (!canTransitionOrderStatus(order.status, 'CANCELLED')) return;
    this.transitionOrderStatus(order, 'CANCELLED');
    order.paymentStatus = 'FAILED';
    order.cancellationReason = 'Payment window expired (15 minutes)';
    order.updatedAt = ts;

    // Restore any reserved coupon or wallet hold
    for (const r of this.store.couponRedemptions) {
      if (r.orderId === order.id && !r.restoredAt) {
        r.restoredAt = ts;
      }
    }
    if (order.bill.walletUsedPaise > 0 && order.bill.refundedPaise === 0) {
      const user = this.store.users.get(order.customerId);
      if (user) {
        user.walletBalancePaise += order.bill.walletUsedPaise;
        order.bill.refundedPaise = order.bill.walletUsedPaise;
        const txns = this.store.walletTxnsByUser.get(user.id) ?? [];
        txns.unshift({
          id: `wtx_exp_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
          type: 'CREDIT',
          category: 'refund',
          amountPaise: order.bill.walletUsedPaise,
          title: `Wallet release — unpaid order ${order.orderNumber} expired`,
          referenceId: order.orderNumber,
          orderId: order.id,
          createdAt: ts,
        });
        this.store.walletTxnsByUser.set(user.id, txns);
      }
    }

    if (order.gatewayOrderId) {
      const payment = this.store.payments.get(order.gatewayOrderId);
      if (payment && payment.status === 'CREATED') {
        payment.status = 'EXPIRED';
        payment.updatedAt = ts;
      }
    }

    order.statusHistory.push({
      id: `ev_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      status: 'CANCELLED',
      note: 'Order cancelled automatically because payment was not completed within 15 minutes.',
      actorRole: 'system',
      actorName: 'Easy Eats',
      timestamp: ts,
    });
  }

  private createNewCustomerRecord(params: {
    name: string;
    normalizedPhone: string;
    password: string;
    email?: string;
    promotionalConsent?: boolean;
    acceptedTerms?: boolean;
  }): StoredUser {
    const userId = `cust_${crypto.randomBytes(6).toString('hex')}`;
    const refSuffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const user: StoredUser = {
      id: userId,
      name: params.name,
      phone: formatIndianPhone(params.normalizedPhone),
      normalizedPhone: params.normalizedPhone,
      email: params.email
        ? sanitizeText(params.email, 120)
        : `${params.normalizedPhone}@easyeats.local`,
      passwordHash: this.auth.hashPassword(params.password),
      role: 'customer',
      referralCode: `EASY75${refSuffix}`,
      referredByUserId: null,
      referredByCode: null,
      referralRewardPending: false,
      referralsCount: 0,
      referralEarnedPaise: 0,
      walletBalancePaise: 0,
      walletEarnedPaise: 0,
      walletUsedPaise: 0,
      promotionalConsent: Boolean(params.promotionalConsent),
      termsAcceptedVersion: params.acceptedTerms ? CURRENT_TERMS_VERSION : null,
      personalization: structuredClone(DEFAULT_PERSONALIZATION),
      accountStatus: 'ACTIVE',
      createdAt: nowIso(),
    };

    const defaultSvc = checkServiceability(23.2065, 82.1972, this.store.settings);
    const defaultAddress: UserAddress = {
      id: `addr_${crypto.randomBytes(5).toString('hex')}`,
      label: 'Home',
      line1: 'Near Gandhi Chowk, Ring Road',
      area: 'Ring Road',
      city: 'Manendragarh',
      pincode: '497442',
      lat: 23.2065,
      lng: 82.1972,
      distanceKm: defaultSvc.distanceKm,
      isDefault: true,
    };

    this.store.users.set(userId, user);
    this.store.userIdByPhone.set(params.normalizedPhone, userId);
    this.store.addressesByUser.set(userId, [defaultAddress]);
    this.store.walletTxnsByUser.set(userId, []);
    this.store.supportTicketsByUser.set(userId, []);
    this.store.consentsByUser.set(userId, []);
    return user;
  }

  recordConsent(
    userId: string,
    input: { type: ConsentType; accepted: boolean; documentVersion?: string },
    meta: RequestMeta,
  ): ConsentRecord {
    const user = this.requireUser(userId);
    const version = sanitizeText(input.documentVersion || CURRENT_TERMS_VERSION, 40);
    const rec: ConsentRecord = {
      id: `cns_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      userId,
      type: input.type,
      accepted: Boolean(input.accepted),
      documentVersion: version,
      timestamp: nowIso(),
      ip: meta.ip || 'unknown',
      userAgent: sanitizeText(meta.userAgent || 'EasyEats-Web', 160),
    };
    const list = this.store.consentsByUser.get(userId) ?? [];
    list.unshift(rec);
    this.store.consentsByUser.set(userId, list);

    if (input.type === 'TERMS_PRIVACY' && input.accepted) {
      user.termsAcceptedVersion = version;
    }
    if (input.type === 'PROMOTIONAL_MESSAGING') {
      user.promotionalConsent = Boolean(input.accepted);
    }
    return rec;
  }

  getConsents(userId: string): ConsentRecord[] {
    this.requireUser(userId);
    return this.store.consentsByUser.get(userId) ?? [];
  }

  signup(
    input: {
      name: string;
      phone: string;
      password: string;
      email?: string;
      referralCode?: string;
      acceptedTerms?: boolean;
      promotionalConsent?: boolean;
    },
    meta: RequestMeta = { ip: '127.0.0.1', userAgent: 'EasyEats-Web' },
  ) {
    const normalized = normalizePhone(input.phone);
    if (normalized.length !== 10) {
      throw new AppError(400, 'INVALID_PHONE', 'Enter a valid 10-digit mobile number.');
    }
    if (this.store.userIdByPhone.has(normalized)) {
      throw new AppError(
        409,
        'PHONE_ALREADY_REGISTERED',
        'An account with this phone number already exists.',
      );
    }

    const cleanName = sanitizeText(input.name, 80);
    if (cleanName.length < 2) {
      throw new AppError(400, 'INVALID_NAME', 'Name must be at least 2 characters.');
    }

    const user = this.createNewCustomerRecord({
      name: cleanName,
      normalizedPhone: normalized,
      password: input.password,
      email: input.email,
      acceptedTerms: input.acceptedTerms ?? true,
      promotionalConsent: input.promotionalConsent ?? false,
    });

    if (input.referralCode && input.referralCode.trim()) {
      try {
        this.linkReferralCodeInTx(user.id, input.referralCode);
      } catch {
        /* Invalid optional signup referral code should not block account creation */
      }
    }

    if (input.acceptedTerms !== false) {
      this.recordConsent(
        user.id,
        { type: 'TERMS_PRIVACY', accepted: true, documentVersion: CURRENT_TERMS_VERSION },
        meta,
      );
    }
    this.recordConsent(
      user.id,
      {
        type: 'PROMOTIONAL_MESSAGING',
        accepted: Boolean(input.promotionalConsent),
        documentVersion: CURRENT_TERMS_VERSION,
      },
      meta,
    );

    const { token, refreshToken } = this.auth.createTokenPair(user.id);
    return { token, refreshToken, user: toPublicProfile(user) };
  }

  login(input: { phone: string; password: string }) {
    const normalized = normalizePhone(input.phone);
    const userId = this.store.userIdByPhone.get(normalized);
    if (!userId) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid phone number or password.');
    }
    const user = this.store.users.get(userId);
    if (!user || !this.auth.verifyPassword(input.password, user.passwordHash)) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid phone number or password.');
    }
    const { token, refreshToken } = this.auth.createTokenPair(user.id);
    return { token, refreshToken, user: toPublicProfile(user) };
  }

  async sendPhoneVerificationCode(
    input: { phone: string; channel?: 'SMS' | 'WHATSAPP' | 'VOICE_CALL' },
    meta: RequestMeta,
  ): Promise<{
    sent: true;
    channel: 'SMS' | 'WHATSAPP' | 'VOICE_CALL';
    expiresAt: string;
    resendAfterSec: number;
    webSmsFormat: string;
    callerHint?: string;
    devPreviewCode?: string;
  }> {
    const normalized = normalizePhone(input.phone);
    if (normalized.length !== 10) {
      throw new AppError(400, 'INVALID_PHONE', 'Enter a valid 10-digit mobile number.');
    }
    const channel: 'SMS' | 'WHATSAPP' | 'VOICE_CALL' =
      input.channel === 'VOICE_CALL'
        ? 'VOICE_CALL'
        : input.channel === 'WHATSAPP'
          ? 'WHATSAPP'
          : 'SMS';
    const issued = this.auth.issueVerificationCode({
      normalizedPhone: normalized,
      ip: meta.ip || 'unknown',
      channel,
    });

    const smsBody =
      channel === 'VOICE_CALL'
        ? `Easy Eats verification call. Your 6-digit login code is ${issued.code.split('').join(' ')}.`
        : this.notifications.formatVerificationSms(issued.code, 'easyeats.in');
    await this.notifications.dispatch({
      userId: this.store.userIdByPhone.get(normalized) ?? `pending_${normalized}`,
      phone: formatIndianPhone(normalized),
      channel,
      category: 'VERIFICATION',
      templateId:
        channel === 'VOICE_CALL'
          ? 'easy_eats_voice_otp_call'
          : channel === 'WHATSAPP'
            ? 'easy_eats_auth_code'
            : 'DLT_EASY_EATS_AUTH_01',
      message: smsBody,
      hasPromotionalConsent: true, // transactional verification code
    });

    const isProd = process.env.NODE_ENV === 'production';
    return {
      sent: true,
      channel,
      expiresAt: issued.expiresAt,
      resendAfterSec: issued.resendAfterSec,
      webSmsFormat: '@easyeats.in #••••••',
      ...(channel === 'VOICE_CALL' ? { callerHint: '+91 8000-44-0192' } : {}),
      ...(isProd ? {} : { devPreviewCode: issued.code }),
    };
  }

  verifyPhoneVerificationCode(
    input: {
      phone: string;
      code: string;
      name?: string;
      email?: string;
      referralCode?: string;
      acceptedTerms: boolean;
      promotionalConsent?: boolean;
    },
    meta: RequestMeta,
  ) {
    if (!input.acceptedTerms) {
      throw new AppError(
        400,
        'TERMS_REQUIRED',
        'Please accept the Terms & Conditions and Privacy Policy to continue.',
      );
    }

    const normalized = normalizePhone(input.phone);
    if (normalized.length !== 10) {
      throw new AppError(400, 'INVALID_PHONE', 'Enter a valid 10-digit mobile number.');
    }

    this.auth.verifyVerificationCode({ normalizedPhone: normalized, code: input.code });

    let userId = this.store.userIdByPhone.get(normalized);
    let user: StoredUser;
    if (userId && this.store.users.has(userId)) {
      user = this.store.users.get(userId)!;
      if (input.name && input.name.trim().length >= 2 && user.name.startsWith('Customer ')) {
        user.name = sanitizeText(input.name, 80);
      }
      if (input.email && input.email.trim()) {
        user.email = sanitizeText(input.email, 120);
      }
    } else {
      const cleanName = sanitizeText(input.name || `Customer ${normalized.slice(-4)}`, 80);
      user = this.createNewCustomerRecord({
        name: cleanName.length >= 2 ? cleanName : `Customer ${normalized.slice(-4)}`,
        normalizedPhone: normalized,
        email: input.email,
        password: crypto.randomBytes(16).toString('hex'),
        acceptedTerms: true,
        promotionalConsent: Boolean(input.promotionalConsent),
      });
      userId = user.id;
    }

    if (input.referralCode && input.referralCode.trim() && !user.referredByUserId) {
      try {
        this.linkReferralCodeInTx(user.id, input.referralCode);
      } catch {
        /* Invalid optional signup referral code should not block OTP verification */
      }
    }

    this.recordConsent(
      user.id,
      { type: 'TERMS_PRIVACY', accepted: true, documentVersion: CURRENT_TERMS_VERSION },
      meta,
    );
    if (input.promotionalConsent !== undefined) {
      this.recordConsent(
        user.id,
        {
          type: 'PROMOTIONAL_MESSAGING',
          accepted: Boolean(input.promotionalConsent),
          documentVersion: CURRENT_TERMS_VERSION,
        },
        meta,
      );
    }

    const { token, refreshToken } = this.auth.createTokenPair(user.id);
    return { token, refreshToken, user: toPublicProfile(user) };
  }

  refreshSession(refreshToken: string | null) {
    const payload = this.auth.verifySessionToken(refreshToken, 'refresh');
    if (!payload) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh session expired. Please sign in again.');
    }
    const user = this.requireUser(payload.sub);
    this.auth.revokeToken(refreshToken);
    const pair = this.auth.createTokenPair(user.id);
    return { ...pair, user: toPublicProfile(user) };
  }

  logoutAllDevices(userId: string) {
    this.requireUser(userId);
    const version = this.auth.revokeAllUserSessions(userId);
    return { ok: true as const, tokenVersion: version };
  }

  async authenticateWithFirebase(
    input: {
      idToken: string;
      referralCode?: string;
      acceptedTerms?: boolean;
      promotionalConsent?: boolean;
    },
    meta: RequestMeta,
  ) {
    const apiKey = firebaseConfig.apiKey;
    if (!apiKey) {
      throw new AppError(
        503,
        'GOOGLE_AUTH_UNAVAILABLE',
        'Google sign-in is not configured on this server.',
      );
    }

    let lookupRes: Response;
    try {
      lookupRes = await fetchWithTimeoutAndRetry(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: input.idToken }),
        },
        { timeoutMs: 7000, maxRetries: 2 },
      );
    } catch {
      throw new AppError(
        503,
        'AUTH_PROVIDER_TIMEOUT',
        'Google sign-in verification timed out. Please try again.',
      );
    }

    if (!lookupRes.ok) {
      throw new AppError(
        401,
        'INVALID_FIREBASE_TOKEN',
        'Google sign-in token could not be verified. Please sign in again.',
      );
    }

    const lookupData = (await lookupRes.json().catch(() => ({}))) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
        phoneNumber?: string;
      }>;
    };
    const fbUser = lookupData.users?.[0];
    if (!fbUser?.localId) {
      throw new AppError(401, 'INVALID_FIREBASE_TOKEN', 'Unable to verify Google account.');
    }

    let userId = this.store.userIdByFirebaseUid.get(fbUser.localId);
    if (!userId && fbUser.email) {
      const existingByEmail = Array.from(this.store.users.values()).find(
        (u) => u.email.toLowerCase() === fbUser.email!.toLowerCase(),
      );
      if (existingByEmail) {
        userId = existingByEmail.id;
        existingByEmail.firebaseUid = fbUser.localId;
        this.store.userIdByFirebaseUid.set(fbUser.localId, userId);
      }
    }

    let user: StoredUser;
    if (userId && this.store.users.has(userId)) {
      user = this.store.users.get(userId)!;
    } else {
      const cleanName = sanitizeText(
        fbUser.displayName || fbUser.email?.split('@')[0] || 'Easy Eats Customer',
        80,
      );
      const rawPhone = fbUser.phoneNumber ? normalizePhone(fbUser.phoneNumber) : '';
      const syntheticDigits =
        rawPhone.length === 10
          ? rawPhone
          : String(
              (parseInt(
                crypto.createHash('sha256').update(fbUser.localId).digest('hex').slice(0, 8),
                16,
              ) %
                900000000) +
                100000000,
            ).padStart(10, '9');
      user = this.createNewCustomerRecord({
        name: cleanName.length >= 2 ? cleanName : 'Easy Eats Customer',
        normalizedPhone: syntheticDigits,
        password: crypto.randomBytes(24).toString('hex'),
        email: fbUser.email,
        acceptedTerms: input.acceptedTerms ?? true,
        promotionalConsent: Boolean(input.promotionalConsent),
      });
      user.firebaseUid = fbUser.localId;
      if (!rawPhone) {
        user.phone = 'Add phone in Profile';
        this.store.userIdByPhone.delete(syntheticDigits);
      }
      this.store.userIdByFirebaseUid.set(fbUser.localId, user.id);

      this.recordConsent(
        user.id,
        { type: 'TERMS_PRIVACY', accepted: true, documentVersion: CURRENT_TERMS_VERSION },
        meta,
      );
    }

    if (input.referralCode && input.referralCode.trim() && !user.referredByUserId) {
      try {
        this.linkReferralCodeInTx(user.id, input.referralCode);
      } catch {
        /* Invalid optional signup referral code should not block Google sign-in */
      }
    }

    const adminEmail = (process.env.ADMIN_EMAIL || 'manishhprvt@gmail.com')
      .trim()
      .toLowerCase();
    user.isAdmin = Boolean(
      fbUser.emailVerified &&
        fbUser.email &&
        fbUser.email.trim().toLowerCase() === adminEmail,
    );

    const { token, refreshToken } = this.auth.createTokenPair(user.id);
    return { token, refreshToken, user: toPublicProfile(user) };
  }

  getPublicCatalog(): PublicCatalogData {
    return {
      categories: this.store.categories,
      sources: this.store.sources,
      catalogue: this.store.catalogue,
      coupons: this.store.coupons,
      settings: {
        ...this.store.settings,
        allowCod: process.env.ALLOW_COD !== 'false',
        razorpayKeyId: this.hasLiveRazorpayConfig ? this.razorpayKeyId : null,
        razorpayConfigured: this.hasLiveRazorpayConfig,
      },
    };
  }

  getBootstrap(userId: string): AppBootstrapData {
    this.advanceOrders();
    const user = this.requireUser(userId);
    const catalog = this.getPublicCatalog();
    return {
      ...catalog,
      profile: toPublicProfile(user),
      addresses: this.store.addressesByUser.get(userId) ?? [],
      orders: this.store.getOrdersForUser(userId),
      walletTransactions: this.store.walletTxnsByUser.get(userId) ?? [],
      referrals: this.store.getReferralsForUser(userId),
      supportTickets: this.store.supportTicketsByUser.get(userId) ?? [],
      consents: this.store.consentsByUser.get(userId) ?? [],
    };
  }

  updateProfile(
    userId: string,
    patch: {
      name?: string;
      email?: string;
      phone?: string;
      promotionalConsent?: boolean;
      personalization?: Partial<UserPersonalization>;
      accountStatus?: StoredUser['accountStatus'];
    },
    meta: RequestMeta = { ip: '127.0.0.1', userAgent: 'EasyEats-Web' },
  ) {
    const user = this.requireUser(userId);
    if (patch.name !== undefined) {
      const clean = sanitizeText(patch.name, 80);
      if (clean.length >= 2) user.name = clean;
    }
    if (patch.email !== undefined) {
      user.email = sanitizeText(patch.email, 120);
    }
    if (patch.phone !== undefined) {
      const normalized = normalizePhone(patch.phone);
      const existingId = this.store.userIdByPhone.get(normalized);
      if (existingId && existingId !== userId) {
        throw new AppError(409, 'PHONE_ALREADY_REGISTERED', 'That phone number is already in use.');
      }
      this.store.userIdByPhone.delete(user.normalizedPhone);
      user.normalizedPhone = normalized;
      user.phone = formatIndianPhone(normalized);
      this.store.userIdByPhone.set(normalized, userId);
    }
    if (patch.promotionalConsent !== undefined) {
      this.recordConsent(
        userId,
        {
          type: 'PROMOTIONAL_MESSAGING',
          accepted: Boolean(patch.promotionalConsent),
          documentVersion: CURRENT_TERMS_VERSION,
        },
        meta,
      );
    }
    if (patch.personalization !== undefined) {
      user.personalization = {
        ...user.personalization,
        ...patch.personalization,
        permissions: patch.personalization.permissions
          ? {
              ...user.personalization.permissions,
              ...patch.personalization.permissions,
            }
          : user.personalization.permissions,
      };
    }
    if (patch.accountStatus !== undefined) {
      user.accountStatus = patch.accountStatus;
    }
    return toPublicProfile(user);
  }

  deleteMyData(userId: string): AppBootstrapData {
    const user = this.requireUser(userId);
    if (user.normalizedPhone) {
      this.store.userIdByPhone.delete(user.normalizedPhone);
    }
    if (user.firebaseUid) {
      this.store.userIdByFirebaseUid.delete(user.firebaseUid);
    }
    user.name = 'Deleted Customer';
    user.phone = '+91 ••••• •••••';
    user.normalizedPhone = '';
    user.firebaseUid = undefined;
    user.email = `deleted_${user.id}@anonymized.local`;
    user.promotionalConsent = false;
    user.accountStatus = 'DELETION_REQUESTED';

    this.store.addressesByUser.set(userId, []);
    this.store.supportTicketsByUser.set(userId, []);

    for (const order of this.store.orders.values()) {
      if (order.customerId !== userId) continue;
      order.customerName = 'Deleted Customer';
      order.customerPhoneMasked = '+91 ••••• •••••';
      order.instructions = '';
      order.paymentScreenshotUrl = undefined;
      order.deliveryAddress = {
        ...order.deliveryAddress,
        label: 'Removed',
        line1: 'Anonymized Address',
      };
    }

    return this.getBootstrap(userId);
  }

  exportMyData(userId: string) {
    this.advanceOrders();
    const user = this.requireUser(userId);
    return {
      exportedAt: nowIso(),
      profile: toPublicProfile(user),
      addresses: this.store.addressesByUser.get(userId) ?? [],
      orders: this.store.getOrdersForUser(userId),
      walletTransactions: this.store.walletTxnsByUser.get(userId) ?? [],
      referrals: this.store.getReferralsForUser(userId),
      supportTickets: this.store.supportTicketsByUser.get(userId) ?? [],
      consents: this.store.consentsByUser.get(userId) ?? [],
    };
  }

  getPaginatedOrders(userId: string, limit = 20, offset = 0) {
    this.advanceOrders();
    this.requireUser(userId);
    const all = this.store.getOrdersForUser(userId);
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
    const safeOffset = Math.max(0, Math.floor(offset));
    const items = all.slice(safeOffset, safeOffset + safeLimit);
    return {
      orders: items,
      total: all.length,
      limit: safeLimit,
      offset: safeOffset,
      hasMore: safeOffset + items.length < all.length,
    };
  }

  private linkReferralCodeInTx(userId: string, codeRaw: string) {
    const user = this.requireUser(userId);
    const cleaned = sanitizeText(codeRaw, 32).toUpperCase();
    const referrer = Array.from(this.store.users.values()).find(
      (u) => u.referralCode.toUpperCase() === cleaned,
    );

    const evaluation = evaluateReferralApplication({
      codeRaw: cleaned,
      applicantUserId: user.id,
      applicantOwnCode: user.referralCode,
      applicantAlreadyReferredBy: user.referredByUserId,
      referrerExists: Boolean(referrer),
      referrerUserId: referrer?.id,
      referrerCreditedCount: referrer?.referralsCount ?? 0,
    });

    if (!evaluation.ok) {
      const statusCode = evaluation.code === 'REFERRAL_NOT_FOUND' ? 404 : 400;
      throw new AppError(statusCode, evaluation.code, evaluation.error);
    }

    const matchedReferrer = referrer!;
    const ts = nowIso();
    user.referredByUserId = matchedReferrer.id;
    user.referredByCode = matchedReferrer.referralCode;
    user.referralRewardPending = true;

    const record: ReferralRecord = {
      id: `ref_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      referralCode: matchedReferrer.referralCode,
      referrerUserId: matchedReferrer.id,
      referrerName: matchedReferrer.name,
      referredUserId: user.id,
      referredUserName: user.name,
      referredPhoneMasked: maskPhone(user.phone),
      status: 'LINKED_PENDING_ORDER',
      rewardPaise: this.store.settings.referralRewardPaise,
      minOrderPaise: REFERRAL_CONFIG.MIN_QUALIFYING_ORDER_PAISE,
      createdAt: ts,
      updatedAt: ts,
    };
    this.store.referrals.unshift(record);

    const qualifyingDelivered = this.store
      .getOrdersForUser(userId)
      .find(
        (o) =>
          o.status === 'DELIVERED' &&
          doesOrderQualifyForReferral(o.bill.itemsSubtotalPaise),
      );

    if (qualifyingDelivered) {
      this.settlePendingReferralReward(userId, qualifyingDelivered, ts);
    }

    return {
      pendingFirstDelivery: user.referralRewardPending,
      referralRecord: record,
      profile: toPublicProfile(user),
      walletTransactions: this.store.walletTxnsByUser.get(userId) ?? [],
      referrals: this.store.getReferralsForUser(userId),
    };
  }

  async applyReferralCode(userId: string, codeRaw: string) {
    return this.store.runTransaction(userId, () => this.linkReferralCodeInTx(userId, codeRaw));
  }

  getReferralSummary(userId: string) {
    const user = this.requireUser(userId);
    const referrals = this.store.getReferralsForUser(userId);
    return {
      referralCode: user.referralCode,
      referredByCode: user.referredByCode ?? null,
      referralRewardPending: user.referralRewardPending,
      rewardPaise: this.store.settings.referralRewardPaise,
      minOrderPaise: REFERRAL_CONFIG.MIN_QUALIFYING_ORDER_PAISE,
      maxCreditedReferrals: REFERRAL_CONFIG.MAX_CREDITED_REFERRALS_PER_USER,
      referralsCount: user.referralsCount,
      referralEarnedPaise: user.referralEarnedPaise,
      referrals,
      walletBalancePaise: user.walletBalancePaise,
    };
  }

  // Referrals credit automatically via settlePendingReferralReward upon first DELIVERED order.

  createSupportTicket(
    userId: string,
    input: { subject?: string; message: string; orderId?: string },
  ) {
    const user = this.requireUser(userId);
    const cleanSubject = sanitizeText(input.subject || 'Customer Support Request', 140);
    const cleanMessage = sanitizeText(input.message, 1000);
    if (!cleanMessage) {
      throw new AppError(400, 'INVALID_TICKET', 'Please provide a message for your support ticket.');
    }

    if (input.orderId) {
      const order = this.store.orders.get(input.orderId);
      if (!order || order.customerId !== userId) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      }
    }

    const ticket = {
      id: `tkt_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      customerName: user.name,
      subject: cleanSubject || 'Customer Support Request',
      message: cleanMessage,
      status: 'OPEN' as const,
      createdAt: nowIso(),
    };
    const tickets = this.store.supportTicketsByUser.get(userId) ?? [];
    tickets.unshift(ticket);
    this.store.supportTicketsByUser.set(userId, tickets);

    return { ticket, supportTickets: tickets };
  }

  createAddress(
    userId: string,
    input: {
      label: string;
      line1: string;
      area: string;
      city?: string;
      pincode?: string;
      lat?: number;
      lng?: number;
      isDefault?: boolean;
    },
  ) {
    this.requireUser(userId);
    const latNum = input.lat ?? 23.2065;
    const lngNum = input.lng ?? 82.1972;
    const svc = checkServiceability(latNum, lngNum, this.store.settings);

    const addresses = this.store.addressesByUser.get(userId) ?? [];
    const newAddress: UserAddress = {
      id: `addr_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      label: sanitizeText(input.label, 40),
      line1: sanitizeText(input.line1, 200),
      area: sanitizeText(input.area, 100),
      city: sanitizeText(input.city || 'Manendragarh', 60),
      pincode: sanitizeText(input.pincode || '497442', 10),
      lat: latNum,
      lng: lngNum,
      distanceKm: svc.distanceKm,
      isDefault: Boolean(input.isDefault) || addresses.length === 0,
    };

    if (newAddress.isDefault) {
      addresses.forEach((a) => {
        a.isDefault = false;
      });
    }
    addresses.unshift(newAddress);
    this.store.addressesByUser.set(userId, addresses);
    return { address: newAddress, addresses, serviceability: svc };
  }

  updateAddress(
    userId: string,
    addressId: string,
    patch: Partial<{
      label: string;
      line1: string;
      area: string;
      city: string;
      pincode: string;
      lat: number;
      lng: number;
      isDefault: boolean;
    }>,
  ) {
    this.requireUser(userId);
    const addresses = this.store.addressesByUser.get(userId) ?? [];
    const addr = addresses.find((a) => a.id === addressId);
    if (!addr) {
      throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Address not found.');
    }
    if (patch.label !== undefined) addr.label = sanitizeText(patch.label, 40);
    if (patch.line1 !== undefined) addr.line1 = sanitizeText(patch.line1, 200);
    if (patch.area !== undefined) addr.area = sanitizeText(patch.area, 100);
    if (patch.city !== undefined) addr.city = sanitizeText(patch.city, 60);
    if (patch.pincode !== undefined) addr.pincode = sanitizeText(patch.pincode, 10);
    if (patch.lat !== undefined && patch.lng !== undefined) {
      addr.lat = patch.lat;
      addr.lng = patch.lng;
      addr.distanceKm = checkServiceability(addr.lat, addr.lng, this.store.settings).distanceKm;
    }
    if (patch.isDefault === true) {
      addresses.forEach((a) => {
        a.isDefault = a.id === addr.id;
      });
    }
    return { address: addr, addresses };
  }

  deleteAddress(userId: string, addressId: string) {
    this.requireUser(userId);
    const addresses = this.store.addressesByUser.get(userId) ?? [];
    const idx = addresses.findIndex((a) => a.id === addressId);
    if (idx === -1) {
      throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Address not found.');
    }
    const wasDefault = addresses[idx].isDefault;
    addresses.splice(idx, 1);
    if (wasDefault && addresses.length > 0) {
      addresses[0].isDefault = true;
    }
    return { addresses };
  }

  previewCoupon(userId: string, codeRaw: string, itemsSubtotalPaise: number) {
    this.requireUser(userId);
    const code = sanitizeText(codeRaw, 40).toUpperCase();
    const coupon = this.store.coupons.find((c) => c.code.toUpperCase() === code);
    const usage = coupon
      ? this.store.countActiveCouponRedemptions(coupon.id, userId)
      : undefined;
    const result = validateCoupon(coupon, itemsSubtotalPaise, nowIso(), usage);
    if (!result.valid) {
      throw new AppError(400, 'INVALID_COUPON', result.reason || 'Coupon cannot be applied.');
    }
    return { valid: true as const, coupon: coupon!, discountPaise: result.discountPaise };
  }

  getOrder(userId: string, orderId: string): ParentOrder {
    this.advanceOrders();
    this.requireUser(userId);
    const order = this.store.orders.get(orderId);
    if (!order || order.customerId !== userId) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
    }
    return order;
  }

  private buildAndPersistOrderInTx(
    userId: string,
    input: {
      selections: CartSelection[];
      addressId: string;
      couponCode?: string | null;
      applyWallet?: boolean;
      paymentMethod?: PaymentMethod;
      instructions?: string;
    },
    options: {
      idempotencyKey?: string;
      initialStatus: 'PENDING' | 'PENDING_PAYMENT';
      paymentStatus: ParentOrder['paymentStatus'];
      gatewayOrderId?: string;
      paymentExpiresAt?: string;
    },
  ): { order: ParentOrder; deduplicated: boolean } {
    this.advanceOrders();
    const user = this.requireUser(userId);

    const cleanIdem = options.idempotencyKey
      ? sanitizeText(options.idempotencyKey, 120)
      : undefined;
    const scopedIdemKey = cleanIdem ? `${userId}:${cleanIdem}` : undefined;
    if (scopedIdemKey && this.store.idempotencyOrders.has(scopedIdemKey)) {
      return { order: this.store.idempotencyOrders.get(scopedIdemKey)!, deduplicated: true };
    }

    const method: PaymentMethod =
      input.paymentMethod === 'CARD' ||
      input.paymentMethod === 'COD' ||
      input.paymentMethod === 'WALLET'
        ? input.paymentMethod
        : 'UPI';

    if (method === 'COD' && process.env.ALLOW_COD === 'false') {
      throw new AppError(400, 'COD_DISABLED', 'Cash on Delivery is currently disabled.');
    }

    const addresses = this.store.addressesByUser.get(userId) ?? [];
    const address = addresses.find((a) => a.id === input.addressId);
    if (!address) {
      throw new AppError(400, 'INVALID_ADDRESS', 'Please select a valid saved delivery address.');
    }

    const svc = checkServiceability(address.lat, address.lng, this.store.settings);
    if (!svc.serviceable) {
      throw new AppError(
        400,
        'OUT_OF_SERVICE_AREA',
        `Selected address is ${svc.distanceKm} km away (outside our ${svc.maxRadiusKm} km delivery radius).`,
      );
    }

    const cleanCouponCode = input.couponCode
      ? sanitizeText(input.couponCode, 40).toUpperCase()
      : null;
    let coupon = null;
    let couponUsage = undefined;
    if (cleanCouponCode) {
      coupon = this.store.coupons.find((c) => c.code.toUpperCase() === cleanCouponCode) ?? null;
      if (!coupon) {
        throw new AppError(400, 'INVALID_COUPON', 'Coupon not found.');
      }
      couponUsage = this.store.countActiveCouponRedemptions(coupon.id, userId);
    }

    const draft = buildMultiSourceOrderDraft({
      selections: input.selections,
      catalogue: this.store.catalogue,
      sources: this.store.sources,
      coupon,
      couponUsage,
      applyWallet: Boolean(input.applyWallet),
      walletBalancePaise: user.walletBalancePaise,
      settings: this.store.settings,
      deliveryLocation: { lat: address.lat, lng: address.lng },
      nowIso: nowIso(),
    });

    if (!draft.ok) {
      const code =
        draft.error.toLowerCase().includes('limit') ||
        draft.error.toLowerCase().includes('redemption')
          ? 'COUPON_LIMIT_REACHED'
          : 'ORDER_VALIDATION_FAILED';
      throw new AppError(400, code, draft.error);
    }

    const orderId = `ord_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const orderNum = `EE-${this.store.orderSequence++}`;
    const ts = nowIso();

    if (draft.bill.walletUsedPaise > 0) {
      if (draft.bill.walletUsedPaise > user.walletBalancePaise) {
        throw new AppError(400, 'INSUFFICIENT_WALLET', 'Insufficient wallet balance.');
      }
      user.walletBalancePaise -= draft.bill.walletUsedPaise;
      user.walletUsedPaise += draft.bill.walletUsedPaise;
      const txns = this.store.walletTxnsByUser.get(userId) ?? [];
      txns.unshift({
        id: `wtx_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        type: 'DEBIT',
        category: 'debit',
        amountPaise: draft.bill.walletUsedPaise,
        title: `Applied on order ${orderNum}`,
        referenceId: orderNum,
        orderId,
        createdAt: ts,
      });
      this.store.walletTxnsByUser.set(userId, txns);
    }

    if (coupon && draft.bill.couponCode) {
      this.store.couponRedemptions.push({
        id: `red_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
        couponId: coupon.id,
        userId,
        orderId,
        createdAt: ts,
        restoredAt: null,
      });
    }

    const sourceNamesSummary = draft.fulfilmentGroups.map((g) => g.sourceName).join(' + ');
    const effectiveStatus =
      options.initialStatus === 'PENDING_PAYMENT' && draft.bill.payableTotalPaise === 0
        ? 'PENDING'
        : options.initialStatus;
    const effectivePaymentStatus =
      effectiveStatus === 'PENDING' && draft.bill.payableTotalPaise === 0
        ? 'PAID'
        : options.paymentStatus;

    const newOrder: ParentOrder = {
      id: orderId,
      orderNumber: orderNum,
      idempotencyKey: cleanIdem,
      customerId: userId,
      customerName: user.name,
      customerPhoneMasked: maskPhone(user.phone),
      deliveryAddress: { ...address },
      instructions: sanitizeText(input.instructions || '', 300),
      paymentMethod: method,
      paymentStatus: effectivePaymentStatus,
      gatewayOrderId: options.gatewayOrderId,
      paymentExpiresAt: effectiveStatus === 'PENDING_PAYMENT' ? options.paymentExpiresAt : undefined,
      status: effectiveStatus,
      fulfilmentGroups: draft.fulfilmentGroups,
      bill: {
        mrpTotalPaise: draft.bill.mrpTotalPaise,
        itemsSubtotalPaise: draft.bill.itemsSubtotalPaise,
        itemSavingsPaise: draft.bill.itemSavingsPaise,
        couponCode: draft.bill.couponCode,
        couponDiscountPaise: draft.bill.couponDiscountPaise,
        deliveryFeePaise: draft.bill.deliveryFeePaise,
        smallOrderFeePaise: draft.bill.smallOrderFeePaise,
        platformFeePaise: draft.bill.platformFeePaise,
        packagingFeePaise: draft.bill.packagingFeePaise,
        taxPaise: draft.bill.taxPaise,
        walletUsedPaise: draft.bill.walletUsedPaise,
        payableTotalPaise: draft.bill.payableTotalPaise,
        refundedPaise: 0,
      },
      estimatedMins: draft.estimatedMins,
      createdAt: ts,
      updatedAt: ts,
      statusHistory: [
        {
          id: `ev_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
          status: effectiveStatus,
          note:
            effectiveStatus === 'PENDING_PAYMENT'
              ? `Awaiting online payment confirmation (${sourceNamesSummary})`
              : `Order placed across ${draft.fulfilmentGroups.length} kitchen${
                  draft.fulfilmentGroups.length > 1 ? 's' : ''
                } (${sourceNamesSummary})`,
          actorRole: 'customer',
          actorName: user.name,
          timestamp: ts,
        },
      ],
    };

    this.store.orders.set(orderId, newOrder);
    if (scopedIdemKey) {
      this.store.idempotencyOrders.set(scopedIdemKey, newOrder);
    }

    // Track qualifying first order progress for linked referral code
    if (
      user.referralRewardPending &&
      doesOrderQualifyForReferral(newOrder.bill.itemsSubtotalPaise)
    ) {
      const refRec = this.store.referrals.find(
        (r) => r.referredUserId === userId && r.status === 'LINKED_PENDING_ORDER',
      );
      if (refRec) {
        refRec.status = 'ORDER_IN_PROGRESS';
        refRec.qualifyingOrderId = newOrder.id;
        refRec.qualifyingOrderNumber = newOrder.orderNumber;
        refRec.updatedAt = ts;
      }
    }

    return { order: newOrder, deduplicated: false };
  }

  async placeOrder(
    userId: string,
    input: {
      selections: CartSelection[];
      addressId: string;
      couponCode?: string | null;
      applyWallet?: boolean;
      paymentMethod?: PaymentMethod;
      instructions?: string;
    },
    idempotencyKey?: string,
  ): Promise<{ order: ParentOrder; deduplicated: boolean; bootstrap: AppBootstrapData }> {
    return this.store.runTransaction(userId, () => {
      const method = input.paymentMethod ?? 'UPI';
      const { order, deduplicated } = this.buildAndPersistOrderInTx(userId, input, {
        idempotencyKey,
        initialStatus: 'PENDING',
        paymentStatus: method === 'COD' ? 'COD_PENDING' : 'PAID',
      });
      return { order, deduplicated, bootstrap: this.getBootstrap(userId) };
    });
  }

  // --- Razorpay Payment Gateway (Server-computed amount, live API when configured, HMAC verification, Signed Webhooks) ---
  async createRazorpayOrder(
    userId: string,
    input: {
      selections: CartSelection[];
      addressId: string;
      couponCode?: string | null;
      applyWallet?: boolean;
      paymentMethod?: PaymentMethod;
      instructions?: string;
    },
    idempotencyKey?: string,
  ) {
    const isProd = process.env.NODE_ENV === 'production';
    if (isProd && !this.hasLiveRazorpayConfig) {
      throw new AppError(
        503,
        'PAYMENT_GATEWAY_UNCONFIGURED',
        'Online payments are temporarily unavailable until Razorpay keys are configured. Please choose Cash on Delivery.',
      );
    }

    return this.store.runTransaction(userId, async () => {
      const localGatewayOrderId = `order_rzp_${crypto.randomBytes(8).toString('hex')}`;
      const expiresAt = new Date(Date.now() + PAYMENT_EXPIRY_MS).toISOString();
      const { order, deduplicated } = this.buildAndPersistOrderInTx(userId, input, {
        idempotencyKey,
        initialStatus: 'PENDING_PAYMENT',
        paymentStatus: 'PENDING',
        gatewayOrderId: localGatewayOrderId,
        paymentExpiresAt: expiresAt,
      });

      let resolvedGatewayOrderId = order.gatewayOrderId ?? localGatewayOrderId;

      // When live/test Razorpay credentials are configured, create a genuine Razorpay Order via REST API
      if (
        !deduplicated &&
        this.hasLiveRazorpayConfig &&
        this.razorpayKeyId &&
        order.bill.payableTotalPaise > 0
      ) {
        const authHeader = Buffer.from(`${this.razorpayKeyId}:${this.razorpaySecret}`).toString(
          'base64',
        );
        const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Basic ${authHeader}`,
          },
          body: JSON.stringify({
            amount: order.bill.payableTotalPaise,
            currency: 'INR',
            receipt: order.orderNumber,
            notes: {
              orderId: order.id,
              customerId: userId,
            },
          }),
        });
        if (!rzpRes.ok) {
          throw new AppError(
            502,
            'PAYMENT_GATEWAY_ERROR',
            'Unable to initialize Razorpay checkout right now. Please try Cash on Delivery or retry.',
          );
        }
        const rzpPayload = (await rzpRes.json()) as { id?: string };
        if (!rzpPayload.id) {
          throw new AppError(
            502,
            'PAYMENT_GATEWAY_ERROR',
            'Razorpay returned an unexpected order response.',
          );
        }
        resolvedGatewayOrderId = rzpPayload.id;
        order.gatewayOrderId = resolvedGatewayOrderId;
      }

      let paymentRecord = this.store.payments.get(resolvedGatewayOrderId);
      if (!paymentRecord) {
        const ts = nowIso();
        paymentRecord = {
          id: `payrec_${crypto.randomBytes(6).toString('hex')}`,
          orderId: order.id,
          userId,
          gateway: 'RAZORPAY',
          gatewayOrderId: resolvedGatewayOrderId,
          amountPaise: order.bill.payableTotalPaise,
          currency: 'INR',
          status: order.bill.payableTotalPaise === 0 ? 'CAPTURED' : 'CREATED',
          expiresAt,
          createdAt: ts,
          updatedAt: ts,
        };
        this.store.payments.set(resolvedGatewayOrderId, paymentRecord);
      }

      const canUseLocalTestVerification = !isProd && !this.hasLiveRazorpayConfig;
      const testPaymentId = canUseLocalTestVerification
        ? `pay_test_${crypto.randomBytes(6).toString('hex')}`
        : undefined;
      const testSignature =
        canUseLocalTestVerification && testPaymentId
          ? this.computeRazorpaySignature(resolvedGatewayOrderId, testPaymentId)
          : undefined;

      return {
        order,
        deduplicated,
        razorpayOrder: {
          id: resolvedGatewayOrderId,
          amountPaise: order.bill.payableTotalPaise,
          currency: 'INR' as const,
          keyId: this.razorpayKeyId,
          liveGateway: this.hasLiveRazorpayConfig,
          expiresAt: paymentRecord.expiresAt,
          ...(canUseLocalTestVerification && testPaymentId && testSignature
            ? {
                testVerification: {
                  razorpayPaymentId: testPaymentId,
                  razorpaySignature: testSignature,
                },
              }
            : {}),
        },
        bootstrap: this.getBootstrap(userId),
      };
    });
  }

  computeRazorpaySignature(razorpayOrderId: string, razorpayPaymentId: string): string {
    return crypto
      .createHmac('sha256', this.razorpaySecret)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');
  }

  private verifyHmacHex(expectedHex: string, providedHex: string): boolean {
    const a = Buffer.from(providedHex.trim(), 'utf8');
    const b = Buffer.from(expectedHex.trim(), 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  async verifyRazorpayPayment(
    userId: string,
    input: {
      orderId: string;
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    },
  ) {
    return this.store.runTransaction(userId, async () => {
      const user = this.requireUser(userId);
      const order = this.store.orders.get(input.orderId);
      if (!order || order.customerId !== userId) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      }
      if (!order.gatewayOrderId || order.gatewayOrderId !== input.razorpayOrderId) {
        throw new AppError(400, 'PAYMENT_ORDER_MISMATCH', 'Payment order reference does not match.');
      }

      const expectedSig = this.computeRazorpaySignature(
        input.razorpayOrderId,
        input.razorpayPaymentId,
      );
      if (!this.verifyHmacHex(expectedSig, input.razorpaySignature)) {
        throw new AppError(
          400,
          'INVALID_PAYMENT_SIGNATURE',
          'Payment signature verification failed.',
        );
      }

      // Idempotent if already verified
      if (order.status !== 'PENDING_PAYMENT') {
        return { verified: true as const, order, bootstrap: this.getBootstrap(userId) };
      }

      const ts = nowIso();
      this.transitionOrderStatus(order, 'PENDING');
      order.paymentStatus = 'PAID';
      order.gatewayPaymentId = sanitizeText(input.razorpayPaymentId, 120);
      order.updatedAt = ts;
      order.createdAt = ts; // start kitchen confirmation timer from verified payment timestamp
      order.statusHistory.push({
        id: `ev_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        status: 'PENDING',
        note: `Payment verified (${order.paymentMethod}) — sent to kitchens`,
        actorRole: 'system',
        actorName: 'Easy Eats',
        timestamp: ts,
      });

      const payment = this.store.payments.get(input.razorpayOrderId);
      if (payment) {
        payment.status = 'CAPTURED';
        payment.gatewayPaymentId = order.gatewayPaymentId;
        payment.updatedAt = ts;
      }

      await this.notifications.dispatch({
        userId: user.id,
        phone: user.phone,
        channel: 'WHATSAPP',
        category: 'TRANSACTIONAL',
        templateId: 'easy_eats_order_confirmed',
        message: `Order ${order.orderNumber} confirmed! Estimated delivery in ${order.estimatedMins} mins.`,
        hasPromotionalConsent: user.promotionalConsent,
      });

      return { verified: true as const, order, bootstrap: this.getBootstrap(userId) };
    });
  }

  async handleRazorpayWebhook(params: {
    rawBody: string | Buffer;
    signatureHeader: string | undefined;
    eventId: string;
    eventType: string;
    gatewayOrderId?: string;
    gatewayPaymentId?: string;
  }): Promise<{ ok: true; deduplicated: boolean; handledEvent: string }> {
    if (!params.signatureHeader) {
      throw new AppError(400, 'MISSING_WEBHOOK_SIGNATURE', 'Missing webhook signature.');
    }
    const expected = crypto
      .createHmac('sha256', this.razorpayWebhookSecret)
      .update(params.rawBody)
      .digest('hex');

    if (!this.verifyHmacHex(expected, params.signatureHeader)) {
      throw new AppError(400, 'INVALID_WEBHOOK_SIGNATURE', 'Invalid webhook signature.');
    }

    return this.store.withLock(() => {
      if (this.store.processedWebhookEvents.has(params.eventId)) {
        return { ok: true as const, deduplicated: true, handledEvent: params.eventType };
      }
      this.store.processedWebhookEvents.add(params.eventId);

      const payment = params.gatewayOrderId
        ? this.store.payments.get(params.gatewayOrderId)
        : undefined;
      const order = payment ? this.store.orders.get(payment.orderId) : undefined;
      const ts = nowIso();

      if (payment && order) {
        if (params.eventType === 'payment.captured') {
          payment.status = 'CAPTURED';
          payment.gatewayPaymentId = params.gatewayPaymentId ?? payment.gatewayPaymentId;
          payment.updatedAt = ts;
          if (order.status === 'PENDING_PAYMENT') {
            this.transitionOrderStatus(order, 'PENDING');
            order.paymentStatus = 'PAID';
            order.gatewayPaymentId = payment.gatewayPaymentId;
            order.updatedAt = ts;
            order.statusHistory.push({
              id: `ev_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
              status: 'PENDING',
              note: 'Payment captured via webhook — order confirmed',
              actorRole: 'system',
              actorName: 'Easy Eats',
              timestamp: ts,
            });
          }
        } else if (params.eventType === 'payment.failed') {
          payment.status = 'FAILED';
          payment.updatedAt = ts;
          if (order.status === 'PENDING_PAYMENT') {
            this.expireUnpaidOrder(order, ts);
          }
        } else if (params.eventType === 'refund.processed') {
          payment.status = 'REFUNDED';
          payment.updatedAt = ts;
          order.paymentStatus = 'REFUNDED';
          order.updatedAt = ts;
        }
      }

      return { ok: true as const, deduplicated: false, handledEvent: params.eventType };
    });
  }

  async sendPromotionalNotification(
    userId: string,
    input: { channel?: 'SMS' | 'WHATSAPP'; message: string },
  ): Promise<NotificationLogEntry> {
    const user = this.requireUser(userId);
    return this.notifications.dispatch({
      userId: user.id,
      phone: user.phone,
      channel: input.channel === 'SMS' ? 'SMS' : 'WHATSAPP',
      category: 'PROMOTIONAL',
      templateId: 'easy_eats_promo_offer',
      message: sanitizeText(input.message, 400),
      hasPromotionalConsent: user.promotionalConsent,
    });
  }

  handleWhatsAppWebhook(params: {
    rawBody: string | Buffer;
    signatureHeader: string | undefined;
    fromPhone: string;
    textBody: string;
    meta: RequestMeta;
  }): { ok: true; optedOut: boolean } {
    if (
      !this.notifications.verifyWhatsAppWebhookSignature(params.rawBody, params.signatureHeader)
    ) {
      throw new AppError(400, 'INVALID_WEBHOOK_SIGNATURE', 'Invalid WhatsApp webhook signature.');
    }

    const normalized = normalizePhone(params.fromPhone);
    const trimmed = params.textBody.trim().toUpperCase();
    const isOptOut = trimmed === 'STOP' || trimmed === 'UNSUBSCRIBE' || trimmed === 'OPT OUT';
    if (isOptOut) {
      const userId = this.store.userIdByPhone.get(normalized);
      if (userId) {
        this.recordConsent(
          userId,
          {
            type: 'PROMOTIONAL_MESSAGING',
            accepted: false,
            documentVersion: CURRENT_TERMS_VERSION,
          },
          params.meta,
        );
        return { ok: true, optedOut: true };
      }
    }
    return { ok: true, optedOut: false };
  }

  async cancelOrder(
    userId: string,
    orderId: string,
    reason?: string,
  ): Promise<{ order: ParentOrder; bootstrap: AppBootstrapData }> {
    return this.store.runTransaction(userId, () => {
      this.advanceOrders();
      const user = this.requireUser(userId);
      const order = this.store.orders.get(orderId);
      if (!order || order.customerId !== userId) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      }

      if (order.status === 'CANCELLED') {
        return { order, bootstrap: this.getBootstrap(userId) };
      }

      if (
        order.status !== 'PENDING' &&
        order.status !== 'CONFIRMED' &&
        order.status !== 'PENDING_PAYMENT'
      ) {
        throw new AppError(
          400,
          'ORDER_NOT_CANCELLABLE',
          'This order is already being prepared and can no longer be cancelled.',
        );
      }

      const ts = nowIso();
      const cleanReason = sanitizeText(reason || 'Cancelled by you', 240) || 'Cancelled by you';
      this.transitionOrderStatus(order, 'CANCELLED');
      order.updatedAt = ts;
      order.cancellationReason = cleanReason;

      for (const r of this.store.couponRedemptions) {
        if (r.orderId === order.id && !r.restoredAt) {
          r.restoredAt = ts;
        }
      }

      // If this cancelled order was tracking a pending referral, revert tracking back to awaiting a qualifying order
      for (const refRec of this.store.referrals) {
        if (refRec.qualifyingOrderId === order.id && refRec.status === 'ORDER_IN_PROGRESS') {
          refRec.status = 'LINKED_PENDING_ORDER';
          refRec.qualifyingOrderId = undefined;
          refRec.qualifyingOrderNumber = undefined;
          refRec.updatedAt = ts;
        }
      }

      const refundPaise =
        (order.paymentStatus === 'PAID' ? order.bill.payableTotalPaise : 0) +
        order.bill.walletUsedPaise;
      if (refundPaise > 0) {
        if (order.paymentStatus === 'PAID') {
          order.paymentStatus = 'REFUNDED';
        }
        order.bill.refundedPaise = refundPaise;
        user.walletBalancePaise += refundPaise;
        const txns = this.store.walletTxnsByUser.get(userId) ?? [];
        txns.unshift({
          id: `wtx_ref_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
          type: 'CREDIT',
          category: 'refund',
          amountPaise: refundPaise,
          title: `Refund for cancelled order ${order.orderNumber} (${formatPaise(refundPaise)})`,
          referenceId: order.orderNumber,
          orderId: order.id,
          createdAt: ts,
        });
        this.store.walletTxnsByUser.set(userId, txns);
      }

      order.statusHistory.push({
        id: `ev_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        status: 'CANCELLED',
        note: `Order cancelled: ${cleanReason}`,
        actorRole: 'customer',
        actorName: user.name,
        timestamp: ts,
      });

      return { order, bootstrap: this.getBootstrap(userId) };
    });
  }

  isUserAdmin(userId: string): boolean {
    return Boolean(this.store.users.get(userId)?.isAdmin);
  }

  getUserEmail(userId: string): string {
    return this.store.users.get(userId)?.email || 'Admin';
  }

  async submitManualUpiOrder(
    userId: string,
    input: {
      selections: CartSelection[];
      addressId: string;
      couponCode?: string | null;
      applyWallet?: boolean;
      instructions?: string;
      utrNumber: string;
      screenshotDataUrl: string;
    },
    idempotencyKey?: string,
  ): Promise<{ order: ParentOrder; deduplicated: boolean; bootstrap: AppBootstrapData }> {
    return this.store.runTransaction(userId, () => {
      const user = this.requireUser(userId);
      const cleanUtr = sanitizeText(input.utrNumber, 40).toUpperCase();
      if (!cleanUtr || cleanUtr.length < 6) {
        throw new AppError(400, 'INVALID_UTR', 'Please enter a valid UTR / reference number.');
      }
      if (!verifyUploadedImageDataUrl(input.screenshotDataUrl)) {
        throw new AppError(
          400,
          'INVALID_IMAGE_FILE',
          'Uploaded screenshot file must be a valid PNG, JPEG, or WebP image (under 260 KB).',
        );
      }

      const gatewayOrderId = `upi_manual_${crypto.randomBytes(8).toString('hex')}`;
      const { order, deduplicated } = this.buildAndPersistOrderInTx(
        userId,
        {
          selections: input.selections,
          addressId: input.addressId,
          couponCode: input.couponCode,
          applyWallet: input.applyWallet,
          paymentMethod: 'UPI',
          instructions: input.instructions,
        },
        {
          idempotencyKey,
          initialStatus: 'PENDING_PAYMENT',
          paymentStatus: 'PENDING',
          gatewayOrderId,
        },
      );

      if (!deduplicated) {
        const ts = nowIso();
        if (order.bill.payableTotalPaise === 0) {
          order.manualVerificationStatus = 'SUCCESS';
          order.paymentStatus = 'PAID';
          order.paid = true;
          order.updatedAt = ts;
        } else {
          order.manualVerificationStatus = 'PENDING_VERIFICATION';
          order.utrNumber = cleanUtr;
          order.paymentScreenshotUrl = input.screenshotDataUrl;
          order.paymentSubmittedAt = ts;
          order.paymentStatus = 'PENDING';
          order.paid = false;
          order.updatedAt = ts;
          order.statusHistory = [
            {
              id: `ev_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
              status: 'PENDING_PAYMENT',
              note: `UPI payment proof submitted (UTR: ${cleanUtr}) — manual recheck pending`,
              actorRole: 'customer',
              actorName: user.name,
              timestamp: ts,
            },
          ];

          const paymentRecord: PaymentRecord = {
            id: `payrec_${crypto.randomBytes(6).toString('hex')}`,
            orderId: order.id,
            userId,
            gateway: 'MANUAL_UPI',
            gatewayOrderId,
            utrNumber: cleanUtr,
            screenshotUrl: input.screenshotDataUrl,
            amountPaise: order.bill.payableTotalPaise,
            currency: 'INR',
            status: 'PENDING_VERIFICATION',
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
            createdAt: ts,
            updatedAt: ts,
          };
          this.store.payments.set(gatewayOrderId, paymentRecord);
        }
      }

      return { order, deduplicated, bootstrap: this.getBootstrap(userId) };
    });
  }

  getManualPaymentOrders(): ParentOrder[] {
    this.advanceOrders();
    return Array.from(this.store.orders.values())
      .filter(
        (o) =>
          Boolean(o.manualVerificationStatus) ||
          (o.paymentMethod === 'UPI' && Boolean(o.utrNumber)),
      )
      .sort((a, b) => {
        const aPending = a.manualVerificationStatus === 'PENDING_VERIFICATION' ? 0 : 1;
        const bPending = b.manualVerificationStatus === 'PENDING_VERIFICATION' ? 0 : 1;
        if (aPending !== bPending) return aPending - bPending;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }

  async reviewManualUpiPayment(
    orderId: string,
    decision: 'SUCCESS' | 'FAILED',
    reviewerName: string,
    note?: string,
  ): Promise<{ order: ParentOrder }> {
    const existing = this.store.orders.get(orderId);
    if (!existing) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
    }

    return this.store.runTransaction(existing.customerId, () => {
      const order = this.store.orders.get(orderId);
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found.');
      }
      if (!order.manualVerificationStatus) {
        throw new AppError(
          400,
          'NOT_MANUAL_PAYMENT',
          'This order is not a manual UPI submission.',
        );
      }
      if (
        order.manualVerificationStatus === decision &&
        ((decision === 'SUCCESS' && order.paymentStatus === 'PAID') ||
          (decision === 'FAILED' && order.status === 'CANCELLED'))
      ) {
        return { order };
      }
      if (order.status !== 'PENDING_PAYMENT') {
        throw new AppError(
          409,
          'ALREADY_REVIEWED',
          `Order has already been finalized (${order.status}).`,
        );
      }

      const ts = nowIso();
      const cleanNote = note ? sanitizeText(note, 240) : '';
      const cleanReviewer = sanitizeText(reviewerName || 'Admin', 80) || 'Admin';

      order.manualVerificationStatus = decision;
      order.paymentVerifiedAt = ts;
      order.paymentVerifiedBy = cleanReviewer;
      if (cleanNote) {
        order.paymentVerificationNote = cleanNote;
      }

      if (decision === 'SUCCESS') {
        this.transitionOrderStatus(order, 'CONFIRMED');
        order.paymentStatus = 'PAID';
        order.paid = true;
        order.createdAt = ts;
        order.updatedAt = ts;
        order.statusHistory.push({
          id: `ev_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
          status: 'CONFIRMED',
          note: cleanNote
            ? `Payment verified by ${cleanReviewer} (${cleanNote}) — order confirmed`
            : `UPI payment verified (UTR: ${order.utrNumber || 'N/A'}) — order confirmed`,
          actorRole: 'system',
          actorName: cleanReviewer,
          timestamp: ts,
        });

        if (order.gatewayOrderId) {
          const payment = this.store.payments.get(order.gatewayOrderId);
          if (payment) {
            payment.status = 'CAPTURED';
            payment.updatedAt = ts;
          }
        }
      } else {
        this.transitionOrderStatus(order, 'CANCELLED');
        order.paymentStatus = 'FAILED';
        order.paid = false;
        order.cancellationReason =
          cleanNote || 'Manual UPI payment verification failed';
        order.updatedAt = ts;

        for (const r of this.store.couponRedemptions) {
          if (r.orderId === order.id && !r.restoredAt) {
            r.restoredAt = ts;
          }
        }
        for (const refRec of this.store.referrals) {
          if (refRec.qualifyingOrderId === order.id && refRec.status === 'ORDER_IN_PROGRESS') {
            refRec.status = 'LINKED_PENDING_ORDER';
            refRec.qualifyingOrderId = undefined;
            refRec.qualifyingOrderNumber = undefined;
            refRec.updatedAt = ts;
          }
        }
        if (order.bill.walletUsedPaise > 0 && order.bill.refundedPaise === 0) {
          const customer = this.store.users.get(order.customerId);
          if (customer) {
            customer.walletBalancePaise += order.bill.walletUsedPaise;
            order.bill.refundedPaise = order.bill.walletUsedPaise;
            const txns = this.store.walletTxnsByUser.get(customer.id) ?? [];
            txns.unshift({
              id: `wtx_fail_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
              type: 'CREDIT',
              category: 'refund',
              amountPaise: order.bill.walletUsedPaise,
              title: `Wallet release — payment failed for ${order.orderNumber}`,
              referenceId: order.orderNumber,
              orderId: order.id,
              createdAt: ts,
            });
            this.store.walletTxnsByUser.set(customer.id, txns);
          }
        }

        if (order.gatewayOrderId) {
          const payment = this.store.payments.get(order.gatewayOrderId);
          if (payment) {
            payment.status = 'FAILED';
            payment.updatedAt = ts;
          }
        }

        order.statusHistory.push({
          id: `ev_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
          status: 'CANCELLED',
          note: cleanNote
            ? `Payment verification failed: ${cleanNote}`
            : 'Manual UPI payment recheck failed — order cancelled',
          actorRole: 'system',
          actorName: cleanReviewer,
          timestamp: ts,
        });
      }

      return { order };
    });
  }
}
