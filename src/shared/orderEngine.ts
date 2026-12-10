import { calculateItemUnitPricePaise, calculateOrderBill, validateCoupon } from './pricing.ts';
import type {
  BusinessSettings,
  CartSelection,
  Category,
  Coupon,
  DietType,
  FoodItem,
  FoodSource,
  FulfilmentGroup,
  OrderItemSnapshot,
} from './types.ts';

export interface SearchFilters {
  categoryId?: string | null;
  dietType?: DietType | 'all';
  tag?: 'trending' | 'most-loved' | 'new' | 'under-199' | null;
  vegOnly?: boolean;
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 3;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

function fuzzyMatchesHaystack(query: string, haystack: string): boolean {
  if (haystack.includes(query)) return true;
  const qTokens = query.split(/\s+/).filter((t) => t.length >= 2);
  if (qTokens.length === 0) return true;
  const hTokens = haystack.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);

  return qTokens.every((qt) => {
    if (haystack.includes(qt)) return true;
    const maxDist = qt.length >= 5 ? 2 : qt.length >= 4 ? 1 : 0;
    if (maxDist === 0) return false;
    return hTokens.some((ht) => editDistance(qt, ht) <= maxDist);
  });
}

export function searchFoodCatalogue(
  items: FoodItem[],
  categories: Category[],
  query: string,
  filters: SearchFilters = {},
): FoodItem[] {
  const normalized = query.trim().toLowerCase();
  const categoryNameById = new Map(categories.map((c) => [c.id, c.name.toLowerCase()]));

  return items.filter((item) => {
    if (filters.categoryId && item.categoryId !== filters.categoryId) {
      return false;
    }
    if (filters.vegOnly && item.dietType !== 'veg') {
      return false;
    }
    if (filters.dietType && filters.dietType !== 'all' && item.dietType !== filters.dietType) {
      return false;
    }
    if (filters.tag === 'under-199' && item.pricePaise > 19900) {
      return false;
    }
    if (
      filters.tag &&
      filters.tag !== 'under-199' &&
      !item.tags.includes(filters.tag)
    ) {
      return false;
    }

    if (!normalized) {
      return true;
    }

    const catName = categoryNameById.get(item.categoryId) ?? '';
    const sourceName = (item.sourceName ?? '').toLowerCase();
    const combined = `${item.name} ${item.description} ${catName} from ${sourceName}`.toLowerCase();
    return fuzzyMatchesHaystack(normalized, combined);
  });
}

export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function checkServiceability(
  lat: number,
  lng: number,
  settings: BusinessSettings,
): { serviceable: boolean; distanceKm: number; maxRadiusKm: number } {
  const distanceKm = calculateDistanceKm(settings.hubLat, settings.hubLng, lat, lng);
  return {
    serviceable: distanceKm <= settings.maxDeliveryRadiusKm,
    distanceKm,
    maxRadiusKm: settings.maxDeliveryRadiusKm,
  };
}

export const MAX_ITEM_QUANTITY = 20;

export function buildMultiSourceOrderDraft(params: {
  selections: CartSelection[];
  catalogue: FoodItem[];
  sources: FoodSource[];
  coupon: Coupon | null;
  couponUsage?: { userRedemptions?: number; totalRedemptions?: number };
  applyWallet: boolean;
  walletBalancePaise: number;
  settings: BusinessSettings;
  deliveryLocation?: { lat: number; lng: number } | null;
  nowIso?: string;
}):
  | {
      ok: true;
      fulfilmentGroups: FulfilmentGroup[];
      bill: ReturnType<typeof calculateOrderBill>;
      estimatedMins: number;
    }
  | { ok: false; error: string } {
  const {
    selections,
    catalogue,
    sources,
    coupon,
    couponUsage,
    applyWallet,
    walletBalancePaise,
    settings,
    deliveryLocation,
    nowIso,
  } = params;

  if (!settings.kitchenOpen) {
    return {
      ok: false,
      error: `Easy Eats kitchens are currently closed (${settings.operatingHoursLabel}).`,
    };
  }

  if (!selections.length) {
    return { ok: false, error: 'Your cart is empty.' };
  }

  const itemMap = new Map(catalogue.map((item) => [item.id, item]));
  const sourceMap = new Map(sources.map((src) => [src.id, src]));

  const snapshots: OrderItemSnapshot[] = [];
  const billLines: { unitPricePaise: number; mrpUnitPaise: number; quantity: number }[] = [];
  let maxPrepMins = 12;

  for (const sel of selections) {
    if (!Number.isInteger(sel.quantity) || sel.quantity < 1 || sel.quantity > MAX_ITEM_QUANTITY) {
      return {
        ok: false,
        error: `Item quantity must be a whole number between 1 and ${MAX_ITEM_QUANTITY}.`,
      };
    }
    const item = itemMap.get(sel.foodItemId);
    if (!item) {
      return { ok: false, error: 'One of the items in your cart is no longer on the menu.' };
    }
    if (!item.available) {
      return {
        ok: false,
        error: `"${item.name}" is currently unavailable. Please remove it to proceed.`,
      };
    }

    if (item.sourceId) {
      const src = sourceMap.get(item.sourceId);
      if (src && !src.active) {
        return {
          ok: false,
          error: `"${src.name}" is currently closed. Please remove its items to proceed.`,
        };
      }
      if (src && deliveryLocation) {
        const radiusKm = src.serviceRadiusKm ?? settings.maxDeliveryRadiusKm;
        const distKm = calculateDistanceKm(src.lat, src.lng, deliveryLocation.lat, deliveryLocation.lng);
        if (distKm > radiusKm) {
          return {
            ok: false,
            error: `Selected address is ${distKm} km from ${src.name} (outside its ${radiusKm} km delivery radius).`,
          };
        }
      }
    }

    const { unitPricePaise, mrpUnitPaise, variantName, addOnNames } =
      calculateItemUnitPricePaise(item, sel.variantId, Array.isArray(sel.addOnIds) ? sel.addOnIds : []);

    maxPrepMins = Math.max(maxPrepMins, item.prepTimeMins);
    billLines.push({ unitPricePaise, mrpUnitPaise, quantity: sel.quantity });

    snapshots.push({
      id: `oi_${item.id}_${snapshots.length + 1}`,
      foodItemId: item.id,
      itemName: item.name,
      sourceId: item.sourceId,
      sourceName: item.sourceName,
      variantName,
      addOnNames,
      dietType: item.dietType,
      unitPricePaise,
      mrpPaise: mrpUnitPaise,
      quantity: sel.quantity,
      lineTotalPaise: unitPricePaise * sel.quantity,
      imageUrl: item.imageUrl,
    });
  }

  // Partition snapshots into source-based fulfilment groups
  const grouped = new Map<string, OrderItemSnapshot[]>();
  for (const snap of snapshots) {
    const key = snap.sourceId ?? '__EASY_EATS_HOUSE__';
    const list = grouped.get(key) ?? [];
    list.push(snap);
    grouped.set(key, list);
  }

  const fulfilmentGroups: FulfilmentGroup[] = [];
  let sequence = 1;
  for (const [key, items] of grouped.entries()) {
    const isHouse = key === '__EASY_EATS_HOUSE__';
    const src = isHouse ? null : sourceMap.get(key) ?? null;
    const sourceName = isHouse
      ? 'Easy Eats Kitchen'
      : src?.name ?? items[0].sourceName ?? 'Partner Kitchen';
    const pickupAddress = isHouse
      ? 'Easy Eats Kitchen, Ring Road, Manendragarh'
      : src?.pickupAddress ?? 'Partner Pickup Point, Manendragarh';

    fulfilmentGroups.push({
      id: `fg_${sequence}_${key.replace(/[^a-zA-Z0-9]/g, '').toLowerCase()}`,
      sequence,
      sourceId: isHouse ? null : key,
      sourceName,
      pickupAddress,
      status: 'PENDING',
      items,
      subtotalPaise: items.reduce((sum, i) => sum + i.lineTotalPaise, 0),
    });
    sequence += 1;
  }

  // Enforce explicit coupon validation when a coupon object is passed with usage counts
  let effectiveCoupon = coupon;
  if (coupon && couponUsage) {
    const subtotalPaise = billLines.reduce((sum, l) => sum + l.unitPricePaise * l.quantity, 0);
    const check = validateCoupon(coupon, subtotalPaise, nowIso, couponUsage);
    if (!check.valid) {
      return { ok: false, error: check.reason ?? 'Coupon cannot be applied.' };
    }
    effectiveCoupon = coupon;
  }

  const bill = calculateOrderBill({
    lines: billLines,
    coupon: effectiveCoupon,
    applyWallet,
    walletBalancePaise,
    settings,
    nowIso,
  });

  // Each extra kitchen adds ~4 mins coordination buffer
  const estimatedMins = maxPrepMins + 8 + Math.max(0, fulfilmentGroups.length - 1) * 4;

  return {
    ok: true,
    fulfilmentGroups,
    bill,
    estimatedMins,
  };
}
