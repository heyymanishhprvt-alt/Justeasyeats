import React, { useEffect, useMemo, useState } from 'react';
import {
  User,
  Wallet,
  Gift,
  Tag,
  MapPin,
  HelpCircle,
  Shield,
  LogOut,
  Copy,
  Check,
  Phone,
  Mail,
  MessageCircle,
  ArrowUpRight,
  ArrowDownLeft,
  Trash2,
  ArrowLeft,
  Package,
  Users,
  FileText,
  ShieldAlert,
  Globe,
  ShieldCheck,
  SlidersHorizontal,
  Clock,
  CheckCircle2,
  XCircle,
  Share2,
  RefreshCw,
  X,
  ZoomIn,
  Download,
} from 'lucide-react';
import { CustomerOrdersView } from './CustomerOrdersView';
import { PremiumAuthView } from './PremiumAuthView';
import { formatPaise } from '../shared/pricing';
import { signOutFirebase, type FirebaseAuthUserSummary } from '../lib/firebase';
import {
  REFERRAL_CONFIG,
  REFERRAL_PROGRAM_RULES,
  summarizeReferralTracking,
} from '../shared/referralRules';
import { FAVORITE_FOOD_OPTIONS, getLanguageMeta } from '../shared/personalization';
import type { SendPhoneCodeResponse } from '../lib/api';
import type {
  ConsentRecord,
  Coupon,
  CustomerProfile,
  OrderReview,
  ParentOrder,
  ReferralRecord,
  SupportTicket,
  UserAddress,
  UserPersonalization,
  WalletTransaction,
} from '../shared/types';

export type AccountSubTab =
  | 'orders'
  | 'payment-review'
  | 'profile'
  | 'wallet'
  | 'offers'
  | 'refer'
  | 'addresses'
  | 'support'
  | 'privacy';

interface CustomerAccountViewProps {
  isAuthenticated: boolean;
  profile: CustomerProfile | null;
  orders: ParentOrder[];
  reviews?: OrderReview[];
  selectedOrderId: string | null;
  addresses: UserAddress[];
  coupons: Coupon[];
  walletTransactions: WalletTransaction[];
  referrals: ReferralRecord[];
  supportTickets: SupportTicket[];
  consents: ConsentRecord[];
  initialTab?: AccountSubTab;
  initialReferralCode?: string;
  onBackToMenu: () => void;
  onCancelOrder: (
    orderId: string,
  ) => Promise<{ cancelled: boolean; adminManaged?: boolean } | void>;
  onSubmitReview?: (payload: {
    orderId: string;
    rating: number;
    comment: string;
  }) => Promise<void>;
  onReorder: (order: ParentOrder) => void;
  onUpdateProfile: (payload: {
    name?: string;
    email?: string;
    promotionalConsent?: boolean;
    accountStatus?: CustomerProfile['accountStatus'];
    personalization?: UserPersonalization;
  }) => Promise<void>;
  onOpenOnboarding: (step: 'permissions' | 'survey') => void;
  onExportMyData?: () => Promise<void>;
  onDeleteMyData: () => Promise<void>;
  onApplyReferral: (code: string) => Promise<void>;
  onSubmitSupportTicket: (subject: string, message: string) => Promise<void>;
  onLogin: (phone: string, password: string) => Promise<void>;
  onSignup: (payload: {
    name: string;
    phone: string;
    email?: string;
    password: string;
    referralCode?: string;
    acceptedTerms?: boolean;
    promotionalConsent?: boolean;
  }) => Promise<void>;
  onSendPhoneCode: (payload: {
    phone: string;
    channel: 'SMS' | 'WHATSAPP' | 'VOICE_CALL';
  }) => Promise<SendPhoneCodeResponse>;
  onVerifyPhoneCode: (payload: {
    phone: string;
    code: string;
    name?: string;
    email?: string;
    referralCode?: string;
    acceptedTerms: boolean;
    promotionalConsent?: boolean;
  }) => Promise<void>;
  onFirebaseGoogleLogin: (payload: {
    idToken: string;
    referralCode?: string;
    acceptedTerms?: boolean;
    promotionalConsent?: boolean;
    firebaseUser?: FirebaseAuthUserSummary;
  }) => Promise<void>;
  onFirebaseEmailAuth?: (payload: {
    user: FirebaseAuthUserSummary;
    isNewAccount: boolean;
    referralCode?: string;
    promotionalConsent?: boolean;
  }) => Promise<void>;
  onLogout: () => Promise<void>;
  onLogoutAll: () => Promise<void>;
  onTogglePromoConsent: (accepted: boolean) => Promise<void>;
  onOpenLegalModal: (section?: 'terms' | 'privacy' | 'cookies' | 'refunds') => void;
  onOpenLocationPicker: () => void;
  onCopyCouponAndShop: (code: string) => void;
  canSyncCatalog?: boolean;
  isAdminUser?: boolean;
  adminReviewOrders?: ParentOrder[];
  onReviewManualPayment?: (
    order: ParentOrder,
    decision: 'SUCCESS' | 'FAILED',
    note?: string,
  ) => Promise<void>;
  onRefreshAdminOrders?: () => Promise<void>;
  sharedCatalogCounts?: { categories: number; products: number };
  onSyncCatalogToFirestore?: () => Promise<{
    categoriesCount: number;
    productsCount: number;
    couponsCount: number;
  }>;
}

export const CustomerAccountView: React.FC<CustomerAccountViewProps> = ({
  isAuthenticated,
  profile,
  orders,
  reviews = [],
  selectedOrderId,
  addresses,
  coupons,
  walletTransactions,
  referrals,
  supportTickets,
  consents,
  initialTab = 'profile',
  initialReferralCode = '',
  onBackToMenu,
  onCancelOrder,
  onSubmitReview,
  onReorder,
  onUpdateProfile,
  onOpenOnboarding,
  onExportMyData,
  onDeleteMyData,
  onApplyReferral,
  onSubmitSupportTicket,
  onLogin,
  onSignup,
  onSendPhoneCode,
  onVerifyPhoneCode,
  onFirebaseGoogleLogin,
  onFirebaseEmailAuth,
  onLogout,
  onLogoutAll,
  onTogglePromoConsent,
  onOpenLegalModal,
  onOpenLocationPicker,
  onCopyCouponAndShop,
  canSyncCatalog = false,
  isAdminUser = false,
  adminReviewOrders = [],
  onReviewManualPayment,
  onRefreshAdminOrders,
  sharedCatalogCounts,
  onSyncCatalogToFirestore,
}) => {
  const [tab, setTab] = useState<AccountSubTab>(initialTab);
  const [nameInput, setNameInput] = useState(profile?.name ?? '');
  const [emailInput, setEmailInput] = useState(profile?.email ?? '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [confirmDeleteData, setConfirmDeleteData] = useState(false);
  const [deletingData, setDeletingData] = useState(false);

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [referralInput, setReferralInput] = useState(initialReferralCode);
  const [referralError, setReferralError] = useState<string | null>(null);
  const [applyingRef, setApplyingRef] = useState(false);
  const [inviteStatus, setInviteStatus] = useState<string | null>(null);

  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [ticketError, setTicketError] = useState<string | null>(null);
  const [ticketSubmitted, setTicketSubmitted] = useState(false);
  const [togglingPromo, setTogglingPromo] = useState(false);
  const [syncingCatalog, setSyncingCatalog] = useState(false);
  const [catalogSyncMessage, setCatalogSyncMessage] = useState<string | null>(null);
  const [catalogSyncError, setCatalogSyncError] = useState<string | null>(null);

  const [reviewFilter, setReviewFilter] = useState<'PENDING' | 'SUCCESS' | 'FAILED' | 'ALL'>('PENDING');
  const [reviewNotesByOrder, setReviewNotesByOrder] = useState<Record<string, string>>({});
  const [reviewingOrderId, setReviewingOrderId] = useState<string | null>(null);
  const [reviewActionError, setReviewActionError] = useState<string | null>(null);
  const [refreshingAdminList, setRefreshingAdminList] = useState(false);
  const [copiedUtrOrderId, setCopiedUtrOrderId] = useState<string | null>(null);
  const [zoomedReviewImage, setZoomedReviewImage] = useState<{
    url: string;
    orderNumber: string;
    utrNumber?: string;
  } | null>(null);

  const activeOrdersCount = orders.filter(
    (o) => !['DELIVERED', 'CANCELLED'].includes(o.status),
  ).length;
  const pendingReviewCount = adminReviewOrders.filter(
    (o) => o.manualVerificationStatus === 'PENDING_VERIFICATION',
  ).length;

  const referralSummary = useMemo(
    () => (profile ? summarizeReferralTracking(referrals, profile.id) : null),
    [referrals, profile],
  );

  useEffect(() => {
    setNameInput(profile?.name ?? '');
    setEmailInput(profile?.email ?? '');
  }, [profile?.name, profile?.email]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialReferralCode && !referralInput) {
      setReferralInput(initialReferralCode);
    }
  }, [initialReferralCode, referralInput]);

  const handleInviteContacts = async () => {
    if (!profile) return;
    setInviteStatus(null);
    const shareText = `Order fresh food from Manendragarh kitchens on Easy Eats! Use my referral code ${profile.referralCode} and we both get ₹75 wallet cashback after your first delivered order.`;

    const nav = navigator as Navigator & {
      contacts?: {
        select: (
          props: string[],
          opts?: { multiple?: boolean },
        ) => Promise<Array<{ name?: string[]; tel?: string[] }>>;
      };
    };

    try {
      if (nav.contacts && typeof nav.contacts.select === 'function') {
        const picked = await nav.contacts.select(['name', 'tel'], { multiple: true });
        if (picked.length > 0) {
          const names = picked
            .map((c) => c.name?.[0] || c.tel?.[0] || 'Friend')
            .slice(0, 3)
            .join(', ');
          navigator.clipboard?.writeText(shareText).catch(() => {});
          setInviteStatus(
            `Invite message copied for ${names}${picked.length > 3 ? ` +${picked.length - 3} more` : ''}. Paste in WhatsApp or SMS to share!`,
          );
          return;
        }
      }

      if (typeof navigator.share === 'function') {
        await navigator.share({
          title: 'Easy Eats Manendragarh — ₹75 Referral Bonus',
          text: shareText,
        });
        setInviteStatus('Referral invite shared successfully.');
        return;
      }

      navigator.clipboard?.writeText(shareText).catch(() => {});
      setInviteStatus('Invite message copied! Share it on WhatsApp or SMS with your friends.');
    } catch {
      navigator.clipboard?.writeText(shareText).catch(() => {});
      setInviteStatus('Contact picker declined — invite text copied to your clipboard instead.');
    }
  };

  if (!isAuthenticated || !profile) {
    return (
      <PremiumAuthView
        initialReferralCode={initialReferralCode}
        onBackToMenu={onBackToMenu}
        onOpenLegalModal={onOpenLegalModal}
        onLogin={onLogin}
        onSignup={onSignup}
        onSendPhoneCode={onSendPhoneCode}
        onVerifyPhoneCode={onVerifyPhoneCode}
        onFirebaseGoogleLogin={onFirebaseGoogleLogin}
        onFirebaseEmailAuth={onFirebaseEmailAuth}
      />
    );
  }

  const navLinks: { id: AccountSubTab; label: string; Icon: React.FC<{ className?: string }> }[] = [
    { id: 'orders', label: 'My Orders', Icon: Package },
    ...(isAdminUser
      ? [{ id: 'payment-review' as const, label: 'Payment Review', Icon: ShieldCheck }]
      : []),
    { id: 'profile', label: 'My Profile', Icon: User },
    { id: 'wallet', label: 'Coins & Wallet', Icon: Wallet },
    { id: 'offers', label: 'Offers & Coupons', Icon: Tag },
    { id: 'refer', label: 'Refer & Earn', Icon: Gift },
    { id: 'addresses', label: 'Saved Addresses', Icon: MapPin },
    { id: 'support', label: 'Help & Support', Icon: HelpCircle },
    { id: 'privacy', label: 'Privacy & Terms', Icon: Shield },
  ];

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileSaved(false);
    try {
      await onUpdateProfile({ name: nameInput, email: emailInput });
      setProfileSaved(true);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCopyReferral = () => {
    navigator.clipboard?.writeText(profile.referralCode).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleCopyReferralLink = () => {
    const shareUrl = `${window.location.origin}/?ref=${encodeURIComponent(profile.referralCode)}`;
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-4 sm:py-7 pb-14 space-y-4">
      {/* Top Return-to-Menu Navigation Bar */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToMenu}
          data-testid="back-to-menu-btn"
          className="inline-flex items-center gap-2 px-3.5 h-10 rounded-xl bg-white border border-zinc-200 hover:border-zinc-300 text-xs sm:text-sm font-bold text-zinc-900 cursor-pointer active:scale-95 transition-transform"
        >
          <ArrowLeft className="w-4 h-4 text-[#ff2f2f]" />
          <span>Back to Menu</span>
        </button>

        <div className="flex items-center gap-2 text-xs font-bold tabular-nums">
          <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[#15803D]">
            Wallet: {formatPaise(profile.walletBalancePaise)}
          </span>
        </div>
      </div>

      {/* Mobile Profile Banner + Horizontal Tab Strip */}
      <div className="lg:hidden space-y-3">
        <div className="rounded-2xl bg-[#ff2f2f] text-white p-4 flex items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-white text-[#ff2f2f] font-extrabold text-lg flex items-center justify-center shrink-0">
              {profile.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-base font-bold truncate">{profile.name}</div>
              <div className="text-xs text-white/90 font-mono">{profile.phone}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              await onLogout();
              await signOutFirebase().catch(() => {});
            }}
            aria-label="Sign out"
            className="px-3 h-9 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold text-white flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Profile sections"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
        >
          {navLinks.map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(id)}
                className={`px-3.5 h-10 rounded-xl border text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#ff2f2f] text-white border-[#ff2f2f]'
                    : 'bg-white text-zinc-700 border-zinc-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{label}</span>
                {id === 'orders' && activeOrdersCount > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                      active ? 'bg-white text-[#ff2f2f]' : 'bg-[#15803D] text-white'
                    }`}
                  >
                    {activeOrdersCount}
                  </span>
                )}
                {id === 'payment-review' && pendingReviewCount > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                      active ? 'bg-white text-[#ff2f2f]' : 'bg-amber-500 text-white'
                    }`}
                  >
                    {pendingReviewCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Desktop Sidebar Account Navigation */}
        <aside className="hidden lg:block lg:col-span-4 space-y-4">
          <div className="rounded-2xl bg-[#ff2f2f] text-white p-5 flex items-center gap-4 shadow-xs">
            <div className="w-14 h-14 rounded-2xl bg-white text-[#ff2f2f] font-bold text-xl flex items-center justify-center shrink-0">
              {profile.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-xs text-white/80 font-medium">Welcome back</div>
              <div className="text-lg font-bold truncate">{profile.name}</div>
              <div className="text-xs text-white/90 font-mono">{profile.phone}</div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-zinc-200 divide-y divide-zinc-100 overflow-hidden">
            {navLinks.map(({ id, label, Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`w-full px-4 py-3.5 min-h-[44px] flex items-center justify-between gap-3 text-sm font-semibold transition-colors cursor-pointer ${
                    active ? 'bg-[#fff1f1] text-[#ff2f2f]' : 'text-zinc-800 hover:bg-zinc-50'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{label}</span>
                  </span>
                  {id === 'orders' && activeOrdersCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#15803D] text-white text-xs font-bold tabular-nums">
                      {activeOrdersCount} live
                    </span>
                  )}
                  {id === 'payment-review' && pendingReviewCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-xs font-bold tabular-nums">
                      {pendingReviewCount} pending
                    </span>
                  )}
                  {id === 'wallet' && (
                    <span className="text-xs font-mono font-bold text-[#15803D] tabular-nums">
                      {formatPaise(profile.walletBalancePaise)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={async () => {
              await onLogout();
              await signOutFirebase().catch(() => {});
            }}
            className="w-full h-12 rounded-2xl bg-white border border-zinc-200 hover:border-[#ff2f2f] text-[#ff2f2f] text-sm font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </aside>

        {/* Main Content Panel */}
        <section className="lg:col-span-8 bg-white rounded-2xl border border-zinc-200 p-4 sm:p-6">
          {tab === 'orders' && (
            <div className="-m-4 sm:-m-6">
              <CustomerOrdersView
                orders={orders}
                reviews={reviews}
                initialSelectedOrderId={selectedOrderId}
                onCancelOrder={onCancelOrder}
                onContactSupport={(orderNumber) => {
                  setTicketSubject(`Cancel Order ${orderNumber}`);
                  setTab('support');
                }}
                onSubmitReview={onSubmitReview}
                onReorder={onReorder}
                onBrowseMenu={onBackToMenu}
              />
            </div>
          )}

          {tab === 'payment-review' && isAdminUser && (
            <div data-testid="admin-payment-review-section" className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold text-zinc-950 flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-[#ff2b2b]" aria-hidden="true" />
                    <span>Manual UPI Payment Review</span>
                  </h1>
                  <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                    Recheck submitted UTR numbers and payment screenshots, then mark each order Success or Failed.
                  </p>
                </div>
                {onRefreshAdminOrders && (
                  <button
                    type="button"
                    disabled={refreshingAdminList}
                    onClick={async () => {
                      setRefreshingAdminList(true);
                      try {
                        await onRefreshAdminOrders();
                      } finally {
                        setRefreshingAdminList(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl border border-zinc-200 hover:bg-zinc-50 text-xs font-bold text-zinc-800 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${refreshingAdminList ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Refresh</span>
                  </button>
                )}
              </div>

              {/* Filter Tabs */}
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    {
                      id: 'PENDING',
                      label: 'Pending Recheck',
                      count: adminReviewOrders.filter(
                        (o) => o.manualVerificationStatus === 'PENDING_VERIFICATION',
                      ).length,
                    },
                    {
                      id: 'SUCCESS',
                      label: 'Verified',
                      count: adminReviewOrders.filter(
                        (o) => o.manualVerificationStatus === 'SUCCESS',
                      ).length,
                    },
                    {
                      id: 'FAILED',
                      label: 'Failed',
                      count: adminReviewOrders.filter(
                        (o) => o.manualVerificationStatus === 'FAILED',
                      ).length,
                    },
                    { id: 'ALL', label: 'All UPI Orders', count: adminReviewOrders.length },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setReviewFilter(f.id)}
                    className={`px-3 h-9 rounded-xl text-xs font-bold border transition-colors cursor-pointer flex items-center gap-1.5 ${
                      reviewFilter === f.id
                        ? 'bg-zinc-950 text-white border-zinc-950'
                        : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-300'
                    }`}
                  >
                    <span>{f.label}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
                        reviewFilter === f.id ? 'bg-white/20 text-white' : 'bg-zinc-100 text-zinc-700'
                      }`}
                    >
                      {f.count}
                    </span>
                  </button>
                ))}
              </div>

              {reviewActionError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-[#ff2b2b]"
                >
                  {reviewActionError}
                </div>
              )}

              {(() => {
                const filtered = adminReviewOrders.filter((o) => {
                  if (reviewFilter === 'PENDING') {
                    return o.manualVerificationStatus === 'PENDING_VERIFICATION';
                  }
                  if (reviewFilter === 'SUCCESS') {
                    return o.manualVerificationStatus === 'SUCCESS';
                  }
                  if (reviewFilter === 'FAILED') {
                    return o.manualVerificationStatus === 'FAILED';
                  }
                  return true;
                });

                if (filtered.length === 0) {
                  return (
                    <div className="p-8 rounded-2xl border border-dashed border-zinc-200 text-center space-y-1.5">
                      <div className="text-sm font-bold text-zinc-900">
                        No {reviewFilter === 'PENDING' ? 'pending' : ''} UPI payment submissions
                      </div>
                      <p className="text-xs text-zinc-500">
                        When a customer submits a QR payment UTR and screenshot, it will appear right here for verification.
                      </p>
                    </div>
                  );
                }

                return (
                  <div className="space-y-4">
                    {filtered.map((ord) => {
                      const isPending = ord.manualVerificationStatus === 'PENDING_VERIFICATION';
                      const isProcessing = reviewingOrderId === ord.id;
                      const noteVal = reviewNotesByOrder[ord.id] ?? '';
                      return (
                        <div
                          key={ord.id}
                          data-testid={`payment-review-card-${ord.id}`}
                          className="rounded-2xl border border-zinc-200 p-4 sm:p-5 space-y-4 bg-white"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-sm font-extrabold text-zinc-950">
                                  {ord.orderNumber}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                    isPending
                                      ? 'bg-amber-100 text-amber-900'
                                      : ord.manualVerificationStatus === 'SUCCESS'
                                        ? 'bg-emerald-100 text-[#15803D]'
                                        : 'bg-red-100 text-[#ff2b2b]'
                                  }`}
                                >
                                  {isPending
                                    ? 'Pending Recheck'
                                    : ord.manualVerificationStatus === 'SUCCESS'
                                      ? 'Verified Success'
                                      : 'Marked Failed'}
                                </span>
                              </div>
                              <div className="text-xs text-zinc-600">
                                <strong className="text-zinc-900">{ord.customerName}</strong>
                                {ord.customerPhoneMasked ? ` · ${ord.customerPhoneMasked}` : ''} ·{' '}
                                {new Date(ord.paymentSubmittedAt || ord.createdAt).toLocaleString()}
                              </div>
                            </div>

                            <div className="text-right tabular-nums">
                              <div className="text-[11px] text-zinc-500">Submitted Amount</div>
                              <div className="text-lg font-extrabold text-zinc-950">
                                {formatPaise(ord.bill.payableTotalPaise)}
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start pt-2 border-t border-zinc-100">
                            {/* UTR + Order Items Summary */}
                            <div className="sm:col-span-7 space-y-2.5 text-xs">
                              <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200 flex items-center justify-between gap-2">
                                <div>
                                  <div className="text-[10px] font-semibold text-zinc-500 uppercase">
                                    UTR / Transaction Reference
                                  </div>
                                  <div className="font-mono text-sm font-extrabold text-zinc-950 mt-0.5">
                                    {ord.utrNumber || 'Not provided'}
                                  </div>
                                </div>
                                {ord.utrNumber && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard?.writeText(ord.utrNumber!).catch(() => {});
                                      setCopiedUtrOrderId(ord.id);
                                      window.setTimeout(() => setCopiedUtrOrderId(null), 1500);
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg bg-white border border-zinc-200 text-[11px] font-bold text-zinc-800 cursor-pointer"
                                  >
                                    {copiedUtrOrderId === ord.id ? (
                                      <>
                                        <Check className="w-3.5 h-3.5 text-[#15803D]" />
                                        <span className="text-[#15803D]">Copied</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3.5 h-3.5" />
                                        <span>Copy UTR</span>
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>

                              <div className="text-zinc-600">
                                <span className="font-bold text-zinc-900">Items:</span>{' '}
                                {ord.fulfilmentGroups
                                  .flatMap((g) => g.items.map((i) => `${i.quantity}× ${i.itemName}`))
                                  .join(', ')}
                              </div>
                              <div className="text-zinc-500">
                                <span className="font-semibold text-zinc-700">Deliver to:</span>{' '}
                                {ord.deliveryAddress.line1}, {ord.deliveryAddress.area}
                              </div>
                            </div>

                            {/* Attached Screenshot Thumbnail */}
                            <div className="sm:col-span-5">
                              {ord.paymentScreenshotUrl ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setZoomedReviewImage({
                                      url: ord.paymentScreenshotUrl!,
                                      orderNumber: ord.orderNumber,
                                      utrNumber: ord.utrNumber,
                                    })
                                  }
                                  className="group relative w-full rounded-xl border border-zinc-200 overflow-hidden bg-zinc-50 cursor-pointer block"
                                >
                                  <img
                                    src={ord.paymentScreenshotUrl}
                                    alt={`Payment screenshot for ${ord.orderNumber}`}
                                    className="w-full h-36 object-contain bg-zinc-50"
                                  />
                                  <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-950/75 text-white text-[10px] font-bold">
                                    <ZoomIn className="w-3 h-3" />
                                    <span>Zoom</span>
                                  </span>
                                </button>
                              ) : (
                                <div className="h-28 rounded-xl border border-dashed border-zinc-200 flex items-center justify-center text-xs text-zinc-400">
                                  No screenshot attached
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Review Actions (only for PENDING_VERIFICATION) */}
                          {isPending && onReviewManualPayment ? (
                            <div className="pt-3 border-t border-zinc-100 space-y-2.5">
                              <input
                                type="text"
                                value={noteVal}
                                onChange={(e) =>
                                  setReviewNotesByOrder((prev) => ({
                                    ...prev,
                                    [ord.id]: e.target.value,
                                  }))
                                }
                                placeholder="Optional verification note (e.g. UTR mismatch or Bank SMS matched)"
                                maxLength={200}
                                className="w-full h-10 px-3 rounded-xl border border-zinc-200 text-xs focus:border-[#ff2b2b] focus:outline-none"
                              />
                              <div className="flex flex-wrap items-center justify-end gap-2">
                                <button
                                  type="button"
                                  disabled={isProcessing}
                                  data-testid={`mark-payment-failed-${ord.id}`}
                                  onClick={async () => {
                                    setReviewActionError(null);
                                    setReviewingOrderId(ord.id);
                                    try {
                                      await onReviewManualPayment(ord, 'FAILED', noteVal);
                                    } catch (err) {
                                      setReviewActionError(
                                        err instanceof Error
                                          ? err.message
                                          : 'Could not mark payment failed.',
                                      );
                                    } finally {
                                      setReviewingOrderId(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-[#ff2b2b] text-xs font-bold cursor-pointer disabled:opacity-50"
                                >
                                  <XCircle className="w-4 h-4" aria-hidden="true" />
                                  <span>{isProcessing ? 'Updating...' : 'Mark Failed'}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isProcessing}
                                  data-testid={`mark-payment-success-${ord.id}`}
                                  onClick={async () => {
                                    setReviewActionError(null);
                                    setReviewingOrderId(ord.id);
                                    try {
                                      await onReviewManualPayment(ord, 'SUCCESS', noteVal);
                                    } catch (err) {
                                      setReviewActionError(
                                        err instanceof Error
                                          ? err.message
                                          : 'Could not mark payment success.',
                                      );
                                    } finally {
                                      setReviewingOrderId(null);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-[#15803D] hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                >
                                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                                  <span>{isProcessing ? 'Updating...' : 'Mark Success'}</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="pt-2 border-t border-zinc-100 text-[11px] text-zinc-500 flex flex-wrap items-center justify-between gap-2">
                              <span>
                                Reviewed by{' '}
                                <strong className="text-zinc-800">
                                  {ord.paymentVerifiedBy || 'Admin'}
                                </strong>
                                {ord.paymentVerifiedAt
                                  ? ` · ${new Date(ord.paymentVerifiedAt).toLocaleString()}`
                                  : ''}
                              </span>
                              {ord.paymentVerificationNote && (
                                <span className="text-zinc-700">
                                  Note: {ord.paymentVerificationNote}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          )}

          {tab === 'profile' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl font-bold text-zinc-950">My Profile</h1>
                <p className="text-sm text-zinc-500 mt-0.5">
                  Manage your account information and privacy controls.
                </p>
              </div>

              <form onSubmit={handleSaveProfile} className="space-y-4 max-w-lg">
                <div>
                  <label htmlFor="prof-name" className="block text-xs font-bold text-zinc-700 mb-1.5">
                    Full Name
                  </label>
                  <input
                    id="prof-name"
                    type="text"
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-zinc-300 text-sm focus:border-[#ff2f2f] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="prof-email" className="block text-xs font-bold text-zinc-700 mb-1.5">
                    Email Address
                  </label>
                  <input
                    id="prof-email"
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-zinc-300 text-sm focus:border-[#ff2f2f] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-zinc-700 mb-1.5">
                    Mobile Number
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={profile.phone}
                    className="w-full h-11 px-3.5 rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-500 text-sm font-mono"
                  />
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="px-5 h-11 rounded-xl bg-[#ff2f2f] hover:bg-[#e02020] text-white text-sm font-bold cursor-pointer active:scale-95 transition-transform"
                  >
                    {savingProfile ? 'Saving...' : 'Save Changes'}
                  </button>
                  {profileSaved && (
                    <span className="text-xs font-semibold text-[#15803D]">Profile updated</span>
                  )}
                </div>
              </form>

              {/* Taste Personalization & Scoped Device Permissions */}
              <div className="pt-6 border-t border-zinc-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-zinc-950">
                      Taste Preferences & Device Permissions
                    </h2>
                    <p className="text-xs text-zinc-500">
                      Language, favorite foods, and scoped access for location, SMS &amp; contacts.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenOnboarding('survey')}
                      data-testid="profile-edit-survey-btn"
                      className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl bg-[#fff1f1] text-[#ff2b2b] hover:bg-[#ffe4e4] text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Edit Taste Survey</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenOnboarding('permissions')}
                      data-testid="profile-edit-permissions-btn"
                      className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-xl border border-zinc-200 hover:bg-zinc-50 text-zinc-800 text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                      <span>Permissions</span>
                    </button>
                  </div>
                </div>

                {(() => {
                  const p = profile.personalization;
                  const lang = getLanguageMeta(p?.language ?? 'en');
                  const favNames = (p?.favoriteFoods ?? [])
                    .map((id) => FAVORITE_FOOD_OPTIONS.find((f) => f.id === id)?.label)
                    .filter(Boolean);
                  const perms = p?.permissions;
                  const grantedCount = perms
                    ? (['location', 'sms', 'contacts'] as const).filter(
                        (k) => perms[k] === 'granted',
                      ).length
                    : 0;
                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="p-3.5 rounded-xl border border-zinc-200 bg-zinc-50/60 space-y-1">
                        <div className="flex items-center gap-1.5 font-bold text-zinc-900">
                          <Globe className="w-3.5 h-3.5 text-[#ff2b2b]" aria-hidden="true" />
                          <span>Language &amp; Diet</span>
                        </div>
                        <div className="text-zinc-600">
                          {lang.nativeLabel} ({lang.englishName}) ·{' '}
                          <span className="capitalize">{p?.dietaryPreference ?? 'all'}</span> ·{' '}
                          <span className="capitalize">{p?.spiceLevel ?? 'medium'}</span> spice
                        </div>
                        {favNames.length > 0 && (
                          <div className="text-zinc-500 truncate">
                            Favorites: {favNames.join(', ')}
                          </div>
                        )}
                      </div>
                      <div className="p-3.5 rounded-xl border border-zinc-200 bg-zinc-50/60 space-y-1">
                        <div className="flex items-center gap-1.5 font-bold text-zinc-900">
                          <ShieldCheck className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                          <span>Scoped Access ({grantedCount}/3 active)</span>
                        </div>
                        <div className="text-zinc-600">
                          {perms?.detectedCity
                            ? `${perms.detectedCity}${perms.detectedIp ? ` · IP ${perms.detectedIp}` : ''}`
                            : 'Location, SMS Auto-OTP & Contacts'}
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Shared Firestore Menu Sync (publishes all 16 categories & 47 items to shared DB for Admin app) */}
              {canSyncCatalog &&
                onSyncCatalogToFirestore &&
                (isAdminUser || (sharedCatalogCounts?.products ?? 0) < 47) && (
                  <div className="pt-6 border-t border-zinc-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <h2 className="text-sm font-bold text-zinc-950">
                          Sync Full Menu to Shared Database
                        </h2>
                        <p className="text-xs text-zinc-500">
                          Publish all 16 categories (Tea &amp; Coffee, Biryani, Pizzas, Momos, etc.)
                          and all 47 menu items to Firestore so they appear in your Admin app too.
                        </p>
                        {sharedCatalogCounts && (
                          <p className="text-[11px] font-medium text-zinc-500 tabular-nums">
                            Currently in Firestore: {sharedCatalogCounts.categories} categories ·{' '}
                            {sharedCatalogCounts.products} items
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={syncingCatalog}
                        data-testid="sync-catalog-firestore-btn"
                        onClick={async () => {
                          setSyncingCatalog(true);
                          setCatalogSyncError(null);
                          setCatalogSyncMessage(null);
                          try {
                            const res = await onSyncCatalogToFirestore();
                            setCatalogSyncMessage(
                              `Synced ${res.categoriesCount} categories, ${res.productsCount} products, and ${res.couponsCount} coupons to Firestore. Open your Admin app to see them live!`,
                            );
                          } catch (err) {
                            setCatalogSyncError(
                              err instanceof Error
                                ? err.message
                                : 'Could not sync catalog to Firestore.',
                            );
                          } finally {
                            setSyncingCatalog(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-[#ff2b2b] hover:bg-[#e01f1f] disabled:opacity-60 text-white text-xs font-bold cursor-pointer whitespace-nowrap active:scale-95 transition-all"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${syncingCatalog ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>
                          {syncingCatalog
                            ? 'Syncing 47 Items...'
                            : 'Sync All 16 Categories & 47 Items'}
                        </span>
                      </button>
                    </div>

                    {catalogSyncMessage && (
                      <p
                        role="status"
                        className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900"
                      >
                        {catalogSyncMessage}
                      </p>
                    )}
                    {catalogSyncError && (
                      <p
                        role="alert"
                        className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-[#ff2b2b]"
                      >
                        {catalogSyncError}
                      </p>
                    )}
                  </div>
                )}

              <div className="pt-6 border-t border-zinc-200 space-y-3">
                <h2 className="text-sm font-bold text-zinc-950">Privacy & Account Data</h2>
                {profile.accountStatus !== 'ACTIVE' ? (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-4 text-xs text-amber-950">
                    <span>
                      Status: <strong>{profile.accountStatus.replace(/_/g, ' ')}</strong>. You can
                      restore active status anytime.
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdateProfile({ accountStatus: 'ACTIVE' })}
                      className="font-bold text-[#ff2f2f] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      Restore Active
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-3">
                    {onExportMyData && (
                      <button
                        type="button"
                        onClick={() => void onExportMyData()}
                        data-testid="download-my-data-btn"
                        className="inline-flex items-center gap-1.5 px-4 min-h-[44px] rounded-xl bg-zinc-50 border border-zinc-200 text-zinc-900 text-xs font-bold hover:bg-zinc-100 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download My Data (JSON)</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateProfile({ accountStatus: 'DEACTIVATION_REQUESTED' })
                      }
                      className="px-4 min-h-[44px] rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold hover:bg-amber-100 cursor-pointer"
                    >
                      Request Account Deactivation
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteData(true)}
                      className="inline-flex items-center gap-1.5 px-4 min-h-[44px] rounded-xl bg-red-50 border border-red-200 text-[#ff2f2f] text-xs font-bold hover:bg-red-100 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete My Data</span>
                    </button>
                  </div>
                )}

                {confirmDeleteData && (
                  <div className="p-4 rounded-xl bg-red-50 border border-red-200 space-y-3 text-xs text-red-950">
                    <p className="font-semibold">
                      This permanently removes your saved addresses and support tickets and
                      anonymizes your profile and order receipts.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={deletingData}
                        onClick={async () => {
                          setDeletingData(true);
                          try {
                            await onDeleteMyData();
                            setConfirmDeleteData(false);
                          } finally {
                            setDeletingData(false);
                          }
                        }}
                        className="px-4 h-10 rounded-xl bg-[#ff2f2f] text-white font-bold cursor-pointer"
                      >
                        {deletingData ? 'Deleting...' : 'Confirm Permanent Deletion'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteData(false)}
                        className="px-4 h-10 rounded-xl bg-white border border-zinc-200 text-zinc-700 font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'wallet' && (
            <div className="space-y-6">
              <h1 className="text-xl font-bold text-zinc-950">Coins & Wallet</h1>

              <div className="rounded-2xl bg-[#15803D] text-white p-6 space-y-5">
                <div>
                  <div className="text-xs font-medium text-white/85 flex items-center gap-1.5">
                    <Wallet className="w-4 h-4" />
                    <span>Available Balance</span>
                  </div>
                  <div className="text-3xl sm:text-4xl font-extrabold mt-1 tabular-nums">
                    {formatPaise(profile.walletBalancePaise)}
                  </div>
                </div>
                <div className="pt-4 border-t border-white/20 grid grid-cols-2 gap-4 tabular-nums">
                  <div>
                    <div className="text-xs text-white/80">Total Earned</div>
                    <div className="text-base font-bold mt-0.5">
                      {formatPaise(profile.walletEarnedPaise)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-white/80">Total Used</div>
                    <div className="text-base font-bold mt-0.5">
                      {formatPaise(profile.walletUsedPaise)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Referral Code Reflection on Wallet */}
              {((profile.referralRewardPending && profile.referredByCode) ||
                (referralSummary && referralSummary.pendingEarningsPaise > 0)) && (
                <div
                  data-testid="wallet-pending-referral-card"
                  className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                      <span>Pending Referral Credit</span>
                    </div>
                    {profile.referralRewardPending && profile.referredByCode ? (
                      <p className="text-xs text-amber-900">
                        Code{' '}
                        <span className="font-mono font-bold text-zinc-950">
                          {profile.referredByCode}
                        </span>{' '}
                        linked · Complete your 1st delivered order of ₹
                        {Math.round(REFERRAL_CONFIG.MIN_QUALIFYING_ORDER_PAISE / 100)}+ to unlock{' '}
                        <strong>{formatPaise(REFERRAL_CONFIG.REWARD_PAISE)}</strong> in your wallet.
                      </p>
                    ) : (
                      <p className="text-xs text-amber-900">
                        {referralSummary?.pendingCount} invited friend(s) linked via{' '}
                        <span className="font-mono font-bold text-zinc-950">
                          {profile.referralCode}
                        </span>{' '}
                        · <strong>{formatPaise(referralSummary?.pendingEarningsPaise ?? 0)}</strong> unlocks
                        automatically once their 1st qualifying order is delivered.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('refer')}
                    className="px-3.5 h-9 rounded-xl bg-white border border-amber-300 text-amber-950 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer hover:bg-amber-100"
                  >
                    Track Referrals
                  </button>
                </div>
              )}

              <div className="space-y-3">
                <h2 className="text-sm font-bold text-zinc-950">Transaction History</h2>
                {walletTransactions.length === 0 ? (
                  <p className="text-sm text-zinc-500 py-6 text-center">
                    No transactions yet. Refer friends to earn wallet credits.
                  </p>
                ) : (
                  <div className="divide-y divide-zinc-100 border border-zinc-200 rounded-xl overflow-hidden">
                    {walletTransactions.map((tx) => (
                      <div
                        key={tx.id}
                        data-testid={`wallet-tx-${tx.id}`}
                        className="p-4 flex items-center justify-between gap-4 text-sm"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <span
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                              tx.type === 'CREDIT'
                                ? 'bg-emerald-50 text-[#15803D]'
                                : 'bg-zinc-100 text-zinc-700'
                            }`}
                          >
                            {tx.type === 'CREDIT' ? (
                              <ArrowDownLeft className="w-4 h-4" />
                            ) : (
                              <ArrowUpRight className="w-4 h-4" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="font-semibold text-zinc-900">{tx.title}</div>
                            <div className="text-xs text-zinc-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                              <span>{new Date(tx.createdAt).toLocaleDateString()}</span>
                              <span aria-hidden="true">·</span>
                              <span>{tx.referenceId ?? 'Wallet'}</span>
                              {tx.referralCode && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    data-testid="wallet-tx-referral-code"
                                    className="font-mono font-bold text-[#ff2b2b]"
                                  >
                                    Code: {tx.referralCode}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`font-bold tabular-nums whitespace-nowrap ${
                            tx.type === 'CREDIT' ? 'text-[#15803D]' : 'text-zinc-900'
                          }`}
                        >
                          {tx.type === 'CREDIT' ? '+' : '-'}
                          {formatPaise(tx.amountPaise)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'offers' && (
            <div className="space-y-5">
              <div>
                <h1 className="text-xl font-bold text-zinc-950">Offers & Coupons</h1>
                <p className="text-sm text-zinc-500 mt-0.5">
                  Verified Easy Eats promo codes — validated server-side at checkout.
                </p>
              </div>
              {coupons.filter((c) => c.active).length === 0 ? (
                <div className="py-12 text-center text-sm text-zinc-500">
                  No coupons available right now. Check back soon.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {coupons
                    .filter((c) => c.active)
                    .map((cpn) => (
                      <div
                        key={cpn.id}
                        className="p-4 rounded-2xl border border-zinc-200 flex flex-col justify-between gap-4"
                      >
                        <div className="space-y-1.5">
                          <div className="font-mono text-sm font-bold text-[#ff2f2f]">
                            {cpn.code}
                          </div>
                          <div className="text-sm font-bold text-zinc-950">{cpn.title}</div>
                          <p className="text-xs text-zinc-600">{cpn.description}</p>
                        </div>
                        <div className="flex items-center justify-between pt-3 border-t border-zinc-100">
                          <span className="text-xs text-zinc-500 tabular-nums">
                            Min order {formatPaise(cpn.minOrderPaise)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onCopyCouponAndShop(cpn.code)}
                            className="text-xs font-bold text-[#ff2f2f] hover:underline cursor-pointer"
                          >
                            Copy & Order
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          {tab === 'refer' && (
            <div className="space-y-6">
              <div className="rounded-2xl bg-[#fff1f1] border border-[#ff2b2b]/20 p-6 text-center space-y-2">
                <p className="text-xs font-bold text-zinc-700">One for you, one for them</p>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-zinc-950">
                  Refer a friend &amp; get <span className="text-[#ff2b2b]">₹75 credit</span>
                </h1>
                <p className="text-sm text-zinc-600">
                  Share your code or referral link. Once your friend&apos;s first order of ₹
                  {Math.round(REFERRAL_CONFIG.MIN_QUALIFYING_ORDER_PAISE / 100)}+ is delivered, ₹75 is
                  automatically credited to both Easy Eats Wallets with the referral code stamped on
                  your ledger.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
                <div className="p-4 rounded-2xl border border-zinc-200">
                  <div className="text-xs text-zinc-500">Credited Referrals</div>
                  <div className="text-2xl font-bold text-zinc-950 mt-1">
                    {referralSummary?.creditedCount ?? profile.referralsCount}
                    <span className="text-xs font-medium text-zinc-400">
                      {' '}
                      / {REFERRAL_CONFIG.MAX_CREDITED_REFERRALS_PER_USER}
                    </span>
                  </div>
                </div>
                <div className="p-4 rounded-2xl border border-zinc-200">
                  <div className="text-xs text-zinc-500">Wallet Cashback Earned</div>
                  <div className="text-2xl font-bold text-[#15803D] mt-1">
                    {formatPaise(profile.referralEarnedPaise)}
                  </div>
                </div>
                <div className="p-4 rounded-2xl border border-zinc-200">
                  <div className="text-xs text-zinc-500">Pending Unlocks</div>
                  <div className="text-2xl font-bold text-amber-700 mt-1">
                    {formatPaise(referralSummary?.pendingEarningsPaise ?? 0)}
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-2xl border border-zinc-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-zinc-500">Your personal referral code</div>
                  <div
                    data-testid="my-referral-code"
                    className="font-mono text-xl font-bold text-[#ff2b2b] tracking-wider"
                  >
                    {profile.referralCode}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyReferral}
                    className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-xl bg-zinc-950 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    {copiedCode ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedCode ? 'Code Copied' : 'Copy Code'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyReferralLink}
                    className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-xl border border-zinc-200 hover:bg-zinc-50 text-zinc-800 text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>{copiedLink ? 'Link Copied' : 'Copy Link'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleInviteContacts}
                    data-testid="invite-contacts-btn"
                    className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-xl bg-[#ff2b2b] hover:bg-[#e01f1f] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    <Users className="w-4 h-4" />
                    <span>Invite from Contacts</span>
                  </button>
                </div>
              </div>

              {inviteStatus && (
                <p
                  role="status"
                  className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900"
                >
                  {inviteStatus}
                </p>
              )}

              {/* Apply Friend's Code OR Show Linked Code */}
              {profile.referredByCode ? (
                <div
                  data-testid="linked-referral-banner"
                  className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-[#15803D]">
                      Referral Code Linked to Your Account
                    </div>
                    <div className="text-sm font-bold text-zinc-950">
                      Code{' '}
                      <span className="font-mono text-[#ff2b2b]">{profile.referredByCode}</span> ·{' '}
                      {profile.referralRewardPending
                        ? `Pending 1st delivered order (min ₹${Math.round(REFERRAL_CONFIG.MIN_QUALIFYING_ORDER_PAISE / 100)})`
                        : '₹75 credited to your wallet'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('wallet')}
                    className="px-3.5 h-9 rounded-xl bg-white border border-emerald-300 text-[#15803D] text-xs font-bold cursor-pointer whitespace-nowrap"
                  >
                    View on Wallet
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setReferralError(null);
                    if (referralInput.trim().length < 4) {
                      setReferralError('Enter a valid referral code.');
                      return;
                    }
                    setApplyingRef(true);
                    try {
                      await onApplyReferral(referralInput.trim().toUpperCase());
                      setReferralInput('');
                    } catch (err) {
                      setReferralError(
                        err instanceof Error ? err.message : 'Unable to apply referral code.',
                      );
                    } finally {
                      setApplyingRef(false);
                    }
                  }}
                  className="p-4 rounded-2xl border border-zinc-200 space-y-2.5"
                >
                  <label htmlFor="ref-apply-code" className="block text-xs font-bold text-zinc-800">
                    Have a Friend&apos;s Referral Code?
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="ref-apply-code"
                      type="text"
                      value={referralInput}
                      onChange={(e) => setReferralInput(e.target.value.toUpperCase())}
                      placeholder="e.g. EASY75ABCD"
                      className="flex-1 h-11 px-3.5 rounded-xl border border-zinc-300 text-xs font-mono uppercase focus:border-[#ff2b2b] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={applyingRef}
                      data-testid="apply-referral-btn"
                      className="px-4 h-11 rounded-xl bg-[#ff2b2b] hover:bg-[#e01f1f] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      {applyingRef ? 'Applying...' : 'Apply Code'}
                    </button>
                  </div>
                  {referralError && (
                    <p role="alert" className="text-xs font-semibold text-[#ff2b2b]">
                      {referralError}
                    </p>
                  )}
                </form>
              )}

              {/* Live Referral Tracking Ledger */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-zinc-950">Referral Tracking Ledger</h2>
                  <button
                    type="button"
                    onClick={() => setTab('wallet')}
                    className="text-xs font-bold text-[#ff2b2b] hover:underline cursor-pointer"
                  >
                    See Wallet Ledger
                  </button>
                </div>

                {referrals.length === 0 ? (
                  <div className="p-5 rounded-2xl border border-dashed border-zinc-200 text-center text-xs text-zinc-500">
                    No referrals tracked yet. Share your code{' '}
                    <span className="font-mono font-bold text-zinc-800">
                      {profile.referralCode}
                    </span>{' '}
                    and live invite statuses will appear here.
                  </div>
                ) : (
                  <div
                    data-testid="referral-tracking-ledger"
                    className="divide-y divide-zinc-100 border border-zinc-200 rounded-2xl overflow-hidden"
                  >
                    {referrals.map((rec) => {
                      const isOutgoing = rec.referrerUserId === profile.id;
                      const statusMeta =
                        rec.status === 'CREDITED'
                          ? {
                              label: 'Credited to Wallet',
                              color: 'text-[#15803D]',
                              Icon: CheckCircle2,
                            }
                          : rec.status === 'ORDER_IN_PROGRESS'
                            ? {
                                label: 'Qualifying Order Live',
                                color: 'text-amber-700',
                                Icon: Clock,
                              }
                            : rec.status === 'CANCELLED'
                              ? { label: 'Cancelled', color: 'text-zinc-500', Icon: XCircle }
                              : {
                                  label: 'Pending 1st Order',
                                  color: 'text-amber-700',
                                  Icon: Clock,
                                };
                      const StatusIcon = statusMeta.Icon;
                      return (
                        <div
                          key={rec.id}
                          className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="font-bold text-zinc-950 flex flex-wrap items-center gap-1.5">
                              <span>
                                {isOutgoing
                                  ? `Invited ${rec.referredUserName}`
                                  : `Referred by ${rec.referrerName}`}
                              </span>
                              <span className="text-zinc-300" aria-hidden="true">
                                ·
                              </span>
                              <span className="font-mono text-[#ff2b2b]">{rec.referralCode}</span>
                            </div>
                            <div className="text-zinc-500 flex flex-wrap items-center gap-1.5">
                              <span className={`inline-flex items-center gap-1 font-semibold ${statusMeta.color}`}>
                                <StatusIcon className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>{statusMeta.label}</span>
                              </span>
                              {rec.qualifyingOrderNumber && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono">Order {rec.qualifyingOrderNumber}</span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span>{new Date(rec.createdAt).toLocaleDateString()}</span>
                            </div>
                          </div>
                          <div className="text-right font-bold tabular-nums shrink-0">
                            <span
                              className={
                                rec.status === 'CREDITED' ? 'text-[#15803D]' : 'text-zinc-600'
                              }
                            >
                              {rec.status === 'CREDITED' ? '+' : ''}
                              {formatPaise(rec.rewardPaise)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Transparent Referral Program Rules */}
              <div className="p-5 rounded-2xl bg-zinc-50 border border-zinc-200 space-y-3">
                <h2 className="text-sm font-bold text-zinc-950">Referral Rules &amp; Terms</h2>
                <ul className="space-y-2.5 text-xs text-zinc-600">
                  {REFERRAL_PROGRAM_RULES.map((rule, idx) => (
                    <li key={rule.id} className="flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-md bg-white border border-zinc-200 text-zinc-800 font-mono font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <div>
                        <span className="font-bold text-zinc-900">{rule.title}:</span>{' '}
                        <span>{rule.detail}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {tab === 'addresses' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-bold text-zinc-950">Saved Addresses</h1>
                  <p className="text-sm text-zinc-500">
                    Manage your Manendragarh delivery pins and Railway Station Train Delivery spot.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenLocationPicker}
                  className="px-4 min-h-[44px] rounded-xl bg-[#ff2f2f] hover:bg-[#e02020] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  Manage on Maps
                </button>
              </div>

              {addresses.length === 0 ? (
                <p className="text-sm text-zinc-500 py-6 text-center">
                  No saved addresses yet. Add a Manendragarh delivery pin to order.
                </p>
              ) : (
                <div className="space-y-3">
                  {addresses.map((addr) => (
                    <div
                      key={addr.id}
                      className="p-4 rounded-2xl border border-zinc-200 flex items-start justify-between gap-3"
                    >
                      <div className="space-y-0.5">
                        <div className="text-sm font-bold text-zinc-950">
                          {addr.label}{' '}
                          {addr.isDefault && (
                            <span className="text-xs font-semibold text-[#15803D]">· Default</span>
                          )}
                        </div>
                        <div className="text-sm text-zinc-600">
                          {addr.line1}, {addr.area}, {addr.city} - {addr.pincode}
                        </div>
                        <div className="text-xs text-zinc-500 tabular-nums">
                          {addr.distanceKm} km from dispatch hub
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'support' && (
            <div className="space-y-6">
              <div>
                <h1 className="text-xl font-bold text-zinc-950">Help & Support</h1>
                <p className="text-sm text-zinc-500">
                  Easy Eats Support Team · Available 10:00 AM – 11:30 PM daily.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <a
                  href="tel:+917714028890"
                  className="p-4 rounded-2xl border border-zinc-200 hover:border-[#ff2f2f] transition-colors space-y-1 block"
                >
                  <Phone className="w-4 h-4 text-[#ff2f2f]" />
                  <div className="text-xs text-zinc-500">Call Us</div>
                  <div className="text-sm font-bold text-zinc-950 font-mono">+91 771 402 8890</div>
                </a>
                <a
                  href="https://wa.me/917714028891"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-4 rounded-2xl border border-zinc-200 hover:border-[#15803D] transition-colors space-y-1 block"
                >
                  <MessageCircle className="w-4 h-4 text-[#15803D]" />
                  <div className="text-xs text-zinc-500">WhatsApp Support</div>
                  <div className="text-sm font-bold text-zinc-950 font-mono">+91 771 402 8891</div>
                </a>
                <a
                  href="mailto:support@easyeats.in"
                  className="p-4 rounded-2xl border border-zinc-200 hover:border-zinc-400 transition-colors space-y-1 block"
                >
                  <Mail className="w-4 h-4 text-zinc-700" />
                  <div className="text-xs text-zinc-500">Email Us</div>
                  <div className="text-sm font-bold text-zinc-950">support@easyeats.in</div>
                </a>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setTicketError(null);
                  setTicketSubmitted(false);
                  if (!ticketSubject.trim() || !ticketMessage.trim()) {
                    setTicketError('Please fill in both subject and details.');
                    return;
                  }
                  await onSubmitSupportTicket(ticketSubject, ticketMessage);
                  setTicketSubject('');
                  setTicketMessage('');
                  setTicketSubmitted(true);
                }}
                className="space-y-3 pt-4 border-t border-zinc-200"
              >
                <h2 className="text-sm font-bold text-zinc-950">Submit a Support Request</h2>
                <input
                  type="text"
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder="Subject (e.g. Missing item in order EE-1042)"
                  className="w-full h-11 px-3.5 rounded-xl border border-zinc-300 text-sm focus:border-[#ff2f2f] focus:outline-none"
                />
                <textarea
                  rows={3}
                  value={ticketMessage}
                  onChange={(e) => setTicketMessage(e.target.value)}
                  placeholder="Describe your question or issue..."
                  className="w-full p-3.5 rounded-xl border border-zinc-300 text-sm focus:border-[#ff2f2f] focus:outline-none"
                />
                {ticketError && <p className="text-xs font-semibold text-[#ff2f2f]">{ticketError}</p>}
                {ticketSubmitted && (
                  <p className="text-xs font-semibold text-[#15803D]">
                    Support ticket submitted. Our team will follow up shortly.
                  </p>
                )}
                <button
                  type="submit"
                  className="px-5 h-11 rounded-xl bg-[#ff2f2f] hover:bg-[#e02020] text-white text-sm font-bold cursor-pointer active:scale-95 transition-transform"
                >
                  Send Support Request
                </button>
              </form>

              {supportTickets.length > 0 && (
                <div className="space-y-2 pt-2">
                  <h3 className="text-xs font-bold text-zinc-700">Your Recent Tickets</h3>
                  {supportTickets.map((t) => (
                    <div key={t.id} className="p-3 rounded-xl border border-zinc-200 text-xs">
                      <div className="font-bold text-zinc-950">{t.subject}</div>
                      <div className="text-zinc-600 mt-0.5">{t.message}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'privacy' && (
            <div className="space-y-5 text-sm text-zinc-600 leading-relaxed">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold text-zinc-950">Privacy, Terms & Consents</h1>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Control promotional messaging, active sessions, and read full legal policies.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenLegalModal('terms')}
                  data-testid="click-to-read-all-legal"
                  className="inline-flex items-center gap-1.5 px-4 h-10 rounded-xl bg-[#fff1f1] text-[#ff2f2f] text-xs font-bold hover:bg-[#ffe3e3] cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  <span>Click to read all</span>
                </button>
              </div>

              {/* Promotional WhatsApp & SMS Consent Switch */}
              <div className="p-4 rounded-2xl border border-zinc-200 flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <div className="text-sm font-bold text-zinc-950">
                    WhatsApp & SMS Promotional Offers
                  </div>
                  <p className="text-xs text-zinc-500">
                    Strictly opt-in. Order updates always stay active; switch off anytime or reply
                    STOP on WhatsApp.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(profile.promotionalConsent)}
                  aria-label="Promotional WhatsApp and SMS offers"
                  disabled={togglingPromo}
                  onClick={async () => {
                    setTogglingPromo(true);
                    try {
                      await onTogglePromoConsent(!profile.promotionalConsent);
                    } finally {
                      setTogglingPromo(false);
                    }
                  }}
                  className={`relative w-12 h-7 rounded-full transition-colors shrink-0 cursor-pointer ${
                    profile.promotionalConsent ? 'bg-[#15803D]' : 'bg-zinc-300'
                  }`}
                >
                  <span
                    className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                      profile.promotionalConsent ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Device Session Security */}
              <div className="p-4 rounded-2xl border border-zinc-200 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-sm font-bold text-zinc-950 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-[#ff2f2f]" />
                    <span>Session Security</span>
                  </div>
                  <p className="text-xs text-zinc-500">
                    Revoke all active sessions and refresh tokens across all browsers and phones.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await onLogoutAll();
                    await signOutFirebase().catch(() => {});
                  }}
                  className="px-4 h-10 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-[#ff2f2f] text-xs font-bold cursor-pointer"
                >
                  Sign Out All Devices
                </button>
              </div>

              {/* Consent Audit Log */}
              {consents.length > 0 && (
                <div className="space-y-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                    Consent Audit History
                  </h2>
                  <div className="divide-y divide-zinc-100 border border-zinc-200 rounded-xl overflow-hidden text-xs">
                    {consents.slice(0, 6).map((c) => (
                      <div key={c.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                        <div>
                          <span className="font-bold text-zinc-900">{c.type}</span>
                          <span className="text-zinc-500"> · v{c.documentVersion}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-bold ${c.accepted ? 'text-[#15803D]' : 'text-zinc-500'}`}
                          >
                            {c.accepted ? 'Accepted' : 'Opted Out'}
                          </span>
                          <span className="text-zinc-400 font-mono">
                            {new Date(c.timestamp).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200 text-xs text-zinc-600 space-y-1">
                <div className="font-bold text-zinc-900">Easy Eats Food Services · Manendragarh</div>
                <div>Ring Road Dispatch Hub, Manendragarh, Chhattisgarh 497442</div>
                <div>FSSAI Partner Verification & Compliance · Grievance Desk: support@easyeats.in</div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Admin Screenshot Zoom Lightbox */}
      {zoomedReviewImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Customer payment screenshot zoom"
          className="fixed inset-0 z-50 bg-zinc-950/85 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setZoomedReviewImage(null)}
        >
          <div
            className="relative max-w-xl w-full bg-white rounded-2xl p-3.5 space-y-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs">
                <span className="font-mono font-bold text-zinc-950">
                  {zoomedReviewImage.orderNumber}
                </span>
                {zoomedReviewImage.utrNumber && (
                  <span className="text-zinc-500 ml-2 font-mono">
                    UTR: {zoomedReviewImage.utrNumber}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setZoomedReviewImage(null)}
                aria-label="Close zoomed screenshot"
                className="w-8 h-8 rounded-lg hover:bg-zinc-100 flex items-center justify-center text-zinc-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={zoomedReviewImage.url}
              alt={`Payment screenshot for ${zoomedReviewImage.orderNumber}`}
              className="w-full max-h-[78vh] object-contain rounded-xl bg-zinc-50"
            />
          </div>
        </div>
      )}
    </div>
  );
};
