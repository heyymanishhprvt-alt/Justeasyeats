# Security Summary

**Reviewed Files**: 16  
**Issues Resolved**: 9

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Webhook Secret Fallback | `src/server/notifications.ts` | 228 | WhatsApp webhook signature verification fell back to a default dev string even if `NODE_ENV=production` lacked a configured secret. | High | Fixed | Reads `WHATSAPP_WEBHOOK_SECRET` / `WHATSAPP_APP_SECRET` and fails closed (`false`) in production when unset. |
| External Auth Timeout & Retry | `src/server/service.ts` | 669 | Firebase ID token lookup `fetch` had no request timeout or transient retry logic, risking hung login workers. | High | Fixed | Wrapped with `fetchWithTimeoutAndRetry` (`7s` `AbortSignal.timeout` + up to 2 exponential-backoff retries on 5xx/network errors). |
| Account Deletion & Data Export | `src/server/service.ts`, `src/lib/firebase.ts`, `server.ts`, `src/App.tsx`, `src/components/CustomerAccountView.tsx` | 866, 263, 419, 2142 | `deleteMyData` left user phone/screenshot PII partially intact, did not scrub Firestore `/users/{uid}` or subcollections, and lacked a JSON export endpoint. | High | Fixed | Scrubs Express store + Firestore profile/addresses/tickets on deletion; added owner-only `GET /api/account/export` and UI download button. |
| Uploaded Image Verification | `src/server/service.ts` | 1808 | Manual UPI screenshots checked MIME data URL syntax and size, without inspecting decoded file header bytes. | Medium | Fixed | Added `verifyUploadedImageDataUrl` magic-byte header check for PNG, JPEG, and WebP buffers under 265 KB. |
| Multi-Domain CORS & Security Headers | `src/server/security.ts`, `server.ts`, `.env.example` | 34, 85, 139 | CORS always permitted `localhost:3000` and ignored `ALLOWED_ORIGINS`; `Permissions-Policy` and explicit `Referrer-Policy` headers were unset. | Medium | Fixed | Added `ALLOWED_ORIGINS` allowlist parsing (disabling localhost origins in production), `Permissions-Policy`, and `Referrer-Policy: strict-origin-when-cross-origin`. |
| Rate Limiter Memory Bound | `src/server/security.ts` | 225 | In-memory rate-limit timestamp map could accumulate stale keys under sustained traffic. | Medium | Fixed | Prunes expired keys automatically whenever the map exceeds 2,000 entries. |
| Response Compression & LCP Priority | `src/server/security.ts`, `server.ts`, `src/components/CustomerHome.tsx` | 95, 98, 934 | Large JSON/text API responses were sent uncompressed and below-the-fold menu banners used eager loading. | Medium | Fixed | Added zero-dependency `gzip` response compression middleware, `fetchPriority="high"` on the hero banner, and `loading="lazy"` on below-the-fold banners. |
| Health Probe, Pagination & Quota Caps | `server.ts`, `src/lib/sharedFirestore.ts` | 314, 490, 861 | Lacked `/api/health`, paginated `/api/orders`, and `limit(50)` bounds on customer Firestore listeners. | Medium | Fixed | Added `/api/health`, paginated `GET /api/orders` + optional `GET /api/catalog` pagination, and `limit(50)` on Firestore queries. |
| Unused Dependency Cleanup | `package.json` | 35 | Unused `autoprefixer` package remained after migrating to Tailwind CSS v4. | Low | Fixed | Removed unused `autoprefixer` devDependency and ran `bun audit fix` to patch transitive advisories. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Server-Side Price & Coupon Integrity | `src/server/service.ts` | Authoritative order subtotals, delivery fees, GST, coupon caps, and wallet debits are recomputed server-side inside `runTransaction` mutex locks. |
| Password Hashing & Sessions | `src/server/auth.ts` | Passwords use `scrypt` with random 16-byte per-user salts and timing-safe checks; sessions use HMAC-SHA256 tokens with `HttpOnly; Secure; SameSite=None; Partitioned` cookies and CSRF origin/header checks. |
| Input Validation & XSS Protection | `src/server/validation.ts`, `src/server/security.ts` | Every mutating endpoint validates payloads through strict `.strip()` Zod schemas and sanitizes strings; React JSX escaping prevents HTML injection. |
| Firestore Access Isolation | `firestore.rules` | Default-deny root rule; `/users/{uid}` and its subcollections restrict reads/writes to verified owners matching `request.auth.uid`, blocking role or wallet tampering. |
| Payment Webhooks | `server.ts`, `src/server/service.ts` | Razorpay checkout signatures and webhooks verify HMAC-SHA256 over raw bodies using `crypto.timingSafeEqual` with event ID deduplication. |

---

## PoC Verification

### 1. WhatsApp Webhook Fail-Closed Verification in Production
#### Summary
| Field | Value |
|---|---|
| Issue Type | Production Webhook Secret Fallback |
| Impact | High |
| Affected File | `src/server/notifications.ts:223-244` |
| Test Scenario | `POST /api/webhooks/whatsapp` signed with legacy fallback string while `NODE_ENV=production` and `WHATSAPP_WEBHOOK_SECRET` unset |

#### How It Was Fixed
`verifyWhatsAppWebhookSignature` now checks `WHATSAPP_WEBHOOK_SECRET` / `WHATSAPP_APP_SECRET` and evaluates to an empty string in `production` when unset, causing immediate signature rejection.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Signed request arrives at `POST /api/webhooks/whatsapp` in `server.ts:737` | Calls `service.handleWhatsAppWebhook` |
| 2 | `verifyWhatsAppWebhookSignature` checks `process.env.NODE_ENV === 'production'` at `src/server/notifications.ts:235` | `secret` resolves to `""` |
| 3 | Guard `if (!secret \|\| ...)` at `src/server/notifications.ts:238` returns `false` | Throws `400 INVALID_WEBHOOK_SIGNATURE` |

#### Conclusion
**Fix Verified** - Forged webhooks using default development strings are rejected whenever `NODE_ENV=production`.

### 2. Manual UPI Image Spoofing Rejection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Mime-Only Image Upload Spoofing |
| Impact | Medium |
| Affected File | `src/server/service.ts:113-133, 1859` |
| Test Scenario | `POST /api/payments/upi/submit` with `data:image/jpeg;base64,...` wrapping plain ASCII text |

#### How It Was Fixed
`verifyUploadedImageDataUrl` decodes the Base64 payload and inspects binary magic bytes (`89 50 4E 47` for PNG, `FF D8 FF` for JPEG, `RIFF....WEBP` for WebP).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload passes Zod regex check at `/api/payments/upi/submit` | Enters `submitManualUpiOrder` |
| 2 | `verifyUploadedImageDataUrl` decodes buffer at `src/server/service.ts:117` | Inspects header bytes `[0..2]` |
| 3 | Header does not match `FF D8 FF` | Throws `400 INVALID_IMAGE_FILE` (`server.test.ts` verified) |

#### Conclusion
**Fix Verified** - Spoofed non-image payloads prefixed with image MIME headers are blocked before creating any order or payment record.

### 3. Owner-Scoped Personal Data Export & PII Scrubbing
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Data Portability Export & Residual Phone PII on Deletion |
| Impact | High |
| Affected File | `server.ts:387`, `src/server/service.ts:864-900` |
| Test Scenario | Unauthenticated `GET /api/account/export` and authenticated `DELETE /api/account/data` |

#### How It Was Fixed
Added `GET /api/account/export` guarded by `requireAuth`, and updated `deleteMyData` to mask `phone`, clear `normalizedPhone` / `firebaseUid` lookup maps, and scrub `paymentScreenshotUrl`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated caller requests `GET /api/account/export` | `requireAuth` rejects with `401 UNAUTHORIZED` |
| 2 | Authenticated user triggers `DELETE /api/account/data` | `deleteMyData` removes phone & Firebase UID indexes and masks `phone` |
| 3 | Authenticated user requests `GET /api/account/export` | Receives only caller's own records (`easyeats-my-data.json`) |

#### Conclusion
**Fix Verified** - Verified by automated API tests in `src/server/server.test.ts`.
