import crypto from 'crypto';
import type { Request, Response } from 'express';
import { AppError } from './security.ts';

const SESSION_COOKIE_NAME = 'ee_session';
const REFRESH_COOKIE_NAME = 'ee_refresh';
const ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour short-lived access token
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days refresh token

const CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds
const MAX_VERIFY_ATTEMPTS = 5; // 6th wrong attempt locks
const LOCKOUT_MS = 15 * 60 * 1000; // 15 min lock
const HOURLY_SEND_LIMIT = 5; // max 5 sends/hr per phone & per IP

export interface SessionPayload {
  sub: string;
  role: 'customer';
  kind: 'access' | 'refresh';
  ver: number;
  iat: number;
  exp: number;
  jti: string;
}

interface VerificationChallenge {
  phone: string;
  codeHash: string;
  salt: string;
  channel: 'SMS' | 'WHATSAPP' | 'VOICE_CALL';
  createdAt: number;
  expiresAt: number;
  used: boolean;
  failedAttempts: number;
}

export class AuthService {
  private readonly secret: Buffer;
  private readonly revokedJtis = new Set<string>();
  private readonly tokenVersionByUser = new Map<string, number>();
  private readonly challengesByPhone = new Map<string, VerificationChallenge>();
  private readonly sendHitsByPhone = new Map<string, number[]>();
  private readonly sendHitsByIp = new Map<string, number[]>();
  private readonly lockedUntilByPhone = new Map<string, number>();

  constructor(secretOverride?: string) {
    const envSecret = secretOverride ?? process.env.SESSION_SECRET;
    this.secret =
      envSecret && envSecret.trim().length >= 16
        ? Buffer.from(envSecret.trim(), 'utf8')
        : crypto.randomBytes(32);
  }

  hashPassword(password: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `scrypt$${salt}$${derived}`;
  }

  verifyPassword(password: string, storedHash: string): boolean {
    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const [, salt, expectedHex] = parts;
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  getTokenVersion(userId: string): number {
    return this.tokenVersionByUser.get(userId) ?? 1;
  }

  revokeAllUserSessions(userId: string): number {
    const next = this.getTokenVersion(userId) + 1;
    this.tokenVersionByUser.set(userId, next);
    return next;
  }

  private signToken(userId: string, kind: 'access' | 'refresh', ttlMs: number): string {
    const now = Date.now();
    const payload: SessionPayload = {
      sub: userId,
      role: 'customer',
      kind,
      ver: this.getTokenVersion(userId),
      iat: now,
      exp: now + ttlMs,
      jti: crypto.randomBytes(12).toString('hex'),
    };
    const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signature = crypto
      .createHmac('sha256', this.secret)
      .update(encodedPayload)
      .digest('base64url');
    return `${encodedPayload}.${signature}`;
  }

  createSessionToken(userId: string): string {
    return this.signToken(userId, 'access', ACCESS_TOKEN_TTL_MS);
  }

  createRefreshToken(userId: string): string {
    return this.signToken(userId, 'refresh', REFRESH_TOKEN_TTL_MS);
  }

  createTokenPair(userId: string): { token: string; refreshToken: string } {
    return {
      token: this.createSessionToken(userId),
      refreshToken: this.createRefreshToken(userId),
    };
  }

  verifySessionToken(
    token: string | null | undefined,
    expectedKind: 'access' | 'refresh' = 'access',
  ): SessionPayload | null {
    if (!token || typeof token !== 'string') return null;
    const dotIdx = token.indexOf('.');
    if (dotIdx <= 0 || dotIdx !== token.lastIndexOf('.')) return null;

    const encodedPayload = token.slice(0, dotIdx);
    const providedSig = token.slice(dotIdx + 1);
    const expectedSig = crypto
      .createHmac('sha256', this.secret)
      .update(encodedPayload)
      .digest('base64url');

    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    try {
      const parsed = JSON.parse(
        Buffer.from(encodedPayload, 'base64url').toString('utf8'),
      ) as Partial<SessionPayload>;

      if (
        typeof parsed.sub !== 'string' ||
        !parsed.sub ||
        parsed.role !== 'customer' ||
        typeof parsed.exp !== 'number' ||
        typeof parsed.jti !== 'string'
      ) {
        return null;
      }

      const kind = parsed.kind ?? 'access';
      if (kind !== expectedKind) return null;
      if (parsed.exp <= Date.now()) return null;
      if (this.revokedJtis.has(parsed.jti)) return null;

      const currentVer = this.getTokenVersion(parsed.sub);
      if ((parsed.ver ?? 1) !== currentVer) return null;

      return { ...(parsed as SessionPayload), kind, ver: parsed.ver ?? 1 };
    } catch {
      return null;
    }
  }

  revokeToken(token: string | null | undefined): void {
    const payload =
      this.verifySessionToken(token, 'access') ?? this.verifySessionToken(token, 'refresh');
    if (payload) {
      this.revokedJtis.add(payload.jti);
    }
  }

  // --- Phone 6-Digit Verification Code Lifecycle ---
  private hashCode(code: string, salt: string): string {
    return crypto.createHmac('sha256', this.secret).update(`${salt}:${code}`).digest('hex');
  }

  issueVerificationCode(params: {
    normalizedPhone: string;
    ip: string;
    channel: 'SMS' | 'WHATSAPP' | 'VOICE_CALL';
    nowMs?: number;
    bypassCooldown?: boolean;
  }): { code: string; expiresAt: string; resendAfterSec: number } {
    const now = params.nowMs ?? Date.now();
    const lockedUntil = this.lockedUntilByPhone.get(params.normalizedPhone) ?? 0;
    if (lockedUntil > now) {
      throw new AppError(
        429,
        'PHONE_LOCKED',
        'Too many incorrect verification attempts. Please wait 15 minutes before trying again.',
      );
    }

    const existing = this.challengesByPhone.get(params.normalizedPhone);
    if (
      !params.bypassCooldown &&
      existing &&
      !existing.used &&
      now - existing.createdAt < RESEND_COOLDOWN_MS
    ) {
      const waitSec = Math.ceil((RESEND_COOLDOWN_MS - (now - existing.createdAt)) / 1000);
      throw new AppError(
        429,
        'RESEND_COOLDOWN',
        `Please wait ${waitSec} seconds before requesting another verification code.`,
      );
    }

    const hourCutoff = now - 60 * 60 * 1000;
    const phoneHits = (this.sendHitsByPhone.get(params.normalizedPhone) ?? []).filter(
      (t) => t > hourCutoff,
    );
    if (phoneHits.length >= HOURLY_SEND_LIMIT) {
      throw new AppError(
        429,
        'CODE_SEND_LIMIT_PHONE',
        'Maximum verification code requests reached for this number. Try again in an hour.',
      );
    }

    const ipHits = (this.sendHitsByIp.get(params.ip) ?? []).filter((t) => t > hourCutoff);
    if (ipHits.length >= HOURLY_SEND_LIMIT * 3) {
      throw new AppError(
        429,
        'CODE_SEND_LIMIT_IP',
        'Too many verification requests from this network. Please try again later.',
      );
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(12).toString('hex');
    const challenge: VerificationChallenge = {
      phone: params.normalizedPhone,
      codeHash: this.hashCode(code, salt),
      salt,
      channel: params.channel,
      createdAt: now,
      expiresAt: now + CODE_TTL_MS,
      used: false,
      failedAttempts: 0,
    };

    this.challengesByPhone.set(params.normalizedPhone, challenge);
    phoneHits.push(now);
    ipHits.push(now);
    this.sendHitsByPhone.set(params.normalizedPhone, phoneHits);
    this.sendHitsByIp.set(params.ip, ipHits);

    return {
      code,
      expiresAt: new Date(challenge.expiresAt).toISOString(),
      resendAfterSec: Math.round(RESEND_COOLDOWN_MS / 1000),
    };
  }

  /**
   * Test/diagnostic helper to simulate an expired challenge cleanly.
   */
  expireChallengeForPhone(normalizedPhone: string): void {
    const ch = this.challengesByPhone.get(normalizedPhone);
    if (ch) {
      ch.expiresAt = Date.now() - 1000;
    }
  }

  verifyVerificationCode(params: {
    normalizedPhone: string;
    code: string;
    nowMs?: number;
  }): void {
    const now = params.nowMs ?? Date.now();
    const lockedUntil = this.lockedUntilByPhone.get(params.normalizedPhone) ?? 0;
    if (lockedUntil > now) {
      throw new AppError(
        429,
        'PHONE_LOCKED',
        'Account verification is temporarily locked due to too many wrong attempts.',
      );
    }

    const challenge = this.challengesByPhone.get(params.normalizedPhone);
    if (!challenge) {
      throw new AppError(
        400,
        'CODE_NOT_FOUND',
        'No active verification code found. Please request a new code.',
      );
    }
    if (challenge.used) {
      throw new AppError(
        400,
        'CODE_ALREADY_USED',
        'This verification code has already been used. Please request a new code.',
      );
    }
    if (challenge.expiresAt <= now) {
      throw new AppError(
        400,
        'CODE_EXPIRED',
        'This verification code has expired. Please request a fresh code.',
      );
    }

    const providedHash = this.hashCode(params.code.trim(), challenge.salt);
    const a = Buffer.from(providedHash, 'utf8');
    const b = Buffer.from(challenge.codeHash, 'utf8');
    const matches = a.length === b.length && crypto.timingSafeEqual(a, b);

    if (!matches) {
      challenge.failedAttempts += 1;
      if (challenge.failedAttempts >= MAX_VERIFY_ATTEMPTS) {
        this.lockedUntilByPhone.set(params.normalizedPhone, now + LOCKOUT_MS);
        challenge.used = true;
        throw new AppError(
          429,
          'PHONE_LOCKED',
          'Too many wrong verification attempts. Phone verification is locked for 15 minutes.',
        );
      }
      throw new AppError(
        400,
        'INVALID_CODE',
        `Incorrect verification code. ${Math.max(0, MAX_VERIFY_ATTEMPTS - challenge.failedAttempts + 1)} attempt(s) remaining before lock.`,
      );
    }

    // Single-use: burn code immediately on success
    challenge.used = true;
    this.lockedUntilByPhone.delete(params.normalizedPhone);
  }

  private parseCookieByName(req: Request, cookieName: string): string | null {
    const rawCookie = req.header('cookie');
    if (!rawCookie) return null;
    const pairs = rawCookie.split(';');
    for (const pair of pairs) {
      const idx = pair.indexOf('=');
      if (idx === -1) continue;
      const key = pair.slice(0, idx).trim();
      if (key === cookieName) {
        return decodeURIComponent(pair.slice(idx + 1).trim());
      }
    }
    return null;
  }

  parseCookieToken(req: Request): string | null {
    return this.parseCookieByName(req, SESSION_COOKIE_NAME);
  }

  parseRefreshToken(req: Request): string | null {
    const bodyToken =
      req.body && typeof req.body === 'object' && typeof req.body.refreshToken === 'string'
        ? req.body.refreshToken
        : null;
    return this.parseCookieByName(req, REFRESH_COOKIE_NAME) ?? bodyToken;
  }

  extractToken(req: Request): { token: string | null; source: 'bearer' | 'cookie' | null } {
    const authHeader = req.header('authorization');
    if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
      const token = authHeader.slice(7).trim();
      return { token: token || null, source: 'bearer' };
    }
    const cookieToken = this.parseCookieToken(req);
    if (cookieToken) {
      return { token: cookieToken, source: 'cookie' };
    }
    return { token: null, source: null };
  }

  verifyCsrfForCookieMutation(req: Request): boolean {
    const method = req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
    if (req.header('x-requested-with')) return true;

    const origin = req.header('origin');
    const host = req.header('x-forwarded-host') || req.header('host');
    if (origin && host) {
      try {
        const parsed = new URL(origin);
        return parsed.host === host;
      } catch {
        return false;
      }
    }
    return false;
  }

  private buildCookieString(req: Request, name: string, value: string, maxAgeSec: number): string {
    const isHttps =
      req.secure ||
      req.header('x-forwarded-proto')?.split(',')[0]?.trim() === 'https' ||
      process.env.NODE_ENV === 'production';

    const attrs = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', `Max-Age=${maxAgeSec}`];
    if (isHttps) {
      attrs.push('Secure', 'SameSite=None', 'Partitioned');
    } else {
      attrs.push('SameSite=Lax');
    }
    return attrs.join('; ');
  }

  setSessionCookie(req: Request, res: Response, token: string, refreshToken?: string): void {
    const cookies = [
      this.buildCookieString(req, SESSION_COOKIE_NAME, token, Math.floor(ACCESS_TOKEN_TTL_MS / 1000)),
    ];
    if (refreshToken) {
      cookies.push(
        this.buildCookieString(
          req,
          REFRESH_COOKIE_NAME,
          refreshToken,
          Math.floor(REFRESH_TOKEN_TTL_MS / 1000),
        ),
      );
    }
    res.setHeader('Set-Cookie', cookies);
  }

  clearSessionCookie(req: Request, res: Response): void {
    res.setHeader('Set-Cookie', [
      this.buildCookieString(req, SESSION_COOKIE_NAME, '', 0),
      this.buildCookieString(req, REFRESH_COOKIE_NAME, '', 0),
    ]);
  }
}
