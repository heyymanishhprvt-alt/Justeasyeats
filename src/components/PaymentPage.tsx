import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  ImagePlus,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { formatPaise } from '../shared/pricing';
import type { UserAddress } from '../shared/types';

const UPI_ID = '6266416108@mbk';
const QR_IMAGE_PATH = '/assets/aistudio/IMG-20261207-WA0000_02909bd4.jpg';
const TIMER_DURATION_SEC = 180; // 3 minutes
const MAX_SCREENSHOT_DATA_URL_CHARS = 350_000;

interface PaymentPageProps {
  open: boolean;
  amountPaise: number;
  itemCount: number;
  activeAddress: UserAddress | null;
  onBack: () => void;
  onSubmitUpiPayment: (payload: {
    utrNumber: string;
    screenshotDataUrl: string;
  }) => Promise<{ orderId: string; orderNumber: string }>;
  onSubmittedComplete: (result: { orderId: string; orderNumber: string }) => void;
}

function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

async function compressScreenshotFileToDataUrl(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
    throw new Error('Please upload a PNG, JPG, or WebP payment screenshot.');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Image file is too large (max 12 MB).');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read the selected image.'));
    };
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });

  // Resize & compress via canvas so payload fits both Express (500kb) & Firestore cleanly
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Invalid image file.'));
    image.src = rawDataUrl;
  }).catch(() => null);

  if (!img || !img.width || !img.height) {
    if (rawDataUrl.length <= MAX_SCREENSHOT_DATA_URL_CHARS) return rawDataUrl;
    throw new Error('Could not compress image. Please try a smaller screenshot.');
  }

  const maxSide = 900;
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    if (rawDataUrl.length <= MAX_SCREENSHOT_DATA_URL_CHARS) return rawDataUrl;
    throw new Error('Unable to process screenshot in this browser.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let compressed = canvas.toDataURL('image/jpeg', 0.78);
  if (compressed.length > MAX_SCREENSHOT_DATA_URL_CHARS) {
    compressed = canvas.toDataURL('image/jpeg', 0.56);
  }
  if (compressed.length > MAX_SCREENSHOT_DATA_URL_CHARS) {
    throw new Error('Screenshot is still too large after compression. Please crop or upload a smaller image.');
  }
  return compressed;
}

export const PaymentPage: React.FC<PaymentPageProps> = ({
  open,
  amountPaise,
  itemCount,
  activeAddress,
  onBack,
  onSubmitUpiPayment,
  onSubmittedComplete,
}) => {
  const [secondsLeft, setSecondsLeft] = useState(TIMER_DURATION_SEC);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [utrNumber, setUtrNumber] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(null);
  const [screenshotName, setScreenshotName] = useState<string>('');
  const [processingImage, setProcessingImage] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<{
    orderId: string;
    orderNumber: string;
    utrNumber: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setSecondsLeft(TIMER_DURATION_SEC);
      setUtrNumber('');
      setScreenshotDataUrl(null);
      setScreenshotName('');
      setError(null);
      setSubmitting(false);
      setSubmittedResult(null);
      return;
    }
    setSecondsLeft(TIMER_DURATION_SEC);
  }, [open]);

  useEffect(() => {
    if (!open || submittedResult || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, submittedResult, secondsLeft]);

  if (!open) return null;

  const isExpired = secondsLeft <= 0;
  const isUrgent = secondsLeft > 0 && secondsLeft <= 45;
  const amountRupees = (amountPaise / 100).toFixed(2);
  const upiIntentHref = `upi://pay?pa=${encodeURIComponent(UPI_ID)}&pn=${encodeURIComponent('Easy Eats')}&am=${amountRupees}&cu=INR&tn=${encodeURIComponent('Easy Eats Food Order')}`;

  const handleCopyUpi = () => {
    navigator.clipboard?.writeText(UPI_ID).catch(() => {});
    setCopiedUpi(true);
    window.setTimeout(() => setCopiedUpi(false), 2000);
  };

  const handleScreenshotChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setProcessingImage(true);
    try {
      const dataUrl = await compressScreenshotFileToDataUrl(file);
      setScreenshotDataUrl(dataUrl);
      setScreenshotName(file.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to attach screenshot.');
      setScreenshotDataUrl(null);
      setScreenshotName('');
    } finally {
      setProcessingImage(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (isExpired) {
      setError('Payment timer expired. Tap "Restart 3:00 Timer" to continue paying.');
      return;
    }
    const cleanUtr = utrNumber.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{6,40}$/.test(cleanUtr)) {
      setError('Enter a valid 6–40 character UTR / UPI reference number (letters & digits).');
      return;
    }
    if (!screenshotDataUrl) {
      setError('Please attach a screenshot of your completed UPI payment.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await onSubmitUpiPayment({
        utrNumber: cleanUtr,
        screenshotDataUrl,
      });
      setSubmittedResult({
        orderId: result.orderId,
        orderNumber: result.orderNumber,
        utrNumber: cleanUtr,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit payment details.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-testid="manual-upi-payment-page"
      className="min-h-screen bg-[#F8F9FA] text-[#18181B] flex flex-col"
    >
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-zinc-200 px-4 sm:px-6 lg:px-8 py-3">
        <div className="max-w-3xl mx-auto space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={submittedResult ? () => onSubmittedComplete(submittedResult) : onBack}
              disabled={submitting}
              data-testid="payment-page-back-btn"
              className="inline-flex items-center gap-2 px-3 h-9 rounded-xl border border-zinc-200 hover:border-zinc-300 bg-white text-xs sm:text-sm font-bold text-zinc-900 cursor-pointer active:scale-95 transition-transform disabled:opacity-40"
            >
              <ArrowLeft className="w-4 h-4 text-[#ff2b2b]" aria-hidden="true" />
              <span>{submittedResult ? 'View Orders' : 'Back to Cart'}</span>
            </button>

            <div className="text-right tabular-nums">
              <div className="text-[11px] font-medium text-zinc-500">Payable Total</div>
              <div className="text-base sm:text-lg font-extrabold text-zinc-950">
                {formatPaise(amountPaise)}
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-bold">
              <span className="text-[#15803D]">1. Checkout ✓</span>
              <span className={submittedResult ? 'text-[#15803D]' : 'text-[#ff2b2b]'}>
                2. Online UPI Payment {submittedResult ? '✓' : ''}
              </span>
              <span className={submittedResult ? 'text-amber-700' : 'text-zinc-400'}>
                3. Manual Recheck
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-zinc-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  submittedResult ? 'bg-amber-500 w-full' : 'bg-[#ff2b2b] w-2/3'
                }`}
              />
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 px-4 sm:px-6 py-5 sm:py-8">
        <div className="max-w-3xl mx-auto">
          {submittedResult ? (
            <div
              data-testid="upi-verification-submitted"
              className="bg-white rounded-3xl border border-zinc-200 p-6 sm:p-10 text-center space-y-5 shadow-xs"
            >
              <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center">
                <Clock className="w-8 h-8" aria-hidden="true" />
              </div>

              <div className="space-y-2 max-w-md mx-auto">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-bold">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Submitted for Manual Recheck</span>
                </span>
                <h1 className="text-xl sm:text-2xl font-extrabold text-zinc-950">
                  Payment Proof Received!
                </h1>
                <p className="text-sm text-zinc-600 leading-relaxed">
                  Your order <strong className="font-mono text-zinc-950">{submittedResult.orderNumber}</strong>{' '}
                  with UTR <strong className="font-mono text-zinc-950">{submittedResult.utrNumber}</strong>{' '}
                  has been sent for manual verification. As soon as our team confirms the payment,
                  your order will be marked <strong>Confirmed</strong>.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200/80 text-xs text-zinc-700 max-w-sm mx-auto space-y-1 tabular-nums">
                <div className="flex justify-between">
                  <span className="text-zinc-500">Order Number</span>
                  <span className="font-mono font-bold text-zinc-950">{submittedResult.orderNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">Amount Submitted</span>
                  <span className="font-bold text-zinc-950">{formatPaise(amountPaise)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">UTR Reference</span>
                  <span className="font-mono font-bold text-zinc-950">{submittedResult.utrNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-zinc-500">Status</span>
                  <span className="font-bold text-amber-700">Manual Recheck Pending</span>
                </div>
              </div>

              <button
                type="button"
                data-testid="go-to-orders-after-upi-btn"
                onClick={() => onSubmittedComplete(submittedResult)}
                className="px-6 h-12 rounded-xl bg-[#ff2b2b] hover:bg-[#e01f1f] active:scale-95 text-white text-sm font-bold cursor-pointer transition-all"
              >
                Track Order Verification Status
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
              {/* Left Column: Timer + Scan QR Code */}
              <div className="md:col-span-5 space-y-4">
                {/* 3-Minute Countdown Timer Card */}
                <div
                  data-testid="upi-timer-card"
                  className={`rounded-2xl border p-4 space-y-2.5 ${
                    isExpired
                      ? 'bg-red-50 border-red-200'
                      : isUrgent
                        ? 'bg-amber-50 border-amber-200'
                        : 'bg-white border-zinc-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-zinc-800">
                      <Clock
                        className={`w-4 h-4 ${
                          isExpired
                            ? 'text-[#ff2b2b]'
                            : isUrgent
                              ? 'text-amber-600'
                              : 'text-[#ff2b2b]'
                        }`}
                        aria-hidden="true"
                      />
                      <span>{isExpired ? 'QR Window Expired' : 'Pay within 3 minutes'}</span>
                    </div>
                    <span
                      data-testid="upi-countdown-clock"
                      className={`font-mono text-lg font-extrabold tabular-nums ${
                        isExpired
                          ? 'text-[#ff2b2b]'
                          : isUrgent
                            ? 'text-amber-700'
                            : 'text-zinc-950'
                      }`}
                    >
                      {formatCountdown(secondsLeft)}
                    </span>
                  </div>

                  <div className="h-2 w-full rounded-full bg-zinc-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-1000 ${
                        isExpired
                          ? 'bg-[#ff2b2b]'
                          : isUrgent
                            ? 'bg-amber-500'
                            : 'bg-[#15803D]'
                      }`}
                      style={{ width: `${(secondsLeft / TIMER_DURATION_SEC) * 100}%` }}
                    />
                  </div>

                  {isExpired ? (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] font-medium text-red-700">
                        Restart timer if you still need to scan &amp; submit proof.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setSecondsLeft(TIMER_DURATION_SEC);
                        }}
                        data-testid="restart-upi-timer-btn"
                        className="inline-flex items-center gap-1 px-3 h-8 rounded-lg bg-[#ff2b2b] hover:bg-[#e01f1f] text-white text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" aria-hidden="true" />
                        <span>Restart 3:00 Timer</span>
                      </button>
                    </div>
                  ) : (
                    <p className="text-[11px] text-zinc-500">
                      Scan QR with PhonePe, GPay, Paytm, or MobiKwik and submit UTR + screenshot before timer ends.
                    </p>
                  )}
                </div>

                {/* QR Code Display Card */}
                <div className="bg-white rounded-2xl border border-zinc-200 p-4 sm:p-5 space-y-4 text-center">
                  <div className="space-y-0.5">
                    <div className="inline-flex items-center gap-1 text-[11px] font-bold text-[#15803D]">
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Online UPI Payment</span>
                    </div>
                    <h2 className="text-base font-extrabold text-zinc-950">
                      Scan &amp; Pay {formatPaise(amountPaise)}
                    </h2>
                  </div>

                  <div className="relative mx-auto max-w-[240px] rounded-2xl border border-zinc-200 bg-white p-2 overflow-hidden">
                    <img
                      src={QR_IMAGE_PATH}
                      alt="Easy Eats UPI QR Code (6266416108@mbk)"
                      data-testid="upi-qr-image"
                      className={`w-full h-auto rounded-xl object-contain transition-opacity ${
                        isExpired ? 'opacity-25 grayscale' : 'opacity-100'
                      }`}
                    />
                    {isExpired && (
                      <div className="absolute inset-0 flex items-center justify-center p-4">
                        <span className="px-3 py-1.5 rounded-xl bg-zinc-950/85 text-white text-xs font-bold">
                          Timer Expired — Restart Above
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Copyable UPI ID & Deep Link */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-xs">
                      <div className="text-left min-w-0">
                        <div className="text-[10px] font-semibold text-zinc-500">UPI ID</div>
                        <div className="font-mono font-bold text-zinc-950 truncate">{UPI_ID}</div>
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyUpi}
                        className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-white border border-zinc-200 hover:border-zinc-300 text-[11px] font-bold text-zinc-800 shrink-0 cursor-pointer"
                      >
                        {copiedUpi ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#15803D]" />
                            <span className="text-[#15803D]">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>

                    <a
                      href={upiIntentHref}
                      className="w-full h-10 rounded-xl border border-[#ff2b2b]/30 bg-[#fff1f1] hover:bg-[#ffe4e4] text-[#ff2b2b] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <span>Open in UPI App ({formatPaise(amountPaise)})</span>
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </div>

              {/* Right Column: Order Summary + UTR & Screenshot Submission Form */}
              <div className="md:col-span-7 space-y-4">
                {/* Summary */}
                <div className="bg-white rounded-2xl border border-zinc-200 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <MapPin className="w-4 h-4 text-[#ff2b2b] mt-0.5 shrink-0" aria-hidden="true" />
                    <div className="min-w-0 text-xs">
                      <div className="font-bold text-zinc-950 truncate">
                        {itemCount} {itemCount === 1 ? 'item' : 'items'} ·{' '}
                        {activeAddress
                          ? `${activeAddress.label} · ${activeAddress.area}`
                          : 'Manendragarh Delivery'}
                      </div>
                      {activeAddress && (
                        <div className="text-zinc-500 truncate">{activeAddress.line1}</div>
                      )}
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <div className="text-[11px] text-zinc-500">Exact Amount to Pay</div>
                    <div className="text-base font-extrabold text-[#15803D]">
                      {formatPaise(amountPaise)}
                    </div>
                  </div>
                </div>

                {/* Proof Upload Form */}
                <form
                  onSubmit={handleSubmit}
                  className="bg-white rounded-2xl border border-zinc-200 p-4 sm:p-6 space-y-5"
                >
                  <div>
                    <h1 className="text-lg font-extrabold text-zinc-950">
                      Submit Payment Proof
                    </h1>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      After completing payment on the QR code, enter your 12-digit UTR / Transaction ID and attach the screenshot for manual recheck.
                    </p>
                  </div>

                  {/* UTR Number Input */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="upi-utr-input"
                      className="block text-xs font-bold text-zinc-800"
                    >
                      UTR / UPI Transaction Reference Number <span className="text-[#ff2b2b]">*</span>
                    </label>
                    <input
                      id="upi-utr-input"
                      data-testid="upi-utr-input"
                      type="text"
                      value={utrNumber}
                      onChange={(e) => setUtrNumber(e.target.value.toUpperCase())}
                      placeholder="e.g. 432819045612"
                      maxLength={40}
                      required
                      disabled={submitting}
                      className="w-full h-11 px-3.5 rounded-xl border border-zinc-300 text-sm font-mono uppercase text-zinc-950 placeholder:text-zinc-400 placeholder:normal-case focus:border-[#ff2b2b] focus:outline-none"
                    />
                    <p className="text-[11px] text-zinc-500">
                      Found in your UPI app transaction details (usually 12 digits).
                    </p>
                  </div>

                  {/* Screenshot Upload */}
                  <div className="space-y-2">
                    <label
                      htmlFor="upi-screenshot-input"
                      className="block text-xs font-bold text-zinc-800"
                    >
                      Attach Payment Screenshot <span className="text-[#ff2b2b]">*</span>
                    </label>

                    <input
                      ref={fileInputRef}
                      id="upi-screenshot-input"
                      data-testid="upi-screenshot-input"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleScreenshotChange}
                      className="sr-only"
                    />

                    {!screenshotDataUrl ? (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={processingImage || submitting}
                        data-testid="upi-upload-trigger-btn"
                        className="w-full py-7 px-4 rounded-2xl border-2 border-dashed border-zinc-300 hover:border-[#ff2b2b] hover:bg-[#fff8f8] transition-colors flex flex-col items-center justify-center gap-2 text-center cursor-pointer disabled:opacity-50"
                      >
                        {processingImage ? (
                          <>
                            <Loader2 className="w-6 h-6 text-[#ff2b2b] animate-spin" />
                            <span className="text-xs font-semibold text-zinc-700">
                              Compressing screenshot…
                            </span>
                          </>
                        ) : (
                          <>
                            <div className="w-11 h-11 rounded-xl bg-[#fff1f1] text-[#ff2b2b] flex items-center justify-center">
                              <ImagePlus className="w-5 h-5" aria-hidden="true" />
                            </div>
                            <div className="text-xs font-bold text-zinc-900">
                              Tap to attach UPI payment screenshot
                            </div>
                            <div className="text-[11px] text-zinc-500">
                              Supports PNG, JPG, WebP (auto-optimized)
                            </div>
                          </>
                        )}
                      </button>
                    ) : (
                      <div className="rounded-2xl border border-zinc-200 p-3 bg-zinc-50 space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#15803D] flex items-center gap-1.5 truncate">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span className="truncate">{screenshotName || 'Payment screenshot attached'}</span>
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              className="px-2.5 py-1 rounded-lg bg-white border border-zinc-200 text-[11px] font-bold text-zinc-800 hover:border-zinc-300 cursor-pointer"
                            >
                              Change
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setScreenshotDataUrl(null);
                                setScreenshotName('');
                              }}
                              aria-label="Remove attached screenshot"
                              className="p-1.5 rounded-lg bg-white border border-zinc-200 text-zinc-500 hover:text-[#ff2b2b] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        <img
                          src={screenshotDataUrl}
                          alt="Attached UPI payment screenshot preview"
                          data-testid="upi-screenshot-preview"
                          className="w-full max-h-56 object-contain rounded-xl border border-zinc-200 bg-white"
                        />
                      </div>
                    )}
                  </div>

                  {error && (
                    <div
                      role="alert"
                      className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-[#ff2b2b] flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{error}</span>
                    </div>
                  )}

                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-950 leading-relaxed">
                    <strong>Manual Recheck Policy:</strong> After submission, our team manually verifies your UTR and screenshot. Your order status will update automatically once marked <strong>Success</strong> or <strong>Failed</strong>.
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || processingImage || isExpired}
                    data-testid="submit-upi-payment-btn"
                    className="w-full h-12 rounded-xl bg-[#ff2b2b] hover:bg-[#e01f1f] active:scale-95 disabled:bg-zinc-200 disabled:text-zinc-500 text-white text-sm font-bold shadow-xs transition-all cursor-pointer tabular-nums flex items-center justify-center gap-2"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Submitting for Manual Recheck…</span>
                      </>
                    ) : (
                      <span>Submit Payment Details · {formatPaise(amountPaise)}</span>
                    )}
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
