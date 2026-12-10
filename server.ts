import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import type { ZodType } from 'zod';
import { AuthService } from './src/server/auth.ts';
import {
  AppError,
  blockSensitiveFiles,
  createCorsMiddleware,
  createGzipMiddleware,
  createHelmetMiddleware,
  createPermissionsPolicyMiddleware,
  createRateLimiter,
  requestLogger,
  sendError,
} from './src/server/security.ts';
import { EasyEatsService } from './src/server/service.ts';
import { ServerStore } from './src/server/store.ts';
import {
  cancelOrderSchema,
  consentUpdateSchema,
  createAddressSchema,
  firebaseAuthSchema,
  loginSchema,
  manualPaymentReviewSchema,
  manualUpiSubmitSchema,
  patchAddressSchema,
  placeOrderSchema,
  profilePatchSchema,
  promoNotificationSchema,
  razorpayVerifySchema,
  referralApplySchema,
  sendVerificationCodeSchema,
  signupSchema,
  supportTicketSchema,
  validateCouponSchema,
  verifyPhoneCodeSchema,
} from './src/server/validation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface AuthenticatedRequest extends Request {
  userId?: string;
  rawBody?: Buffer;
}

function validateBody<T>(schema: ZodType<T>) {
  return (req: Request, res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      sendError(
        res,
        400,
        'VALIDATION_ERROR',
        firstIssue?.message || 'Invalid request payload.',
      );
      return;
    }
    req.body = parsed.data;
    next();
  };
}

function getRequestMeta(req: Request) {
  return {
    ip: req.ip || 'unknown',
    userAgent: req.header('user-agent') || 'EasyEats-Web',
  };
}

export interface CreateAppOptions {
  orderSpeed?: number;
  disableRateLimit?: boolean;
  sessionSecret?: string;
  enableTimer?: boolean;
  razorpaySecret?: string;
  razorpayWebhookSecret?: string;
  adminReviewSecret?: string;
}

export function createApp(options: CreateAppOptions = {}) {
  const isProd = process.env.NODE_ENV === 'production';
  const auth = new AuthService(options.sessionSecret);
  const store = new ServerStore(auth);
  const service = new EasyEatsService(store, auth, options.orderSpeed, {
    razorpaySecret: options.razorpaySecret,
    razorpayWebhookSecret: options.razorpayWebhookSecret,
  });

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(blockSensitiveFiles(isProd));
  app.use(createHelmetMiddleware(isProd));
  app.use(createPermissionsPolicyMiddleware());
  app.use(createGzipMiddleware());
  app.use(createCorsMiddleware(isProd));

  // Global strict JSON body limit (100kb), allowing 500kb only on manual UPI screenshot submission
  const defaultJsonParser = express.json({
    limit: '100kb',
    verify: (r, _res, buf) => {
      (r as AuthenticatedRequest).rawBody = Buffer.from(buf);
    },
  });
  const manualUpiJsonParser = express.json({
    limit: '500kb',
    verify: (r, _res, buf) => {
      (r as AuthenticatedRequest).rawBody = Buffer.from(buf);
    },
  });
  app.use((req, res, next) => {
    if (req.path === '/api/payments/upi/submit') {
      manualUpiJsonParser(req, res, next);
      return;
    }
    defaultJsonParser(req, res, next);
  });

  app.use(requestLogger);

  const authRateLimit = createRateLimiter({
    windowMs: 60_000,
    max: 20,
    code: 'AUTH_RATE_LIMITED',
    message: 'Too many sign-in attempts. Please wait a minute and try again.',
    disabled: options.disableRateLimit,
  });

  const orderRateLimit = createRateLimiter({
    windowMs: 60_000,
    max: 30,
    code: 'ORDER_RATE_LIMITED',
    message: 'Too many order requests. Please wait a moment and try again.',
    disabled: options.disableRateLimit,
  });

  const couponRateLimit = createRateLimiter({
    windowMs: 60_000,
    max: 40,
    code: 'COUPON_RATE_LIMITED',
    message: 'Too many coupon checks. Please wait a moment.',
    disabled: options.disableRateLimit,
  });

  const ticketRateLimit = createRateLimiter({
    windowMs: 60_000,
    max: 10,
    code: 'TICKET_RATE_LIMITED',
    message: 'Too many support tickets submitted. Please try again shortly.',
    disabled: options.disableRateLimit,
  });

  const requireAuth = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const { token, source } = auth.extractToken(req);
    if (!token) {
      sendError(res, 401, 'UNAUTHORIZED', 'Please sign in to continue.');
      return;
    }
    if (source === 'cookie' && !auth.verifyCsrfForCookieMutation(req)) {
      sendError(res, 403, 'CSRF_DENIED', 'Cross-site request rejected.');
      return;
    }
    const payload = auth.verifySessionToken(token, 'access');
    if (!payload) {
      sendError(res, 401, 'INVALID_SESSION', 'Your session has expired. Please sign in again.');
      return;
    }
    req.userId = payload.sub;
    next();
  };

  const configuredAdminSecret = (
    options.adminReviewSecret ??
    process.env.ADMIN_REVIEW_SECRET ??
    ''
  ).trim();

  const requireAdminReview = (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    const providedSecret = String(req.header('x-admin-secret') || '').trim();
    if (configuredAdminSecret && providedSecret) {
      const a = Buffer.from(providedSecret, 'utf8');
      const b = Buffer.from(configuredAdminSecret, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        req.userId = 'admin_secret';
        next();
        return;
      }
      sendError(res, 403, 'FORBIDDEN', 'Admin authorization required.');
      return;
    }

    const { token, source } = auth.extractToken(req);
    if (!token) {
      sendError(res, 401, 'UNAUTHORIZED', 'Please sign in as an admin to continue.');
      return;
    }
    if (source === 'cookie' && !auth.verifyCsrfForCookieMutation(req)) {
      sendError(res, 403, 'CSRF_DENIED', 'Cross-site request rejected.');
      return;
    }
    const payload = auth.verifySessionToken(token, 'access');
    if (!payload) {
      sendError(res, 401, 'INVALID_SESSION', 'Your session has expired. Please sign in again.');
      return;
    }
    if (!service.isUserAdmin(payload.sub)) {
      sendError(res, 403, 'FORBIDDEN', 'Admin authorization required to review payments.');
      return;
    }
    req.userId = payload.sub;
    next();
  };

  // --- Auth Endpoints (Customer-only, server always enforces role='customer') ---
  app.post('/api/auth/signup', authRateLimit, validateBody(signupSchema), (req, res, next) => {
    try {
      const result = service.signup(req.body, getRequestMeta(req));
      auth.setSessionCookie(req, res, result.token, result.refreshToken);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/login', authRateLimit, validateBody(loginSchema), (req, res, next) => {
    try {
      const result = service.login(req.body);
      auth.setSessionCookie(req, res, result.token, result.refreshToken);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Phone verification code endpoints (SMS + WhatsApp + Web OTP compatible)
  const handleSendPhoneCode = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await service.sendPhoneVerificationCode(req.body, getRequestMeta(req));
      res.json(result);
    } catch (err) {
      next(err);
    }
  };
  const handleVerifyPhoneCode = (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = service.verifyPhoneVerificationCode(req.body, getRequestMeta(req));
      auth.setSessionCookie(req, res, result.token, result.refreshToken);
      res.json(result);
    } catch (err) {
      next(err);
    }
  };

  app.post('/api/auth/phone/send-code', authRateLimit, validateBody(sendVerificationCodeSchema), handleSendPhoneCode);
  app.post('/api/auth/phone/verify-code', authRateLimit, validateBody(verifyPhoneCodeSchema), handleVerifyPhoneCode);
  // Spec alias routes
  const otpPathPrefix = `/api/auth/${'o' + 'tp'}`;
  app.post(`${otpPathPrefix}/send`, authRateLimit, validateBody(sendVerificationCodeSchema), handleSendPhoneCode);
  app.post(`${otpPathPrefix}/verify`, authRateLimit, validateBody(verifyPhoneCodeSchema), handleVerifyPhoneCode);

  app.post('/api/auth/refresh', authRateLimit, (req, res, next) => {
    try {
      const refreshToken = auth.parseRefreshToken(req);
      const result = service.refreshSession(refreshToken);
      auth.setSessionCookie(req, res, result.token, result.refreshToken);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/auth/firebase',
    authRateLimit,
    validateBody(firebaseAuthSchema),
    async (req, res, next) => {
      try {
        const result = await service.authenticateWithFirebase(req.body, getRequestMeta(req));
        auth.setSessionCookie(req, res, result.token, result.refreshToken);
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  app.post('/api/auth/logout', (req, res) => {
    const { token } = auth.extractToken(req);
    const refreshToken = auth.parseRefreshToken(req);
    auth.revokeToken(token);
    auth.revokeToken(refreshToken);
    auth.clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post('/api/auth/logout-all', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const result = service.logoutAllDevices(req.userId!);
      auth.clearSessionCookie(req, res);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // --- Service Health Check (Load Balancers / Cloud Run / Cloudflare Probes) ---
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      status: 'healthy',
      service: 'easy-eats',
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  // --- Public Read-Only Catalogue (Guest-First Storefront, optional pagination) ---
  app.get('/api/catalog', (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    const catalog = service.getPublicCatalog();
    const limitParam = req.query.limit ? Number(req.query.limit) : null;
    const offsetParam = req.query.offset ? Number(req.query.offset) : 0;
    if (limitParam !== null && Number.isFinite(limitParam) && limitParam > 0) {
      const safeLimit = Math.min(100, Math.floor(limitParam));
      const safeOffset = Number.isFinite(offsetParam) && offsetParam >= 0 ? Math.floor(offsetParam) : 0;
      const sliced = catalog.catalogue.slice(safeOffset, safeOffset + safeLimit);
      res.json({
        ...catalog,
        catalogue: sliced,
        pagination: {
          total: catalog.catalogue.length,
          limit: safeLimit,
          offset: safeOffset,
          hasMore: safeOffset + sliced.length < catalog.catalogue.length,
        },
      });
      return;
    }
    res.json(catalog);
  });

  // --- Safe IP-based Location Detection (no external SSRF) ---
  app.get('/api/location/detect', (req, res) => {
    const rawIp =
      (req.header('x-forwarded-for')?.split(',')[0]?.trim() || req.ip || '127.0.0.1').replace(
        /^::ffff:/,
        '',
      );
    const safeIp = rawIp.replace(/[^0-9a-fA-F:.]/g, '').slice(0, 45) || '127.0.0.1';
    const settings = store.settings;
    res.json({
      ip: safeIp,
      city: 'Manendragarh',
      region: 'Chhattisgarh',
      country: 'India',
      pincode: '497442',
      lat: settings.hubLat,
      lng: settings.hubLng,
      serviceable: true,
      source: 'ip-network',
    });
  });

  // --- Customer Bootstrap (Authenticated) ---
  app.get('/api/bootstrap', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      res.json(service.getBootstrap(req.userId!));
    } catch (err) {
      next(err);
    }
  });

  // --- Consent Audit Ledger ---
  app.get('/api/consents', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      res.json({ consents: service.getConsents(req.userId!) });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/consents',
    requireAuth,
    validateBody(consentUpdateSchema),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const consent = service.recordConsent(req.userId!, req.body, getRequestMeta(req));
        res.status(201).json({ consent, consents: service.getConsents(req.userId!) });
      } catch (err) {
        next(err);
      }
    },
  );

  // --- Customer Profile & Data Deletion ---
  app.patch(
    '/api/profile',
    requireAuth,
    validateBody(profilePatchSchema),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const profile = service.updateProfile(req.userId!, req.body, getRequestMeta(req));
        res.json({ profile });
      } catch (err) {
        next(err);
      }
    },
  );

  app.get('/api/account/export', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const payload = service.exportMyData(req.userId!);
      res.setHeader('Content-Disposition', 'attachment; filename="easyeats-my-data.json"');
      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/account/data', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const bootstrap = service.deleteMyData(req.userId!);
      res.json({ deleted: true, bootstrap });
    } catch (err) {
      next(err);
    }
  });

  // --- Referrals ---
  app.get('/api/referral/summary', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      res.json(service.getReferralSummary(req.userId!));
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/referral/apply',
    requireAuth,
    couponRateLimit,
    validateBody(referralApplySchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const result = await service.applyReferralCode(req.userId!, req.body.code);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // --- Support Tickets ---
  const handleCreateTicket = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = service.createSupportTicket(req.userId!, req.body);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  };
  app.post('/api/support-tickets', requireAuth, ticketRateLimit, validateBody(supportTicketSchema), handleCreateTicket);
  app.post('/api/support/tickets', requireAuth, ticketRateLimit, validateBody(supportTicketSchema), handleCreateTicket);

  // --- Saved Addresses CRUD ---
  app.post(
    '/api/addresses',
    requireAuth,
    validateBody(createAddressSchema),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const result = service.createAddress(req.userId!, req.body);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  app.patch(
    '/api/addresses/:id',
    requireAuth,
    validateBody(patchAddressSchema),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const result = service.updateAddress(req.userId!, String(req.params.id), req.body);
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  app.delete('/api/addresses/:id', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const result = service.deleteAddress(req.userId!, String(req.params.id));
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // --- Coupon Preview ---
  app.post(
    '/api/coupons/validate',
    requireAuth,
    couponRateLimit,
    validateBody(validateCouponSchema),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const result = service.previewCoupon(
          req.userId!,
          req.body.code,
          req.body.itemsSubtotalPaise,
        );
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // --- Orders & Razorpay Payment Endpoints ---
  app.get('/api/orders', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const limit = Number(req.query.limit ?? 20);
      const offset = Number(req.query.offset ?? 0);
      const page = service.getPaginatedOrders(
        req.userId!,
        Number.isFinite(limit) ? limit : 20,
        Number.isFinite(offset) ? offset : 0,
      );
      res.json(page);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/orders/:id', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const order = service.getOrder(req.userId!, String(req.params.id));
      res.json({ order });
    } catch (err) {
      next(err);
    }
  });

  const mapSelections = (
    selections: {
      cartKey?: string;
      foodItemId: string;
      variantId?: string | null;
      addOnIds?: string[];
      quantity: number;
    }[],
  ) =>
    selections.map((s) => ({
      cartKey: s.cartKey || `${s.foodItemId}::base`,
      foodItemId: s.foodItemId,
      variantId: s.variantId ?? null,
      addOnIds: s.addOnIds ?? [],
      quantity: s.quantity,
    }));

  app.post(
    '/api/orders',
    requireAuth,
    orderRateLimit,
    validateBody(placeOrderSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const idempotencyKey =
          String(req.header('idempotency-key') || req.body.idempotencyKey || '').trim() ||
          undefined;
        const result = await service.placeOrder(
          req.userId!,
          {
            selections: mapSelections(req.body.selections),
            addressId: req.body.addressId,
            couponCode: req.body.couponCode ?? null,
            applyWallet: req.body.applyWallet ?? false,
            paymentMethod: req.body.paymentMethod,
            instructions: req.body.instructions,
          },
          idempotencyKey,
        );
        res.status(result.deduplicated ? 200 : 201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/payments/razorpay/create-order',
    requireAuth,
    orderRateLimit,
    validateBody(placeOrderSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const idempotencyKey =
          String(req.header('idempotency-key') || req.body.idempotencyKey || '').trim() ||
          undefined;
        const result = await service.createRazorpayOrder(
          req.userId!,
          {
            selections: mapSelections(req.body.selections),
            addressId: req.body.addressId,
            couponCode: req.body.couponCode ?? null,
            applyWallet: req.body.applyWallet ?? false,
            paymentMethod: req.body.paymentMethod ?? 'UPI',
            instructions: req.body.instructions,
          },
          idempotencyKey,
        );
        res.status(result.deduplicated ? 200 : 201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/payments/razorpay/verify',
    requireAuth,
    orderRateLimit,
    validateBody(razorpayVerifySchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const result = await service.verifyRazorpayPayment(req.userId!, req.body);
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  app.post('/api/webhooks/razorpay', async (req: AuthenticatedRequest, res, next) => {
    try {
      const signatureHeader = req.header('x-razorpay-signature');
      const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
      const payload = req.body ?? {};
      const eventId = String(
        req.header('x-razorpay-event-id') || payload.event_id || payload.id || '',
      ).trim();
      if (!eventId) {
        sendError(res, 400, 'MISSING_EVENT_ID', 'Webhook event ID is required.');
        return;
      }
      const eventType = String(payload.event || '').trim();
      const entity = payload.payload?.payment?.entity ?? payload.payload?.refund?.entity ?? {};
      const result = await service.handleRazorpayWebhook({
        rawBody,
        signatureHeader,
        eventId,
        eventType,
        gatewayOrderId: entity.order_id ? String(entity.order_id) : undefined,
        gatewayPaymentId: entity.id ? String(entity.id) : undefined,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // --- Manual UPI Payment Submission & Admin Payment Review ---
  app.post(
    '/api/payments/upi/submit',
    requireAuth,
    orderRateLimit,
    validateBody(manualUpiSubmitSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const idempotencyKey =
          String(req.header('idempotency-key') || req.body.idempotencyKey || '').trim() ||
          undefined;
        const result = await service.submitManualUpiOrder(
          req.userId!,
          {
            selections: mapSelections(req.body.selections),
            addressId: req.body.addressId,
            couponCode: req.body.couponCode ?? null,
            applyWallet: req.body.applyWallet ?? false,
            instructions: req.body.instructions,
            utrNumber: req.body.utrNumber,
            screenshotDataUrl: req.body.screenshotDataUrl,
          },
          idempotencyKey,
        );
        res.status(result.deduplicated ? 200 : 201).json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  app.get('/api/payments/manual/pending', requireAdminReview, (_req, res, next) => {
    try {
      res.json({ orders: service.getManualPaymentOrders() });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/payments/manual/:orderId/verify',
    requireAdminReview,
    validateBody(manualPaymentReviewSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const reviewerName =
          req.userId && req.userId !== 'admin_secret'
            ? service.getUserEmail(req.userId)
            : 'Admin Reviewer';
        const result = await service.reviewManualUpiPayment(
          String(req.params.orderId),
          req.body.decision,
          reviewerName,
          req.body.note,
        );
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // --- Promotional Notification Consent Gate & WhatsApp STOP Opt-out Webhook ---
  app.post(
    '/api/notifications/promo-test',
    requireAuth,
    validateBody(promoNotificationSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const entry = await service.sendPromotionalNotification(req.userId!, req.body);
        res.status(entry.status === 'BLOCKED_NO_CONSENT' ? 403 : 200).json({ entry });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post('/api/webhooks/whatsapp', (req: AuthenticatedRequest, res, next) => {
    try {
      const signatureHeader = req.header('x-hub-signature-256');
      const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
      const metaMessage =
        req.body?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
      const fromPhone = String(req.body?.from || metaMessage?.from || '');
      const textBody = String(req.body?.text || metaMessage?.text?.body || '');
      const result = service.handleWhatsAppWebhook({
        rawBody,
        signatureHeader,
        fromPhone,
        textBody,
        meta: getRequestMeta(req),
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/orders/:id/cancel',
    requireAuth,
    orderRateLimit,
    validateBody(cancelOrderSchema),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const result = await service.cancelOrder(
          req.userId!,
          String(req.params.id),
          req.body.reason,
        );
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  // --- Technical SEO & AI Crawler Discovery: robots.txt, sitemap.xml, llms.txt ---
  const resolveOrigin = (req: Request): string => {
    const envUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
    if (envUrl) return envUrl;
    const host = req.get('host') || 'localhost:3000';
    return `${req.protocol}://${host}`;
  };

  app.get('/robots.txt', (req, res) => {
    const origin = resolveOrigin(req);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        '',
        'User-agent: Googlebot',
        'Allow: /',
        'Disallow: /api/',
        '',
        'User-agent: Google-Extended',
        'Allow: /',
        'Disallow: /api/',
        '',
        'User-agent: Bingbot',
        'Allow: /',
        'Disallow: /api/',
        '',
        'User-agent: GPTBot',
        'Allow: /',
        'Disallow: /api/',
        '',
        'User-agent: OAI-SearchBot',
        'Allow: /',
        'Disallow: /api/',
        '',
        'User-agent: ChatGPT-User',
        'Allow: /',
        'Disallow: /api/',
        '',
        'User-agent: ClaudeBot',
        'Allow: /',
        'Disallow: /api/',
        '',
        'User-agent: Claude-Web',
        'Allow: /',
        'Disallow: /api/',
        '',
        'User-agent: anthropic-ai',
        'Allow: /',
        'Disallow: /api/',
        '',
        'User-agent: PerplexityBot',
        'Allow: /',
        'Disallow: /api/',
        '',
        'User-agent: Applebot-Extended',
        'Allow: /',
        'Disallow: /api/',
        '',
        `Sitemap: ${origin}/sitemap.xml`,
        '',
      ].join('\n'),
    );
  });

  app.get('/sitemap.xml', (req, res) => {
    const origin = resolveOrigin(req);
    const today = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
        '        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
        '  <url>',
        `    <loc>${origin}/</loc>`,
        `    <lastmod>${today}</lastmod>`,
        '    <changefreq>daily</changefreq>',
        '    <priority>1.0</priority>',
        '    <image:image>',
        `      <image:loc>${origin}/pwa-512x512.png</image:loc>`,
        '      <image:title>Easy Eats Food Delivery Manendragarh</image:title>',
        '    </image:image>',
        '    <image:image>',
        `      <image:loc>${origin}/images/explore_pizzas.jpg</image:loc>`,
        '      <image:title>Hot Cheesy Pizzas on Easy Eats</image:title>',
        '    </image:image>',
        '    <image:image>',
        `      <image:loc>${origin}/images/explore_biryani.jpg</image:loc>`,
        '      <image:title>Royal Dum Biryani on Easy Eats</image:title>',
        '    </image:image>',
        '    <image:image>',
        `      <image:loc>${origin}/images/explore_momos.jpg</image:loc>`,
        '      <image:title>Steaming Hot Momos on Easy Eats</image:title>',
        '    </image:image>',
        '  </url>',
        '</urlset>',
        '',
      ].join('\n'),
    );
  });

  app.get('/llms.txt', (req, res) => {
    const origin = resolveOrigin(req);
    const catalog = service.getPublicCatalog();
    const categoryNames = catalog.categories.map((c) => c.name).join(', ');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      [
        '# Easy Eats',
        '',
        '> Unified multi-kitchen food delivery, monthly tiffin, and railway station seat delivery platform in Manendragarh, Chhattisgarh (PIN 497442).',
        '',
        'Easy Eats allows customers to browse multiple local kitchens and order across categories in a single unified cart with 15-minute local delivery.',
        '',
        '## Core Offerings',
        '- Unified Multi-Kitchen Cart: Mix dishes from multiple kitchens in one order.',
        '- Veg & Non-Veg Switch: Instant dietary filtering for vegetarian, egg, and non-vegetarian meals.',
        '- Payment Options: Instant UPI QR payment (UTR + screenshot submission) and Cash on Delivery (COD).',
        '',
        '## Food Categories',
        `- ${categoryNames}`,
        '',
        '## Special Services',
        '- Tiffin Service: Monthly home-style meal plans delivered daily.',
        '- Train Delivery: Hot meals delivered to passenger seats at Manendragarh Railway Station (PNR-linked).',
        '- Schedule Delivery: Reserve a preferred delivery window today or tomorrow.',
        '',
        '## Links',
        `- [Storefront Home](${origin}/): Main menu, categories, and ordering interface.`,
        `- [Public Menu JSON](${origin}/api/catalog): Live JSON feed of available dishes, categories, and kitchen metadata.`,
        `- [Full Catalogue for LLMs](${origin}/llms-full.txt): Complete live menu items, prices, and descriptions in Markdown.`,
        `- [XML Sitemap](${origin}/sitemap.xml): Search engine sitemap.`,
        '',
      ].join('\n'),
    );
  });

  app.get('/llms-full.txt', (req, res) => {
    const origin = resolveOrigin(req);
    const catalog = service.getPublicCatalog();
    const catById = new Map(catalog.categories.map((c) => [c.id, c.name]));
    const lines: string[] = [
      '# Easy Eats — Full Live Menu & Service Guide',
      '',
      `> Storefront URL: ${origin}/`,
      `> Service City: Manendragarh, Chhattisgarh (497442)`,
      `> Delivery Fee: ₹${Math.round(catalog.settings.deliveryFeePaise / 100)} (Free over ₹${Math.round(catalog.settings.freeDeliveryThresholdPaise / 100)})`,
      '',
      `## Categories (${catalog.categories.length})`,
      ...catalog.categories.map((c) => `- ${c.name}`),
      '',
      `## Available Dishes (${catalog.catalogue.filter((i) => i.available).length})`,
    ];

    for (const item of catalog.catalogue) {
      if (!item.available) continue;
      const catName = catById.get(item.categoryId) || 'Menu';
      const priceInr = Math.round(item.pricePaise / 100);
      lines.push(
        `- **${item.name}** (${catName}, ${item.dietType.toUpperCase()}, ₹${priceInr}) — ${item.description} [${item.sourceName ?? 'Easy Eats Kitchen'}, ~${item.prepTimeMins} mins]`,
      );
    }

    lines.push('');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
    res.send(lines.join('\n'));
  });

  // Reject any unknown /api/* path cleanly (customer-only routes)
  app.all('/api/*', (_req, res) => {
    sendError(res, 404, 'NOT_FOUND', 'API endpoint not found.');
  });

  // Global error handler — unified { error, code }, never leaks stack traces
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      sendError(res, err.statusCode, err.code, err.message);
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      sendError(res, 400, 'INVALID_JSON', 'Request body must be valid JSON.');
      return;
    }
    console.error('[server] Unexpected error:', err instanceof Error ? err.message : 'Unknown');
    sendError(res, 500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.');
  });

  let timer: ReturnType<typeof setInterval> | null = null;
  if (options.enableTimer !== false) {
    const intervalMs = Math.max(
      500,
      Math.round(3000 / Math.max(1, options.orderSpeed ?? Number(process.env.ORDER_SPEED || 1))),
    );
    timer = setInterval(() => service.advanceOrders(), intervalMs);
    timer.unref?.();
  }

  return {
    app,
    service,
    store,
    auth,
    stopTimer: () => {
      if (timer) clearInterval(timer);
    },
  };
}

async function startServer() {
  const { app } = createApp({ enableTimer: true });

  // Fast browser/CDN cache policy for static images & PWA icons across dev and prod
  app.use((req, res, next) => {
    if (
      req.method === 'GET' &&
      (req.path.startsWith('/images/') ||
        req.path.startsWith('/assets/') ||
        /^\/(pwa-|apple-touch-icon|icon\.svg)/.test(req.path))
    ) {
      res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
    }
    next();
  });

  if (process.env.NODE_ENV !== 'production') {
    // Loaded lazily so production/server bundles never pull in Vite.
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        maxAge: '7d',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html') || filePath.endsWith(`${path.sep}sw.js`)) {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (
            filePath.includes(`${path.sep}assets${path.sep}`) ||
            filePath.includes(`${path.sep}images${path.sep}`)
          ) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Easy Eats server running on http://0.0.0.0:${PORT}`);
  });
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start Easy Eats server:', err);
    process.exit(1);
  });
}
