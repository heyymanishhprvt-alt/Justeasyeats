import type { UserPersonalization } from './personalization.ts';
import type { ReferralRecord } from './referralRules.ts';

export type { UserPersonalization, UserPermissionsState, SupportedLanguage } from './personalization.ts';
export type { ReferralRecord, ReferralTrackingStatus } from './referralRules.ts';

export type ActorRole = 'customer' | 'system';

export type DietType = 'veg' | 'non-veg' | 'egg';

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'PLACED'
  | 'PENDING'
  | 'CONFIRMED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export type FulfilmentGroupStatus = 'PENDING' | 'PREPARING' | 'READY';

export type PaymentMethod = 'UPI' | 'CARD' | 'COD' | 'WALLET';
export type PaymentStatus = 'PENDING' | 'PAID' | 'COD_PENDING' | 'REFUNDED' | 'FAILED';
export type ManualVerificationStatus = 'PENDING_VERIFICATION' | 'SUCCESS' | 'FAILED';

export type ConsentType = 'TERMS_PRIVACY' | 'PROMOTIONAL_MESSAGING' | 'COOKIES';

export interface ConsentRecord {
  id: string;
  userId: string;
  type: ConsentType;
  accepted: boolean;
  documentVersion: string;
  timestamp: string;
  ip: string;
  userAgent: string;
}

export interface PaymentRecord {
  id: string;
  orderId: string;
  userId: string;
  gateway: 'RAZORPAY' | 'COD' | 'WALLET' | 'MANUAL_UPI';
  gatewayOrderId: string;
  gatewayPaymentId?: string;
  utrNumber?: string;
  screenshotUrl?: string;
  amountPaise: number;
  currency: 'INR';
  status: 'CREATED' | 'PENDING_VERIFICATION' | 'CAPTURED' | 'FAILED' | 'REFUNDED' | 'EXPIRED';
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationLogEntry {
  id: string;
  userId: string;
  phoneMasked: string;
  channel: 'SMS' | 'WHATSAPP' | 'VOICE_CALL';
  category: 'TRANSACTIONAL' | 'PROMOTIONAL' | 'VERIFICATION';
  templateId: string;
  status: 'SENT' | 'BLOCKED_NO_CONSENT' | 'FAILED';
  attempts: number;
  reason?: string;
  createdAt: string;
}

export interface FoodSource {
  id: string;
  name: string;
  pickupAddress: string;
  landmark: string;
  lat: number;
  lng: number;
  active: boolean;
  prepMinutes?: number;
  serviceRadiusKm?: number;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
  active: boolean;
  iconKey: string;
  imageUrl?: string;
}

export interface FoodVariant {
  id: string;
  name: string;
  priceDeltaPaise: number;
}

export interface FoodAddOn {
  id: string;
  name: string;
  pricePaise: number;
  dietType: DietType;
}

export interface FoodItem {
  id: string;
  name: string;
  description: string;
  categoryId: string;
  sourceId: string | null;
  sourceName: string | null;
  imageUrl: string | null;
  visualPreset?:
    | 'beverage-cola'
    | 'beverage-lemonade'
    | 'beverage-shake'
    | 'beverage-coffee'
    | 'beverage-tea'
    | 'dessert-brownie'
    | 'dessert-gulab'
    | 'maggi'
    | 'chaat'
    | 'corn'
    | 'combo'
    | 'breakfast'
    | 'dosa'
    | 'snack';
  pricePaise: number;
  mrpPaise: number | null;
  dietType: DietType;
  servingLabel: string;
  prepTimeMins: number;
  available: boolean;
  tags: ('trending' | 'most-loved' | 'new')[];
  variants: FoodVariant[];
  addOns: FoodAddOn[];
  subtitle?: string | null;
  categoryName?: string | null;
  protein?: string | null;
  ingredients?: string[] | string | null;
  nutrition?: Record<string, string | number> | string | null;
  allergens?: string[] | string | null;
}

export interface CartSelection {
  cartKey: string;
  foodItemId: string;
  variantId: string | null;
  addOnIds: string[];
  quantity: number;
}

export interface UserAddress {
  id: string;
  label: string;
  line1: string;
  area: string;
  city: string;
  pincode: string;
  lat: number;
  lng: number;
  distanceKm: number;
  isDefault: boolean;
}

export interface CustomerProfile {
  id: string;
  name: string;
  phone: string;
  email: string;
  role?: 'customer';
  isAdmin?: boolean;
  referralCode: string;
  referredByCode?: string | null;
  referralRewardPending?: boolean;
  referralsCount: number;
  referralEarnedPaise: number;
  walletBalancePaise: number;
  walletEarnedPaise: number;
  walletUsedPaise: number;
  promotionalConsent?: boolean;
  termsAcceptedVersion?: string | null;
  personalization?: UserPersonalization;
  accountStatus: 'ACTIVE' | 'DEACTIVATION_REQUESTED' | 'DELETION_REQUESTED';
}

export interface WalletTransaction {
  id: string;
  type: 'CREDIT' | 'DEBIT';
  category?: 'credit' | 'debit' | 'refund' | 'referral';
  amountPaise: number;
  title: string;
  referralCode?: string;
  referenceId?: string;
  orderId?: string;
  createdAt: string;
}

export interface Coupon {
  id: string;
  code: string;
  title: string;
  description: string;
  discountType: 'FLAT' | 'PERCENT';
  discountValue: number; // paise for FLAT, whole percent for PERCENT
  maxDiscountPaise: number | null;
  minOrderPaise: number;
  perUserLimit?: number | null;
  totalLimit?: number | null;
  active: boolean;
  expiresAt: string;
}

export interface CouponRedemption {
  id: string;
  couponId: string;
  userId: string;
  orderId: string;
  createdAt: string;
  restoredAt?: string | null;
}

export interface OrderItemSnapshot {
  id: string;
  foodItemId: string;
  itemName: string;
  sourceId: string | null;
  sourceName: string | null;
  variantName: string | null;
  addOnNames: string[];
  dietType: DietType;
  unitPricePaise: number;
  mrpPaise: number;
  quantity: number;
  lineTotalPaise: number;
  imageUrl: string | null;
}

export interface FulfilmentGroup {
  id: string;
  sequence: number;
  sourceId: string | null;
  sourceName: string;
  pickupAddress: string;
  status: FulfilmentGroupStatus;
  items: OrderItemSnapshot[];
  subtotalPaise: number;
}

export interface OrderStatusEvent {
  id: string;
  status: string;
  note: string;
  actorRole: ActorRole;
  actorName: string;
  timestamp: string;
}

export interface OrderBillBreakdown {
  mrpTotalPaise: number;
  itemsSubtotalPaise: number;
  itemSavingsPaise: number;
  couponCode: string | null;
  couponDiscountPaise: number;
  deliveryFeePaise: number;
  smallOrderFeePaise: number;
  platformFeePaise: number;
  packagingFeePaise: number;
  taxPaise: number;
  walletUsedPaise: number;
  payableTotalPaise: number;
  refundedPaise: number;
}

export interface ParentOrder {
  id: string;
  orderNumber: string;
  idempotencyKey?: string;
  customerId: string;
  customerName: string;
  customerPhoneMasked: string;
  deliveryAddress: UserAddress;
  instructions: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  manualVerificationStatus?: ManualVerificationStatus;
  utrNumber?: string;
  paymentScreenshotUrl?: string;
  paymentSubmittedAt?: string;
  paymentVerifiedAt?: string;
  paymentVerifiedBy?: string;
  paymentVerificationNote?: string;
  gatewayOrderId?: string;
  gatewayPaymentId?: string;
  paymentExpiresAt?: string;
  status: OrderStatus;
  fulfilmentGroups: FulfilmentGroup[];
  bill: OrderBillBreakdown;
  estimatedMins: number;
  cancellationReason?: string;
  paid?: boolean;
  riderId?: string | null;
  riderName?: string | null;
  riderPhone?: string | null;
  riderLat?: number | null;
  riderLng?: number | null;
  createdAt: string;
  updatedAt: string;
  statusHistory: OrderStatusEvent[];
}

export interface PopupCampaign {
  id: string;
  title: string;
  message: string;
  imageUrl?: string | null;
  couponCode?: string | null;
  ctaLabel?: string | null;
  active: boolean;
  createdAt?: string;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  audience?: 'all' | 'customers' | 'riders' | 'admins' | string;
  targetUserId?: string | null;
  type?: string;
  orderId?: string | null;
  createdAt: string;
}

export interface OrderReview {
  id: string;
  orderId: string;
  userId: string;
  customerName: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface BusinessSettings {
  kitchenOpen: boolean;
  operatingHoursLabel: string;
  deliveryFeePaise: number;
  freeDeliveryThresholdPaise: number;
  smallOrderFeePaise: number;
  smallOrderThresholdPaise: number;
  taxRatePercent: number;
  maxDeliveryRadiusKm: number;
  hubLat: number;
  hubLng: number;
  referralRewardPaise: number;
  allowCod?: boolean;
  termsVersion?: string;
  razorpayKeyId?: string | null;
  razorpayConfigured?: boolean;
}

export interface SupportTicket {
  id: string;
  customerName: string;
  subject: string;
  message: string;
  status: 'OPEN' | 'RESOLVED';
  createdAt: string;
}

export interface PublicCatalogData {
  categories: Category[];
  sources: FoodSource[];
  catalogue: FoodItem[];
  coupons: Coupon[];
  settings: BusinessSettings;
}

export interface AppBootstrapData extends PublicCatalogData {
  profile: CustomerProfile;
  addresses: UserAddress[];
  orders: ParentOrder[];
  walletTransactions: WalletTransaction[];
  referrals: ReferralRecord[];
  supportTickets: SupportTicket[];
  consents?: ConsentRecord[];
}
