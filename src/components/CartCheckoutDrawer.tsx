import React, { useMemo, useState } from 'react';
import {
  X,
  Plus,
  Minus,
  Trash2,
  MapPin,
  Tag,
  Wallet,
  Smartphone,
  Banknote,
  Clock,
  Layers,
  Check,
  AlertCircle,
  ShieldCheck,
  Train,
  Loader2,
} from 'lucide-react';
import { DishVisual } from './DishVisual';
import {
  calculateItemUnitPricePaise,
  calculateOrderBill,
  formatPaise,
  validateCoupon,
} from '../shared/pricing';
import { api } from '../lib/api';
import { checkServiceability } from '../shared/orderEngine';
import type {
  BusinessSettings,
  CartSelection,
  Coupon,
  CustomerProfile,
  FoodItem,
  PaymentMethod,
  UserAddress,
} from '../shared/types';

interface CartCheckoutDrawerProps {
  open: boolean;
  onClose: () => void;
  isAuthenticated: boolean;
  onRequireSignIn: () => void;
  cart: CartSelection[];
  catalogue: FoodItem[];
  coupons: Coupon[];
  profile: CustomerProfile | null;
  activeAddress: UserAddress | null;
  settings: BusinessSettings;
  onUpdateCartLineQty: (cartKey: string, delta: number) => void;
  onRemoveCartLine: (cartKey: string) => void;
  onQuickAddBeverage: (item: FoodItem) => void;
  onOpenLocationPicker: () => void;
  onProceedToUpiPayment?: (payload: {
    couponCode: string | null;
    applyWallet: boolean;
    instructions: string;
    payableTotalPaise: number;
    itemCount: number;
  }) => void;
  onPlaceOrder: (payload: {
    couponCode: string | null;
    applyWallet: boolean;
    paymentMethod: PaymentMethod;
    instructions: string;
  }) => Promise<{ orderNumber?: string } | void>;
  onCheckoutSuccessComplete?: () => void;
}

const DRINK_CATEGORY_IDS = new Set(['cat_tea_coffee', 'cat_juice', 'cat_shakes']);

export const CartCheckoutDrawer: React.FC<CartCheckoutDrawerProps> = ({
  open,
  onClose,
  isAuthenticated,
  onRequireSignIn,
  cart,
  catalogue,
  coupons,
  profile,
  activeAddress,
  settings,
  onUpdateCartLineQty,
  onRemoveCartLine,
  onQuickAddBeverage,
  onOpenLocationPicker,
  onProceedToUpiPayment,
  onPlaceOrder,
  onCheckoutSuccessComplete,
}) => {
  const [instructions, setInstructions] = useState('');
  const [appliedCouponCode, setAppliedCouponCode] = useState<string | null>(null);
  const [couponInput, setCouponInput] = useState('');
  const [showCouponsList, setShowCouponsList] = useState(false);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [applyWallet, setApplyWallet] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI');
  const [submitting, setSubmitting] = useState(false);
  const [checkoutPhase, setCheckoutPhase] = useState<'review' | 'processing' | 'success'>('review');
  const [confirmedOrderNumber, setConfirmedOrderNumber] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const touchStartYRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (!open) {
      setCheckoutPhase('review');
      setConfirmedOrderNumber(null);
      setCheckoutError(null);
    }
  }, [open]);

  const allowCod = settings.allowCod !== false;
  const walletBalancePaise = isAuthenticated && profile ? profile.walletBalancePaise : 0;

  const itemMap = useMemo(() => new Map(catalogue.map((i) => [i.id, i])), [catalogue]);

  const resolvedLines = useMemo(() => {
    return cart
      .map((line) => {
        const item = itemMap.get(line.foodItemId);
        if (!item) return null;
        const pricing = calculateItemUnitPricePaise(item, line.variantId, line.addOnIds);
        return {
          ...line,
          item,
          ...pricing,
          lineTotalPaise: pricing.unitPricePaise * line.quantity,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [cart, itemMap]);

  const uniqueSources = useMemo(() => {
    const names = new Set<string>();
    for (const line of resolvedLines) {
      names.add(line.item.sourceName ?? 'Easy Eats Central Kitchen');
    }
    return Array.from(names);
  }, [resolvedLines]);

  const activeCoupon = useMemo(
    () =>
      appliedCouponCode
        ? coupons.find((c) => c.code.toUpperCase() === appliedCouponCode.toUpperCase()) ?? null
        : null,
    [appliedCouponCode, coupons],
  );

  const bill = useMemo(
    () =>
      calculateOrderBill({
        lines: resolvedLines.map((l) => ({
          unitPricePaise: l.unitPricePaise,
          mrpUnitPaise: l.mrpUnitPaise,
          quantity: l.quantity,
        })),
        coupon: activeCoupon,
        applyWallet: isAuthenticated && applyWallet,
        walletBalancePaise,
        settings,
      }),
    [resolvedLines, activeCoupon, isAuthenticated, applyWallet, walletBalancePaise, settings],
  );

  const beverages = useMemo(
    () => catalogue.filter((i) => DRINK_CATEGORY_IDS.has(i.categoryId) && i.available).slice(0, 6),
    [catalogue],
  );

  const serviceability = activeAddress
    ? checkServiceability(activeAddress.lat, activeAddress.lng, settings)
    : null;

  if (!open) return null;

  const handleApplyCouponCode = async (codeRaw: string) => {
    setCouponError(null);
    const code = codeRaw.trim().toUpperCase();
    if (!code) {
      setCouponError('Please enter a coupon code.');
      return;
    }

    const validateLocally = () => {
      const matched = coupons.find((c) => c.active && c.code.toUpperCase() === code) ?? null;
      const check = validateCoupon(matched, bill.itemsSubtotalPaise);
      if (!check.valid || !matched) {
        setCouponError(check.reason || 'Invalid coupon code.');
        return;
      }
      setAppliedCouponCode(matched.code);
      setCouponInput('');
      setShowCouponsList(false);
    };

    if (!isAuthenticated) {
      validateLocally();
      return;
    }
    try {
      const serverCheck = await api.validateCoupon(code, bill.itemsSubtotalPaise);
      if (serverCheck.valid && serverCheck.coupon) {
        setAppliedCouponCode(serverCheck.coupon.code);
        setCouponInput('');
        setShowCouponsList(false);
        return;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/sign in|session|unauthorized|401/i.test(msg)) {
        validateLocally();
        return;
      }
      setCouponError(msg || 'Invalid coupon code.');
      return;
    }
  };

  const handleCheckout = async () => {
    setCheckoutError(null);
    if (!settings.kitchenOpen) {
      setCheckoutError('Kitchens are currently closed. You can order once kitchens open.');
      return;
    }
    if (!activeAddress) {
      setCheckoutError('Please select a delivery address before placing your order.');
      return;
    }
    if (serviceability && !serviceability.serviceable) {
      setCheckoutError(
        `Your selected address is outside our ${serviceability.maxRadiusKm} km delivery radius.`,
      );
      return;
    }
    if (paymentMethod === 'UPI' && bill.payableTotalPaise > 0 && onProceedToUpiPayment) {
      const totalItemCount = resolvedLines.reduce((sum, l) => sum + l.quantity, 0);
      onProceedToUpiPayment({
        couponCode: bill.couponCode,
        applyWallet,
        instructions,
        payableTotalPaise: bill.payableTotalPaise,
        itemCount: totalItemCount,
      });
      return;
    }

    setSubmitting(true);
    setCheckoutPhase('processing');
    try {
      const result = await onPlaceOrder({
        couponCode: bill.couponCode,
        applyWallet,
        paymentMethod,
        instructions,
      });
      setInstructions('');
      setAppliedCouponCode(null);
      setApplyWallet(false);
      setConfirmedOrderNumber(result?.orderNumber ?? null);
      setCheckoutPhase('success');
      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      window.setTimeout(() => {
        setCheckoutPhase('review');
        setConfirmedOrderNumber(null);
        onCheckoutSuccessComplete?.();
      }, prefersReduced ? 350 : 1200);
    } catch (err) {
      setCheckoutPhase('review');
      setCheckoutError(err instanceof Error ? err.message : 'Unable to place order.');
    } finally {
      setSubmitting(false);
    }
  };

  const canPlaceOrder =
    resolvedLines.length > 0 &&
    settings.kitchenOpen &&
    Boolean(activeAddress) &&
    (!serviceability || serviceability.serviceable) &&
    !submitting;

  const paymentOptions: { id: PaymentMethod; label: string; Icon: React.FC<{ className?: string }> }[] = [
    { id: 'UPI', label: 'Online UPI Payment', Icon: Smartphone },
    ...(allowCod ? [{ id: 'COD' as const, label: 'Cash on Delivery', Icon: Banknote }] : []),
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
      data-testid="cart-bottom-sheet"
      className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-zinc-950/55 backdrop-blur-xs"
      onClick={() => {
        if (checkoutPhase === 'review') onClose();
      }}
    >
      <div
        style={dragOffsetY > 0 ? { transform: `translateY(${dragOffsetY}px)` } : undefined}
        className="w-full sm:max-w-lg max-h-[92vh] sm:max-h-none sm:h-full rounded-t-3xl sm:rounded-none sm:rounded-l-3xl bg-[#F8F9FA] shadow-2xl flex flex-col animate-sheet-spring sm:animate-drawer-in transition-transform duration-150 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile swipe-to-dismiss handle */}
        <div
          className="sm:hidden pt-2.5 pb-1 flex justify-center bg-white touch-none cursor-grab shrink-0"
          onTouchStart={(e) => {
            touchStartYRef.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchMove={(e) => {
            if (touchStartYRef.current === null || checkoutPhase !== 'review') return;
            const delta = (e.touches[0]?.clientY ?? 0) - touchStartYRef.current;
            if (delta > 0) setDragOffsetY(delta);
          }}
          onTouchEnd={() => {
            if (dragOffsetY > 90 && checkoutPhase === 'review') {
              onClose();
            }
            setDragOffsetY(0);
            touchStartYRef.current = null;
          }}
        >
          <span className="w-10 h-1.5 rounded-full bg-zinc-300" aria-hidden="true" />
        </div>

        {/* Top Bar */}
        <div className="bg-white px-5 py-3.5 border-b border-zinc-200 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 id="cart-drawer-title" className="text-lg font-bold text-zinc-950">
                Cart ({resolvedLines.reduce((sum, l) => sum + l.quantity, 0)}{' '}
                {resolvedLines.reduce((sum, l) => sum + l.quantity, 0) === 1 ? 'item' : 'items'})
              </h2>
              {resolvedLines.length > 0 && checkoutPhase === 'review' && (
                <p className="text-xs font-medium text-[#15803D] flex items-center gap-1 mt-0.5">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    Estimated delivery in {14 + Math.max(0, uniqueSources.length - 1) * 4} mins
                  </span>
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={checkoutPhase === 'processing'}
              aria-label="Close cart"
              className="w-10 h-10 rounded-full hover:bg-zinc-100 active:scale-95 flex items-center justify-center text-zinc-600 cursor-pointer disabled:opacity-40 transition-transform"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Checkout -> Payment -> Confirmed Step Progress Bar */}
          {(resolvedLines.length > 0 || checkoutPhase !== 'review') && (
            <div
              data-testid="checkout-step-progress"
              aria-label="Checkout progress"
              className="space-y-1.5"
            >
              <div className="flex items-center justify-between text-[11px] font-bold">
                <span className="text-[#ff2b2b]">1. Checkout</span>
                <span
                  className={
                    checkoutPhase === 'processing' || checkoutPhase === 'success'
                      ? 'text-[#ff2b2b]'
                      : 'text-zinc-400'
                  }
                >
                  2. Payment
                </span>
                <span className={checkoutPhase === 'success' ? 'text-[#15803D]' : 'text-zinc-400'}>
                  3. Confirmed
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-zinc-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    checkoutPhase === 'success' ? 'bg-[#15803D]' : 'bg-[#ff2b2b]'
                  }`}
                  style={{
                    width:
                      checkoutPhase === 'success'
                        ? '100%'
                        : checkoutPhase === 'processing'
                          ? '66%'
                          : '33%',
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Processing Spinner & Animated Green Tick Success States */}
        {checkoutPhase === 'processing' ? (
          <div
            role="status"
            aria-live="polite"
            data-testid="checkout-processing-state"
            className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-4 bg-white"
          >
            <div className="w-16 h-16 rounded-2xl bg-[#fff1f1] text-[#ff2b2b] flex items-center justify-center">
              <Loader2 className="w-8 h-8 animate-spin" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-extrabold text-zinc-950">
                {paymentMethod === 'COD' ? 'Confirming your order…' : 'Processing payment…'}
              </h3>
              <p className="text-xs text-zinc-500 max-w-xs">
                Please wait while Easy Eats verifies your order with our Manendragarh kitchens.
              </p>
            </div>
          </div>
        ) : checkoutPhase === 'success' ? (
          <div
            role="status"
            aria-live="polite"
            data-testid="checkout-success-state"
            className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-4 bg-white"
          >
            <div className="w-20 h-20 rounded-full bg-emerald-50 border-2 border-[#15803D]/25 flex items-center justify-center animate-tick-circle">
              <svg
                viewBox="0 0 36 36"
                className="w-11 h-11 text-[#15803D]"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M8 18.5L15 25.5L28.5 11"
                  stroke="currentColor"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="animate-tick-draw"
                />
              </svg>
            </div>
            <div className="space-y-1">
              <h3 className="text-xl font-extrabold text-zinc-950">Order Confirmed!</h3>
              <p className="text-sm text-zinc-600">
                {confirmedOrderNumber
                  ? `Order ${confirmedOrderNumber} is headed to the kitchen.`
                  : 'Your order is headed to the kitchen.'}
              </p>
            </div>
          </div>
        ) : resolvedLines.length === 0 ? (
          <div
            data-testid="empty-cart-state"
            className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3"
          >
            <div className="w-16 h-16 rounded-2xl bg-white border border-zinc-200 flex items-center justify-center text-3xl">
              🛒
            </div>
            <h3 className="text-base font-bold text-zinc-950">Cart is empty</h3>
            <p className="text-sm text-zinc-500 max-w-xs">
              Add dishes from any Manendragarh kitchen into one unified cart — we deliver everything
              together.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 px-5 py-2.5 bg-[#ff2b2b] hover:bg-[#e01f1f] active:scale-95 text-white text-sm font-semibold rounded-xl cursor-pointer transition-all"
            >
              Browse Menu
            </button>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {/* Multi-Source Consolidation Notice */}
              {uniqueSources.length > 1 && (
                <div className="bg-white rounded-2xl border border-zinc-200 p-3.5 flex items-start gap-3">
                  <Layers className="w-4 h-4 text-[#ff2f2f] mt-0.5 shrink-0" aria-hidden="true" />
                  <div className="text-xs text-zinc-600 leading-relaxed">
                    <span className="font-semibold text-zinc-950">
                      Unified multi-source order ({uniqueSources.length} kitchens):
                    </span>{' '}
                    {uniqueSources.join(' + ')}. One checkout, delivered together.
                  </div>
                </div>
              )}

              {/* Cart Items */}
              <div className="bg-white rounded-2xl border border-zinc-200 divide-y divide-zinc-100">
                {resolvedLines.map((line) => (
                  <div key={line.cartKey} className="p-4 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-sm font-bold text-zinc-950 leading-snug">
                        {line.item.name}
                      </h3>
                      {line.item.sourceName && (
                        <p className="text-xs text-zinc-500">
                          From <span className="font-semibold text-zinc-700">{line.item.sourceName}</span>
                        </p>
                      )}
                      {(line.variantName || line.addOnNames.length > 0) && (
                        <p className="text-xs text-zinc-500">
                          {[line.variantName, ...line.addOnNames].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      <div className="flex items-baseline gap-1.5 pt-1 tabular-nums">
                        <span className="text-sm font-bold text-zinc-950">
                          {formatPaise(line.lineTotalPaise)}
                        </span>
                        {line.mrpUnitPaise > line.unitPricePaise && (
                          <span className="text-xs text-zinc-400 line-through">
                            {formatPaise(line.mrpUnitPaise * line.quantity)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="inline-flex items-center border border-zinc-200 rounded-xl overflow-hidden bg-zinc-50">
                        <button
                          type="button"
                          onClick={() => onUpdateCartLineQty(line.cartKey, -1)}
                          aria-label={`Decrease quantity of ${line.item.name}`}
                          className="w-8 h-8 flex items-center justify-center text-zinc-700 hover:bg-zinc-200 active:scale-90 transition-all cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-7 text-center text-xs font-bold tabular-nums text-zinc-950">
                          {line.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateCartLineQty(line.cartKey, 1)}
                          aria-label={`Increase quantity of ${line.item.name}`}
                          className="w-8 h-8 flex items-center justify-center text-zinc-700 hover:bg-zinc-200 active:scale-90 transition-all cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveCartLine(line.cartKey)}
                        aria-label={`Remove ${line.item.name} from cart`}
                        className="w-8 h-8 rounded-lg text-zinc-400 hover:text-[#ff2b2b] hover:bg-red-50 active:scale-90 flex items-center justify-center transition-all cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Add a Drink Quick Upsell */}
              {beverages.length > 0 && (
                <div className="bg-white rounded-2xl border border-zinc-200 p-4 space-y-3">
                  <div>
                    <h3 className="text-sm font-bold text-zinc-950">Add Chai, Juice or Shake</h3>
                    <p className="text-xs text-zinc-500">Pair your meal with a fresh drink</p>
                  </div>
                  <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
                    {beverages.map((bev) => (
                      <div
                        key={bev.id}
                        className="w-32 shrink-0 rounded-xl border border-zinc-200 overflow-hidden bg-white flex flex-col"
                      >
                        <div className="h-20 relative">
                          <DishVisual item={bev} showDietBadge={false} className="w-full h-full" />
                          <button
                            type="button"
                            onClick={() => onQuickAddBeverage(bev)}
                            aria-label={`Add ${bev.name}`}
                            className="absolute bottom-1.5 right-1.5 w-7 h-7 rounded-lg bg-[#FFEBEB] hover:bg-[#FFD9D9] border-[1.5px] border-[#B91C1C] text-[#B91C1C] flex items-center justify-center shadow-[3px_3px_0px_0px_#991B1B] active:translate-x-[1px] active:translate-y-[1px] active:shadow-[1px_1px_0px_0px_#991B1B] transition-all cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="p-2 space-y-0.5">
                          <div className="text-xs font-semibold text-zinc-900 line-clamp-1">
                            {bev.name}
                          </div>
                          <div className="text-xs font-bold text-zinc-700 tabular-nums">
                            {formatPaise(bev.pricePaise)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Cooking / Train Seat Delivery Instructions */}
              <div className="bg-white rounded-2xl border border-zinc-200 p-4 space-y-2.5">
                <label
                  htmlFor="cart-instructions"
                  className="block text-xs font-bold text-zinc-800"
                >
                  Cooking &amp; Delivery Instructions
                </label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setInstructions((prev) =>
                        prev.includes('Train') ? prev : `Train Delivery: Coach B2, Seat 14. ${prev}`.trim(),
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#fff1f1] text-[#ff2f2f] text-[11px] font-bold cursor-pointer"
                  >
                    <Train className="w-3 h-3" />
                    <span>+ Train Coach/Seat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setInstructions((prev) =>
                        prev.includes('Less spicy') ? prev : `${prev} Less spicy please.`.trim(),
                      )
                    }
                    className="px-2.5 py-1 rounded-lg bg-zinc-100 text-zinc-700 text-[11px] font-semibold cursor-pointer"
                  >
                    + Less spicy
                  </button>
                </div>
                <textarea
                  id="cart-instructions"
                  rows={2}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="E.g. Less spicy, leave at door, or Train PNR / Coach / Seat..."
                  className="w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-[#ff2f2f] focus:outline-none resize-none"
                />
              </div>

              {/* Coupon Selector */}
              <div className="bg-white rounded-2xl border border-zinc-200 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <Tag className="w-4 h-4 text-[#ff2f2f]" aria-hidden="true" />
                    <div>
                      <div className="text-sm font-bold text-zinc-950">
                        {bill.couponCode ? `Coupon ${bill.couponCode} applied` : 'Apply Coupon'}
                      </div>
                      <div className="text-xs text-zinc-500">
                        {bill.couponCode
                          ? `You save ${formatPaise(bill.couponDiscountPaise)} on this order`
                          : 'Save more on your order'}
                      </div>
                    </div>
                  </div>
                  {bill.couponCode ? (
                    <button
                      type="button"
                      onClick={() => setAppliedCouponCode(null)}
                      className="text-xs font-bold text-[#ff2f2f] hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowCouponsList((s) => !s)}
                      className="text-xs font-bold text-[#15803D] hover:underline cursor-pointer"
                    >
                      {showCouponsList ? 'Hide' : 'Select'}
                    </button>
                  )}
                </div>

                {showCouponsList && (
                  <div className="space-y-2.5 pt-2 border-t border-zinc-100">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value)}
                        placeholder="Enter promo code (e.g. EASY50)"
                        aria-label="Enter coupon code"
                        className="flex-1 h-10 px-3 rounded-xl border border-zinc-300 text-xs font-mono uppercase focus:border-[#ff2f2f] focus:outline-none"
                      />
                      <button
                        type="button"
                        aria-label="Apply entered coupon code"
                        onClick={() => handleApplyCouponCode(couponInput)}
                        className="px-4 h-10 rounded-xl bg-zinc-950 text-white text-xs font-semibold cursor-pointer"
                      >
                        Apply
                      </button>
                    </div>
                    {couponError && (
                      <p role="alert" className="text-xs font-medium text-[#ff2f2f]">
                        {couponError}
                      </p>
                    )}
                    <div className="space-y-2">
                      {coupons
                        .filter((c) => c.active)
                        .map((cpn) => {
                          const check = validateCoupon(cpn, bill.itemsSubtotalPaise);
                          return (
                            <div
                              key={cpn.id}
                              className="p-3 rounded-xl border border-zinc-200 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-mono font-bold text-zinc-950">
                                  {cpn.code}
                                </div>
                                <div className="text-xs text-zinc-600">{cpn.title}</div>
                                {!check.valid && check.reason && (
                                  <div className="text-[11px] text-amber-700 mt-0.5">
                                    {check.reason}
                                  </div>
                                )}
                              </div>
                              <button
                                type="button"
                                aria-label={`Apply coupon ${cpn.code}`}
                                disabled={!check.valid}
                                onClick={() => handleApplyCouponCode(cpn.code)}
                                className="px-3 py-1.5 rounded-lg bg-[#fff1f1] text-[#ff2f2f] disabled:bg-zinc-100 disabled:text-zinc-400 text-xs font-bold cursor-pointer shrink-0"
                              >
                                Apply
                              </button>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>

              {/* Delivery Address + Payment Method */}
              <div className="bg-white rounded-2xl border border-zinc-200 p-4 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <MapPin className="w-4 h-4 text-[#ff2f2f] mt-0.5 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-zinc-500">Delivering to</div>
                      <div className="text-sm font-bold text-zinc-950 truncate">
                        {activeAddress ? `${activeAddress.label} · ${activeAddress.area}` : 'No address selected'}
                      </div>
                      {activeAddress && (
                        <div className="text-xs text-zinc-500 truncate">{activeAddress.line1}</div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenLocationPicker}
                    className="text-xs font-bold text-[#ff2f2f] hover:underline shrink-0 cursor-pointer"
                  >
                    Change
                  </button>
                </div>

                {/* Wallet Credit Toggle */}
                {walletBalancePaise > 0 && (
                  <label className="pt-3 border-t border-zinc-100 flex items-center justify-between gap-3 cursor-pointer">
                    <div className="flex items-center gap-2.5">
                      <Wallet className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
                      <div>
                        <div className="text-xs font-bold text-zinc-900">
                          Use Easy Eats Coins &amp; Wallet ({formatPaise(walletBalancePaise)})
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          Apply available balance toward this order
                        </div>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={applyWallet}
                      onChange={(e) => setApplyWallet(e.target.checked)}
                      className="w-4 h-4 accent-[#15803D]"
                    />
                  </label>
                )}

                {/* Payment Method (Strictly 2 Options: Online UPI Payment & Cash on Delivery) */}
                <div className="pt-3 border-t border-zinc-100 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-zinc-800">Payment Method</span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D]">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Manual UPI Recheck / COD</span>
                    </span>
                  </div>
                  <div className={`grid gap-2 ${paymentOptions.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
                    {paymentOptions.map(({ id, label, Icon }) => {
                      const active = paymentMethod === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          data-testid={`payment-option-${id.toLowerCase()}`}
                          onClick={() => setPaymentMethod(id)}
                          className={`py-2.5 px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                            active
                              ? 'border-[#ff2f2f] bg-[#fff1f1] text-[#ff2f2f]'
                              : 'border-zinc-200 text-zinc-700 hover:border-zinc-300'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Bill Details */}
              <div className="bg-white rounded-2xl border border-zinc-200 p-4 space-y-2.5 text-sm">
                <h3 className="font-bold text-zinc-950">Bill Details</h3>
                <div className="flex items-center justify-between text-zinc-700 tabular-nums">
                  <span>Items total</span>
                  <span className="flex items-center gap-1.5 font-semibold text-zinc-950">
                    {bill.itemSavingsPaise > 0 && (
                      <span className="text-xs text-zinc-400 line-through font-normal">
                        {formatPaise(bill.mrpTotalPaise)}
                      </span>
                    )}
                    <span>{formatPaise(bill.itemsSubtotalPaise)}</span>
                  </span>
                </div>

                {bill.couponDiscountPaise > 0 && (
                  <div className="flex items-center justify-between text-[#15803D] tabular-nums">
                    <span>Coupon ({bill.couponCode})</span>
                    <span className="font-semibold">-{formatPaise(bill.couponDiscountPaise)}</span>
                  </div>
                )}

                <div className="flex items-center justify-between text-zinc-700 tabular-nums">
                  <span>Delivery fee</span>
                  {bill.deliveryFeePaise === 0 ? (
                    <span className="font-semibold text-[#15803D]">
                      Free{' '}
                      <span className="text-xs text-zinc-400 line-through font-normal">
                        {formatPaise(settings.deliveryFeePaise)}
                      </span>
                    </span>
                  ) : (
                    <span className="font-semibold text-zinc-950">
                      {formatPaise(bill.deliveryFeePaise)}
                    </span>
                  )}
                </div>

                {bill.freeDeliveryGapPaise > 0 && (
                  <p className="text-xs font-medium text-[#15803D]">
                    Add {formatPaise(bill.freeDeliveryGapPaise)} more to unlock free delivery.
                  </p>
                )}

                {bill.smallOrderFeePaise > 0 && (
                  <div className="flex items-center justify-between text-zinc-700 tabular-nums">
                    <span>Small order fee</span>
                    <span className="font-semibold text-zinc-950">
                      {formatPaise(bill.smallOrderFeePaise)}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between text-zinc-700 tabular-nums">
                  <span>GST ({settings.taxRatePercent}%)</span>
                  <span className="font-semibold text-zinc-950">{formatPaise(bill.taxPaise)}</span>
                </div>

                {bill.walletUsedPaise > 0 && (
                  <div className="flex items-center justify-between text-[#15803D] tabular-nums">
                    <span>Wallet credit used</span>
                    <span className="font-semibold">-{formatPaise(bill.walletUsedPaise)}</span>
                  </div>
                )}

                <div className="pt-2.5 border-t border-zinc-200 flex items-center justify-between text-base font-bold text-zinc-950 tabular-nums">
                  <span>Grand total</span>
                  <span>{formatPaise(bill.payableTotalPaise)}</span>
                </div>
              </div>

              {checkoutError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-[#ff2f2f] flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{checkoutError}</span>
                </div>
              )}
            </div>

            {/* Sticky Place Order Footer */}
            <div className="bg-white border-t border-zinc-200 p-4 space-y-2.5 shrink-0 pb-safe">
              {!isAuthenticated ? (
                <>
                  <div className="flex items-center justify-between text-xs font-medium text-zinc-700 bg-zinc-100 px-3 py-1.5 rounded-lg tabular-nums">
                    <span>Your cart is saved while you sign in</span>
                    <span className="font-bold text-zinc-950">{formatPaise(bill.payableTotalPaise)}</span>
                  </div>
                  <button
                    type="button"
                    data-testid="cart-signin-cta"
                    onClick={onRequireSignIn}
                    className="w-full h-12 rounded-xl bg-[#ff2f2f] hover:bg-[#e02020] active:scale-95 text-white text-sm font-bold shadow-xs transition-all cursor-pointer tabular-nums"
                  >
                    Sign In to Place Order · {formatPaise(bill.payableTotalPaise)}
                  </button>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs font-medium text-[#15803D] bg-emerald-50 px-3 py-1.5 rounded-lg tabular-nums">
                    <span className="flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5" />
                      <span>
                        {bill.payableTotalPaise === 0
                          ? 'Fully covered by Wallet'
                          : paymentMethod === 'COD'
                            ? 'Pay Cash on Delivery'
                            : 'Scan QR & Submit UTR + Screenshot'}
                      </span>
                    </span>
                    <span className="font-bold">{formatPaise(bill.payableTotalPaise)}</span>
                  </div>
                  <button
                    type="button"
                    data-testid="cart-place-order-btn"
                    disabled={!canPlaceOrder}
                    onClick={handleCheckout}
                    className="w-full h-12 rounded-xl bg-[#ff2f2f] hover:bg-[#e02020] active:scale-95 disabled:bg-zinc-200 disabled:text-zinc-500 text-white text-sm font-bold shadow-xs transition-all cursor-pointer tabular-nums"
                  >
                    {!settings.kitchenOpen
                      ? 'You can order once Kitchen Opens'
                      : submitting
                        ? 'Placing Order...'
                        : bill.payableTotalPaise === 0
                          ? `Place Order (Paid by Wallet) · ${formatPaise(0)}`
                          : paymentMethod === 'COD'
                            ? `Place Order (Cash on Delivery) · ${formatPaise(bill.payableTotalPaise)}`
                            : `Proceed to UPI Payment · ${formatPaise(bill.payableTotalPaise)}`}
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
