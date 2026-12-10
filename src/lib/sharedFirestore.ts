import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  logFirestoreSubscriptionError,
  OperationType,
} from './firebase';
import { createSeedData } from '../shared/seedData';
import { resolveCategoryImageUrl } from '../components/DishVisual';
import type {
  AppNotification,
  BusinessSettings,
  Category,
  Coupon,
  DietType,
  FoodAddOn,
  FoodItem,
  FoodVariant,
  ManualVerificationStatus,
  OrderItemSnapshot,
  OrderStatus,
  OrderReview,
  ParentOrder,
  PaymentMethod,
  PopupCampaign,
  ReferralRecord,
  ReferralTrackingStatus,
  UserAddress,
} from '../shared/types';

function toIsoString(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return new Date().toISOString();
}

function readPositiveNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return null;
}

function resolvePricePaise(data: DocumentData): number {
  const selling = readPositiveNumber(data.sellingPricePaise);
  if (selling !== null && selling > 0) return Math.round(selling);
  const pricePaise = readPositiveNumber(data.pricePaise);
  if (pricePaise !== null && pricePaise > 0) return Math.round(pricePaise);
  const sellingPrice = readPositiveNumber(data.sellingPrice);
  if (sellingPrice !== null && sellingPrice > 0) return Math.round(sellingPrice * 100);
  const price = readPositiveNumber(data.price);
  if (price !== null && price > 0) return Math.round(price * 100);
  return 0;
}

function resolveMrpPaise(data: DocumentData, pricePaise: number): number | null {
  const mrpPaise = readPositiveNumber(data.mrpPaise);
  if (mrpPaise !== null && mrpPaise > pricePaise) return Math.round(mrpPaise);
  const mrp = readPositiveNumber(data.mrp);
  if (mrp !== null && Math.round(mrp * 100) > pricePaise) return Math.round(mrp * 100);
  return null;
}

function resolveDietType(data: DocumentData): DietType {
  if (data.dietType === 'veg' || data.dietType === 'non-veg' || data.dietType === 'egg') {
    return data.dietType;
  }
  if (typeof data.isVeg === 'boolean') {
    return data.isVeg ? 'veg' : 'non-veg';
  }
  if (typeof data.veg === 'boolean') {
    return data.veg ? 'veg' : 'non-veg';
  }
  return 'veg';
}

function normalizeOrderStatus(raw: unknown): OrderStatus {
  const val = String(raw || 'PLACED').toUpperCase();
  const allowed: OrderStatus[] = [
    'PENDING_PAYMENT',
    'PLACED',
    'PENDING',
    'CONFIRMED',
    'PREPARING',
    'OUT_FOR_DELIVERY',
    'DELIVERED',
    'CANCELLED',
  ];
  if (allowed.includes(val as OrderStatus)) {
    return val as OrderStatus;
  }
  if (val === 'ACCEPTED') return 'CONFIRMED';
  if (val === 'PICKED_UP' || val === 'ON_THE_WAY') return 'OUT_FOR_DELIVERY';
  if (val === 'COMPLETED') return 'DELIVERED';
  return 'PLACED';
}

export function subscribeLiveCategories(
  onData: (categories: Category[]) => void,
): () => void {
  const q = query(collection(db, 'categories'), where('active', '==', true));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: Category[] = snapshot.docs.map((docSnap, idx) => {
        const d = docSnap.data();
        const name = String(d.name || d.title || 'Category').trim();
        const slug =
          typeof d.slug === 'string' && d.slug.trim()
            ? d.slug.trim()
            : name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const sortOrder = readPositiveNumber(d.sortOrder ?? d.order) ?? idx + 1;
        return {
          id: docSnap.id,
          name,
          slug,
          sortOrder,
          active: d.active !== false,
          iconKey: typeof d.iconKey === 'string' && d.iconKey ? d.iconKey : 'utensils',
          imageUrl: resolveCategoryImageUrl(
            docSnap.id,
            name,
            typeof d.imageUrl === 'string' && d.imageUrl.trim()
              ? d.imageUrl.trim()
              : typeof d.image === 'string' && d.image.trim()
                ? d.image.trim()
                : undefined,
          ),
        };
      });
      items.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
      onData(items);
    },
    (error) => {
      logFirestoreSubscriptionError(error, OperationType.LIST, 'categories');
    },
  );
}

export function subscribeLiveProducts(
  onData: (products: FoodItem[]) => void,
): () => void {
  const q = query(collection(db, 'products'), where('isAvailable', '==', true));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: FoodItem[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const pricePaise = resolvePricePaise(d);
        const mrpPaise = resolveMrpPaise(d, pricePaise);
        const rawTags = Array.isArray(d.tags) ? d.tags : [];
        const tags = rawTags.filter(
          (t): t is 'trending' | 'most-loved' | 'new' =>
            t === 'trending' || t === 'most-loved' || t === 'new',
        );
        if (d.isTrending && !tags.includes('trending')) tags.push('trending');
        if (d.isBestseller && !tags.includes('most-loved')) tags.push('most-loved');

        const variants: FoodVariant[] = Array.isArray(d.variants)
          ? d.variants
              .filter((v): v is Record<string, unknown> => Boolean(v) && typeof v === 'object')
              .map((v, idx) => ({
                id: String(v.id || `var_${idx}`),
                name: String(v.name || 'Regular'),
                priceDeltaPaise:
                  readPositiveNumber(v.priceDeltaPaise) ??
                  (readPositiveNumber(v.priceDelta) !== null
                    ? Math.round(Number(v.priceDelta) * 100)
                    : 0),
              }))
          : [];

        const addOns: FoodAddOn[] = Array.isArray(d.addOns)
          ? d.addOns
              .filter((a): a is Record<string, unknown> => Boolean(a) && typeof a === 'object')
              .map((a, idx) => ({
                id: String(a.id || `addon_${idx}`),
                name: String(a.name || 'Extra'),
                pricePaise:
                  readPositiveNumber(a.pricePaise) ??
                  (readPositiveNumber(a.price) !== null ? Math.round(Number(a.price) * 100) : 0),
                dietType: resolveDietType(a),
              }))
          : [];

        const rawNutrition =
          d.nutrition && typeof d.nutrition === 'object' && !Array.isArray(d.nutrition)
            ? Object.fromEntries(
                Object.entries(d.nutrition as Record<string, unknown>).filter(
                  ([, v]) =>
                    (typeof v === 'string' && v.trim() !== '') ||
                    (typeof v === 'number' && Number.isFinite(v)),
                ) as Array<[string, string | number]>,
              )
            : typeof d.nutrition === 'string' && d.nutrition.trim()
              ? d.nutrition.trim()
              : null;

        const rawIngredients = Array.isArray(d.ingredients)
          ? d.ingredients.map((x) => String(x).trim()).filter(Boolean)
          : typeof d.ingredients === 'string' && d.ingredients.trim()
            ? d.ingredients.trim()
            : null;

        const rawAllergens = Array.isArray(d.allergens)
          ? d.allergens.map((x) => String(x).trim()).filter(Boolean)
          : typeof d.allergens === 'string' && d.allergens.trim()
            ? d.allergens.trim()
            : null;

        const rawProtein =
          typeof d.protein === 'string' && d.protein.trim()
            ? d.protein.trim()
            : typeof d.protein === 'number' && Number.isFinite(d.protein) && d.protein > 0
              ? `${d.protein}g protein`
              : null;

        return {
          id: docSnap.id,
          name: String(d.name || d.title || 'Dish').trim(),
          subtitle:
            typeof d.subtitle === 'string' && d.subtitle.trim() ? d.subtitle.trim() : null,
          description: String(d.description || '').trim(),
          categoryId: String(d.categoryId || d.category || 'cat_snacks'),
          categoryName:
            typeof d.categoryName === 'string' && d.categoryName.trim()
              ? d.categoryName.trim()
              : typeof d.category === 'string' && d.category.trim()
                ? d.category.trim()
                : null,
          sourceId: typeof d.sourceId === 'string' ? d.sourceId : null,
          sourceName:
            typeof d.sourceName === 'string'
              ? d.sourceName
              : typeof d.kitchenName === 'string'
                ? d.kitchenName
                : 'Easy Eats Kitchen',
          imageUrl:
            typeof d.imageUrl === 'string' && d.imageUrl.trim()
              ? d.imageUrl.trim()
              : typeof d.image === 'string' && d.image.trim()
                ? d.image.trim()
                : null,
          pricePaise,
          mrpPaise,
          dietType: resolveDietType(d),
          servingLabel: String(d.servingLabel || d.serves || d.unit || '').trim(),
          prepTimeMins: readPositiveNumber(d.prepTimeMins ?? d.prepTime) ?? 15,
          available: d.isAvailable !== false,
          tags,
          variants,
          addOns,
          protein: rawProtein,
          ingredients: rawIngredients,
          nutrition:
            rawNutrition && typeof rawNutrition === 'object' && Object.keys(rawNutrition).length === 0
              ? null
              : rawNutrition,
          allergens: rawAllergens,
        };
      });
      onData(items);
    },
    (error) => {
      logFirestoreSubscriptionError(error, OperationType.LIST, 'products');
    },
  );
}

export function subscribeLiveCoupons(
  onData: (coupons: Coupon[]) => void,
): () => void {
  const q = query(collection(db, 'coupons'), where('active', '==', true));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: Coupon[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const rawType = String(d.discountType || d.type || 'FLAT').toUpperCase();
        const discountType: 'FLAT' | 'PERCENT' =
          rawType.includes('PERCENT') || rawType === 'PERCENTAGE' ? 'PERCENT' : 'FLAT';

        let discountValue = 0;
        if (discountType === 'PERCENT') {
          discountValue = readPositiveNumber(d.discountValue ?? d.percent ?? d.value) ?? 10;
        } else {
          const valPaise = readPositiveNumber(d.discountValuePaise ?? d.discountPaise);
          if (valPaise !== null) {
            discountValue = Math.round(valPaise);
          } else {
            const rawVal = readPositiveNumber(d.discountValue ?? d.value ?? d.flatDiscount) ?? 0;
            discountValue = rawVal >= 500 ? Math.round(rawVal) : Math.round(rawVal * 100);
          }
        }

        const maxDiscountPaise =
          readPositiveNumber(d.maxDiscountPaise) ??
          (readPositiveNumber(d.maxDiscount) !== null
            ? Math.round(Number(d.maxDiscount) * 100)
            : null);

        const minOrderPaise =
          readPositiveNumber(d.minOrderPaise) ??
          (readPositiveNumber(d.minOrder ?? d.minOrderAmount) !== null
            ? Math.round(Number(d.minOrder ?? d.minOrderAmount) * 100)
            : 0);

        return {
          id: docSnap.id,
          code: String(d.code || docSnap.id).toUpperCase().trim(),
          title: String(d.title || `${String(d.code || 'OFFER').toUpperCase()} Offer`),
          description: String(d.description || 'Special Easy Eats discount'),
          discountType,
          discountValue,
          maxDiscountPaise,
          minOrderPaise,
          perUserLimit: readPositiveNumber(d.perUserLimit),
          totalLimit: readPositiveNumber(d.totalLimit),
          active: d.active !== false,
          expiresAt: d.expiresAt
            ? toIsoString(d.expiresAt)
            : new Date(Date.now() + 90 * 86400_000).toISOString(),
        };
      });
      onData(items);
    },
    (error) => {
      logFirestoreSubscriptionError(error, OperationType.LIST, 'coupons');
    },
  );
}

export function subscribePopupCampaigns(
  onData: (campaigns: PopupCampaign[]) => void,
): () => void {
  const q = query(collection(db, 'popup_campaigns'), where('active', '==', true));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: PopupCampaign[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          title: String(d.title || 'Special Offer'),
          message: String(d.message || d.description || d.subtitle || ''),
          imageUrl:
            typeof d.imageUrl === 'string' && d.imageUrl.trim()
              ? d.imageUrl.trim()
              : typeof d.image === 'string' && d.image.trim()
                ? d.image.trim()
                : null,
          couponCode:
            typeof d.couponCode === 'string' && d.couponCode.trim()
              ? d.couponCode.trim().toUpperCase()
              : null,
          ctaLabel: typeof d.ctaLabel === 'string' && d.ctaLabel.trim() ? d.ctaLabel.trim() : null,
          active: d.active !== false,
          createdAt: d.createdAt ? toIsoString(d.createdAt) : undefined,
        };
      });
      items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onData(items);
    },
    (error) => {
      logFirestoreSubscriptionError(error, OperationType.LIST, 'popup_campaigns');
    },
  );
}

export interface RestaurantSettingsPatch {
  restaurantOpen: boolean;
  operatingHoursLabel?: string;
  deliveryFeePaise?: number;
  freeDeliveryThresholdPaise?: number;
  smallOrderFeePaise?: number;
  taxRatePercent?: number;
}

export function subscribeRestaurantSettings(
  onData: (patch: RestaurantSettingsPatch) => void,
): () => void {
  return onSnapshot(
    doc(db, 'settings', 'restaurant'),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      const restaurantOpen =
        typeof d.restaurantOpen === 'boolean'
          ? d.restaurantOpen
          : typeof d.kitchenOpen === 'boolean'
            ? d.kitchenOpen
            : true;
      const patch: RestaurantSettingsPatch = { restaurantOpen };
      if (typeof d.operatingHoursLabel === 'string' && d.operatingHoursLabel.trim()) {
        patch.operatingHoursLabel = d.operatingHoursLabel.trim();
      }
      const deliveryFeePaise = readPositiveNumber(d.deliveryFeePaise);
      if (deliveryFeePaise !== null) patch.deliveryFeePaise = Math.round(deliveryFeePaise);
      const freeThreshold = readPositiveNumber(d.freeDeliveryThresholdPaise);
      if (freeThreshold !== null) patch.freeDeliveryThresholdPaise = Math.round(freeThreshold);
      const smallOrderFee = readPositiveNumber(d.smallOrderFeePaise);
      if (smallOrderFee !== null) patch.smallOrderFeePaise = Math.round(smallOrderFee);
      const taxRate = readPositiveNumber(d.taxRatePercent);
      if (taxRate !== null) patch.taxRatePercent = taxRate;
      onData(patch);
    },
    (error) => {
      logFirestoreSubscriptionError(error, OperationType.GET, 'settings/restaurant');
    },
  );
}

export function applyRestaurantSettingsPatch(
  base: BusinessSettings,
  patch: RestaurantSettingsPatch | null,
): BusinessSettings {
  if (!patch) return base;
  return {
    ...base,
    kitchenOpen: patch.restaurantOpen,
    operatingHoursLabel: patch.operatingHoursLabel ?? base.operatingHoursLabel,
    deliveryFeePaise: patch.deliveryFeePaise ?? base.deliveryFeePaise,
    freeDeliveryThresholdPaise: patch.freeDeliveryThresholdPaise ?? base.freeDeliveryThresholdPaise,
    smallOrderFeePaise: patch.smallOrderFeePaise ?? base.smallOrderFeePaise,
    taxRatePercent: patch.taxRatePercent ?? base.taxRatePercent,
  };
}

export interface CreateSharedOrderInput {
  uid: string;
  customerName: string;
  customerPhone: string;
  address: string;
  addressObj: UserAddress;
  lat: number;
  lng: number;
  items: Array<{
    productId: string;
    name: string;
    qty: number;
    unitPricePaise: number;
    sourceName?: string | null;
    variantName?: string | null;
    addOnNames?: string[];
  }>;
  paymentMethod: 'online' | 'cod';
  uiPaymentMethod: PaymentMethod;
  paid: boolean;
  subtotalPaise: number;
  discountPaise: number;
  deliveryPaise: number;
  taxPaise?: number;
  walletUsedPaise?: number;
  totalPaise: number;
  couponCode?: string | null;
  instructions?: string;
  status?: OrderStatus;
  manualVerificationStatus?: ManualVerificationStatus | null;
  utrNumber?: string | null;
  paymentScreenshotUrl?: string | null;
  paymentSubmittedAt?: string | null;
}

export async function createSharedOrder(
  input: CreateSharedOrderInput,
): Promise<{ orderId: string; orderNumber: string }> {
  const orderRef = doc(collection(db, 'orders'));
  const orderNumber = `EE-${String(Date.now()).slice(-6)}`;

  const payload: Record<string, unknown> = {
    userId: input.uid,
    orderNumber,
    customerName: input.customerName.trim().slice(0, 80) || 'Easy Eats Customer',
    customerPhone: input.customerPhone.trim().slice(0, 20),
    address: input.address.trim().slice(0, 300),
    addressLabel: input.addressObj.label,
    area: input.addressObj.area,
    city: input.addressObj.city,
    pincode: input.addressObj.pincode,
    lat: input.lat,
    lng: input.lng,
    items: input.items.map((it) => ({
      productId: it.productId,
      name: it.name,
      qty: it.qty,
      unitPricePaise: Math.round(it.unitPricePaise),
    })),
    paymentMethod: input.paymentMethod,
    uiPaymentMethod: input.uiPaymentMethod,
    paid: input.paid,
    paymentStatus: input.paid
      ? 'PAID'
      : input.paymentMethod === 'cod'
        ? 'COD_PENDING'
        : 'PENDING',
    subtotalPaise: Math.round(input.subtotalPaise),
    discountPaise: Math.round(input.discountPaise),
    deliveryPaise: Math.round(input.deliveryPaise),
    taxPaise: Math.round(input.taxPaise ?? 0),
    walletUsedPaise: Math.round(input.walletUsedPaise ?? 0),
    totalPaise: Math.round(input.totalPaise),
    couponCode: input.couponCode ?? null,
    instructions: (input.instructions ?? '').trim().slice(0, 300),
    status: input.status ?? 'PLACED',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.manualVerificationStatus) {
    payload.manualVerificationStatus = input.manualVerificationStatus;
  }
  if (input.utrNumber) {
    payload.utrNumber = input.utrNumber.trim().toUpperCase().slice(0, 40);
  }
  if (input.paymentScreenshotUrl) {
    payload.paymentScreenshotUrl = input.paymentScreenshotUrl;
  }
  if (input.paymentSubmittedAt) {
    payload.paymentSubmittedAt = input.paymentSubmittedAt;
  }

  try {
    await setDoc(orderRef, payload);
    return { orderId: orderRef.id, orderNumber };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `orders/${orderRef.id}`);
  }
}

export async function savePaymentRecord(input: {
  paymentId?: string;
  orderId: string;
  uid: string;
  amountPaise: number;
  method?: string;
  status?: string;
  utrNumber?: string;
  screenshotUrl?: string;
  gateway?: string;
}): Promise<string> {
  const paymentId =
    input.paymentId || `pay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `payments/${paymentId}`;
  try {
    await setDoc(doc(db, 'payments', paymentId), {
      orderId: input.orderId,
      userId: input.uid,
      amountPaise: Math.round(input.amountPaise),
      method: input.method || 'online',
      gateway: input.gateway || 'MANUAL_UPI',
      status: input.status || 'CAPTURED',
      ...(input.utrNumber ? { utrNumber: input.utrNumber } : {}),
      ...(input.screenshotUrl ? { screenshotUrl: input.screenshotUrl } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return paymentId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

function isPermissionDeniedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code ?? '') : '';
  const msg = 'message' in error ? String((error as { message?: unknown }).message ?? '') : '';
  return (
    code === 'permission-denied' ||
    code === 'PERMISSION_DENIED' ||
    msg.includes('Missing or insufficient permissions')
  );
}

export async function cancelSharedOrder(
  orderId: string,
): Promise<{ cancelled: boolean; adminManaged?: boolean }> {
  const orderRef = doc(db, 'orders', orderId);
  try {
    await updateDoc(orderRef, {
      status: 'CANCELLED',
      updatedAt: serverTimestamp(),
    });
    return { cancelled: true };
  } catch (firstError) {
    if (!isPermissionDeniedError(firstError)) {
      throw new Error('Could not cancel order right now. Please check your connection and try again.');
    }
    try {
      await updateDoc(orderRef, {
        status: 'CANCELLED',
      });
      return { cancelled: true };
    } catch (secondError) {
      if (isPermissionDeniedError(secondError)) {
        // Unified Admin rules restrict updates on top-level orders/{orderId} to Admin/Rider roles
        return { cancelled: false, adminManaged: true };
      }
      throw new Error('Could not cancel order right now. Please check your connection and try again.');
    }
  }
}

function mapFirestoreOrderToParentOrder(id: string, d: DocumentData): ParentOrder {
  const createdAt = toIsoString(d.createdAt);
  const updatedAt = d.updatedAt ? toIsoString(d.updatedAt) : createdAt;
  const status = normalizeOrderStatus(d.status);

  const rawItems = Array.isArray(d.items) ? d.items : [];
  const snapshots: OrderItemSnapshot[] = rawItems.map((it: Record<string, unknown>, idx: number) => {
    const qty = readPositiveNumber(it.qty ?? it.quantity) ?? 1;
    const unitPricePaise =
      readPositiveNumber(it.unitPricePaise) ??
      (readPositiveNumber(it.price) !== null ? Math.round(Number(it.price) * 100) : 0);
    return {
      id: `${id}_item_${idx}`,
      foodItemId: String(it.productId || it.foodItemId || `prod_${idx}`),
      itemName: String(it.name || it.itemName || 'Dish'),
      sourceId: null,
      sourceName: typeof it.sourceName === 'string' ? it.sourceName : 'Easy Eats Kitchen',
      variantName: typeof it.variantName === 'string' ? it.variantName : null,
      addOnNames: Array.isArray(it.addOnNames) ? it.addOnNames.map(String) : [],
      dietType: 'veg',
      unitPricePaise: Math.round(unitPricePaise),
      mrpPaise: Math.round(unitPricePaise),
      quantity: qty,
      lineTotalPaise: Math.round(unitPricePaise * qty),
      imageUrl: null,
    };
  });

  const subtotalPaise =
    readPositiveNumber(d.subtotalPaise) ??
    snapshots.reduce((sum, s) => sum + s.lineTotalPaise, 0);
  const discountPaise = readPositiveNumber(d.discountPaise) ?? 0;
  const deliveryPaise = readPositiveNumber(d.deliveryPaise) ?? 0;
  const taxPaise = readPositiveNumber(d.taxPaise) ?? 0;
  const walletUsedPaise = readPositiveNumber(d.walletUsedPaise) ?? 0;
  const totalPaise =
    readPositiveNumber(d.totalPaise) ??
    Math.max(0, subtotalPaise - discountPaise + deliveryPaise + taxPaise - walletUsedPaise);

  const rawPaymentMethod = String(d.uiPaymentMethod || d.paymentMethod || 'cod').toUpperCase();
  const paymentMethod: PaymentMethod =
    rawPaymentMethod === 'UPI' || rawPaymentMethod === 'ONLINE'
      ? 'UPI'
      : rawPaymentMethod === 'CARD'
        ? 'CARD'
        : rawPaymentMethod === 'WALLET'
          ? 'WALLET'
          : 'COD';

  const paid = Boolean(d.paid);
  const rawManualStatus =
    typeof d.manualVerificationStatus === 'string'
      ? d.manualVerificationStatus.toUpperCase()
      : null;
  const manualVerificationStatus: ManualVerificationStatus | undefined =
    rawManualStatus === 'PENDING_VERIFICATION' ||
    rawManualStatus === 'SUCCESS' ||
    rawManualStatus === 'FAILED'
      ? (rawManualStatus as ManualVerificationStatus)
      : undefined;

  const utrNumber =
    typeof d.utrNumber === 'string' && d.utrNumber.trim() ? d.utrNumber.trim() : undefined;
  const paymentScreenshotUrl =
    typeof d.paymentScreenshotUrl === 'string' && d.paymentScreenshotUrl.trim()
      ? d.paymentScreenshotUrl.trim()
      : undefined;
  const paymentSubmittedAt = d.paymentSubmittedAt ? toIsoString(d.paymentSubmittedAt) : undefined;
  const paymentVerifiedAt = d.paymentVerifiedAt ? toIsoString(d.paymentVerifiedAt) : undefined;
  const paymentVerifiedBy =
    typeof d.paymentVerifiedBy === 'string' && d.paymentVerifiedBy.trim()
      ? d.paymentVerifiedBy.trim()
      : undefined;
  const paymentVerificationNote =
    typeof d.paymentVerificationNote === 'string' && d.paymentVerificationNote.trim()
      ? d.paymentVerificationNote.trim()
      : undefined;

  const rawPaymentStatus =
    typeof d.paymentStatus === 'string' ? d.paymentStatus.toUpperCase() : null;
  const paymentStatus: ParentOrder['paymentStatus'] =
    rawPaymentStatus === 'FAILED' || manualVerificationStatus === 'FAILED'
      ? 'FAILED'
      : paid || manualVerificationStatus === 'SUCCESS' || rawPaymentStatus === 'PAID'
        ? 'PAID'
        : paymentMethod === 'COD'
          ? 'COD_PENDING'
          : 'PENDING';

  const lat = typeof d.lat === 'number' ? d.lat : 23.2065;
  const lng = typeof d.lng === 'number' ? d.lng : 82.1972;
  const addressStr = typeof d.address === 'string' && d.address.trim() ? d.address.trim() : 'Manendragarh';

  const statusHistory = Array.isArray(d.statusHistory) && d.statusHistory.length > 0
    ? d.statusHistory.map((ev: Record<string, unknown>, idx: number) => ({
        id: String(ev.id || `${id}_ev_${idx}`),
        status: String(ev.status || status),
        note: String(ev.note || `Order ${status.toLowerCase().replace(/_/g, ' ')}`),
        actorRole: 'system' as const,
        actorName: String(ev.actorName || 'Easy Eats'),
        timestamp: toIsoString(ev.timestamp || updatedAt),
      }))
    : [
        {
          id: `${id}_created`,
          status: status === 'PENDING_PAYMENT' ? 'PENDING_PAYMENT' : 'PLACED',
          note:
            status === 'PENDING_PAYMENT'
              ? `UPI payment proof submitted${utrNumber ? ` (UTR: ${utrNumber})` : ''} — manual recheck pending`
              : 'Order placed with Easy Eats',
          actorRole: 'customer' as const,
          actorName: String(d.customerName || 'Customer'),
          timestamp: createdAt,
        },
        ...(status !== 'PLACED' && status !== 'PENDING' && status !== 'PENDING_PAYMENT'
          ? [
              {
                id: `${id}_current`,
                status,
                note:
                  status === 'CONFIRMED'
                    ? manualVerificationStatus === 'SUCCESS'
                      ? 'Manual UPI payment verified — order confirmed'
                      : 'Order confirmed by restaurant'
                    : status === 'PREPARING'
                      ? 'Kitchen is preparing your meal'
                      : status === 'OUT_FOR_DELIVERY'
                        ? d.riderName
                          ? `${d.riderName} picked up your order and is on the way`
                          : 'Rider is out for delivery'
                        : status === 'DELIVERED'
                          ? 'Order delivered — enjoy your meal!'
                          : status === 'CANCELLED'
                            ? String(d.cancellationReason || 'Order cancelled')
                            : `Status updated to ${status}`,
                actorRole: 'system' as const,
                actorName: typeof d.riderName === 'string' ? d.riderName : 'Easy Eats',
                timestamp: updatedAt,
              },
            ]
          : []),
      ];

  return {
    id,
    orderNumber:
      typeof d.orderNumber === 'string' && d.orderNumber.trim()
        ? d.orderNumber.trim()
        : `EE-${id.slice(0, 6).toUpperCase()}`,
    customerId: String(d.userId || ''),
    customerName: String(d.customerName || 'Easy Eats Customer'),
    customerPhoneMasked: String(d.customerPhone || ''),
    deliveryAddress: {
      id: `addr_${id}`,
      label: typeof d.addressLabel === 'string' && d.addressLabel ? d.addressLabel : 'Delivery',
      line1: addressStr,
      area: typeof d.area === 'string' && d.area ? d.area : 'Manendragarh',
      city: typeof d.city === 'string' && d.city ? d.city : 'Manendragarh',
      pincode: typeof d.pincode === 'string' && d.pincode ? d.pincode : '497442',
      lat,
      lng,
      distanceKm: 0.5,
      isDefault: true,
    },
    instructions: typeof d.instructions === 'string' ? d.instructions : '',
    paymentMethod,
    paymentStatus,
    manualVerificationStatus,
    utrNumber,
    paymentScreenshotUrl,
    paymentSubmittedAt,
    paymentVerifiedAt,
    paymentVerifiedBy,
    paymentVerificationNote,
    status,
    paid,
    riderId: typeof d.riderId === 'string' ? d.riderId : null,
    riderName: typeof d.riderName === 'string' && d.riderName.trim() ? d.riderName.trim() : null,
    riderPhone: typeof d.riderPhone === 'string' && d.riderPhone.trim() ? d.riderPhone.trim() : null,
    riderLat: typeof d.riderLat === 'number' && Number.isFinite(d.riderLat) ? d.riderLat : null,
    riderLng: typeof d.riderLng === 'number' && Number.isFinite(d.riderLng) ? d.riderLng : null,
    fulfilmentGroups: [
      {
        id: `${id}_grp_1`,
        sequence: 1,
        sourceId: null,
        sourceName: 'Easy Eats Kitchen Network',
        pickupAddress: 'Ring Road Hub, Manendragarh',
        status:
          status === 'OUT_FOR_DELIVERY' || status === 'DELIVERED'
            ? 'READY'
            : status === 'PREPARING'
              ? 'PREPARING'
              : 'PENDING',
        items: snapshots,
        subtotalPaise,
      },
    ],
    bill: {
      mrpTotalPaise: subtotalPaise,
      itemsSubtotalPaise: subtotalPaise,
      itemSavingsPaise: 0,
      couponCode: typeof d.couponCode === 'string' ? d.couponCode : null,
      couponDiscountPaise: discountPaise,
      deliveryFeePaise: deliveryPaise,
      smallOrderFeePaise: 0,
      platformFeePaise: 0,
      packagingFeePaise: 0,
      taxPaise,
      walletUsedPaise,
      payableTotalPaise: totalPaise,
      refundedPaise: 0,
    },
    estimatedMins: readPositiveNumber(d.estimatedMins) ?? 20,
    cancellationReason: typeof d.cancellationReason === 'string' ? d.cancellationReason : undefined,
    createdAt,
    updatedAt,
    statusHistory,
  };
}

export function subscribeUserOrders(
  uid: string,
  onData: (orders: ParentOrder[]) => void,
): () => void {
  const q = query(collection(db, 'orders'), where('userId', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const orders = snapshot.docs.map((docSnap) =>
        mapFirestoreOrderToParentOrder(docSnap.id, docSnap.data()),
      );
      orders.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      onData(orders);
    },
    (error) => {
      logFirestoreSubscriptionError(error, OperationType.LIST, 'orders');
    },
  );
}

export function subscribeAdminOrders(
  onData: (orders: ParentOrder[]) => void,
  onPermissionDenied?: () => void,
): () => void {
  const q = query(collection(db, 'orders'), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const orders = snapshot.docs.map((docSnap) =>
        mapFirestoreOrderToParentOrder(docSnap.id, docSnap.data()),
      );
      orders.sort((a, b) => {
        const aPending = a.manualVerificationStatus === 'PENDING_VERIFICATION' ? 0 : 1;
        const bPending = b.manualVerificationStatus === 'PENDING_VERIFICATION' ? 0 : 1;
        if (aPending !== bPending) return aPending - bPending;
        return Date.parse(b.createdAt) - Date.parse(a.createdAt);
      });
      onData(orders);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        onPermissionDenied?.();
        return;
      }
      logFirestoreSubscriptionError(error, OperationType.LIST, 'orders');
    },
  );
}

export async function reviewSharedOrderPayment(input: {
  orderId: string;
  customerId: string;
  orderNumber: string;
  decision: 'SUCCESS' | 'FAILED';
  adminEmail: string;
  note?: string;
}): Promise<void> {
  const verifiedAt = new Date().toISOString();
  const cleanNote = input.note?.trim().slice(0, 240) || '';
  const orderRef = doc(db, 'orders', input.orderId);

  const updatePayload: Record<string, unknown> =
    input.decision === 'SUCCESS'
      ? {
          paid: true,
          paymentStatus: 'PAID',
          manualVerificationStatus: 'SUCCESS',
          status: 'CONFIRMED',
          paymentVerifiedAt: verifiedAt,
          paymentVerifiedBy: input.adminEmail,
          paymentVerificationNote: cleanNote || null,
          updatedAt: serverTimestamp(),
        }
      : {
          paid: false,
          paymentStatus: 'FAILED',
          manualVerificationStatus: 'FAILED',
          status: 'CANCELLED',
          cancellationReason: cleanNote || 'Manual UPI payment verification failed',
          paymentVerifiedAt: verifiedAt,
          paymentVerifiedBy: input.adminEmail,
          paymentVerificationNote: cleanNote || null,
          updatedAt: serverTimestamp(),
        };

  try {
    await updateDoc(orderRef, updatePayload);
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      throw new Error(
        'Admin Firestore permission required to update this order. Sign in as the verified Admin account.',
      );
    }
    handleFirestoreError(error, OperationType.UPDATE, `orders/${input.orderId}`);
  }

  try {
    const paySnap = await getDocs(
      query(collection(db, 'payments'), where('orderId', '==', input.orderId)),
    );
    await Promise.all(
      paySnap.docs.map((pDoc) =>
        updateDoc(doc(db, 'payments', pDoc.id), {
          status: input.decision === 'SUCCESS' ? 'CAPTURED' : 'FAILED',
          updatedAt: serverTimestamp(),
        }),
      ),
    );
  } catch {
    /* non-fatal if payment doc query is restricted */
  }

  if (input.customerId) {
    try {
      await addDoc(collection(db, 'notifications'), {
        title:
          input.decision === 'SUCCESS'
            ? `Payment Verified · ${input.orderNumber}`
            : `Payment Failed · ${input.orderNumber}`,
        body:
          input.decision === 'SUCCESS'
            ? 'Your UPI payment was verified and your order is now confirmed!'
            : cleanNote || 'Your UPI payment could not be verified, so the order was cancelled.',
        audience: 'customer',
        targetUserId: input.customerId,
        type: 'payment_verification',
        orderId: input.orderId,
        createdAt: serverTimestamp(),
      });
    } catch {
      /* non-fatal notification failure */
    }
  }
}

export async function submitOrderReview(input: {
  orderId: string;
  uid: string;
  customerName: string;
  rating: number;
  comment: string;
}): Promise<string> {
  const rating = Math.min(5, Math.max(1, Math.round(input.rating)));
  const comment = input.comment.trim().slice(0, 500);
  try {
    const docRef = await addDoc(collection(db, 'reviews'), {
      orderId: input.orderId,
      userId: input.uid,
      customerName: input.customerName.trim().slice(0, 80) || 'Easy Eats Customer',
      rating,
      comment,
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'reviews');
  }
}

export function subscribeUserReviews(
  uid: string,
  onData: (reviews: OrderReview[]) => void,
): () => void {
  const q = query(collection(db, 'reviews'), where('userId', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const reviews: OrderReview[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          orderId: String(d.orderId || ''),
          userId: String(d.userId || uid),
          customerName: String(d.customerName || 'Easy Eats Customer'),
          rating: readPositiveNumber(d.rating) ?? 5,
          comment: String(d.comment || ''),
          createdAt: toIsoString(d.createdAt),
        };
      });
      reviews.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      onData(reviews);
    },
    (error) => {
      logFirestoreSubscriptionError(error, OperationType.LIST, 'reviews');
    },
  );
}

export function subscribeNotifications(
  uid: string | null,
  onData: (notifications: AppNotification[]) => void,
): () => void {
  const audienceMap = new Map<string, AppNotification>();
  const userMap = new Map<string, AppNotification>();

  const emitMerged = () => {
    const merged = new Map<string, AppNotification>();
    for (const [k, v] of audienceMap) merged.set(k, v);
    for (const [k, v] of userMap) merged.set(k, v);
    const list = Array.from(merged.values()).sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
    onData(list);
  };

  const mapNotification = (id: string, d: DocumentData): AppNotification => ({
    id,
    title: String(d.title || 'Easy Eats Update'),
    body: String(d.body || d.message || ''),
    audience: typeof d.audience === 'string' ? d.audience : undefined,
    targetUserId: typeof d.targetUserId === 'string' ? d.targetUserId : null,
    type: typeof d.type === 'string' ? d.type : undefined,
    orderId: typeof d.orderId === 'string' ? d.orderId : null,
    createdAt: toIsoString(d.createdAt),
  });

  const audienceQuery = query(
    collection(db, 'notifications'),
    where('audience', 'in', ['all', 'customers']),
    limit(50),
  );

  const unsubAudience = onSnapshot(
    audienceQuery,
    (snapshot) => {
      audienceMap.clear();
      for (const docSnap of snapshot.docs) {
        audienceMap.set(docSnap.id, mapNotification(docSnap.id, docSnap.data()));
      }
      emitMerged();
    },
    (error) => {
      logFirestoreSubscriptionError(error, OperationType.LIST, 'notifications');
    },
  );

  let unsubUser: (() => void) | null = null;
  if (uid) {
    const userQuery = query(
      collection(db, 'notifications'),
      where('targetUserId', '==', uid),
      limit(50),
    );
    unsubUser = onSnapshot(
      userQuery,
      (snapshot) => {
        userMap.clear();
        for (const docSnap of snapshot.docs) {
          userMap.set(docSnap.id, mapNotification(docSnap.id, docSnap.data()));
        }
        emitMerged();
      },
      (error) => {
        logFirestoreSubscriptionError(error, OperationType.LIST, 'notifications');
      },
    );
  }

  return () => {
    unsubAudience();
    unsubUser?.();
  };
}

function toAbsoluteAssetUrl(url: string | null | undefined): string | null {
  if (!url || !url.trim()) return null;
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
  }
  return trimmed;
}

export interface CatalogSyncResult {
  categoriesCount: number;
  productsCount: number;
  couponsCount: number;
}

/**
 * Syncs all 16 categories, all 47 menu products, and active promo coupons
 * into the shared Firestore database (ai-studio-dishdash-af760d26-2bb1-46aa-a162-a368ce558e31)
 * using idempotent document IDs so they immediately appear in both Admin and Customer apps.
 */
export async function syncCustomerCatalogToSharedFirestore(): Promise<CatalogSyncResult> {
  const seed = createSeedData();
  const categoryNameById = new Map(seed.categories.map((c) => [c.id, c.name]));
  const batch = writeBatch(db);

  for (const cat of seed.categories) {
    const absImg = toAbsoluteAssetUrl(cat.imageUrl);
    batch.set(
      doc(db, 'categories', cat.id),
      {
        id: cat.id,
        name: cat.name,
        title: cat.name,
        slug: cat.slug,
        sortOrder: cat.sortOrder,
        order: cat.sortOrder,
        active: cat.active,
        iconKey: cat.iconKey,
        imageUrl: absImg,
        image: absImg,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  }

  for (const item of seed.catalogue) {
    const absImg = toAbsoluteAssetUrl(item.imageUrl);
    const categoryName = categoryNameById.get(item.categoryId) ?? 'Snacks';
    const priceRupees = Number((item.pricePaise / 100).toFixed(2));
    const mrpPaise = item.mrpPaise ?? item.pricePaise;
    const mrpRupees = Number((mrpPaise / 100).toFixed(2));
    const kitchenName = item.sourceName ?? 'Easy Eats Kitchen';

    batch.set(
      doc(db, 'products', item.id),
      {
        id: item.id,
        name: item.name,
        title: item.name,
        description: item.description,
        categoryId: item.categoryId,
        category: categoryName,
        categoryName,
        sourceId: item.sourceId,
        sourceName: kitchenName,
        kitchenName,
        imageUrl: absImg,
        image: absImg,
        sellingPricePaise: item.pricePaise,
        pricePaise: item.pricePaise,
        sellingPrice: priceRupees,
        price: priceRupees,
        mrpPaise,
        mrp: mrpRupees,
        dietType: item.dietType,
        isVeg: item.dietType === 'veg',
        veg: item.dietType === 'veg',
        servingLabel: item.servingLabel,
        unit: item.servingLabel,
        prepTimeMins: item.prepTimeMins,
        isAvailable: item.available,
        available: item.available,
        isTrending: item.tags.includes('trending'),
        isBestseller: item.tags.includes('most-loved'),
        tags: item.tags,
        variants: item.variants,
        addOns: item.addOns,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  }

  for (const cpn of seed.coupons) {
    batch.set(
      doc(db, 'coupons', cpn.id),
      {
        id: cpn.id,
        code: cpn.code,
        title: cpn.title,
        description: cpn.description,
        discountType: cpn.discountType,
        discountValue: cpn.discountValue,
        discountValuePaise: cpn.discountType === 'FLAT' ? cpn.discountValue : null,
        maxDiscountPaise: cpn.maxDiscountPaise,
        minOrderPaise: cpn.minOrderPaise,
        perUserLimit: cpn.perUserLimit,
        totalLimit: cpn.totalLimit,
        active: cpn.active,
        expiresAt: cpn.expiresAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  }

  try {
    await batch.commit();
    return {
      categoriesCount: seed.categories.length,
      productsCount: seed.catalogue.length,
      couponsCount: seed.coupons.length,
    };
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      throw new Error(
        'Admin permission required. Sign in with your Admin Google account (the one used in your Admin app) and tap Sync again.',
      );
    }
    throw new Error(
      error instanceof Error
        ? error.message
        : 'Unable to sync catalog right now. Please check your connection and try again.',
    );
  }
}

/* -------------------------------------------------------------------------- */
/*  TRAIN DELIVERY, TIFFIN SERVICE, SCHEDULE DELIVERY & REFER & EARN          */
/* -------------------------------------------------------------------------- */

export interface LiveFirestoreUserProfile {
  uid: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  referralCode: string;
  referredByCode: string | null;
  referredByUserId: string | null;
  referralRewardPending: boolean;
  referralsCount: number;
  referralEarnedPaise: number;
  walletBalancePaise: number;
  walletEarnedPaise: number;
  walletUsedPaise: number;
}

export function subscribeUserProfileDoc(
  uid: string,
  onData: (profile: LiveFirestoreUserProfile) => void,
): () => void {
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      const fallbackCode = `EASY${uid.slice(0, 6).toUpperCase()}`;
      onData({
        uid,
        name: typeof d.name === 'string' && d.name.trim() ? d.name.trim() : 'Easy Eats Customer',
        email: typeof d.email === 'string' ? d.email : '',
        phone: typeof d.phone === 'string' ? d.phone : '',
        role: typeof d.role === 'string' && d.role.trim() ? d.role.trim() : 'customer',
        referralCode:
          typeof d.referralCode === 'string' && d.referralCode.trim()
            ? d.referralCode.trim().toUpperCase()
            : fallbackCode,
        referredByCode:
          typeof d.referredByCode === 'string' && d.referredByCode.trim()
            ? d.referredByCode.trim().toUpperCase()
            : null,
        referredByUserId:
          typeof d.referredByUserId === 'string' && d.referredByUserId.trim()
            ? d.referredByUserId.trim()
            : null,
        referralRewardPending: Boolean(d.referralRewardPending),
        referralsCount: readPositiveNumber(d.referralsCount) ?? 0,
        referralEarnedPaise: readPositiveNumber(d.referralEarnedPaise) ?? 0,
        walletBalancePaise: readPositiveNumber(d.walletBalancePaise) ?? 0,
        walletEarnedPaise: readPositiveNumber(d.walletEarnedPaise) ?? 0,
        walletUsedPaise: readPositiveNumber(d.walletUsedPaise) ?? 0,
      });
    },
    (error) => {
      logFirestoreSubscriptionError(error, OperationType.GET, `users/${uid}`);
    },
  );
}

export interface ReferralProgramSettings {
  active: boolean;
  rewardPaise: number;
  minFirstOrderPaise: number;
  maxReferralsPerUser: number;
}

export function subscribeReferralSettings(
  onData: (settings: ReferralProgramSettings) => void,
): () => void {
  return onSnapshot(
    doc(db, 'settings', 'referral'),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      onData({
        active: d.active !== false,
        rewardPaise: readPositiveNumber(d.rewardPaise) ?? 7500,
        minFirstOrderPaise: readPositiveNumber(d.minFirstOrderPaise) ?? 19900,
        maxReferralsPerUser: readPositiveNumber(d.maxReferralsPerUser) ?? 25,
      });
    },
    (error) => {
      logFirestoreSubscriptionError(error, OperationType.GET, 'settings/referral');
    },
  );
}

function normalizeReferralStatus(raw: unknown): ReferralTrackingStatus {
  const val = String(raw || 'LINKED_PENDING_ORDER').toUpperCase();
  if (val === 'CREDITED' || val === 'APPROVED' || val === 'COMPLETED') return 'CREDITED';
  if (val === 'ORDER_IN_PROGRESS' || val === 'IN_PROGRESS') return 'ORDER_IN_PROGRESS';
  if (val === 'REJECTED' || val === 'CANCELLED') return 'CANCELLED';
  return 'LINKED_PENDING_ORDER';
}

export function subscribeUserReferrals(
  uid: string,
  onData: (referrals: ReferralRecord[]) => void,
): () => void {
  const asReferrerMap = new Map<string, ReferralRecord>();
  const asReferredMap = new Map<string, ReferralRecord>();

  const emitMerged = () => {
    const merged = new Map<string, ReferralRecord>();
    for (const [k, v] of asReferrerMap) merged.set(k, v);
    for (const [k, v] of asReferredMap) merged.set(k, v);
    const list = Array.from(merged.values()).sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
    onData(list);
  };

  const mapDoc = (id: string, d: DocumentData): ReferralRecord => {
    const createdAt = toIsoString(d.createdAt);
    return {
      id,
      referralCode: String(d.referralCode || '').toUpperCase(),
      referrerUserId: String(d.referrerUserId || ''),
      referrerName: String(d.referrerName || 'Easy Eats Friend'),
      referredUserId: String(d.referredUserId || ''),
      referredUserName: String(d.referredUserName || 'Easy Eats Customer'),
      referredPhoneMasked: String(d.referredPhoneMasked || ''),
      status: normalizeReferralStatus(d.status),
      rewardPaise: readPositiveNumber(d.rewardPaise) ?? 7500,
      minOrderPaise: readPositiveNumber(d.minOrderPaise) ?? 19900,
      qualifyingOrderId:
        typeof d.qualifyingOrderId === 'string' ? d.qualifyingOrderId : undefined,
      qualifyingOrderNumber:
        typeof d.qualifyingOrderNumber === 'string' ? d.qualifyingOrderNumber : undefined,
      createdAt,
      updatedAt: d.updatedAt ? toIsoString(d.updatedAt) : createdAt,
      creditedAt: d.creditedAt ? toIsoString(d.creditedAt) : undefined,
    };
  };

  const unsubReferrer = onSnapshot(
    query(collection(db, 'referrals'), where('referrerUserId', '==', uid)),
    (snapshot) => {
      asReferrerMap.clear();
      for (const docSnap of snapshot.docs) {
        asReferrerMap.set(docSnap.id, mapDoc(docSnap.id, docSnap.data()));
      }
      emitMerged();
    },
    (error) => {
      logFirestoreSubscriptionError(error, OperationType.LIST, 'referrals');
    },
  );

  const unsubReferred = onSnapshot(
    query(collection(db, 'referrals'), where('referredUserId', '==', uid)),
    (snapshot) => {
      asReferredMap.clear();
      for (const docSnap of snapshot.docs) {
        asReferredMap.set(docSnap.id, mapDoc(docSnap.id, docSnap.data()));
      }
      emitMerged();
    },
    (error) => {
      logFirestoreSubscriptionError(error, OperationType.LIST, 'referrals');
    },
  );

  return () => {
    unsubReferrer();
    unsubReferred();
  };
}

function maskPhoneForReferral(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '******';
  return `${digits.slice(0, 2)}****${digits.slice(-4)}`;
}

export async function applyReferralInFirestore(input: {
  uid: string;
  ownReferralCode: string;
  referredUserName: string;
  referredPhone: string;
  code: string;
  rewardPaise?: number;
}): Promise<{ synced: boolean; referralId: string; code: string }> {
  const cleaned = input.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (!cleaned || cleaned.length < 4) {
    throw new Error('Please enter a valid referral code.');
  }
  if (cleaned === input.ownReferralCode.trim().toUpperCase()) {
    throw new Error('You cannot apply your own referral code.');
  }

  let referrerUserId: string | null = null;
  let referrerName = 'Easy Eats Referrer';

  try {
    const q = query(
      collection(db, 'users'),
      where('referralCode', '==', cleaned),
      limit(1),
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      const match = snap.docs[0];
      if (match.id === input.uid) {
        throw new Error('You cannot apply your own referral code.');
      }
      referrerUserId = match.id;
      const md = match.data();
      if (typeof md.name === 'string' && md.name.trim()) {
        referrerName = md.name.trim();
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('own referral code')) {
      throw err;
    }
    // Rules may restrict cross-user lookup; Admin app will match referralCode -> referrerUserId
  }

  const referralId = `ref_${input.uid}`;
  const rewardPaise = Math.round(input.rewardPaise ?? 7500);

  try {
    await setDoc(
      doc(db, 'users', input.uid),
      {
        referredByCode: cleaned,
        referredByUserId: referrerUserId,
        referralRewardPending: true,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );

    await setDoc(
      doc(db, 'referrals', referralId),
      {
        id: referralId,
        referralCode: cleaned,
        referrerUserId,
        referrerName,
        referredUserId: input.uid,
        referredUserName: input.referredUserName.trim().slice(0, 80) || 'Easy Eats Customer',
        referredPhoneMasked: maskPhoneForReferral(input.referredPhone),
        status: 'LINKED_PENDING_ORDER',
        rewardPaise,
        creditedAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    return { synced: true, referralId, code: cleaned };
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      logFirestoreSubscriptionError(error, OperationType.CREATE, `referrals/${referralId}`);
      return { synced: false, referralId, code: cleaned };
    }
    handleFirestoreError(error, OperationType.CREATE, `referrals/${referralId}`);
  }
}

export async function createTrainDeliveryRequest(input: {
  id: string;
  uid: string | null;
  customerName: string;
  phone: string;
  pnr: string;
  train: string;
  date: string;
  time: string;
  arrival: string;
  coach: string;
  seat: string;
}): Promise<{ synced: boolean }> {
  const path = `train_deliveries/${input.id}`;
  try {
    await setDoc(doc(db, 'train_deliveries', input.id), {
      id: input.id,
      userId: input.uid,
      customerName: input.customerName.trim().slice(0, 80) || 'Train Passenger',
      customerPhone: input.phone.trim().slice(0, 20),
      pnr: input.pnr.trim().slice(0, 12),
      trainNumberOrName: input.train.trim().slice(0, 100),
      stationName: 'Manendragarh Railway Station',
      arrivalDate: input.date,
      arrivalTime: input.time,
      arrival: input.arrival,
      coach: input.coach.trim().toUpperCase().slice(0, 8),
      seat: input.seat.trim().slice(0, 8),
      status: 'PENDING',
      riderId: null,
      riderName: null,
      riderPhone: null,
      adminNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { synced: true };
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      logFirestoreSubscriptionError(error, OperationType.CREATE, path);
      return { synced: false };
    }
    logFirestoreSubscriptionError(error, OperationType.CREATE, path);
    return { synced: false };
  }
}

export async function createTiffinSubscription(input: {
  id: string;
  uid: string | null;
  name: string;
  phone: string;
  address: string;
  planId: 'lunch' | 'dinner' | 'combo';
  plan: string;
  food: 'Veg' | 'Non-Veg';
  startDate: string;
  months: number;
  totalRupees: number;
  note: string;
}): Promise<{ synced: boolean }> {
  const path = `tiffin_subscriptions/${input.id}`;
  const totalPaise = Math.round(input.totalRupees * 100);
  const pricePerMonthPaise = Math.round((input.totalRupees / Math.max(1, input.months)) * 100);
  try {
    await setDoc(doc(db, 'tiffin_subscriptions', input.id), {
      id: input.id,
      userId: input.uid,
      customerName: input.name.trim().slice(0, 80),
      customerPhone: input.phone.trim().slice(0, 20),
      address: input.address.trim().slice(0, 300),
      planId: input.planId,
      planName: input.plan,
      foodType: input.food,
      startDate: input.startDate,
      months: input.months,
      pricePerMonthPaise,
      totalPaise,
      totalRupees: input.totalRupees,
      paid: false,
      paymentStatus: 'PENDING',
      status: 'PENDING',
      note: input.note.trim().slice(0, 300),
      adminNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { synced: true };
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      logFirestoreSubscriptionError(error, OperationType.CREATE, path);
      return { synced: false };
    }
    logFirestoreSubscriptionError(error, OperationType.CREATE, path);
    return { synced: false };
  }
}

export async function createScheduledDelivery(input: {
  id: string;
  uid: string | null;
  name: string;
  phone: string;
  address: string;
  date: string;
  dayLabel: 'today' | 'tomorrow';
  time: string;
  items: string;
  paymentMethod: 'UPI' | 'Card' | 'Wallet';
  note: string;
}): Promise<{ synced: boolean }> {
  const path = `scheduled_deliveries/${input.id}`;
  try {
    await setDoc(doc(db, 'scheduled_deliveries', input.id), {
      id: input.id,
      userId: input.uid,
      customerName: input.name.trim().slice(0, 80),
      customerPhone: input.phone.trim().slice(0, 20),
      address: input.address.trim().slice(0, 300),
      scheduledDate: input.date,
      dayLabel: input.dayLabel,
      scheduledTime: input.time,
      itemsSummary: input.items.trim().slice(0, 400),
      paymentMethod: input.paymentMethod,
      paid: false,
      paymentStatus: 'PENDING',
      status: 'PENDING',
      riderId: null,
      riderName: null,
      riderPhone: null,
      note: input.note.trim().slice(0, 300),
      adminNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { synced: true };
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      logFirestoreSubscriptionError(error, OperationType.CREATE, path);
      return { synced: false };
    }
    logFirestoreSubscriptionError(error, OperationType.CREATE, path);
    return { synced: false };
  }
}
