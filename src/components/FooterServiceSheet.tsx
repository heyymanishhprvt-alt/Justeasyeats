import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Leaf,
  Train,
  Utensils,
  X,
} from 'lucide-react';

export type FooterServiceMode = 'train' | 'tiffin' | 'schedule';

export interface TrainBookingPayload {
  type: 'train';
  id: string;
  pnr: string;
  train: string;
  date: string;
  time: string;
  arrival: string;
  coach: string;
  seat: string;
  phone: string;
  createdAt: string;
}

export interface TiffinBookingPayload {
  type: 'tiffin';
  id: string;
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
  createdAt: string;
}

export interface ScheduleBookingPayload {
  type: 'schedule';
  id: string;
  name: string;
  phone: string;
  address: string;
  date: string;
  dayLabel: 'today' | 'tomorrow';
  time: string;
  items: string;
  paymentMethod: 'UPI' | 'Card' | 'Wallet';
  note: string;
  createdAt: string;
}

export type ServiceBookingRecord =
  | TrainBookingPayload
  | TiffinBookingPayload
  | ScheduleBookingPayload;

interface FooterServiceSheetProps {
  mode: FooterServiceMode | null;
  defaultName?: string;
  defaultPhone?: string;
  defaultAddress?: string;
  onClose: () => void;
  onTrainConfirmed?: (booking: TrainBookingPayload) => void;
  onTiffinConfirmed?: (booking: TiffinBookingPayload) => void;
  onScheduleConfirmed?: (booking: ScheduleBookingPayload) => void;
}

const TIFFIN_PLANS = [
  {
    id: 'lunch',
    name: 'Lunch',
    title: 'Lunch · 26 days',
    subtitle: 'Roti, sabzi, dal, rice, salad · ₹2,600',
    price: 2600,
  },
  {
    id: 'dinner',
    name: 'Dinner',
    title: 'Dinner · 26 days',
    subtitle: 'Roti, sabzi, dal, rice, sweet (Sun) · ₹2,600',
    price: 2600,
  },
  {
    id: 'combo',
    name: 'Lunch + Dinner',
    title: 'Lunch + Dinner · 26 days',
    subtitle: 'Best value · ₹4,800',
    price: 4800,
  },
] as const;

const PAYMENT_OPTIONS = ['UPI', 'Card', 'Wallet'] as const;

const STORAGE_KEY = 'easyeats_service_bookings';

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTomorrowIso(): string {
  const next = new Date();
  next.setDate(next.getDate() + 1);
  const y = next.getFullYear();
  const m = String(next.getMonth() + 1).padStart(2, '0');
  const d = String(next.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeTenDigitPhone(raw?: string): string {
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

function buildDeliverySlots(): { slots: string[]; dayLabel: 'today' | 'tomorrow'; dateIso: string } {
  const nowHour = new Date().getHours();
  const startToday = Math.max(9, nowHour + 2);
  const todaySlots: string[] = [];
  for (let h = startToday; h <= 22; h += 1) {
    todaySlots.push(`${String(h).padStart(2, '0')}:00`, `${String(h).padStart(2, '0')}:30`);
  }
  if (todaySlots.length > 0) {
    return { slots: todaySlots, dayLabel: 'today', dateIso: getTodayIso() };
  }
  const tomorrowSlots: string[] = [];
  for (let h = 9; h <= 22; h += 1) {
    tomorrowSlots.push(`${String(h).padStart(2, '0')}:00`, `${String(h).padStart(2, '0')}:30`);
  }
  return { slots: tomorrowSlots, dayLabel: 'tomorrow', dateIso: getTomorrowIso() };
}

function persistBooking(record: ServiceBookingRecord): void {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: ServiceBookingRecord[] = raw ? JSON.parse(raw) : [];
    const next = [record, ...(Array.isArray(parsed) ? parsed : [])].slice(0, 30);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export const FooterServiceSheet: React.FC<FooterServiceSheetProps> = ({
  mode,
  defaultName = '',
  defaultPhone = '',
  defaultAddress = '',
  onClose,
  onTrainConfirmed,
  onTiffinConfirmed,
  onScheduleConfirmed,
}) => {
  const todayIso = useMemo(() => getTodayIso(), []);
  const slotMeta = useMemo(() => buildDeliverySlots(), [mode]);

  // Train Delivery state
  const [pnr, setPnr] = useState('');
  const [trainName, setTrainName] = useState('');
  const [trainTime, setTrainTime] = useState('');
  const [trainDate, setTrainDate] = useState(todayIso);
  const [coach, setCoach] = useState('');
  const [seat, setSeat] = useState('');
  const [trainPhone, setTrainPhone] = useState('');
  const [trainErrors, setTrainErrors] = useState<Record<string, string>>({});
  const [trainResult, setTrainResult] = useState<TrainBookingPayload | null>(null);

  // Tiffin Service state
  const [tiffinName, setTiffinName] = useState('');
  const [tiffinPhone, setTiffinPhone] = useState('');
  const [tiffinAddr, setTiffinAddr] = useState('');
  const [tiffinPlanId, setTiffinPlanId] = useState<(typeof TIFFIN_PLANS)[number]['id']>('lunch');
  const [tiffinFoodType, setTiffinFoodType] = useState<'Veg' | 'Non-Veg'>('Veg');
  const [tiffinStart, setTiffinStart] = useState(todayIso);
  const [tiffinMonths, setTiffinMonths] = useState<number>(1);
  const [tiffinNote, setTiffinNote] = useState('');
  const [tiffinErrors, setTiffinErrors] = useState<Record<string, string>>({});
  const [tiffinResult, setTiffinResult] = useState<TiffinBookingPayload | null>(null);

  // Schedule Delivery state
  const [schedName, setSchedName] = useState('');
  const [schedPhone, setSchedPhone] = useState('');
  const [schedAddr, setSchedAddr] = useState('');
  const [schedSlot, setSchedSlot] = useState<string>('');
  const [schedItems, setSchedItems] = useState('');
  const [schedPay, setSchedPay] = useState<(typeof PAYMENT_OPTIONS)[number]>('UPI');
  const [schedNote, setSchedNote] = useState('');
  const [schedErrors, setSchedErrors] = useState<Record<string, string>>({});
  const [schedResult, setSchedResult] = useState<ScheduleBookingPayload | null>(null);

  // Reset errors/results only when sheet opens or switches mode
  useEffect(() => {
    if (!mode) return;
    const cleanPhone = normalizeTenDigitPhone(defaultPhone);
    const cleanName = defaultName.trim();
    const cleanAddr = defaultAddress.trim();

    if (mode === 'train') {
      setTrainDate(getTodayIso());
      setTrainPhone((prev) => prev || cleanPhone);
      setTrainErrors({});
      setTrainResult(null);
    } else if (mode === 'tiffin') {
      setTiffinStart(getTodayIso());
      setTiffinName((prev) => prev || cleanName);
      setTiffinPhone((prev) => prev || cleanPhone);
      setTiffinAddr((prev) => prev || cleanAddr);
      setTiffinErrors({});
      setTiffinResult(null);
    } else if (mode === 'schedule') {
      setSchedName((prev) => prev || cleanName);
      setSchedPhone((prev) => prev || cleanPhone);
      setSchedAddr((prev) => prev || cleanAddr);
      setSchedSlot('');
      setSchedErrors({});
      setSchedResult(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Close on Escape
  useEffect(() => {
    if (!mode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, onClose]);

  if (!mode) return null;

  const selectedPlan = TIFFIN_PLANS.find((p) => p.id === tiffinPlanId) ?? TIFFIN_PLANS[0];
  const tiffinTotal = selectedPlan.price * tiffinMonths;

  const handleSubmitTrain = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const vPnr = pnr.trim();
    const vTrain = trainName.trim();
    const vTime = trainTime.trim();
    const vDate = trainDate.trim();
    const vCoach = coach.trim().toUpperCase();
    const vSeat = seat.trim();
    const vPhone = trainPhone.trim();

    if (!/^\d{10}$/.test(vPnr)) errs.pnr = 'Enter a valid 10-digit PNR';
    if (vTrain.length < 3) errs.trainName = 'Enter train number or name';
    if (!vTime) errs.trainTime = 'Select arrival time';
    if (!vDate) errs.trainDate = 'Select date';
    if (!/^[A-Za-z]{1,2}\d{0,2}$/.test(vCoach)) errs.coach = 'Enter coach, e.g. B2 / S5';
    if (!/^\d{1,3}$/.test(vSeat)) errs.seat = 'Enter seat number';
    if (!/^[6-9]\d{9}$/.test(vPhone)) errs.trainPhone = 'Enter valid 10-digit mobile';

    setTrainErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const record: TrainBookingPayload = {
      type: 'train',
      id: `TRN-${Date.now().toString(36).toUpperCase()}`,
      pnr: vPnr,
      train: vTrain,
      date: vDate,
      time: vTime,
      arrival: `${vDate} ${vTime}`,
      coach: vCoach,
      seat: vSeat,
      phone: vPhone,
      createdAt: new Date().toISOString(),
    };
    persistBooking(record);
    setTrainResult(record);
    onTrainConfirmed?.(record);
  };

  const handleSubmitTiffin = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const vName = tiffinName.trim();
    const vPhone = tiffinPhone.trim();
    const vAddr = tiffinAddr.trim();
    const vStart = tiffinStart.trim();

    if (vName.length < 2) errs.tiffinName = 'Enter your name';
    if (!/^[6-9]\d{9}$/.test(vPhone)) errs.tiffinPhone = 'Enter valid 10-digit mobile';
    if (vAddr.length < 6) errs.tiffinAddr = 'Enter full address';
    if (!vStart) errs.tiffinStart = 'Select start date';

    setTiffinErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const record: TiffinBookingPayload = {
      type: 'tiffin',
      id: `TFN-${Date.now().toString(36).toUpperCase()}`,
      name: vName,
      phone: vPhone,
      address: vAddr,
      planId: selectedPlan.id,
      plan: selectedPlan.name,
      food: tiffinFoodType,
      startDate: vStart,
      months: tiffinMonths,
      totalRupees: tiffinTotal,
      note: tiffinNote.trim(),
      createdAt: new Date().toISOString(),
    };
    persistBooking(record);
    setTiffinResult(record);
    onTiffinConfirmed?.(record);
  };

  const handleSubmitSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const vName = schedName.trim();
    const vPhone = schedPhone.trim();
    const vAddr = schedAddr.trim();
    const vItems = schedItems.trim();

    if (vName.length < 2) errs.schedName = 'Enter your name';
    if (!/^[6-9]\d{9}$/.test(vPhone)) errs.schedPhone = 'Enter valid 10-digit mobile';
    if (vAddr.length < 6) errs.schedAddr = 'Enter full address';
    if (!schedSlot) errs.schedSlot = 'Pick a delivery time';
    if (vItems.length < 3) errs.schedItems = 'Tell us what you want';

    setSchedErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const record: ScheduleBookingPayload = {
      type: 'schedule',
      id: `SCH-${Date.now().toString(36).toUpperCase()}`,
      name: vName,
      phone: vPhone,
      address: vAddr,
      date: slotMeta.dateIso,
      dayLabel: slotMeta.dayLabel,
      time: schedSlot,
      items: vItems,
      paymentMethod: schedPay,
      note: schedNote.trim(),
      createdAt: new Date().toISOString(),
    };
    persistBooking(record);
    setSchedResult(record);
    onScheduleConfirmed?.(record);
  };

  const inputBaseClass =
    'w-full px-3.5 py-2.5 rounded-xl border border-zinc-300 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-[#ff2b2b] focus:outline-none transition-colors bg-white';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="footer-service-sheet-title"
      data-testid={`service-sheet-${mode}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 bg-zinc-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-[440px] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 animate-sheet-up text-zinc-900">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-start gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#fff1f1] text-[#ff2b2b] flex items-center justify-center shrink-0 mt-0.5">
              {mode === 'train' ? (
                <Train className="w-4 h-4" aria-hidden="true" />
              ) : mode === 'tiffin' ? (
                <Utensils className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Clock className="w-4 h-4" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <h3
                id="footer-service-sheet-title"
                className="text-lg font-extrabold tracking-tight text-zinc-950 leading-tight"
              >
                {mode === 'train'
                  ? 'Train Delivery'
                  : mode === 'tiffin'
                    ? 'Easy Tiffin Service'
                    : 'Schedule Delivery'}
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5 leading-snug">
                {mode === 'train'
                  ? 'Get hot food delivered to your seat at Manendragarh Station.'
                  : mode === 'tiffin'
                    ? 'Monthly subscription with a fixed daily menu delivered to your door.'
                    : 'Choose any time today. Payment is required first to confirm your slot.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close form"
            className="w-8 h-8 rounded-xl border border-zinc-200 hover:bg-zinc-100 text-zinc-500 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* FORM 1: TRAIN DELIVERY */}
        {mode === 'train' && (
          <form onSubmit={handleSubmitTrain} noValidate className="space-y-3">
            <div>
              <label htmlFor="train-pnr" className="block text-xs font-bold text-zinc-800 mb-1">
                PNR Number
              </label>
              <input
                id="train-pnr"
                data-testid="train-pnr-input"
                type="text"
                inputMode="numeric"
                maxLength={10}
                value={pnr}
                onChange={(e) => {
                  setPnr(e.target.value.replace(/\D/g, '').slice(0, 10));
                  setTrainErrors((prev) => ({ ...prev, pnr: '' }));
                }}
                placeholder="10-digit PNR"
                className={inputBaseClass}
              />
              {trainErrors.pnr && (
                <p className="text-[11px] font-semibold text-[#ff2b2b] mt-1">{trainErrors.pnr}</p>
              )}
            </div>

            <div>
              <label htmlFor="train-name" className="block text-xs font-bold text-zinc-800 mb-1">
                Train Number / Name
              </label>
              <input
                id="train-name"
                data-testid="train-name-input"
                type="text"
                value={trainName}
                onChange={(e) => {
                  setTrainName(e.target.value);
                  setTrainErrors((prev) => ({ ...prev, trainName: '' }));
                }}
                placeholder="e.g. 12812 Hatia Express"
                className={inputBaseClass}
              />
              {trainErrors.trainName && (
                <p className="text-[11px] font-semibold text-[#ff2b2b] mt-1">
                  {trainErrors.trainName}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="train-time" className="block text-xs font-bold text-zinc-800 mb-1">
                  Arrival Time at Station
                </label>
                <input
                  id="train-time"
                  data-testid="train-time-input"
                  type="time"
                  value={trainTime}
                  onChange={(e) => {
                    setTrainTime(e.target.value);
                    setTrainErrors((prev) => ({ ...prev, trainTime: '' }));
                  }}
                  className={inputBaseClass}
                />
                {trainErrors.trainTime && (
                  <p className="text-[11px] font-semibold text-[#ff2b2b] mt-1">
                    {trainErrors.trainTime}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="train-date" className="block text-xs font-bold text-zinc-800 mb-1">
                  Date
                </label>
                <input
                  id="train-date"
                  data-testid="train-date-input"
                  type="date"
                  min={todayIso}
                  value={trainDate}
                  onChange={(e) => {
                    setTrainDate(e.target.value);
                    setTrainErrors((prev) => ({ ...prev, trainDate: '' }));
                  }}
                  className={inputBaseClass}
                />
                {trainErrors.trainDate && (
                  <p className="text-[11px] font-semibold text-[#ff2b2b] mt-1">
                    {trainErrors.trainDate}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="train-coach" className="block text-xs font-bold text-zinc-800 mb-1">
                  Coach
                </label>
                <input
                  id="train-coach"
                  data-testid="train-coach-input"
                  type="text"
                  maxLength={4}
                  value={coach}
                  onChange={(e) => {
                    setCoach(e.target.value.toUpperCase());
                    setTrainErrors((prev) => ({ ...prev, coach: '' }));
                  }}
                  placeholder="B2"
                  className={`${inputBaseClass} uppercase`}
                />
                {trainErrors.coach && (
                  <p className="text-[11px] font-semibold text-[#ff2b2b] mt-1">
                    {trainErrors.coach}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="train-seat" className="block text-xs font-bold text-zinc-800 mb-1">
                  Seat No.
                </label>
                <input
                  id="train-seat"
                  data-testid="train-seat-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={3}
                  value={seat}
                  onChange={(e) => {
                    setSeat(e.target.value.replace(/\D/g, '').slice(0, 3));
                    setTrainErrors((prev) => ({ ...prev, seat: '' }));
                  }}
                  placeholder="45"
                  className={inputBaseClass}
                />
                {trainErrors.seat && (
                  <p className="text-[11px] font-semibold text-[#ff2b2b] mt-1">
                    {trainErrors.seat}
                  </p>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="train-phone" className="block text-xs font-bold text-zinc-800 mb-1">
                Mobile Number
              </label>
              <input
                id="train-phone"
                data-testid="train-phone-input"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={trainPhone}
                onChange={(e) => {
                  setTrainPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                  setTrainErrors((prev) => ({ ...prev, trainPhone: '' }));
                }}
                placeholder="10-digit mobile"
                className={inputBaseClass}
              />
              {trainErrors.trainPhone && (
                <p className="text-[11px] font-semibold text-[#ff2b2b] mt-1">
                  {trainErrors.trainPhone}
                </p>
              )}
            </div>

            {trainResult && (
              <div
                role="status"
                data-testid="train-booking-confirmation"
                className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-950 space-y-1"
              >
                <div className="font-bold text-[#15803D] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Details saved · {trainResult.id}</span>
                </div>
                <div>
                  PNR <strong className="font-mono">{trainResult.pnr}</strong> · {trainResult.train}
                </div>
                <div>
                  Coach <strong>{trainResult.coach}</strong>, Seat{' '}
                  <strong>{trainResult.seat}</strong> · Arrival{' '}
                  <strong className="tabular-nums">{trainResult.arrival}</strong>
                </div>
                <p className="text-[11px] text-emerald-800">
                  Next: choose food from the menu. Order must be placed ≥2 hrs before arrival.
                </p>
              </div>
            )}

            <div className="pt-1 space-y-2">
              <button
                type="submit"
                data-testid="train-submit-btn"
                className="w-full h-12 rounded-xl bg-[#ff2b2b] hover:bg-[#e01f1f] text-white text-sm font-bold cursor-pointer active:scale-[0.98] transition-all"
              >
                Continue to Menu
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full h-11 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-sm font-bold cursor-pointer transition-colors"
              >
                {trainResult ? 'Browse Menu Now' : 'Cancel'}
              </button>
            </div>
          </form>
        )}

        {/* FORM 2: TIFFIN SERVICE */}
        {mode === 'tiffin' && (
          <form onSubmit={handleSubmitTiffin} noValidate className="space-y-3">
            <div>
              <label htmlFor="tiffin-name" className="block text-xs font-bold text-zinc-800 mb-1">
                Full Name
              </label>
              <input
                id="tiffin-name"
                data-testid="tiffin-name-input"
                type="text"
                value={tiffinName}
                onChange={(e) => {
                  setTiffinName(e.target.value);
                  setTiffinErrors((prev) => ({ ...prev, tiffinName: '' }));
                }}
                placeholder="Your name"
                className={inputBaseClass}
              />
              {tiffinErrors.tiffinName && (
                <p className="text-[11px] font-semibold text-[#ff2b2b] mt-1">
                  {tiffinErrors.tiffinName}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="tiffin-phone" className="block text-xs font-bold text-zinc-800 mb-1">
                Mobile Number
              </label>
              <input
                id="tiffin-phone"
                data-testid="tiffin-phone-input"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={tiffinPhone}
                onChange={(e) => {
                  setTiffinPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                  setTiffinErrors((prev) => ({ ...prev, tiffinPhone: '' }));
                }}
                placeholder="10-digit mobile"
                className={inputBaseClass}
              />
              {tiffinErrors.tiffinPhone && (
                <p className="text-[11px] font-semibold text-[#ff2b2b] mt-1">
                  {tiffinErrors.tiffinPhone}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="tiffin-addr" className="block text-xs font-bold text-zinc-800 mb-1">
                Delivery Address
              </label>
              <input
                id="tiffin-addr"
                data-testid="tiffin-addr-input"
                type="text"
                value={tiffinAddr}
                onChange={(e) => {
                  setTiffinAddr(e.target.value);
                  setTiffinErrors((prev) => ({ ...prev, tiffinAddr: '' }));
                }}
                placeholder="House no, street, landmark"
                className={inputBaseClass}
              />
              {tiffinErrors.tiffinAddr && (
                <p className="text-[11px] font-semibold text-[#ff2b2b] mt-1">
                  {tiffinErrors.tiffinAddr}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-bold text-zinc-800">Meal Plan</span>
              <div className="space-y-2" role="radiogroup" aria-label="Tiffin meal plan">
                {TIFFIN_PLANS.map((plan) => {
                  const active = tiffinPlanId === plan.id;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`tiffin-plan-${plan.id}`}
                      onClick={() => setTiffinPlanId(plan.id)}
                      className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                        active
                          ? 'border-[#ff2b2b] bg-[#fff1f1] shadow-2xs'
                          : 'border-zinc-200 hover:border-zinc-300 bg-white'
                      }`}
                    >
                      <div className="text-sm font-bold text-zinc-950">{plan.title}</div>
                      <div className="text-xs text-zinc-600 mt-0.5">{plan.subtitle}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-bold text-zinc-800">Food Type</span>
              <div className="flex flex-wrap gap-2">
                {(['Veg', 'Non-Veg'] as const).map((type) => {
                  const active = tiffinFoodType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      data-testid={`tiffin-food-${type.toLowerCase()}`}
                      onClick={() => setTiffinFoodType(type)}
                      className={`inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl border text-xs font-bold cursor-pointer transition-all ${
                        active
                          ? 'bg-[#ff2b2b] border-[#ff2b2b] text-white'
                          : 'bg-white border-zinc-300 text-zinc-700 hover:border-zinc-400'
                      }`}
                    >
                      {type === 'Veg' && <Leaf className="w-3.5 h-3.5" aria-hidden="true" />}
                      <span>{type}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="tiffin-start" className="block text-xs font-bold text-zinc-800 mb-1">
                  Start Date
                </label>
                <input
                  id="tiffin-start"
                  data-testid="tiffin-start-input"
                  type="date"
                  min={todayIso}
                  value={tiffinStart}
                  onChange={(e) => {
                    setTiffinStart(e.target.value);
                    setTiffinErrors((prev) => ({ ...prev, tiffinStart: '' }));
                  }}
                  className={inputBaseClass}
                />
                {tiffinErrors.tiffinStart && (
                  <p className="text-[11px] font-semibold text-[#ff2b2b] mt-1">
                    {tiffinErrors.tiffinStart}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="tiffin-dur" className="block text-xs font-bold text-zinc-800 mb-1">
                  Duration
                </label>
                <select
                  id="tiffin-dur"
                  data-testid="tiffin-duration-select"
                  value={tiffinMonths}
                  onChange={(e) => setTiffinMonths(Number(e.target.value))}
                  className={inputBaseClass}
                >
                  <option value={1}>1 month</option>
                  <option value={2}>2 months</option>
                  <option value={3}>3 months</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="tiffin-note" className="block text-xs font-bold text-zinc-800 mb-1">
                Special Instructions (optional)
              </label>
              <input
                id="tiffin-note"
                type="text"
                value={tiffinNote}
                onChange={(e) => setTiffinNote(e.target.value)}
                placeholder="Less spicy, no onion, etc."
                className={inputBaseClass}
              />
            </div>

            <div
              data-testid="tiffin-price-summary"
              className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-950"
            >
              <div>
                {selectedPlan.name} × {tiffinMonths} month{tiffinMonths > 1 ? 's' : ''} ={' '}
                <strong className="tabular-nums">₹{tiffinTotal.toLocaleString('en-IN')}</strong>
              </div>
              <div className="text-[11px] text-emerald-800 mt-0.5">
                Paid upfront. Sundays off for Lunch/Dinner-only plans.
              </div>
            </div>

            {tiffinResult && (
              <div
                role="status"
                data-testid="tiffin-booking-confirmation"
                className="rounded-xl bg-emerald-50 border border-emerald-300 p-3 text-xs text-emerald-950 space-y-1"
              >
                <div className="font-bold text-[#15803D] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Subscription request saved · {tiffinResult.id}</span>
                </div>
                <div>
                  {tiffinResult.plan} · {tiffinResult.food} · {tiffinResult.months} month(s)
                </div>
                <div className="tabular-nums">
                  Starts {tiffinResult.startDate} · Total ₹
                  {tiffinResult.totalRupees.toLocaleString('en-IN')}
                </div>
                <p className="text-[11px] text-emerald-800">Next: payment screen.</p>
              </div>
            )}

            <div className="pt-1 space-y-2">
              <button
                type="submit"
                data-testid="tiffin-submit-btn"
                className="w-full h-12 rounded-xl bg-[#ff2b2b] hover:bg-[#e01f1f] text-white text-sm font-bold cursor-pointer active:scale-[0.98] transition-all"
              >
                Subscribe &amp; Pay
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full h-11 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-sm font-bold cursor-pointer transition-colors"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* FORM 3: SCHEDULE DELIVERY */}
        {mode === 'schedule' && (
          <form onSubmit={handleSubmitSchedule} noValidate className="space-y-3">
            <div>
              <label htmlFor="sched-name" className="block text-xs font-bold text-zinc-800 mb-1">
                Full Name
              </label>
              <input
                id="sched-name"
                data-testid="schedule-name-input"
                type="text"
                value={schedName}
                onChange={(e) => {
                  setSchedName(e.target.value);
                  setSchedErrors((prev) => ({ ...prev, schedName: '' }));
                }}
                placeholder="Your name"
                className={inputBaseClass}
              />
              {schedErrors.schedName && (
                <p className="text-[11px] font-semibold text-[#ff2b2b] mt-1">
                  {schedErrors.schedName}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="sched-phone" className="block text-xs font-bold text-zinc-800 mb-1">
                Mobile Number
              </label>
              <input
                id="sched-phone"
                data-testid="schedule-phone-input"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={schedPhone}
                onChange={(e) => {
                  setSchedPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                  setSchedErrors((prev) => ({ ...prev, schedPhone: '' }));
                }}
                placeholder="10-digit mobile"
                className={inputBaseClass}
              />
              {schedErrors.schedPhone && (
                <p className="text-[11px] font-semibold text-[#ff2b2b] mt-1">
                  {schedErrors.schedPhone}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="sched-addr" className="block text-xs font-bold text-zinc-800 mb-1">
                Delivery Address
              </label>
              <input
                id="sched-addr"
                data-testid="schedule-addr-input"
                type="text"
                value={schedAddr}
                onChange={(e) => {
                  setSchedAddr(e.target.value);
                  setSchedErrors((prev) => ({ ...prev, schedAddr: '' }));
                }}
                placeholder="House no, street, landmark"
                className={inputBaseClass}
              />
              {schedErrors.schedAddr && (
                <p className="text-[11px] font-semibold text-[#ff2b2b] mt-1">
                  {schedErrors.schedAddr}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-bold text-zinc-800">
                Delivery Time ({slotMeta.dayLabel})
              </span>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Delivery time slots">
                {slotMeta.slots.map((slot) => {
                  const active = schedSlot === slot;
                  return (
                    <button
                      key={slot}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`schedule-slot-${slot.replace(':', '')}`}
                      onClick={() => {
                        setSchedSlot(slot);
                        setSchedErrors((prev) => ({ ...prev, schedSlot: '' }));
                      }}
                      className={`px-3 h-9 rounded-xl border text-xs font-bold tabular-nums cursor-pointer transition-all ${
                        active
                          ? 'bg-[#ff2b2b] border-[#ff2b2b] text-white'
                          : 'bg-white border-zinc-300 text-zinc-700 hover:border-zinc-400'
                      }`}
                    >
                      {slot}
                    </button>
                  );
                })}
              </div>
              {schedErrors.schedSlot && (
                <p className="text-[11px] font-semibold text-[#ff2b2b] mt-1">
                  {schedErrors.schedSlot}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="sched-items" className="block text-xs font-bold text-zinc-800 mb-1">
                What would you like? (kitchen / items)
              </label>
              <input
                id="sched-items"
                data-testid="schedule-items-input"
                type="text"
                value={schedItems}
                onChange={(e) => {
                  setSchedItems(e.target.value);
                  setSchedErrors((prev) => ({ ...prev, schedItems: '' }));
                }}
                placeholder="e.g. 2 Paneer Butter Masala, 4 Naan"
                className={inputBaseClass}
              />
              {schedErrors.schedItems && (
                <p className="text-[11px] font-semibold text-[#ff2b2b] mt-1">
                  {schedErrors.schedItems}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-bold text-zinc-800">Payment Method</span>
              <div className="flex flex-wrap gap-2">
                {PAYMENT_OPTIONS.map((method) => {
                  const active = schedPay === method;
                  return (
                    <button
                      key={method}
                      type="button"
                      data-testid={`schedule-pay-${method.toLowerCase()}`}
                      onClick={() => setSchedPay(method)}
                      className={`px-3.5 h-9 rounded-xl border text-xs font-bold cursor-pointer transition-all ${
                        active
                          ? 'bg-[#ff2b2b] border-[#ff2b2b] text-white'
                          : 'bg-white border-zinc-300 text-zinc-700 hover:border-zinc-400'
                      }`}
                    >
                      {method}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="sched-note" className="block text-xs font-bold text-zinc-800 mb-1">
                Note for Delivery (optional)
              </label>
              <input
                id="sched-note"
                type="text"
                value={schedNote}
                onChange={(e) => setSchedNote(e.target.value)}
                placeholder="Call before arriving"
                className={inputBaseClass}
              />
            </div>

            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-950 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#15803D] shrink-0" aria-hidden="true" />
              <span>Pay now → order confirmed → delivered at your chosen time.</span>
            </div>

            {schedResult && (
              <div
                role="status"
                data-testid="schedule-booking-confirmation"
                className="rounded-xl bg-emerald-50 border border-emerald-300 p-3 text-xs text-emerald-950 space-y-1"
              >
                <div className="font-bold text-[#15803D] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    Slot reserved for {schedResult.time} {schedResult.dayLabel} · {schedResult.id}
                  </span>
                </div>
                <div>Pay via {schedResult.paymentMethod} to confirm.</div>
                <p className="text-[11px] text-emerald-800">
                  Order is confirmed only after payment succeeds.
                </p>
              </div>
            )}

            <div className="pt-1 space-y-2">
              <button
                type="submit"
                data-testid="schedule-submit-btn"
                className="w-full h-12 rounded-xl bg-[#ff2b2b] hover:bg-[#e01f1f] text-white text-sm font-bold cursor-pointer active:scale-[0.98] transition-all"
              >
                Pay &amp; Confirm
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full h-11 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-sm font-bold cursor-pointer transition-colors"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
