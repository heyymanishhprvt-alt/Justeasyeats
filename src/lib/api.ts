import type {
  AppBootstrapData,
  CartSelection,
  ConsentRecord,
  ConsentType,
  PaymentMethod,
  PublicCatalogData,
  ReferralRecord,
  UserPersonalization,
} from '../shared/types';

// Keep the signed session token strictly in memory (never in localStorage/sessionStorage).
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function clearAuthToken(): void {
  inMemoryToken = null;
}

interface RequestOptions extends RequestInit {
  timeoutMs?: number;
  retries?: number;
}

const DEFAULT_TIMEOUT_MS = 10000;

async function request<T>(url: string, options: RequestOptions = {}): Promise<T> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, retries, ...fetchOptions } = options;
  const method = (fetchOptions.method ?? 'GET').toUpperCase();
  const maxRetries = retries ?? (method === 'GET' ? 1 : 0);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'EasyEats-SPA',
    ...(inMemoryToken ? { Authorization: `Bearer ${inMemoryToken}` } : {}),
    ...(fetchOptions.headers as Record<string, string> | undefined),
  };

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...fetchOptions,
        signal: controller.signal,
        credentials: 'same-origin',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Retry 5xx responses for idempotent GETs
        if (res.status >= 500 && attempt < maxRetries) {
          lastError = new Error(data.error || `Server error (${res.status})`);
          await new Promise((r) => window.setTimeout(r, 450 * (attempt + 1)));
          continue;
        }
        throw new Error(data.error || `Request failed (${res.status})`);
      }
      return data as T;
    } catch (err) {
      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      lastError = isAbort
        ? new Error('Request timed out. Please check your connection and try again.')
        : err;
      const canRetry =
        attempt < maxRetries &&
        (isAbort || (err instanceof TypeError && err.message.toLowerCase().includes('fetch')));
      if (canRetry) {
        await new Promise((r) => window.setTimeout(r, 450 * (attempt + 1)));
        continue;
      }
      throw lastError;
    } finally {
      window.clearTimeout(timer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Network request failed.');
}

interface ServerAuthPayload {
  token: string;
  user: AppBootstrapData['profile'];
}

export interface AuthResponse {
  token: string;
  profile: AppBootstrapData['profile'];
  bootstrap: AppBootstrapData;
}

export interface SendPhoneCodeResponse {
  sent: true;
  channel: 'SMS' | 'WHATSAPP' | 'VOICE_CALL';
  expiresAt: string;
  resendAfterSec: number;
  webSmsFormat: string;
  callerHint?: string;
  devPreviewCode?: string;
}

export interface DetectedIpLocation {
  ip: string;
  city: string;
  region: string;
  country: string;
  pincode: string;
  lat: number;
  lng: number;
  serviceable: boolean;
  source: 'ip-network';
}

export interface CreateRazorpayOrderResponse {
  order: AppBootstrapData['orders'][number];
  deduplicated: boolean;
  razorpayOrder: {
    id: string;
    amountPaise: number;
    currency: 'INR';
    keyId: string | null;
    liveGateway: boolean;
    expiresAt: string;
    testVerification?: {
      razorpayPaymentId: string;
      razorpaySignature: string;
    };
  };
  bootstrap: AppBootstrapData;
}

export const api = {
  getCatalog: () => request<PublicCatalogData>('/api/catalog'),

  detectIpLocation: () => request<DetectedIpLocation>('/api/location/detect'),

  authenticateWithFirebase: async (payload: {
    idToken: string;
    referralCode?: string;
    acceptedTerms?: boolean;
    promotionalConsent?: boolean;
  }): Promise<AuthResponse> => {
    const res = await request<ServerAuthPayload>('/api/auth/firebase', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setAuthToken(res.token);
    const bootstrap = await request<AppBootstrapData>('/api/bootstrap');
    return { token: res.token, profile: res.user, bootstrap };
  },

  signup: async (payload: {
    name: string;
    phone: string;
    email?: string;
    password: string;
    referralCode?: string;
    acceptedTerms?: boolean;
    promotionalConsent?: boolean;
  }): Promise<AuthResponse> => {
    const res = await request<ServerAuthPayload>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setAuthToken(res.token);
    const bootstrap = await request<AppBootstrapData>('/api/bootstrap');
    return { token: res.token, profile: res.user, bootstrap };
  },

  login: async (payload: { phone: string; password: string }): Promise<AuthResponse> => {
    const res = await request<ServerAuthPayload>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setAuthToken(res.token);
    const bootstrap = await request<AppBootstrapData>('/api/bootstrap');
    return { token: res.token, profile: res.user, bootstrap };
  },

  sendPhoneCode: (payload: { phone: string; channel?: 'SMS' | 'WHATSAPP' | 'VOICE_CALL' }) =>
    request<SendPhoneCodeResponse>('/api/auth/phone/send-code', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  verifyPhoneCode: async (payload: {
    phone: string;
    code: string;
    name?: string;
    email?: string;
    referralCode?: string;
    acceptedTerms: boolean;
    promotionalConsent?: boolean;
  }): Promise<AuthResponse> => {
    const res = await request<ServerAuthPayload>('/api/auth/phone/verify-code', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setAuthToken(res.token);
    const bootstrap = await request<AppBootstrapData>('/api/bootstrap');
    return { token: res.token, profile: res.user, bootstrap };
  },

  refreshSession: async (): Promise<AuthResponse> => {
    const res = await request<ServerAuthPayload>('/api/auth/refresh', { method: 'POST' });
    setAuthToken(res.token);
    const bootstrap = await request<AppBootstrapData>('/api/bootstrap');
    return { token: res.token, profile: res.user, bootstrap };
  },

  logout: async (): Promise<void> => {
    try {
      await request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    } finally {
      clearAuthToken();
    }
  },

  logoutAll: async (): Promise<void> => {
    try {
      await request<{ ok: boolean }>('/api/auth/logout-all', { method: 'POST' });
    } finally {
      clearAuthToken();
    }
  },

  getBootstrap: () => request<AppBootstrapData>('/api/bootstrap'),

  getConsents: () => request<{ consents: ConsentRecord[] }>('/api/consents'),

  recordConsent: (payload: {
    type: ConsentType;
    accepted: boolean;
    documentVersion?: string;
  }) =>
    request<{ consent: ConsentRecord; consents: ConsentRecord[] }>('/api/consents', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateProfile: (payload: {
    name?: string;
    email?: string;
    promotionalConsent?: boolean;
    personalization?: Partial<UserPersonalization>;
    accountStatus?: 'ACTIVE' | 'DEACTIVATION_REQUESTED' | 'DELETION_REQUESTED';
  }) =>
    request<{ profile: AppBootstrapData['profile'] }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  exportMyData: () => request<Record<string, unknown>>('/api/account/export'),

  deleteMyData: () =>
    request<{ deleted: boolean; bootstrap: AppBootstrapData }>('/api/account/data', {
      method: 'DELETE',
    }),

  applyReferral: (code: string) =>
    request<{
      pendingFirstDelivery?: boolean;
      referralRecord?: ReferralRecord;
      profile: AppBootstrapData['profile'];
      walletTransactions: AppBootstrapData['walletTransactions'];
      referrals: ReferralRecord[];
    }>('/api/referral/apply', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  submitSupportTicket: (subject: string, message: string) =>
    request<{ supportTickets: AppBootstrapData['supportTickets'] }>('/api/support-tickets', {
      method: 'POST',
      body: JSON.stringify({ subject, message }),
    }),

  createAddress: (payload: {
    label: string;
    line1: string;
    area: string;
    city: string;
    pincode: string;
    lat: number;
    lng: number;
    isDefault: boolean;
  }) =>
    request<{
      address: AppBootstrapData['addresses'][number];
      addresses: AppBootstrapData['addresses'];
    }>('/api/addresses', { method: 'POST', body: JSON.stringify(payload) }),

  updateAddress: (
    id: string,
    payload: Partial<AppBootstrapData['addresses'][number]>,
  ) =>
    request<{ addresses: AppBootstrapData['addresses'] }>(`/api/addresses/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteAddress: (id: string) =>
    request<{ addresses: AppBootstrapData['addresses'] }>(`/api/addresses/${id}`, {
      method: 'DELETE',
    }),

  validateCoupon: (code: string, itemsSubtotalPaise: number) =>
    request<{ valid: boolean; coupon: AppBootstrapData['coupons'][number]; discountPaise: number }>(
      '/api/coupons/validate',
      { method: 'POST', body: JSON.stringify({ code, itemsSubtotalPaise }) },
    ),

  getOrder: (orderId: string) =>
    request<{ order: AppBootstrapData['orders'][number] }>(`/api/orders/${orderId}`),

  placeOrder: (payload: {
    selections: CartSelection[];
    addressId: string;
    couponCode: string | null;
    applyWallet: boolean;
    paymentMethod: PaymentMethod;
    instructions: string;
    idempotencyKey: string;
  }) =>
    request<{ order: AppBootstrapData['orders'][number]; bootstrap: AppBootstrapData }>(
      '/api/orders',
      {
        method: 'POST',
        headers: { 'idempotency-key': payload.idempotencyKey },
        body: JSON.stringify(payload),
      },
    ),

  createRazorpayOrder: (payload: {
    selections: CartSelection[];
    addressId: string;
    couponCode: string | null;
    applyWallet: boolean;
    paymentMethod: PaymentMethod;
    instructions: string;
    idempotencyKey: string;
  }) =>
    request<CreateRazorpayOrderResponse>('/api/payments/razorpay/create-order', {
      method: 'POST',
      headers: { 'idempotency-key': payload.idempotencyKey },
      body: JSON.stringify(payload),
    }),

  verifyRazorpayPayment: (payload: {
    orderId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }) =>
    request<{
      verified: true;
      order: AppBootstrapData['orders'][number];
      bootstrap: AppBootstrapData;
    }>('/api/payments/razorpay/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  submitManualUpiPayment: (payload: {
    selections: CartSelection[];
    addressId: string;
    couponCode: string | null;
    applyWallet: boolean;
    instructions: string;
    utrNumber: string;
    screenshotDataUrl: string;
    idempotencyKey: string;
  }) =>
    request<{
      order: AppBootstrapData['orders'][number];
      deduplicated: boolean;
      bootstrap: AppBootstrapData;
    }>('/api/payments/upi/submit', {
      method: 'POST',
      headers: { 'idempotency-key': payload.idempotencyKey },
      body: JSON.stringify(payload),
    }),

  getPendingManualPayments: () =>
    request<{ orders: AppBootstrapData['orders'] }>('/api/payments/manual/pending'),

  reviewManualPayment: (
    orderId: string,
    payload: { decision: 'SUCCESS' | 'FAILED'; note?: string },
  ) =>
    request<{ order: AppBootstrapData['orders'][number] }>(
      `/api/payments/manual/${orderId}/verify`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  cancelOrder: (orderId: string, reason = 'Cancelled by you') =>
    request<{ order: AppBootstrapData['orders'][number]; bootstrap: AppBootstrapData }>(
      `/api/orders/${orderId}/cancel`,
      { method: 'POST', body: JSON.stringify({ reason }) },
    ),
};
