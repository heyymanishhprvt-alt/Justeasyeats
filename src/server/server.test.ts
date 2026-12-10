import fs from 'fs';
import path from 'path';
import type { AddressInfo } from 'net';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type CreateAppOptions } from '../../server';
import { canTransitionOrderStatus } from './service';

interface RunningTestServer {
  baseUrl: string;
  close: () => Promise<void>;
  store: ReturnType<typeof createApp>['store'];
  service: ReturnType<typeof createApp>['service'];
}

const activeServers: RunningTestServer[] = [];

async function startTestServer(options: CreateAppOptions = {}): Promise<RunningTestServer> {
  const instance = createApp({
    disableRateLimit: true,
    enableTimer: false,
    ...options,
  });

  const server = await new Promise<ReturnType<typeof instance.app.listen>>((resolve) => {
    const s = instance.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const handle: RunningTestServer = {
    baseUrl,
    store: instance.store,
    service: instance.service,
    close: async () => {
      instance.stopTimer();
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    },
  };
  activeServers.push(handle);
  return handle;
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop()!;
    await srv.close();
  }
});

async function apiJson(
  baseUrl: string,
  route: string,
  options: { method?: string; token?: string; headers?: Record<string, string>; body?: unknown } = {},
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'EasyEats-SPA',
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...(options.headers ?? {}),
  };
  const res = await fetch(`${baseUrl}${route}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function createCustomerWithAddress(
  baseUrl: string,
  name: string,
  phone: string,
  extraFields: Record<string, unknown> = {},
) {
  const signup = await apiJson(baseUrl, '/api/auth/signup', {
    method: 'POST',
    body: {
      name,
      phone,
      password: 'Password123!',
      ...extraFields,
    },
  });
  expect(signup.status).toBe(201);
  const token = signup.data.token as string;
  const addr = await apiJson(baseUrl, '/api/addresses', {
    method: 'POST',
    token,
    body: {
      label: 'Home',
      line1: 'Near Bus Stand',
      area: 'Ring Road',
      city: 'Manendragarh',
      pincode: '497442',
      lat: 23.2065,
      lng: 82.1972,
      isDefault: true,
    },
  });
  expect(addr.status).toBe(201);
  return {
    token,
    profile: signup.data.user,
    addressId: addr.data.address.id as string,
  };
}

describe('Easy Eats API security & business rules', () => {
  it('blocks unauthenticated and tampered tokens with 401 and sets strict customer role on signup', async () => {
    const srv = await startTestServer();

    const noAuth = await apiJson(srv.baseUrl, '/api/bootstrap');
    expect(noAuth.status).toBe(401);
    expect(noAuth.data.code).toBe('UNAUTHORIZED');

    const tampered = await apiJson(srv.baseUrl, '/api/bootstrap', {
      token: 'eyJzdWIiOiJjdXN0X21hbmlzaCIsInJvbGUiOiJhZG1pbiJ9.forgedsignature',
    });
    expect(tampered.status).toBe(401);

    // Client tries to escalate privilege with role: "admin"
    const signup = await apiJson(srv.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: {
        name: 'Test Customer',
        phone: '9876543211',
        password: 'Password123!',
        role: 'admin',
      },
    });
    expect(signup.status).toBe(201);
    expect(signup.data.user.role).toBe('customer');

    // No admin routes exist
    const adminRoute = await apiJson(srv.baseUrl, '/api/admin/orders', {
      token: signup.data.token,
    });
    expect(adminRoute.status).toBe(404);
  });

  it('ignores tampered client prices/totals and computes authoritative prices from server catalogue', async () => {
    const srv = await startTestServer();
    const user = await createCustomerWithAddress(srv.baseUrl, 'Riya Sharma', '9876543212');

    // Veggies Cheese Pizza costs ₹175 (17500 paise); client tries to inject pricePaise: 100
    const res = await apiJson(srv.baseUrl, '/api/orders', {
      method: 'POST',
      token: user.token,
      headers: { 'idempotency-key': 'price-tamper-1' },
      body: {
        selections: [
          {
            foodItemId: 'food_veggies_cheese_pizza',
            variantId: null,
            addOnIds: [],
            quantity: 1,
            pricePaise: 100,
          },
        ],
        addressId: user.addressId,
        couponCode: null,
        applyWallet: false,
        paymentMethod: 'UPI',
        instructions: '',
        payableTotalPaise: 100,
      },
    });

    expect(res.status).toBe(201);
    expect(res.data.order.bill.itemsSubtotalPaise).toBe(17500);
    expect(res.data.order.fulfilmentGroups[0].items[0].unitPricePaise).toBe(17500);
  });

  it('rejects negative, zero, >20, and non-integer quantities with 400', async () => {
    const srv = await startTestServer();
    const user = await createCustomerWithAddress(srv.baseUrl, 'Aman Verma', '9876543213');

    for (const qty of [-1, 0, 21, 2.5]) {
      const res = await apiJson(srv.baseUrl, '/api/orders', {
        method: 'POST',
        token: user.token,
        body: {
          selections: [{ foodItemId: 'food_samosa', quantity: qty }],
          addressId: user.addressId,
          paymentMethod: 'UPI',
        },
      });
      expect(res.status).toBe(400);
      expect(res.data.code).toBe('VALIDATION_ERROR');
    }
  });

  it('enforces per-user IDOR isolation on orders and addresses (returns 404 to User B)', async () => {
    const srv = await startTestServer();
    const userA = await createCustomerWithAddress(srv.baseUrl, 'User A', '9876543214');
    const userB = await createCustomerWithAddress(srv.baseUrl, 'User B', '9876543215');

    const placed = await apiJson(srv.baseUrl, '/api/orders', {
      method: 'POST',
      token: userA.token,
      headers: { 'idempotency-key': 'idor-order-a' },
      body: {
        selections: [{ foodItemId: 'food_paneer_pizza', quantity: 1 }],
        addressId: userA.addressId,
        paymentMethod: 'UPI',
      },
    });
    expect(placed.status).toBe(201);
    const orderAId = placed.data.order.id as string;

    // User B cannot read User A's order
    const getByB = await apiJson(srv.baseUrl, `/api/orders/${orderAId}`, {
      token: userB.token,
    });
    expect(getByB.status).toBe(404);

    // User B cannot cancel User A's order
    const cancelByB = await apiJson(srv.baseUrl, `/api/orders/${orderAId}/cancel`, {
      method: 'POST',
      token: userB.token,
      body: { reason: 'Trying IDOR' },
    });
    expect(cancelByB.status).toBe(404);

    // User B cannot edit or delete User A's address
    const patchAddrByB = await apiJson(srv.baseUrl, `/api/addresses/${userA.addressId}`, {
      method: 'PATCH',
      token: userB.token,
      body: { label: 'Hijacked' },
    });
    expect(patchAddrByB.status).toBe(404);

    const delAddrByB = await apiJson(srv.baseUrl, `/api/addresses/${userA.addressId}`, {
      method: 'DELETE',
      token: userB.token,
    });
    expect(delAddrByB.status).toBe(404);
  });

  it('prevents coupon race conditions: totalLimit=1 succeeds exactly once across 50 parallel requests', async () => {
    const srv = await startTestServer();
    // Add a single-use-total promo coupon
    srv.store.coupons.push({
      id: 'cpn_flash1',
      code: 'FLASHONE',
      title: 'Flash ₹50 Off (1 total)',
      description: 'First customer only',
      discountType: 'FLAT',
      discountValue: 5000,
      minOrderPaise: 15000,
      maxDiscountPaise: 5000,
      active: true,
      expiresAt: '2027-12-31T23:59:59.000Z',
      perUserLimit: 1,
      totalLimit: 1,
    });

    const user = await createCustomerWithAddress(srv.baseUrl, 'Race Tester', '9876543216');

    const attempts = Array.from({ length: 50 }, (_, i) =>
      apiJson(srv.baseUrl, '/api/orders', {
        method: 'POST',
        token: user.token,
        headers: { 'idempotency-key': `race-key-${i}` },
        body: {
          selections: [{ foodItemId: 'food_paneer_pizza', quantity: 1 }],
          addressId: user.addressId,
          couponCode: 'FLASHONE',
          paymentMethod: 'UPI',
        },
      }),
    );

    const results = await Promise.all(attempts);
    const succeeded = results.filter((r) => r.status === 201);
    const failed = results.filter((r) => r.status === 400);

    expect(succeeded).toHaveLength(1);
    expect(failed).toHaveLength(49);
  });

  it('deduplicates identical Idempotency-Key retries and handles idempotent cancel + refund + PREPARING guard', async () => {
    const srv = await startTestServer();
    const customer = await createCustomerWithAddress(srv.baseUrl, 'Idem Tester', '9876543299');
    const token = customer.token;
    const addrId = customer.addressId;
    const initialWallet = 12500;
    const storedUser = srv.store.users.get(customer.profile.id as string)!;
    storedUser.walletBalancePaise = initialWallet;
    storedUser.walletEarnedPaise = initialWallet;

    // Send identical Idempotency-Key twice
    const payload = {
      selections: [{ foodItemId: 'food_paneer_pizza', quantity: 1 }], // ₹215
      addressId: addrId,
      couponCode: 'EASY50',
      applyWallet: true,
      paymentMethod: 'UPI',
    };
    const first = await apiJson(srv.baseUrl, '/api/orders', {
      method: 'POST',
      token,
      headers: { 'idempotency-key': 'idem-same-1' },
      body: payload,
    });
    const second = await apiJson(srv.baseUrl, '/api/orders', {
      method: 'POST',
      token,
      headers: { 'idempotency-key': 'idem-same-1' },
      body: payload,
    });

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.data.order.id).toBe(first.data.order.id);
    const orderId = first.data.order.id as string;
    const walletAfterOrder = first.data.bootstrap.profile.walletBalancePaise as number;
    expect(walletAfterOrder).toBe(0);

    // Cancel while PENDING — refunds wallet + online paid amount once and restores coupon
    const cancel1 = await apiJson(srv.baseUrl, `/api/orders/${orderId}/cancel`, {
      method: 'POST',
      token,
      body: { reason: 'Changed my mind' },
    });
    expect(cancel1.status).toBe(200);
    expect(cancel1.data.order.status).toBe('CANCELLED');
    const walletAfterCancel1 = cancel1.data.bootstrap.profile.walletBalancePaise as number;
    expect(walletAfterCancel1).toBeGreaterThan(initialWallet - 1);

    // Second cancel call must be idempotent and MUST NOT double refund
    const cancel2 = await apiJson(srv.baseUrl, `/api/orders/${orderId}/cancel`, {
      method: 'POST',
      token,
      body: { reason: 'Duplicate click' },
    });
    expect(cancel2.status).toBe(200);
    expect(cancel2.data.bootstrap.profile.walletBalancePaise).toBe(walletAfterCancel1);

    // Place a second order, move it to PREPARING, and verify cancel is rejected with 400
    const order2 = await apiJson(srv.baseUrl, '/api/orders', {
      method: 'POST',
      token,
      headers: { 'idempotency-key': 'idem-prep-guard' },
      body: {
        selections: [{ foodItemId: 'food_paneer_pizza', quantity: 1 }],
        addressId: addrId,
        paymentMethod: 'COD',
      },
    });
    expect(order2.status).toBe(201);
    const storedOrder2 = srv.store.orders.get(order2.data.order.id as string)!;
    storedOrder2.status = 'PREPARING';

    const cancelPrep = await apiJson(srv.baseUrl, `/api/orders/${storedOrder2.id}/cancel`, {
      method: 'POST',
      token,
      body: { reason: 'Too late' },
    });
    expect(cancelPrep.status).toBe(400);
    expect(cancelPrep.data.code).toBe('ORDER_NOT_CANCELLABLE');
  });

  it('advances an order to DELIVERED in ~15 seconds when ORDER_SPEED=10', async () => {
    const srv = await startTestServer({ orderSpeed: 10, enableTimer: true });
    const user = await createCustomerWithAddress(srv.baseUrl, 'Timer Tester', '9876543217');

    const placed = await apiJson(srv.baseUrl, '/api/orders', {
      method: 'POST',
      token: user.token,
      headers: { 'idempotency-key': 'speed-10-order' },
      body: {
        selections: [{ foodItemId: 'food_samosa', quantity: 2 }],
        addressId: user.addressId,
        paymentMethod: 'COD',
      },
    });
    expect(placed.status).toBe(201);
    const orderId = placed.data.order.id as string;

    const startMs = Date.now();
    let finalStatus = placed.data.order.status as string;
    const seen = new Set<string>([finalStatus]);

    while (Date.now() - startMs < 18_500) {
      await new Promise((r) => setTimeout(r, 400));
      const check = await apiJson(srv.baseUrl, `/api/orders/${orderId}`, {
        token: user.token,
      });
      finalStatus = check.data.order.status;
      seen.add(finalStatus);
      if (finalStatus === 'DELIVERED') break;
    }

    expect(finalStatus).toBe('DELIVERED');
    expect(seen.has('CONFIRMED')).toBe(true);
    expect(seen.has('PREPARING')).toBe(true);
    expect(seen.has('OUT_FOR_DELIVERY')).toBe(true);
  }, 22_000);

  it('anonymizes profile & orders and deletes addresses/tickets on DELETE /api/account/data', async () => {
    const srv = await startTestServer();
    const user = await createCustomerWithAddress(srv.baseUrl, 'Privacy User', '9876543218');

    await apiJson(srv.baseUrl, '/api/support-tickets', {
      method: 'POST',
      token: user.token,
      body: { subject: 'Help', message: 'Check my order' },
    });

    await apiJson(srv.baseUrl, '/api/orders', {
      method: 'POST',
      token: user.token,
      headers: { 'idempotency-key': 'privacy-ord-1' },
      body: {
        selections: [{ foodItemId: 'food_samosa', quantity: 1 }],
        addressId: user.addressId,
        paymentMethod: 'COD',
      },
    });

    const del = await apiJson(srv.baseUrl, '/api/account/data', {
      method: 'DELETE',
      token: user.token,
    });
    expect(del.status).toBe(200);
    expect(del.data.deleted).toBe(true);
    expect(del.data.bootstrap.addresses).toHaveLength(0);
    expect(del.data.bootstrap.supportTickets).toHaveLength(0);
    expect(del.data.bootstrap.profile.name).toBe('Deleted Customer');
    expect(del.data.bootstrap.profile.phone).toBe('+91 ••••• •••••');
    expect(del.data.bootstrap.orders[0].deliveryAddress.line1).toBe('Anonymized Address');
  });

  it('contains zero references to removed internal/legacy terms across src/ and server.ts', () => {
    const forbidden = new RegExp(
      `(${'admin ' + 'panel'}|delivery${'O' + 'tp'})`,
      'i',
    );
    const root = path.resolve(process.cwd());
    const filesToScan: string[] = [path.join(root, 'server.ts')];

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx|css|html)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) {
          filesToScan.push(full);
        }
      }
    };
    walk(path.join(root, 'src'));

    const matches: string[] = [];
    for (const file of filesToScan) {
      const content = fs.readFileSync(file, 'utf8');
      if (forbidden.test(content)) {
        matches.push(path.relative(root, file));
      }
    }
    expect(matches).toEqual([]);
  });

  it('enforces 6-digit phone verification security: resend cooldown, single-use, 5-attempt lockout, refresh & logout-all', async () => {
    const srv = await startTestServer();

    // 1. Send code
    const send1 = await apiJson(srv.baseUrl, '/api/auth/phone/send-code', {
      method: 'POST',
      body: { phone: '9876540001', channel: 'SMS' },
    });
    expect(send1.status).toBe(200);
    expect(send1.data.sent).toBe(true);
    const code1 = send1.data.devPreviewCode as string;
    expect(code1).toMatch(/^\d{6}$/);

    // 2. Immediate resend blocked by 30s cooldown
    const sendCooldown = await apiJson(srv.baseUrl, '/api/auth/phone/send-code', {
      method: 'POST',
      body: { phone: '9876540001', channel: 'WHATSAPP' },
    });
    expect(sendCooldown.status).toBe(429);

    // 3. Wrong code rejected
    const wrong = await apiJson(srv.baseUrl, '/api/auth/phone/verify-code', {
      method: 'POST',
      body: { phone: '9876540001', code: '000000', acceptedTerms: true },
    });
    expect(wrong.status).toBe(400);

    // 4. Valid code succeeds and creates user with consent audit
    const ok = await apiJson(srv.baseUrl, '/api/auth/phone/verify-code', {
      method: 'POST',
      body: {
        phone: '9876540001',
        code: code1,
        name: 'Verified User',
        acceptedTerms: true,
        promotionalConsent: false,
      },
    });
    expect(ok.status).toBe(200);
    expect(ok.data.token).toBeTruthy();
    const token = ok.data.token as string;

    // 5. Reusing same code fails (single-use)
    const reuse = await apiJson(srv.baseUrl, '/api/auth/phone/verify-code', {
      method: 'POST',
      body: { phone: '9876540001', code: code1, acceptedTerms: true },
    });
    expect(reuse.status).toBe(400);

    // 6. Logout-all revokes existing access token immediately
    const logoutAll = await apiJson(srv.baseUrl, '/api/auth/logout-all', {
      method: 'POST',
      token,
    });
    expect(logoutAll.status).toBe(200);
    const afterRevoke = await apiJson(srv.baseUrl, '/api/bootstrap', { token });
    expect(afterRevoke.status).toBe(401);

    // 7. 5 wrong attempts lock out on the 6th attempt
    const sendLock = await apiJson(srv.baseUrl, '/api/auth/phone/send-code', {
      method: 'POST',
      body: { phone: '9876540002', channel: 'SMS' },
    });
    expect(sendLock.status).toBe(200);
    for (let i = 0; i < 5; i++) {
      const attempt = await apiJson(srv.baseUrl, '/api/auth/phone/verify-code', {
        method: 'POST',
        body: { phone: '9876540002', code: '111111', acceptedTerms: true },
      });
      expect([400, 429]).toContain(attempt.status);
    }
    const sixth = await apiJson(srv.baseUrl, '/api/auth/phone/verify-code', {
      method: 'POST',
      body: { phone: '9876540002', code: sendLock.data.devPreviewCode, acceptedTerms: true },
    });
    expect(sixth.status).toBe(429);
  });

  it('enforces Razorpay server-computed amounts, HMAC verification, idempotent webhooks, and 15-min PENDING_PAYMENT expiry', async () => {
    const crypto = await import('crypto');
    const testRazorpaySecret = 'unit_test_rzp_secret_key_991';
    const testWebhookSecret = 'unit_test_rzp_webhook_secret_991';
    const srv = await startTestServer({
      razorpaySecret: testRazorpaySecret,
      razorpayWebhookSecret: testWebhookSecret,
    });
    const user = await createCustomerWithAddress(srv.baseUrl, 'Pay Tester', '9876540003');

    // Create Razorpay order (tampered client amountPaise must be ignored)
    const createRes = await apiJson(srv.baseUrl, '/api/payments/razorpay/create-order', {
      method: 'POST',
      token: user.token,
      headers: { 'idempotency-key': 'rzp-test-1' },
      body: {
        selections: [{ foodItemId: 'food_paneer_pizza', quantity: 1 }], // ₹215
        addressId: user.addressId,
        couponCode: 'EASY50',
        applyWallet: false,
        paymentMethod: 'UPI',
        instructions: 'Coach B2 Seat 14',
        amountPaise: 100, // client tamper attempt
      },
    });
    expect(createRes.status).toBe(201);
    expect(createRes.data.order.status).toBe('PENDING_PAYMENT');
    expect(createRes.data.razorpayOrder.amountPaise).toBeGreaterThan(15000);
    const rzpOrderId = createRes.data.razorpayOrder.id as string;
    const orderId = createRes.data.order.id as string;

    // Bad HMAC signature rejected with 400
    const badVerify = await apiJson(srv.baseUrl, '/api/payments/razorpay/verify', {
      method: 'POST',
      token: user.token,
      body: {
        orderId,
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: 'pay_test_001',
        razorpaySignature: 'forged_signature_value_123456',
      },
    });
    expect(badVerify.status).toBe(400);
    expect(badVerify.data.code).toBe('INVALID_PAYMENT_SIGNATURE');

    // Valid HMAC signature transitions order to PENDING
    const validSig = crypto
      .createHmac('sha256', testRazorpaySecret)
      .update(`${rzpOrderId}|pay_test_001`)
      .digest('hex');

    const goodVerify = await apiJson(srv.baseUrl, '/api/payments/razorpay/verify', {
      method: 'POST',
      token: user.token,
      body: {
        orderId,
        razorpayOrderId: rzpOrderId,
        razorpayPaymentId: 'pay_test_001',
        razorpaySignature: validSig,
      },
    });
    expect(goodVerify.status).toBe(200);
    expect(goodVerify.data.order.status).toBe('PENDING');

    // Duplicate signed Razorpay webhook is processed idempotently
    const webhookSecret = testWebhookSecret;
    const webhookBody = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_test_001',
            order_id: rzpOrderId,
            amount: createRes.data.razorpayOrder.amountPaise,
          },
        },
      },
    });
    const webhookSig = crypto
      .createHmac('sha256', webhookSecret)
      .update(webhookBody)
      .digest('hex');

    const wh1 = await fetch(`${srv.baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': webhookSig,
        'x-razorpay-event-id': 'evt_unique_1',
      },
      body: webhookBody,
    });
    expect(wh1.status).toBe(200);
    const wh2 = await fetch(`${srv.baseUrl}/api/webhooks/razorpay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': webhookSig,
        'x-razorpay-event-id': 'evt_unique_1',
      },
      body: webhookBody,
    });
    const wh2Data = await wh2.json();
    expect(wh2.status).toBe(200);
    expect(wh2Data.deduplicated).toBe(true);

    // Expired PENDING_PAYMENT order (>15m) auto-cancels and releases coupon
    const createExp = await apiJson(srv.baseUrl, '/api/payments/razorpay/create-order', {
      method: 'POST',
      token: user.token,
      headers: { 'idempotency-key': 'rzp-expire-1' },
      body: {
        selections: [{ foodItemId: 'food_paneer_pizza', quantity: 2 }],
        addressId: user.addressId,
        couponCode: 'WELCOME75',
        applyWallet: false,
        paymentMethod: 'CARD',
      },
    });
    expect(createExp.status).toBe(201);
    const expOrder = srv.store.orders.get(createExp.data.order.id as string)!;
    expOrder.paymentExpiresAt = new Date(Date.now() - 10_000).toISOString();
    srv.service.advanceOrders();
    expect(expOrder.status).toBe('CANCELLED');
  });

  it('blocks promotional notifications without consent, honors opt-in, and revokes on signed WhatsApp STOP webhook', async () => {
    const crypto = await import('crypto');
    const srv = await startTestServer();
    const user = await createCustomerWithAddress(srv.baseUrl, 'Consent User', '9876540004');

    // Without promo consent -> blocked (403 BLOCKED_NO_CONSENT)
    const blocked = await apiJson(srv.baseUrl, '/api/notifications/promo-test', {
      method: 'POST',
      token: user.token,
      body: { channel: 'WHATSAPP', message: 'Flat ₹50 off tonight!' },
    });
    expect(blocked.status).toBe(403);
    expect(blocked.data.entry.status).toBe('BLOCKED_NO_CONSENT');

    // Grant promo consent
    const grant = await apiJson(srv.baseUrl, '/api/consents', {
      method: 'POST',
      token: user.token,
      body: { type: 'PROMOTIONAL_MESSAGING', accepted: true },
    });
    expect(grant.status).toBe(201);

    // Promo succeeds once consent is granted
    const sent = await apiJson(srv.baseUrl, '/api/notifications/promo-test', {
      method: 'POST',
      token: user.token,
      body: { channel: 'WHATSAPP', message: 'Flat ₹50 off tonight!' },
    });
    expect(sent.status).toBe(200);
    expect(sent.data.entry.status).toBe('SENT');

    // Signed WhatsApp STOP webhook withdraws promotional consent
    const waSecret = process.env.WHATSAPP_APP_SECRET || 'dev_whatsapp_secret';
    const waPayload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [{ from: '919876540004', text: { body: 'STOP' } }],
              },
            },
          ],
        },
      ],
    });
    const waSig = `sha256=${crypto.createHmac('sha256', waSecret).update(waPayload).digest('hex')}`;
    const waRes = await fetch(`${srv.baseUrl}/api/webhooks/whatsapp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hub-signature-256': waSig,
      },
      body: waPayload,
    });
    expect(waRes.status).toBe(200);
    const waData = await waRes.json();
    expect(waData.optedOut).toBe(true);

    // Subsequent promo is blocked again
    const blockedAgain = await apiJson(srv.baseUrl, '/api/notifications/promo-test', {
      method: 'POST',
      token: user.token,
      body: { channel: 'SMS', message: 'Another offer' },
    });
    expect(blockedAgain.status).toBe(403);
    expect(blockedAgain.data.entry.status).toBe('BLOCKED_NO_CONSENT');
  });

  it('credits referral reward only after the referred customer completes their first DELIVERED order', async () => {
    const srv = await startTestServer();
    const referrer = await createCustomerWithAddress(srv.baseUrl, 'Referrer', '9876540006');
    const friend = await createCustomerWithAddress(srv.baseUrl, 'Friend', '9876540007');

    // Apply referrer's code (pending until first DELIVERED order)
    const apply = await apiJson(srv.baseUrl, '/api/referral/apply', {
      method: 'POST',
      token: friend.token,
      body: { code: referrer.profile.referralCode },
    });
    expect(apply.status).toBe(201);
    expect(apply.data.pendingFirstDelivery).toBe(true);
    expect(apply.data.profile.walletBalancePaise).toBe(0);

    // Friend places first order
    const orderRes = await apiJson(srv.baseUrl, '/api/orders', {
      method: 'POST',
      token: friend.token,
      headers: { 'idempotency-key': 'ref-first-ord' },
      body: {
        selections: [{ foodItemId: 'food_paneer_pizza', quantity: 1 }],
        addressId: friend.addressId,
        paymentMethod: 'COD',
      },
    });
    expect(orderRes.status).toBe(201);
    const stored = srv.store.orders.get(orderRes.data.order.id as string)!;
    // Fast-forward createdAt past 150s and tick timer
    stored.createdAt = new Date(Date.now() - 200_000).toISOString();
    srv.service.advanceOrders();
    expect(stored.status).toBe('DELIVERED');

    // Both friend and referrer now receive the configured referral reward (₹75 = 7500 paise)
    const expectedReward = srv.store.settings.referralRewardPaise;
    const friendBoot = await apiJson(srv.baseUrl, '/api/bootstrap', { token: friend.token });
    const referrerBoot = await apiJson(srv.baseUrl, '/api/bootstrap', { token: referrer.token });
    expect(friendBoot.data.profile.walletBalancePaise).toBe(expectedReward);
    expect(referrerBoot.data.profile.walletBalancePaise).toBe(expectedReward);
  });

  it('contains zero demo accounts, zero demo endpoints, and zero hardcoded demo credentials across the codebase', async () => {
    const srv = await startTestServer();
    expect(srv.store.users.size).toBe(0);
    expect(srv.store.orders.size).toBe(0);

    const demoSession = await apiJson(srv.baseUrl, '/api/auth/session', { method: 'POST' });
    expect(demoSession.status).toBe(404);

    const simReferral = await apiJson(srv.baseUrl, '/api/referrals/simulate', { method: 'POST' });
    expect(simReferral.status).toBe(404);

    const forbiddenDemoLiterals =
      /(9340942341|easyeats123|cust_manish|Continue with Manendragarh Demo|dev_razorpay_secret_key)/i;
    const root = path.resolve(process.cwd());
    const filesToScan: string[] = [path.join(root, 'server.ts')];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) {
          filesToScan.push(full);
        }
      }
    };
    walk(path.join(root, 'src'));

    const matches: string[] = [];
    for (const file of filesToScan) {
      const content = fs.readFileSync(file, 'utf8');
      if (forbiddenDemoLiterals.test(content)) {
        matches.push(path.relative(root, file));
      }
    }
    expect(matches).toEqual([]);
  });

  it('serves public guest catalog, SEO robots.txt & sitemap.xml, and enforces strict order status state machine', async () => {
    const srv = await startTestServer();

    const catalogRes = await apiJson(srv.baseUrl, '/api/catalog');
    expect(catalogRes.status).toBe(200);
    expect(catalogRes.data.categories).toHaveLength(16);
    expect(catalogRes.data.catalogue.length).toBeGreaterThan(20);

    const robotsRes = await fetch(`${srv.baseUrl}/robots.txt`);
    expect(robotsRes.status).toBe(200);
    const robotsText = await robotsRes.text();
    expect(robotsText).toContain('Disallow: /api/');
    expect(robotsText).toContain('Sitemap:');

    const sitemapRes = await fetch(`${srv.baseUrl}/sitemap.xml`);
    expect(sitemapRes.status).toBe(200);
    const sitemapText = await sitemapRes.text();
    expect(sitemapText).toContain('<urlset');
    expect(sitemapText).toContain('<loc>');

    // Order state machine transitions
    expect(canTransitionOrderStatus('PENDING_PAYMENT', 'PENDING')).toBe(true);
    expect(canTransitionOrderStatus('PENDING', 'CONFIRMED')).toBe(true);
    expect(canTransitionOrderStatus('CONFIRMED', 'PREPARING')).toBe(true);
    expect(canTransitionOrderStatus('PREPARING', 'OUT_FOR_DELIVERY')).toBe(true);
    expect(canTransitionOrderStatus('OUT_FOR_DELIVERY', 'DELIVERED')).toBe(true);
    expect(canTransitionOrderStatus('PENDING', 'CANCELLED')).toBe(true);
    expect(canTransitionOrderStatus('PENDING', 'DELIVERED')).toBe(false);
    expect(canTransitionOrderStatus('PREPARING', 'CANCELLED')).toBe(false);
    expect(canTransitionOrderStatus('DELIVERED', 'CANCELLED')).toBe(false);
    expect(canTransitionOrderStatus('CANCELLED', 'CONFIRMED')).toBe(false);
  });

  it('supports VOICE_CALL OTP signup with referralCode, detects IP location, saves 8-language personalization, and reflects referral codes on wallet transactions', async () => {
    const srv = await startTestServer();
    const referrer = await createCustomerWithAddress(srv.baseUrl, 'Riya Sharma', '9876541010');

    // 1. Safe IP location detection endpoint
    const locRes = await apiJson(srv.baseUrl, '/api/location/detect');
    expect(locRes.status).toBe(200);
    expect(locRes.data.city).toBe('Manendragarh');
    expect(typeof locRes.data.ip).toBe('string');

    // 2. Request Telegram-style VOICE_CALL OTP
    const sendCall = await apiJson(srv.baseUrl, '/api/auth/phone/send-code', {
      method: 'POST',
      body: { phone: '9876541011', channel: 'VOICE_CALL' },
    });
    expect(sendCall.status).toBe(200);
    expect(sendCall.data.channel).toBe('VOICE_CALL');
    expect(sendCall.data.callerHint).toContain('+91');
    expect(sendCall.data.devPreviewCode).toMatch(/^\d{6}$/);

    // 3. Verify voice-call OTP with name, email, and referrer's referralCode
    const verify = await apiJson(srv.baseUrl, '/api/auth/phone/verify-code', {
      method: 'POST',
      body: {
        phone: '9876541011',
        code: sendCall.data.devPreviewCode,
        name: 'Karan Verma',
        email: 'karan@example.com',
        referralCode: referrer.profile.referralCode,
        acceptedTerms: true,
        promotionalConsent: false,
      },
    });
    expect(verify.status).toBe(200);
    const karanToken = verify.data.token as string;
    expect(verify.data.user.referredByCode).toBe(referrer.profile.referralCode);
    expect(verify.data.user.referralRewardPending).toBe(true);
    const karanInitBoot = await apiJson(srv.baseUrl, '/api/bootstrap', { token: karanToken });
    expect(karanInitBoot.data.referrals).toHaveLength(1);
    expect(karanInitBoot.data.referrals[0].status).toBe('LINKED_PENDING_ORDER');

    // 4. Save post-signup permissions + Hindi personalization survey
    const patchProf = await apiJson(srv.baseUrl, '/api/profile', {
      method: 'PATCH',
      token: karanToken,
      body: {
        personalization: {
          language: 'hi',
          dietaryPreference: 'veg',
          spiceLevel: 'spicy',
          favoriteFoods: ['pizza', 'biryani', 'momos'],
          cravingVibes: ['late-night', 'weekend-feast'],
          onboardingCompleted: true,
          permissions: {
            location: 'granted',
            sms: 'granted',
            contacts: 'granted',
            detectedIp: locRes.data.ip,
            detectedCity: 'Manendragarh, Chhattisgarh',
          },
        },
      },
    });
    expect(patchProf.status).toBe(200);
    expect(patchProf.data.profile.personalization.language).toBe('hi');
    expect(patchProf.data.profile.personalization.onboardingCompleted).toBe(true);

    // 5. Add address and place qualifying order (>= ₹199) -> tracks ORDER_IN_PROGRESS -> CREDITED
    const addrRes = await apiJson(srv.baseUrl, '/api/addresses', {
      method: 'POST',
      token: karanToken,
      body: {
        label: 'Home',
        line1: 'Ring Road',
        area: 'Ring Road',
        city: 'Manendragarh',
        pincode: '497442',
        lat: 23.2065,
        lng: 82.1972,
      },
    });
    const orderRes = await apiJson(srv.baseUrl, '/api/orders', {
      method: 'POST',
      token: karanToken,
      headers: { 'idempotency-key': 'voice-ref-order-1' },
      body: {
        selections: [{ foodItemId: 'food_paneer_pizza', quantity: 1 }],
        addressId: addrRes.data.address.id,
        paymentMethod: 'COD',
      },
    });
    expect(orderRes.status).toBe(201);
    expect(orderRes.data.bootstrap.referrals[0].status).toBe('ORDER_IN_PROGRESS');

    // Fast-forward to DELIVERED
    const stored = srv.store.orders.get(orderRes.data.order.id as string)!;
    stored.createdAt = new Date(Date.now() - 200_000).toISOString();
    srv.service.advanceOrders();
    expect(stored.status).toBe('DELIVERED');

    // Verify both wallets reflect the exact referralCode on their credit transactions
    const karanBoot = await apiJson(srv.baseUrl, '/api/bootstrap', { token: karanToken });
    const riyaBoot = await apiJson(srv.baseUrl, '/api/bootstrap', { token: referrer.token });
    expect(karanBoot.data.referrals[0].status).toBe('CREDITED');
    expect(
      karanBoot.data.walletTransactions.some(
        (tx: { referralCode?: string }) => tx.referralCode === referrer.profile.referralCode,
      ),
    ).toBe(true);
    expect(
      riyaBoot.data.walletTransactions.some(
        (tx: { referralCode?: string }) => tx.referralCode === referrer.profile.referralCode,
      ),
    ).toBe(true);

    // Verify /api/referral/summary endpoint
    const summaryRes = await apiJson(srv.baseUrl, '/api/referral/summary', {
      token: referrer.token,
    });
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.data.referralsCount).toBe(1);
    expect(summaryRes.data.referralEarnedPaise).toBe(7500);
  });

  it('supports manual UPI proof submission, rejects invalid proofs/non-admins, and lets admins mark Success or Failed', async () => {
    const adminSecret = 'test-manual-review-secret-2026';
    const srv = await startTestServer({ adminReviewSecret: adminSecret });
    const customer = await createCustomerWithAddress(srv.baseUrl, 'Aarav Sahu', '9876542010');

    const fakeScreenshot = `data:image/jpeg;base64,${Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.from('fake-upi-receipt-image'),
    ]).toString('base64')}`;

    const spoofedScreenshot = `data:image/jpeg;base64,${Buffer.from('not-actually-a-jpeg-file').toString('base64')}`;
    const badMagic = await apiJson(srv.baseUrl, '/api/payments/upi/submit', {
      method: 'POST',
      token: customer.token,
      body: {
        selections: [{ foodItemId: 'food_paneer_pizza', quantity: 1 }],
        addressId: customer.addressId,
        utrNumber: '432819045612',
        screenshotDataUrl: spoofedScreenshot,
      },
    });
    expect(badMagic.status).toBe(400);
    expect(badMagic.data.code).toBe('INVALID_IMAGE_FILE');

    // 1. Validation: reject short UTR and non-data-URL screenshot
    const badUtr = await apiJson(srv.baseUrl, '/api/payments/upi/submit', {
      method: 'POST',
      token: customer.token,
      body: {
        selections: [{ foodItemId: 'food_paneer_pizza', quantity: 1 }],
        addressId: customer.addressId,
        utrNumber: '12',
        screenshotDataUrl: fakeScreenshot,
      },
    });
    expect(badUtr.status).toBe(400);

    const badImg = await apiJson(srv.baseUrl, '/api/payments/upi/submit', {
      method: 'POST',
      token: customer.token,
      body: {
        selections: [{ foodItemId: 'food_paneer_pizza', quantity: 1 }],
        addressId: customer.addressId,
        utrNumber: '432819045612',
        screenshotDataUrl: 'https://untrusted.example/proof.png',
      },
    });
    expect(badImg.status).toBe(400);

    // 2. Valid manual UPI submission creates PENDING_PAYMENT awaiting manual verification
    const submit1 = await apiJson(srv.baseUrl, '/api/payments/upi/submit', {
      method: 'POST',
      token: customer.token,
      headers: { 'idempotency-key': 'manual-upi-1' },
      body: {
        selections: [{ foodItemId: 'food_paneer_pizza', quantity: 1 }],
        addressId: customer.addressId,
        couponCode: 'EASY50',
        utrNumber: '432819045612',
        screenshotDataUrl: fakeScreenshot,
      },
    });
    expect(submit1.status).toBe(201);
    const order1Id = submit1.data.order.id as string;
    expect(submit1.data.order.status).toBe('PENDING_PAYMENT');
    expect(submit1.data.order.paid).toBe(false);
    expect(submit1.data.order.paymentMethod).toBe('UPI');
    expect(submit1.data.order.manualVerificationStatus).toBe('PENDING_VERIFICATION');
    expect(submit1.data.order.utrNumber).toBe('432819045612');

    // Manual verification orders must not auto-expire in advanceOrders()
    const storedOrder1 = srv.store.orders.get(order1Id)!;
    storedOrder1.createdAt = new Date(Date.now() - 25 * 60_000).toISOString();
    srv.service.advanceOrders();
    expect(storedOrder1.status).toBe('PENDING_PAYMENT');
    expect(storedOrder1.manualVerificationStatus).toBe('PENDING_VERIFICATION');

    // 3. Regular customer cannot access manual review endpoints (403)
    const custPending = await apiJson(srv.baseUrl, '/api/payments/manual/pending', {
      token: customer.token,
    });
    expect(custPending.status).toBe(403);

    const custVerify = await apiJson(srv.baseUrl, `/api/payments/manual/${order1Id}/verify`, {
      method: 'POST',
      token: customer.token,
      body: { decision: 'SUCCESS' },
    });
    expect(custVerify.status).toBe(403);

    // 4. Admin fetches pending manual payments & marks order 1 as SUCCESS -> CONFIRMED + PAID
    const adminList = await apiJson(srv.baseUrl, '/api/payments/manual/pending', {
      headers: { 'x-admin-secret': adminSecret },
    });
    expect(adminList.status).toBe(200);
    expect(adminList.data.orders.some((o: { id: string }) => o.id === order1Id)).toBe(true);

    const markSuccess = await apiJson(srv.baseUrl, `/api/payments/manual/${order1Id}/verify`, {
      method: 'POST',
      headers: { 'x-admin-secret': adminSecret },
      body: { decision: 'SUCCESS', note: 'UTR matched in bank statement' },
    });
    expect(markSuccess.status).toBe(200);
    expect(markSuccess.data.order.status).toBe('CONFIRMED');
    expect(markSuccess.data.order.paid).toBe(true);
    expect(markSuccess.data.order.paymentStatus).toBe('PAID');
    expect(markSuccess.data.order.manualVerificationStatus).toBe('SUCCESS');
    expect(markSuccess.data.order.paymentVerificationNote).toBe('UTR matched in bank statement');

    // 5. Submit second manual UPI order with wallet credit and mark FAILED -> restores wallet balance
    const storedCustomer = srv.store.users.get(customer.profile.id as string)!;
    storedCustomer.walletBalancePaise = 4000;
    const submit2 = await apiJson(srv.baseUrl, '/api/payments/upi/submit', {
      method: 'POST',
      token: customer.token,
      headers: { 'idempotency-key': 'manual-upi-2' },
      body: {
        selections: [{ foodItemId: 'food_paneer_pizza', quantity: 1 }],
        addressId: customer.addressId,
        applyWallet: true,
        utrNumber: '998877665544',
        screenshotDataUrl: fakeScreenshot,
      },
    });
    expect(submit2.status).toBe(201);
    const order2Id = submit2.data.order.id as string;
    expect(srv.store.users.get(customer.profile.id as string)!.walletBalancePaise).toBe(0);

    const markFailed = await apiJson(srv.baseUrl, `/api/payments/manual/${order2Id}/verify`, {
      method: 'POST',
      headers: { 'x-admin-secret': adminSecret },
      body: { decision: 'FAILED', note: 'UTR not found in UPI statement' },
    });
    expect(markFailed.status).toBe(200);
    expect(markFailed.data.order.status).toBe('CANCELLED');
    expect(markFailed.data.order.paid).toBe(false);
    expect(markFailed.data.order.paymentStatus).toBe('FAILED');
    expect(markFailed.data.order.manualVerificationStatus).toBe('FAILED');
    expect(srv.store.users.get(customer.profile.id as string)!.walletBalancePaise).toBe(4000);
  });

  it('serves robots.txt, sitemap.xml, llms.txt, and llms-full.txt for search and AI crawlers', async () => {
    const srv = await startTestServer();
    const expectedOrigin = process.env.APP_URL?.trim().replace(/\/+$/, '') || srv.baseUrl;

    const robotsRes = await fetch(`${srv.baseUrl}/robots.txt`);
    expect(robotsRes.status).toBe(200);
    expect(robotsRes.headers.get('content-type')).toContain('text/plain');
    const robotsText = await robotsRes.text();
    expect(robotsText).toContain('User-agent: GPTBot');
    expect(robotsText).toContain('User-agent: ClaudeBot');
    expect(robotsText).toContain('User-agent: Googlebot');
    expect(robotsText).toContain('Disallow: /api/');
    expect(robotsText).toContain(`Sitemap: ${expectedOrigin}/sitemap.xml`);

    const sitemapRes = await fetch(`${srv.baseUrl}/sitemap.xml`);
    expect(sitemapRes.status).toBe(200);
    expect(sitemapRes.headers.get('content-type')).toContain('application/xml');
    const sitemapText = await sitemapRes.text();
    expect(sitemapText).toContain(`<loc>${expectedOrigin}/</loc>`);
    expect(sitemapText).toContain(`${expectedOrigin}/pwa-512x512.png`);

    const llmsRes = await fetch(`${srv.baseUrl}/llms.txt`);
    expect(llmsRes.status).toBe(200);
    expect(llmsRes.headers.get('content-type')).toContain('text/plain');
    const llmsText = await llmsRes.text();
    expect(llmsText).toContain('# Easy Eats');
    expect(llmsText).toContain('Manendragarh');
    expect(llmsText).toContain(`${expectedOrigin}/llms-full.txt`);

    const llmsFullRes = await fetch(`${srv.baseUrl}/llms-full.txt`);
    expect(llmsFullRes.status).toBe(200);
    const llmsFullText = await llmsFullRes.text();
    expect(llmsFullText).toContain('# Easy Eats — Full Live Menu & Service Guide');
    expect(llmsFullText).toContain('Available Dishes');
  });

  it('provides /api/health, owner-scoped data export (/api/account/export), and paginated /api/orders & /api/catalog', async () => {
    const srv = await startTestServer();

    const healthRes = await fetch(`${srv.baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as { ok: boolean; status: string };
    expect(healthJson.ok).toBe(true);
    expect(healthJson.status).toBe('healthy');

    const unauthExport = await apiJson(srv.baseUrl, '/api/account/export');
    expect(unauthExport.status).toBe(401);

    const user = await createCustomerWithAddress(srv.baseUrl, 'Export Tester', '9876548899');
    await apiJson(srv.baseUrl, '/api/orders', {
      method: 'POST',
      token: user.token,
      body: {
        selections: [{ foodItemId: 'food_paneer_pizza', quantity: 1 }],
        addressId: user.addressId,
        paymentMethod: 'COD',
      },
    });
    await apiJson(srv.baseUrl, '/api/orders', {
      method: 'POST',
      token: user.token,
      body: {
        selections: [{ foodItemId: 'food_paneer_pizza', quantity: 2 }],
        addressId: user.addressId,
        paymentMethod: 'COD',
      },
    });

    const expRes = await fetch(`${srv.baseUrl}/api/account/export`, {
      headers: { Authorization: `Bearer ${user.token}` },
    });
    expect(expRes.status).toBe(200);
    expect(expRes.headers.get('content-disposition')).toContain('easyeats-my-data.json');
    const expData = (await expRes.json()) as {
      profile: { name: string };
      orders: unknown[];
      addresses: unknown[];
    };
    expect(expData.profile.name).toBe('Export Tester');
    expect(expData.orders).toHaveLength(2);
    expect(expData.addresses).toHaveLength(2);

    const pagedOrders = await apiJson(srv.baseUrl, '/api/orders?limit=1&offset=0', {
      token: user.token,
    });
    expect(pagedOrders.status).toBe(200);
    expect(pagedOrders.data.orders).toHaveLength(1);
    expect(pagedOrders.data.total).toBe(2);
    expect(pagedOrders.data.hasMore).toBe(true);

    const pagedCatalog = await apiJson(srv.baseUrl, '/api/catalog?limit=5&offset=0');
    expect(pagedCatalog.status).toBe(200);
    expect(pagedCatalog.data.catalogue).toHaveLength(5);
    expect(pagedCatalog.data.pagination.hasMore).toBe(true);

    const secRes = await fetch(`${srv.baseUrl}/api/catalog`, {
      headers: { 'Accept-Encoding': 'gzip' },
    });
    expect(secRes.status).toBe(200);
    expect(secRes.headers.get('content-encoding')).toBe('gzip');
    expect(secRes.headers.get('permissions-policy')).toContain('geolocation=(self)');
    expect(secRes.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(secRes.headers.get('x-content-type-options')).toBe('nosniff');

    const badOrigin = await fetch(`${srv.baseUrl}/api/health`, {
      headers: { Origin: 'https://evil-attacker.example' },
    });
    expect(badOrigin.status).toBe(403);
  });
});



