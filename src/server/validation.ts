import { z } from 'zod';
import { MAX_ITEM_QUANTITY } from '../shared/orderEngine.ts';

const phoneSchema = z
  .string()
  .trim()
  .refine((val) => {
    const digits = val.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 13;
  }, 'Enter a valid 10-digit mobile number.');

// .strip() ensures client-supplied role/id/wallet fields are silently discarded
export const signupSchema = z
  .object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80),
    phone: phoneSchema,
    password: z
      .string()
      .min(6, 'Password must be at least 6 characters.')
      .max(100, 'Password is too long.'),
    email: z.string().trim().email('Enter a valid email address.').max(120).optional(),
    referralCode: z.string().trim().max(32).optional(),
    acceptedTerms: z.boolean().optional(),
    promotionalConsent: z.boolean().optional(),
  })
  .strip();

export const loginSchema = z
  .object({
    phone: phoneSchema,
    password: z.string().min(1, 'Password is required.').max(100),
  })
  .strip();

export const sendVerificationCodeSchema = z
  .object({
    phone: phoneSchema,
    channel: z.enum(['SMS', 'WHATSAPP', 'VOICE_CALL']).optional(),
  })
  .strip();

export const verifyPhoneCodeSchema = z
  .object({
    phone: phoneSchema,
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Enter the 6-digit verification code.'),
    name: z.string().trim().min(2).max(80).optional(),
    email: z.string().trim().email('Enter a valid email address.').max(120).optional(),
    referralCode: z.string().trim().max(32).optional(),
    acceptedTerms: z.boolean(),
    promotionalConsent: z.boolean().optional(),
  })
  .strip();

export const firebaseAuthSchema = z
  .object({
    idToken: z.string().trim().min(20, 'Invalid Google sign-in token.').max(4096),
    referralCode: z.string().trim().max(32).optional(),
    acceptedTerms: z.boolean().optional(),
    promotionalConsent: z.boolean().optional(),
  })
  .strip();

export const consentUpdateSchema = z
  .object({
    type: z.enum(['TERMS_PRIVACY', 'PROMOTIONAL_MESSAGING', 'COOKIES']),
    accepted: z.boolean(),
    documentVersion: z.string().trim().min(1).max(40).optional(),
  })
  .strip();

const permissionStatusEnum = z.enum(['granted', 'denied', 'skipped', 'prompt']);

const personalizationSchema = z
  .object({
    language: z.enum(['en', 'hi', 'mr', 'bn', 'or', 'te', 'ta', 'pa']).optional(),
    dietaryPreference: z.enum(['all', 'veg', 'non-veg', 'egg']).optional(),
    spiceLevel: z.enum(['mild', 'medium', 'spicy']).optional(),
    favoriteFoods: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
    cravingVibes: z.array(z.string().trim().min(1).max(40)).max(8).optional(),
    onboardingCompleted: z.boolean().optional(),
    permissions: z
      .object({
        location: permissionStatusEnum,
        sms: permissionStatusEnum,
        contacts: permissionStatusEnum,
        detectedIp: z.string().trim().max(64).optional(),
        detectedCity: z.string().trim().max(80).optional(),
        lat: z.number().min(-90).max(90).optional(),
        lng: z.number().min(-180).max(180).optional(),
      })
      .strip()
      .optional(),
  })
  .strip();

export const profilePatchSchema = z
  .object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80).optional(),
    email: z.string().trim().email('Enter a valid email address.').max(120).optional(),
    phone: phoneSchema.optional(),
    promotionalConsent: z.boolean().optional(),
    personalization: personalizationSchema.optional(),
    accountStatus: z
      .enum(['ACTIVE', 'DEACTIVATION_REQUESTED', 'DELETION_REQUESTED'])
      .optional(),
  })
  .strip();

export const referralApplySchema = z
  .object({
    code: z.string().trim().min(3, 'Enter a valid referral code.').max(32),
  })
  .strip();

export const supportTicketSchema = z
  .object({
    subject: z.string().trim().min(1).max(140).optional(),
    message: z
      .string()
      .trim()
      .min(3, 'Please describe your question or issue.')
      .max(1000, 'Message must be 1000 characters or fewer.'),
    orderId: z.string().trim().max(64).optional(),
  })
  .strip();

export const createAddressSchema = z
  .object({
    label: z.string().trim().min(1, 'Label is required.').max(40),
    line1: z.string().trim().min(3, 'Street address is required.').max(200),
    area: z.string().trim().min(2, 'Area is required.').max(100),
    city: z.string().trim().min(2).max(60).optional(),
    pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit pincode.').optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    isDefault: z.boolean().optional(),
  })
  .strip();

export const patchAddressSchema = z
  .object({
    label: z.string().trim().min(1).max(40).optional(),
    line1: z.string().trim().min(3).max(200).optional(),
    area: z.string().trim().min(2).max(100).optional(),
    city: z.string().trim().min(2).max(60).optional(),
    pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit pincode.').optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    isDefault: z.boolean().optional(),
  })
  .strip();

export const validateCouponSchema = z
  .object({
    code: z.string().trim().min(1, 'Please enter a coupon code.').max(40),
    itemsSubtotalPaise: z.number().int().min(0).max(100_000_000),
  })
  .strip();

const orderSelectionSchema = z
  .object({
    cartKey: z.string().max(160).optional(),
    foodItemId: z.string().trim().min(1, 'Item id is required.').max(80),
    variantId: z.string().trim().max(80).nullable().optional(),
    addOnIds: z.array(z.string().trim().max(80)).max(20).optional(),
    quantity: z
      .number()
      .int('Quantity must be a whole number.')
      .min(1, 'Quantity must be at least 1.')
      .max(MAX_ITEM_QUANTITY, `Quantity cannot exceed ${MAX_ITEM_QUANTITY}.`),
  })
  .strip();

export const placeOrderSchema = z
  .object({
    selections: z
      .array(orderSelectionSchema)
      .min(1, 'Your cart is empty.')
      .max(50, 'Too many distinct items in one cart.'),
    addressId: z.string().trim().min(1, 'Please select a delivery address.').max(80),
    couponCode: z.string().trim().max(40).nullable().optional(),
    applyWallet: z.boolean().optional(),
    paymentMethod: z.enum(['UPI', 'CARD', 'COD', 'WALLET']).optional(),
    instructions: z.string().trim().max(300).optional(),
    idempotencyKey: z.string().trim().max(120).optional(),
  })
  .strip();

export const razorpayVerifySchema = z
  .object({
    orderId: z.string().trim().min(1).max(80),
    razorpayOrderId: z.string().trim().min(1).max(120),
    razorpayPaymentId: z.string().trim().min(1).max(120),
    razorpaySignature: z.string().trim().min(1).max(200),
  })
  .strip();

export const promoNotificationSchema = z
  .object({
    channel: z.enum(['SMS', 'WHATSAPP']).optional(),
    message: z.string().trim().min(3).max(400),
  })
  .strip();

export const cancelOrderSchema = z
  .object({
    reason: z.string().trim().max(240).optional(),
  })
  .strip();

export const manualUpiSubmitSchema = z
  .object({
    selections: z
      .array(orderSelectionSchema)
      .min(1, 'Your cart is empty.')
      .max(50, 'Too many distinct items in one cart.'),
    addressId: z.string().trim().min(1, 'Please select a delivery address.').max(80),
    couponCode: z.string().trim().max(40).nullable().optional(),
    applyWallet: z.boolean().optional(),
    instructions: z.string().trim().max(300).optional(),
    idempotencyKey: z.string().trim().max(120).optional(),
    utrNumber: z
      .string()
      .trim()
      .min(6, 'Enter a valid UTR / transaction reference number (at least 6 characters).')
      .max(40, 'UTR number is too long.')
      .regex(
        /^[a-zA-Z0-9_-]{6,40}$/,
        'UTR number can only contain letters, numbers, hyphens, or underscores.',
      ),
    screenshotDataUrl: z
      .string()
      .trim()
      .min(30, 'Please attach your UPI payment screenshot.')
      .max(360_000, 'Screenshot image is too large. Please upload a smaller image.')
      .regex(
        /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/,
        'Screenshot must be a valid PNG, JPG, or WebP image.',
      ),
  })
  .strip();

export const manualPaymentReviewSchema = z
  .object({
    decision: z.enum(['SUCCESS', 'FAILED']),
    note: z.string().trim().max(240).optional(),
  })
  .strip();
