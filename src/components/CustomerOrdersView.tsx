import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  MapPin,
  Layers,
  RotateCcw,
  XCircle,
  ChefHat,
  PackageCheck,
  Phone,
  Navigation,
  Star,
  Bike,
  ExternalLink,
  ShieldCheck,
  AlertCircle,
  X,
} from 'lucide-react';
import { formatPaise } from '../shared/pricing';
import type { OrderReview, OrderStatus, ParentOrder } from '../shared/types';

interface CustomerOrdersViewProps {
  orders: ParentOrder[];
  reviews?: OrderReview[];
  initialSelectedOrderId: string | null;
  onCancelOrder: (
    orderId: string,
  ) => Promise<{ cancelled: boolean; adminManaged?: boolean } | void>;
  onContactSupport?: (orderNumber: string) => void;
  onReorder: (order: ParentOrder) => void;
  onBrowseMenu: () => void;
  onSubmitReview?: (payload: {
    orderId: string;
    rating: number;
    comment: string;
  }) => Promise<void>;
}

const TIMELINE_STEPS: { key: string; label: string; statuses: OrderStatus[] }[] = [
  { key: 'placed', label: 'Order Placed', statuses: ['PLACED', 'PENDING'] },
  { key: 'confirmed', label: 'Confirmed', statuses: ['CONFIRMED'] },
  { key: 'preparing', label: 'Preparing', statuses: ['PREPARING'] },
  { key: 'ofd', label: 'Out for Delivery', statuses: ['OUT_FOR_DELIVERY'] },
  { key: 'delivered', label: 'Delivered', statuses: ['DELIVERED'] },
];

function getStepIndex(status: OrderStatus): number {
  return TIMELINE_STEPS.findIndex((s) => s.statuses.includes(status));
}

function calcDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatStatusLabel(status: string): string {
  return status
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export const CustomerOrdersView: React.FC<CustomerOrdersViewProps> = ({
  orders,
  reviews = [],
  initialSelectedOrderId,
  onCancelOrder,
  onContactSupport,
  onReorder,
  onBrowseMenu,
  onSubmitReview,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(
    initialSelectedOrderId ?? orders[0]?.id ?? null,
  );
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [adminCancelOrderIds, setAdminCancelOrderIds] = useState<string[]>([]);
  const [reviewRating, setReviewRating] = useState<number>(5);
  const [reviewComment, setReviewComment] = useState<string>('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [zoomedScreenshotUrl, setZoomedScreenshotUrl] = useState<string | null>(null);

  useEffect(() => {
    if (initialSelectedOrderId) {
      setSelectedId(initialSelectedOrderId);
    }
  }, [initialSelectedOrderId]);

  const selectedOrder =
    orders.find((o) => o.id === selectedId) ?? orders[0] ?? null;

  useEffect(() => {
    setReviewRating(5);
    setReviewComment('');
    setReviewError(null);
  }, [selectedOrder?.id]);

  const existingReview = selectedOrder
    ? reviews.find((r) => r.orderId === selectedOrder.id) ?? null
    : null;

  if (orders.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center space-y-4">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-white border border-zinc-200 flex items-center justify-center text-zinc-400">
          <PackageCheck className="w-7 h-7" />
        </div>
        <h1 className="text-2xl font-bold text-zinc-950">No orders yet</h1>
        <p className="text-sm text-zinc-500 max-w-md mx-auto">
          Once you place an order, you can follow it live right here, from kitchen to your door.
        </p>
        <button
          type="button"
          onClick={onBrowseMenu}
          className="px-5 py-3 bg-[#ff2f2f] hover:bg-[#e02020] text-white text-sm font-semibold rounded-xl cursor-pointer"
        >
          Browse Unified Menu
        </button>
      </div>
    );
  }

  const activeStepIdx = selectedOrder ? getStepIndex(selectedOrder.status) : -1;
  const isTerminalNegative =
    selectedOrder &&
    selectedOrder.status === 'CANCELLED';

  const handleCancel = async (orderId: string) => {
    setCancelling(true);
    try {
      const result = await onCancelOrder(orderId);
      setConfirmCancelId(null);
      if (result && result.adminManaged) {
        setAdminCancelOrderIds((prev) => (prev.includes(orderId) ? prev : [...prev, orderId]));
      }
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 pb-24 md:pb-16 space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-950">
          My Orders & Live Tracking
        </h1>
        <p className="text-sm text-zinc-500 mt-1">
          One delivery timeline, even when your meal comes from multiple kitchens.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left column: Order History List */}
        <div className="lg:col-span-4 space-y-3">
          {orders.map((order) => {
            const isSelected = selectedOrder?.id === order.id;
            const totalItems = order.fulfilmentGroups.reduce(
              (sum, g) => sum + g.items.reduce((s, i) => s + i.quantity, 0),
              0,
            );
            return (
              <button
                key={order.id}
                type="button"
                onClick={() => setSelectedId(order.id)}
                className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer space-y-2 ${
                  isSelected
                    ? 'bg-white border-[#ff2f2f] shadow-sm'
                    : 'bg-white border-zinc-200 hover:border-zinc-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-bold text-zinc-950">
                    {order.orderNumber}
                  </span>
                  <span
                    className={`text-xs font-semibold ${
                      order.status === 'DELIVERED'
                        ? 'text-[#15803D]'
                        : order.status === 'CANCELLED'
                          ? 'text-[#ff2f2f]'
                          : 'text-amber-700'
                    }`}
                  >
                    {formatStatusLabel(order.status)}
                  </span>
                </div>
                <div className="text-xs text-zinc-600 line-clamp-1">
                  {order.fulfilmentGroups
                    .flatMap((g) => g.items.map((i) => `${i.quantity}× ${i.itemName}`))
                    .join(', ')}
                </div>
                <div className="flex items-center justify-between text-xs text-zinc-500 tabular-nums pt-1 border-t border-zinc-100">
                  <span>
                    {totalItems} {totalItems === 1 ? 'item' : 'items'} ·{' '}
                    {order.fulfilmentGroups.length}{' '}
                    {order.fulfilmentGroups.length === 1 ? 'source' : 'sources'}
                  </span>
                  <span className="font-bold text-zinc-950">
                    {formatPaise(order.bill.payableTotalPaise)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Right column: Selected Order Live Tracker & Snapshot Receipt */}
        {selectedOrder && (
          <div className="lg:col-span-8 space-y-5">
            {/* Live Status Card */}
            <div className="bg-white rounded-2xl border border-zinc-200 p-5 sm:p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2.5 text-xs text-zinc-500 font-medium">
                    <span className="font-mono font-bold text-zinc-900">
                      {selectedOrder.orderNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{new Date(selectedOrder.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedOrder.paymentMethod}</span>
                  </div>
                  <h2 className="text-xl font-bold text-zinc-950 mt-1">
                    {selectedOrder.status === 'PENDING_PAYMENT'
                      ? 'Manual Payment Recheck Pending'
                      : selectedOrder.status === 'DELIVERED'
                        ? 'Delivered — Enjoy your meal!'
                        : selectedOrder.status === 'OUT_FOR_DELIVERY'
                          ? 'Your order is on the way'
                          : isTerminalNegative
                            ? `Order ${formatStatusLabel(selectedOrder.status)}`
                            : `Estimated arrival in ${selectedOrder.estimatedMins} mins`}
                  </h2>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {(selectedOrder.status === 'PLACED' ||
                    selectedOrder.status === 'PENDING' ||
                    selectedOrder.status === 'CONFIRMED') &&
                    !adminCancelOrderIds.includes(selectedOrder.id) && (
                      confirmCancelId === selectedOrder.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={cancelling}
                            onClick={() => handleCancel(selectedOrder.id)}
                            className="inline-flex items-center gap-1 px-3 py-2 text-xs font-bold text-white bg-[#ff2f2f] hover:bg-[#e02020] rounded-xl cursor-pointer disabled:opacity-60"
                          >
                            {cancelling ? 'Cancelling...' : 'Confirm Cancel'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmCancelId(null)}
                            className="px-3 py-2 text-xs font-semibold text-zinc-600 bg-zinc-100 rounded-xl cursor-pointer"
                          >
                            Keep
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmCancelId(selectedOrder.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#ff2f2f] border border-[#ff2f2f]/30 hover:bg-[#fff1f1] rounded-xl cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Cancel Order</span>
                        </button>
                      )
                    )}
                  <button
                    type="button"
                    onClick={() => onReorder(selectedOrder)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded-xl cursor-pointer transition-none"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reorder</span>
                  </button>
                </div>
              </div>

              {adminCancelOrderIds.includes(selectedOrder.id) && !isTerminalNegative && (
                <div
                  role="status"
                  className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950"
                >
                  <span>
                    Cancellations for live kitchen orders are handled by Easy Eats Support. Please
                    mention order <strong className="font-mono">{selectedOrder.orderNumber}</strong>.
                  </span>
                  {onContactSupport && (
                    <button
                      type="button"
                      onClick={() => onContactSupport(selectedOrder.orderNumber)}
                      className="px-3 h-8 rounded-lg bg-white border border-amber-300 text-amber-950 font-bold hover:bg-amber-100 cursor-pointer whitespace-nowrap"
                    >
                      Contact Support
                    </button>
                  )}
                </div>
              )}

              {/* Manual UPI Verification Banner */}
              {(selectedOrder.manualVerificationStatus === 'PENDING_VERIFICATION' ||
                selectedOrder.status === 'PENDING_PAYMENT') && (
                <div
                  data-testid="order-manual-payment-pending-banner"
                  className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                        <span>Manual UPI Payment Recheck Pending</span>
                      </div>
                      <p className="text-xs text-amber-900">
                        Our team is verifying your UPI payment proof. Once marked <strong>Success</strong>,
                        your order moves straight to <strong>Confirmed</strong>.
                      </p>
                      {selectedOrder.utrNumber && (
                        <div className="text-xs font-mono font-bold text-zinc-900">
                          UTR Reference: {selectedOrder.utrNumber}
                        </div>
                      )}
                    </div>
                    {selectedOrder.paymentScreenshotUrl && (
                      <button
                        type="button"
                        onClick={() => setZoomedScreenshotUrl(selectedOrder.paymentScreenshotUrl!)}
                        className="shrink-0 rounded-lg border border-amber-300 bg-white p-1 hover:border-amber-500 cursor-pointer"
                        title="View attached payment screenshot"
                      >
                        <img
                          src={selectedOrder.paymentScreenshotUrl}
                          alt="Submitted payment proof"
                          className="w-16 h-16 object-cover rounded-md"
                        />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {selectedOrder.manualVerificationStatus === 'SUCCESS' && (
                <div
                  data-testid="order-manual-payment-verified-banner"
                  className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-950"
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <ShieldCheck className="w-4 h-4 text-[#15803D] shrink-0" aria-hidden="true" />
                    <span>
                      UPI Payment Verified
                      {selectedOrder.utrNumber ? ` · UTR ${selectedOrder.utrNumber}` : ''}
                    </span>
                  </div>
                  {selectedOrder.paymentVerificationNote && (
                    <span className="text-emerald-800">{selectedOrder.paymentVerificationNote}</span>
                  )}
                </div>
              )}

              {/* Unified Customer Progress Stepper (5 steps) */}
              {selectedOrder.status === 'PENDING_PAYMENT' ? null : !isTerminalNegative ? (
                <div className="overflow-x-auto no-scrollbar pb-1">
                  <ol className="grid grid-cols-5 min-w-[420px] gap-2">
                    {TIMELINE_STEPS.map((step, idx) => {
                      const isDeliveredFinal = selectedOrder.status === 'DELIVERED';
                      const done = isDeliveredFinal || activeStepIdx >= idx;
                      const current = !isDeliveredFinal && activeStepIdx === idx;
                      return (
                        <li key={step.key} className="flex flex-col items-center text-center gap-2">
                          <div className="w-full flex items-center">
                            <div
                              className={`h-0.5 flex-1 ${
                                idx === 0
                                  ? 'bg-transparent'
                                  : done
                                    ? 'bg-[#15803D]'
                                    : 'bg-zinc-200'
                              }`}
                            />
                            <div
                              className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-[11px] font-bold ${
                                current
                                  ? 'bg-[#ff2f2f] text-white ring-4 ring-[#ff2f2f]/20 animate-pulse'
                                  : done
                                    ? 'bg-[#15803D] text-white'
                                    : 'bg-zinc-200 text-zinc-500'
                              }`}
                            >
                              {done && !current ? '✓' : idx + 1}
                            </div>
                            <div
                              className={`h-0.5 flex-1 ${
                                idx === TIMELINE_STEPS.length - 1
                                  ? 'bg-transparent'
                                  : activeStepIdx > idx
                                    ? 'bg-[#15803D]'
                                    : 'bg-zinc-200'
                              }`}
                            />
                          </div>
                          <span
                            className={`text-[11px] leading-tight ${
                              current
                                ? 'font-bold text-zinc-950'
                                : done
                                  ? 'font-medium text-zinc-700'
                                  : 'text-zinc-400'
                            }`}
                          >
                            {step.label}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-900 space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      {selectedOrder.manualVerificationStatus === 'FAILED'
                        ? 'UPI Payment Verification Failed'
                        : selectedOrder.cancellationReason || 'This order was cancelled.'}
                    </span>
                  </div>
                  {selectedOrder.manualVerificationStatus === 'FAILED' && (
                    <div className="text-xs text-red-800">
                      {selectedOrder.paymentVerificationNote ||
                        selectedOrder.cancellationReason ||
                        'Payment could not be confirmed during manual recheck.'}
                      {selectedOrder.utrNumber ? ` (UTR: ${selectedOrder.utrNumber})` : ''}
                    </div>
                  )}
                  {selectedOrder.bill.refundedPaise > 0 && (
                    <div className="text-xs mt-1 tabular-nums">
                      Wallet credit released: {formatPaise(selectedOrder.bill.refundedPaise)}
                    </div>
                  )}
                </div>
              )}

              {/* Delivery summary ("Delivering to" + ETA card) */}
              {!isTerminalNegative && (
                <div className="p-4 rounded-xl bg-zinc-50 border border-zinc-200/70 flex items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-500">
                      <MapPin className="w-4 h-4 text-[#ff2f2f]" aria-hidden="true" />
                      <span>Delivering to</span>
                    </div>
                    <div className="text-sm font-bold text-zinc-950">
                      {selectedOrder.deliveryAddress.label} · {selectedOrder.deliveryAddress.area}
                    </div>
                  </div>
                  {selectedOrder.status !== 'DELIVERED' && (
                    <div className="text-right">
                      <div className="text-xs font-semibold text-zinc-500">Estimated</div>
                      <div className="text-sm font-bold text-zinc-950 tabular-nums">
                        {selectedOrder.estimatedMins} mins
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Live Rider Details & Live GPS Coordinates */}
              {!isTerminalNegative &&
                (selectedOrder.riderName ||
                  selectedOrder.riderPhone ||
                  (selectedOrder.riderLat != null && selectedOrder.riderLng != null)) && (
                  <div
                    data-testid="live-rider-card"
                    className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200/80 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-[#15803D] text-white flex items-center justify-center shrink-0">
                          <Bike className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-[#15803D]">
                            Delivery Partner
                          </div>
                          <div className="text-sm font-bold text-zinc-950 truncate">
                            {selectedOrder.riderName ?? 'Assigned Easy Eats Rider'}
                          </div>
                          {selectedOrder.riderPhone && (
                            <div className="text-xs text-zinc-600 font-mono">
                              {selectedOrder.riderPhone}
                            </div>
                          )}
                        </div>
                      </div>

                      {selectedOrder.riderPhone && (
                        <a
                          href={`tel:${selectedOrder.riderPhone}`}
                          className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl bg-[#15803D] hover:bg-emerald-800 text-white text-xs font-bold whitespace-nowrap"
                        >
                          <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Call Rider</span>
                        </a>
                      )}
                    </div>

                    {selectedOrder.riderLat != null && selectedOrder.riderLng != null && (
                      <div
                        data-testid="live-rider-gps"
                        className="pt-2.5 border-t border-emerald-200/70 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 text-zinc-700 font-medium">
                          <Navigation className="w-3.5 h-3.5 text-[#15803D] shrink-0" aria-hidden="true" />
                          <span className="font-mono tabular-nums">
                            GPS: {selectedOrder.riderLat.toFixed(4)}, {selectedOrder.riderLng.toFixed(4)}
                          </span>
                          <span className="text-zinc-500 tabular-nums">
                            ·{' '}
                            {calcDistanceKm(
                              selectedOrder.riderLat,
                              selectedOrder.riderLng,
                              selectedOrder.deliveryAddress.lat,
                              selectedOrder.deliveryAddress.lng,
                            ).toFixed(1)}{' '}
                            km away
                          </span>
                        </div>
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${selectedOrder.riderLat},${selectedOrder.riderLng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-bold text-[#15803D] hover:underline whitespace-nowrap"
                        >
                          <span>View Live Map</span>
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </a>
                      </div>
                    )}
                  </div>
                )}

              {/* Order Rating & Review Card (for DELIVERED orders) */}
              {selectedOrder.status === 'DELIVERED' && onSubmitReview && (
                <div
                  data-testid="order-review-card"
                  className="p-4 rounded-xl bg-amber-50/70 border border-amber-200/80 space-y-3"
                >
                  {existingReview ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-amber-950">
                          Your Review
                        </span>
                        <div className="flex items-center gap-0.5" aria-label={`Rated ${existingReview.rating} out of 5`}>
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              className={`w-4 h-4 ${
                                star <= existingReview.rating
                                  ? 'fill-amber-400 text-amber-400'
                                  : 'text-zinc-300'
                              }`}
                              aria-hidden="true"
                            />
                          ))}
                        </div>
                      </div>
                      {existingReview.comment && (
                        <p className="text-xs text-zinc-700 leading-relaxed">
                          &ldquo;{existingReview.comment}&rdquo;
                        </p>
                      )}
                    </div>
                  ) : (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setReviewError(null);
                        setSubmittingReview(true);
                        try {
                          await onSubmitReview({
                            orderId: selectedOrder.id,
                            rating: reviewRating,
                            comment: reviewComment.trim(),
                          });
                          setReviewComment('');
                        } catch (err) {
                          setReviewError(
                            err instanceof Error ? err.message : 'Could not submit review.',
                          );
                        } finally {
                          setSubmittingReview(false);
                        }
                      }}
                      className="space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-zinc-950">
                            Rate Your Delivery &amp; Meal
                          </div>
                          <div className="text-xs text-zinc-600">
                            Share feedback directly with Easy Eats kitchens &amp; riders
                          </div>
                        </div>
                        <div className="flex items-center gap-1" role="radiogroup" aria-label="Order rating">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              type="button"
                              role="radio"
                              aria-checked={reviewRating === star}
                              aria-label={`${star} star${star > 1 ? 's' : ''}`}
                              onClick={() => setReviewRating(star)}
                              className="p-1 cursor-pointer transition-transform active:scale-90"
                            >
                              <Star
                                className={`w-5 h-5 ${
                                  star <= reviewRating
                                    ? 'fill-amber-400 text-amber-400'
                                    : 'text-zinc-300 hover:text-amber-300'
                                }`}
                              />
                            </button>
                          ))}
                        </div>
                      </div>

                      <textarea
                        rows={2}
                        value={reviewComment}
                        onChange={(e) => setReviewComment(e.target.value)}
                        placeholder="How was the food quality, packaging, and delivery speed? (optional)"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-amber-200 bg-white text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-[#ff2f2f] focus:outline-none resize-none"
                      />

                      {reviewError && (
                        <p role="alert" className="text-xs font-semibold text-[#ff2f2f]">
                          {reviewError}
                        </p>
                      )}

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={submittingReview}
                          data-testid="submit-order-review-btn"
                          className="px-4 h-9 rounded-xl bg-[#ff2f2f] hover:bg-[#e02020] disabled:opacity-60 text-white text-xs font-bold cursor-pointer active:scale-95 transition-all"
                        >
                          {submittingReview ? 'Submitting...' : 'Submit Review'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>

            {/* Multi-Source Preparation Breakdown & Immutable Receipt */}
            <div className="bg-white rounded-2xl border border-zinc-200 p-5 sm:p-6 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-zinc-950 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[#ff2f2f]" aria-hidden="true" />
                  <span>
                    Order Items ({selectedOrder.fulfilmentGroups.length}{' '}
                    {selectedOrder.fulfilmentGroups.length === 1 ? 'Kitchen' : 'Kitchens'})
                  </span>
                </h3>
                <span className="text-xs text-zinc-500">Prices locked at order time</span>
              </div>

              <div className="space-y-4">
                {selectedOrder.fulfilmentGroups.map((group) => (
                  <div
                    key={group.id}
                    className="rounded-xl border border-zinc-200/80 overflow-hidden"
                  >
                    <div className="px-4 py-2.5 bg-zinc-50 border-b border-zinc-200/70 flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 font-semibold text-zinc-900">
                        <ChefHat className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
                        <span>
                          Kitchen {group.sequence}: {group.sourceName}
                        </span>
                      </div>
                      <span
                        className={`font-semibold ${
                          group.status === 'READY' ? 'text-[#15803D]' : 'text-amber-700'
                        }`}
                      >
                        {formatStatusLabel(group.status)}
                      </span>
                    </div>
                    <div className="divide-y divide-zinc-100">
                      {group.items.map((item) => (
                        <div
                          key={item.id}
                          className="px-4 py-3 flex items-start justify-between gap-3 text-sm"
                        >
                          <div>
                            <div className="font-semibold text-zinc-950">
                              {item.quantity}× {item.itemName}
                            </div>
                            {item.sourceName && (
                              <div className="text-xs text-zinc-500">From {item.sourceName}</div>
                            )}
                            {(item.variantName || item.addOnNames.length > 0) && (
                              <div className="text-xs text-zinc-500 mt-0.5">
                                {[item.variantName, ...item.addOnNames].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </div>
                          <span className="font-semibold text-zinc-900 tabular-nums">
                            {formatPaise(item.lineTotalPaise)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Delivery Address + Bill Summary */}
              <div className="pt-4 border-t border-zinc-100 grid grid-cols-1 sm:grid-cols-2 gap-5 text-xs sm:text-sm">
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-zinc-500 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#ff2f2f]" />
                    <span>Delivery Address</span>
                  </div>
                  <div className="font-semibold text-zinc-900">
                    {selectedOrder.deliveryAddress.label} · {selectedOrder.deliveryAddress.area}
                  </div>
                  <div className="text-zinc-600">
                    {selectedOrder.deliveryAddress.line1}, {selectedOrder.deliveryAddress.city} -{' '}
                    {selectedOrder.deliveryAddress.pincode}
                  </div>
                  {selectedOrder.instructions && (
                    <div className="text-xs text-zinc-500 pt-1">
                      Note: &quot;{selectedOrder.instructions}&quot;
                    </div>
                  )}
                </div>

                <div className="space-y-1.5 tabular-nums">
                  <div className="flex justify-between text-zinc-600">
                    <span>Items Subtotal</span>
                    <span>{formatPaise(selectedOrder.bill.itemsSubtotalPaise)}</span>
                  </div>
                  {selectedOrder.bill.couponDiscountPaise > 0 && (
                    <div className="flex justify-between text-[#15803D]">
                      <span>Coupon ({selectedOrder.bill.couponCode})</span>
                      <span>-{formatPaise(selectedOrder.bill.couponDiscountPaise)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-zinc-600">
                    <span>Delivery & taxes</span>
                    <span>
                      {formatPaise(
                        selectedOrder.bill.deliveryFeePaise +
                          selectedOrder.bill.smallOrderFeePaise +
                          selectedOrder.bill.taxPaise,
                      )}
                    </span>
                  </div>
                  {selectedOrder.bill.walletUsedPaise > 0 && (
                    <div className="flex justify-between text-[#15803D]">
                      <span>Wallet Applied</span>
                      <span>-{formatPaise(selectedOrder.bill.walletUsedPaise)}</span>
                    </div>
                  )}
                  {selectedOrder.bill.refundedPaise > 0 && (
                    <div className="flex justify-between text-[#15803D]">
                      <span>Refunded to Wallet</span>
                      <span>{formatPaise(selectedOrder.bill.refundedPaise)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-zinc-950 pt-2 border-t border-zinc-200">
                    <span>
                      {selectedOrder.paymentStatus === 'PAID'
                        ? `Total Paid (${selectedOrder.paymentMethod})`
                        : `Order Total (${selectedOrder.paymentMethod})`}
                    </span>
                    <span>{formatPaise(selectedOrder.bill.payableTotalPaise)}</span>
                  </div>
                </div>
              </div>

              {/* Order updates */}
              <div className="pt-4 border-t border-zinc-100 space-y-2.5">
                <h4 className="text-xs font-bold text-zinc-700 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Order updates</span>
                </h4>
                <ul className="space-y-2">
                  {[...selectedOrder.statusHistory].reverse().map((ev) => (
                    <li
                      key={ev.id}
                      className="flex items-start justify-between gap-4 text-xs text-zinc-600"
                    >
                      <div className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#15803D] mt-0.5 shrink-0" />
                        <span>
                          <strong className="text-zinc-900">{ev.note}</strong>
                        </span>
                      </div>
                      <span className="text-zinc-400 whitespace-nowrap tabular-nums">
                        {new Date(ev.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Payment Screenshot Lightbox */}
      {zoomedScreenshotUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Payment screenshot preview"
          className="fixed inset-0 z-50 bg-zinc-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setZoomedScreenshotUrl(null)}
        >
          <div
            className="relative max-w-lg w-full bg-white rounded-2xl p-3 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold text-zinc-900">Submitted UPI Payment Screenshot</span>
              <button
                type="button"
                onClick={() => setZoomedScreenshotUrl(null)}
                aria-label="Close preview"
                className="w-8 h-8 rounded-lg hover:bg-zinc-100 flex items-center justify-center text-zinc-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={zoomedScreenshotUrl}
              alt="Submitted UPI payment proof full view"
              className="w-full max-h-[75vh] object-contain rounded-xl bg-zinc-50"
            />
          </div>
        </div>
      )}
    </div>
  );
};
