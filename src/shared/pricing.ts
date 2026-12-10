import type {
  BusinessSettings,
  Coupon,
  FoodItem,
  OrderBillBreakdown,
} from './types.ts';

export function formatPaise(paise: number): string {
  const safe = Math.round(paise);
  const sign = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const rupees = abs / 100;
  if (abs % 100 === 0) {
    return `${sign}₹${rupees.toLocaleString('en-IN')}`;
  }
  return `${sign}₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function calculateItemUnitPricePaise(
  item: FoodItem,
  variantId: string | null,
  addOnIds: string[],
): {
  unitPricePaise: number;
  mrpUnitPaise: number;
  variantName: string | null;
  addOnNames: string[];
} {
  let variantDelta = 0;
  let variantName: string | null = null;
  if (variantId) {
    const found = item.variants.find((v) => v.id === variantId);
    if (found) {
      variantDelta = found.priceDeltaPaise;
      variantName = found.name;
    }
  }

  let addOnsTotal = 0;
  const addOnNames: string[] = [];
  for (const id of addOnIds) {
    const addOn = item.addOns.find((a) => a.id === id);
    if (addOn) {
      addOnsTotal += addOn.pricePaise;
      addOnNames.push(addOn.name);
    }
  }

  const unitPricePaise = item.pricePaise + variantDelta + addOnsTotal;
  const baseMrp = item.mrpPaise && item.mrpPaise > item.pricePaise ? item.mrpPaise : item.pricePaise;
  const mrpUnitPaise = baseMrp + variantDelta + addOnsTotal;

  return {
    unitPricePaise,
    mrpUnitPaise,
    variantName,
    addOnNames,
  };
}

export interface CouponValidationResult {
  valid: boolean;
  discountPaise: number;
  reason?: string;
}

export interface CouponUsageCounts {
  userRedemptions?: number;
  totalRedemptions?: number;
}

export function validateCoupon(
  coupon: Coupon | null | undefined,
  itemsSubtotalPaise: number,
  nowIso: string = new Date().toISOString(),
  usage?: CouponUsageCounts,
): CouponValidationResult {
  if (!coupon) {
    return { valid: false, discountPaise: 0, reason: 'Coupon not found.' };
  }
  if (!coupon.active) {
    return { valid: false, discountPaise: 0, reason: 'This coupon is currently inactive.' };
  }
  if (new Date(coupon.expiresAt).getTime() < new Date(nowIso).getTime()) {
    return { valid: false, discountPaise: 0, reason: 'This coupon has expired.' };
  }
  if (
    usage?.userRedemptions !== undefined &&
    coupon.perUserLimit != null &&
    usage.userRedemptions >= coupon.perUserLimit
  ) {
    return {
      valid: false,
      discountPaise: 0,
      reason: `You have already reached the usage limit for ${coupon.code}.`,
    };
  }
  if (
    usage?.totalRedemptions !== undefined &&
    coupon.totalLimit != null &&
    usage.totalRedemptions >= coupon.totalLimit
  ) {
    return {
      valid: false,
      discountPaise: 0,
      reason: `${coupon.code} has reached its maximum redemptions.`,
    };
  }
  if (itemsSubtotalPaise < coupon.minOrderPaise) {
    const gap = coupon.minOrderPaise - itemsSubtotalPaise;
    return {
      valid: false,
      discountPaise: 0,
      reason: `Add ${formatPaise(gap)} more to apply ${coupon.code}.`,
    };
  }

  let discountPaise = 0;
  if (coupon.discountType === 'FLAT') {
    discountPaise = coupon.discountValue;
    if (coupon.maxDiscountPaise !== null) {
      discountPaise = Math.min(discountPaise, coupon.maxDiscountPaise);
    }
  } else {
    discountPaise = Math.round((itemsSubtotalPaise * coupon.discountValue) / 100);
    if (coupon.maxDiscountPaise !== null) {
      discountPaise = Math.min(discountPaise, coupon.maxDiscountPaise);
    }
  }

  discountPaise = Math.max(0, Math.min(discountPaise, itemsSubtotalPaise));
  return { valid: true, discountPaise };
}

export interface BillLineInput {
  unitPricePaise: number;
  mrpUnitPaise: number;
  quantity: number;
}

export function calculateOrderBill(params: {
  lines: BillLineInput[];
  coupon: Coupon | null;
  applyWallet: boolean;
  walletBalancePaise: number;
  settings: BusinessSettings;
  nowIso?: string;
}): OrderBillBreakdown & { freeDeliveryGapPaise: number; smallOrderGapPaise: number } {
  const { lines, coupon, applyWallet, walletBalancePaise, settings, nowIso } = params;

  const itemsSubtotalPaise = lines.reduce((sum, l) => sum + l.unitPricePaise * l.quantity, 0);
  const mrpTotalPaise = lines.reduce((sum, l) => sum + l.mrpUnitPaise * l.quantity, 0);
  const itemSavingsPaise = Math.max(0, mrpTotalPaise - itemsSubtotalPaise);

  let couponCode: string | null = null;
  let couponDiscountPaise = 0;
  if (coupon) {
    const check = validateCoupon(coupon, itemsSubtotalPaise, nowIso);
    if (check.valid) {
      couponCode = coupon.code;
      couponDiscountPaise = check.discountPaise;
    }
  }

  const isFreeDeliveryCoupon = couponCode === 'FREEDEL';
  const freeDeliveryGapPaise =
    isFreeDeliveryCoupon || itemsSubtotalPaise >= settings.freeDeliveryThresholdPaise
      ? 0
      : settings.freeDeliveryThresholdPaise - itemsSubtotalPaise;

  const deliveryFeePaise =
    lines.length === 0 || freeDeliveryGapPaise === 0 ? 0 : settings.deliveryFeePaise;

  const smallOrderGapPaise =
    lines.length === 0 || itemsSubtotalPaise >= settings.smallOrderThresholdPaise
      ? 0
      : settings.smallOrderThresholdPaise - itemsSubtotalPaise;

  const smallOrderFeePaise =
    lines.length === 0 || smallOrderGapPaise === 0 ? 0 : settings.smallOrderFeePaise;

  const taxableBase = Math.max(0, itemsSubtotalPaise - couponDiscountPaise);
  const taxPaise = Math.round((taxableBase * settings.taxRatePercent) / 100);

  const preWalletTotal = taxableBase + deliveryFeePaise + smallOrderFeePaise + taxPaise;
  const walletUsedPaise = applyWallet
    ? Math.min(Math.max(0, walletBalancePaise), preWalletTotal)
    : 0;

  const payableTotalPaise = Math.max(0, preWalletTotal - walletUsedPaise);

  return {
    mrpTotalPaise,
    itemsSubtotalPaise,
    itemSavingsPaise,
    couponCode,
    couponDiscountPaise,
    deliveryFeePaise,
    smallOrderFeePaise,
    platformFeePaise: 0,
    packagingFeePaise: 0,
    taxPaise,
    walletUsedPaise,
    payableTotalPaise,
    refundedPaise: 0,
    freeDeliveryGapPaise,
    smallOrderGapPaise,
  };
}
