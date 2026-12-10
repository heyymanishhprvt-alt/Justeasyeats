import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, RotateCcw, ArrowLeft } from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import { api } from './lib/api';
import {
  anonymizeCustomerInFirestore,
  getCustomerProfileFromFirestore,
  mergeCustomerProfileInFirestore,
  signOutFirebase,
  subscribeFirebaseAuth,
  syncConsentToFirestore,
  updateCustomerProfileInFirestore,
} from './lib/firebase';
import {
  applyReferralInFirestore,
  applyRestaurantSettingsPatch,
  cancelSharedOrder,
  createScheduledDelivery,
  createSharedOrder,
  createTiffinSubscription,
  createTrainDeliveryRequest,
  reviewSharedOrderPayment,
  savePaymentRecord,
  submitOrderReview,
  subscribeAdminOrders,
  subscribeLiveCategories,
  subscribeLiveCoupons,
  subscribeLiveProducts,
  subscribeNotifications,
  subscribePopupCampaigns,
  subscribeReferralSettings,
  subscribeRestaurantSettings,
  subscribeUserOrders,
  subscribeUserProfileDoc,
  subscribeUserReferrals,
  subscribeUserReviews,
  syncCustomerCatalogToSharedFirestore,
  type LiveFirestoreUserProfile,
  type ReferralProgramSettings,
  type RestaurantSettingsPatch,
} from './lib/sharedFirestore';
import { calculateItemUnitPricePaise, calculateOrderBill } from './shared/pricing';
import { checkServiceability } from './shared/orderEngine';
import { CURRENT_TERMS_VERSION } from './shared/seedData';
import { Header, type AppSection } from './components/Header';
import { CustomerHome } from './components/CustomerHome';
import { ProductDetailPage } from './components/ProductDetailPage';
import { CartCheckoutDrawer } from './components/CartCheckoutDrawer';
import { LocationPickerModal } from './components/LocationPickerModal';
import { CustomerAccountView, type AccountSubTab } from './components/CustomerAccountView';
import { LegalDocumentModal } from './components/LegalDocumentModal';
import { CommandSearchModal } from './components/CommandSearchModal';
import { EasyEatsLogo } from './components/EasyEatsLogo';
import { InstallBanner } from './components/InstallBanner';
import { PostSignupOnboarding } from './components/PostSignupOnboarding';
import { PromoPopupModal } from './components/PromoPopupModal';
import { PaymentPage } from './components/PaymentPage';
import { SplashScreen } from './components/SplashScreen';
import { normalizeReferralCode } from './shared/referralRules';
import type {
  AppBootstrapData,
  AppNotification,
  CartSelection,
  Category,
  ConsentRecord,
  Coupon,
  CustomerProfile,
  FoodItem,
  OrderReview,
  OrderStatus,
  ParentOrder,
  PaymentMethod,
  PopupCampaign,
  PublicCatalogData,
  ReferralRecord,
  SupportTicket,
  UserAddress,
  UserPersonalization,
} from './shared/types';

function makeCartKey(
  foodItemId: string,
  variantId: string | null,
  addOnIds: string[],
): string {
  return `${foodItemId}::${variantId ?? 'base'}::${[...addOnIds].sort().join(',')}`;
}

const ORDER_STATUS_TOAST: Partial<Record<OrderStatus, string>> = {
  PLACED: 'Order placed with Easy Eats',
  CONFIRMED: 'Order confirmed by kitchen',
  PREPARING: 'Your order is being prepared',
  OUT_FOR_DELIVERY: 'Your order is out for delivery',
  DELIVERED: 'Order delivered — enjoy your meal!',
};

const READ_NOTIFS_STORAGE_KEY = 'easyeats_read_notif_ids_v1';
const DISMISSED_POPUPS_STORAGE_KEY = 'easyeats_dismissed_popups_v1';

function loadStringSet(storage: Storage | undefined, key: string): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const DEFAULT_GUEST_ADDRESSES: UserAddress[] = [
  {
    id: 'guest_ring_road',
    label: 'Ring Road',
    line1: 'Ring Road, Near Central Hub',
    area: 'Ring Road',
    city: 'Manendragarh',
    pincode: '497442',
    lat: 23.2065,
    lng: 82.1972,
    distanceKm: 0.2,
    isDefault: true,
  },
  {
    id: 'guest_station',
    label: 'Train Delivery · Railway Station',
    line1: 'Platform 1, Manendragarh Railway Station',
    area: 'Manendragarh Railway Station',
    city: 'Manendragarh',
    pincode: '497442',
    lat: 23.2018,
    lng: 82.2035,
    distanceKm: 0.9,
    isDefault: false,
  },
];

interface ToastState {
  message: string;
  celebrate?: boolean;
  undoLabel?: string;
  onUndo?: () => void;
}

const CART_STORAGE_KEY = 'easyeats_cart_v1';
const CACHED_MENU_STORAGE_KEY = 'easyeats_cached_menu_v1';
const ADDRESSES_STORAGE_KEY = 'easyeats_addresses_v1';
const SELECTED_ADDRESS_STORAGE_KEY = 'easyeats_selected_address_v1';
const SUPPORT_TICKETS_STORAGE_KEY = 'easyeats_support_tickets_v1';

function personalizationStorageKey(uid: string): string {
  return `easyeats_personalization_${uid}`;
}

function promoConsentStorageKey(uid: string): string {
  return `easyeats_promo_consent_${uid}`;
}

function loadSavedPersonalization(uid: string | undefined): UserPersonalization | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.localStorage.getItem(personalizationStorageKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserPersonalization;
    return parsed && typeof parsed.language === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

function loadSavedPromoConsent(uid: string | undefined): boolean | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.localStorage.getItem(promoConsentStorageKey(uid));
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return null;
  } catch {
    return null;
  }
}

function loadSavedAddresses(): UserAddress[] {
  if (typeof window === 'undefined') return DEFAULT_GUEST_ADDRESSES;
  try {
    const raw = window.localStorage.getItem(ADDRESSES_STORAGE_KEY);
    if (!raw) return DEFAULT_GUEST_ADDRESSES;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_GUEST_ADDRESSES;
    const valid = parsed.filter(
      (a): a is UserAddress =>
        Boolean(a) &&
        typeof a.id === 'string' &&
        typeof a.area === 'string' &&
        typeof a.lat === 'number' &&
        typeof a.lng === 'number',
    );
    return valid.length > 0 ? valid : DEFAULT_GUEST_ADDRESSES;
  } catch {
    return DEFAULT_GUEST_ADDRESSES;
  }
}

function loadSavedSelectedAddressId(addresses: UserAddress[]): string | null {
  if (typeof window === 'undefined') return addresses[0]?.id ?? null;
  try {
    const saved = window.localStorage.getItem(SELECTED_ADDRESS_STORAGE_KEY);
    if (saved && addresses.some((a) => a.id === saved)) return saved;
    return addresses[0]?.id ?? null;
  } catch {
    return addresses[0]?.id ?? null;
  }
}

function loadSavedSupportTickets(): SupportTicket[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SUPPORT_TICKETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadSavedCart(): CartSelection[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (line): line is CartSelection =>
        Boolean(line) &&
        typeof line.cartKey === 'string' &&
        typeof line.foodItemId === 'string' &&
        typeof line.quantity === 'number' &&
        line.quantity > 0 &&
        Array.isArray(line.addOnIds),
    );
  } catch {
    return [];
  }
}

function saveCachedCatalog(data: PublicCatalogData): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CACHED_MENU_STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* ignore storage quota errors */
  }
}

function loadCachedCatalog(): PublicCatalogData | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CACHED_MENU_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PublicCatalogData;
    if (
      parsed &&
      Array.isArray(parsed.catalogue) &&
      Array.isArray(parsed.categories) &&
      parsed.settings
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function isKnownFrontendPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  return normalized === '/' || normalized === '/index.html';
}

export default function App() {
  const [catalog, setCatalog] = useState<PublicCatalogData | null>(null);
  const [authData, setAuthData] = useState<AppBootstrapData | null>(null);
  const [consents, setConsents] = useState<ConsentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [splashVisible, setSplashVisible] = useState(true);
  const [splashExiting, setSplashExiting] = useState(false);
  const [splashMinElapsed, setSplashMinElapsed] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [usingCachedMenu, setUsingCachedMenu] = useState(false);
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/',
  );

  const [section, setSection] = useState<AppSection>('menu');
  const [accountTab, setAccountTab] = useState<AccountSubTab>('profile');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [returnToCheckoutAfterAuth, setReturnToCheckoutAfterAuth] = useState(false);

  const [cart, setCart] = useState<CartSelection[]>(loadSavedCart);
  const [cartPulseKey, setCartPulseKey] = useState(0);
  const [guestAddresses, setGuestAddresses] = useState<UserAddress[]>(loadSavedAddresses);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(() =>
    loadSavedSelectedAddressId(loadSavedAddresses()),
  );
  const [localSupportTickets, setLocalSupportTickets] =
    useState<SupportTicket[]>(loadSavedSupportTickets);

  const [pdpDish, setPdpDish] = useState<FoodItem | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [paymentPageOpen, setPaymentPageOpen] = useState(false);
  const [pendingCheckoutDraft, setPendingCheckoutDraft] = useState<{
    couponCode: string | null;
    applyWallet: boolean;
    instructions: string;
    payableTotalPaise: number;
    itemCount: number;
  } | null>(null);
  const [locationOpen, setLocationOpen] = useState(false);
  const [commandSearchOpen, setCommandSearchOpen] = useState(false);
  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [legalModalSection, setLegalModalSection] = useState<
    'terms' | 'privacy' | 'cookies' | 'refunds'
  >('terms');
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingInitialStep, setOnboardingInitialStep] = useState<'permissions' | 'survey'>(
    'permissions',
  );
  const [initialReferralCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const raw = new URLSearchParams(window.location.search).get('ref') ?? '';
    return raw ? normalizeReferralCode(raw) : '';
  });

  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [fbProfile, setFbProfile] = useState<{
    uid: string;
    name: string;
    email: string;
    phone: string;
    role?: string;
  } | null>(null);
  const [liveCategories, setLiveCategories] = useState<Category[]>([]);
  const [liveProducts, setLiveProducts] = useState<FoodItem[]>([]);
  const [liveCoupons, setLiveCoupons] = useState<Coupon[]>([]);
  const [popupCampaigns, setPopupCampaigns] = useState<PopupCampaign[]>([]);
  const [dismissedPopupIds, setDismissedPopupIds] = useState<string[]>(() =>
    loadStringSet(
      typeof window !== 'undefined' ? window.sessionStorage : undefined,
      DISMISSED_POPUPS_STORAGE_KEY,
    ),
  );
  const [restaurantSettingsPatch, setRestaurantSettingsPatch] =
    useState<RestaurantSettingsPatch | null>(null);
  const [fbOrders, setFbOrders] = useState<ParentOrder[]>([]);
  const [fbAdminOrders, setFbAdminOrders] = useState<ParentOrder[]>([]);
  const [backendAdminOrders, setBackendAdminOrders] = useState<ParentOrder[]>([]);
  const [fbReviews, setFbReviews] = useState<OrderReview[]>([]);
  const [fbLiveProfile, setFbLiveProfile] = useState<LiveFirestoreUserProfile | null>(null);
  const [fbReferrals, setFbReferrals] = useState<ReferralRecord[]>([]);
  const [referralSettings, setReferralSettings] = useState<ReferralProgramSettings | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [readNotificationIds, setReadNotificationIds] = useState<string[]>(() =>
    loadStringSet(
      typeof window !== 'undefined' ? window.localStorage : undefined,
      READ_NOTIFS_STORAGE_KEY,
    ),
  );

  const prevOrderStatusesRef = useRef<Map<string, OrderStatus>>(new Map());
  const prevFbOrderStatusesRef = useRef<Map<string, OrderStatus>>(new Map());
  const seenNotifIdsRef = useRef<Set<string> | null>(null);
  const homeScrollYRef = useRef<number>(0);
  const shouldRestoreHomeScrollRef = useRef<boolean>(false);
  const pendingOrderRedirectRef = useRef<{
    orderId: string;
    orderNumber: string;
    verified: boolean;
  } | null>(null);
  const syncedBackendUidRef = useRef<string | null>(null);
  const isAuthenticated = Boolean(authData || firebaseUser);

  const [savedPersonalization, setSavedPersonalization] = useState<UserPersonalization | null>(null);
  const [savedPromoConsent, setSavedPromoConsent] = useState<boolean | null>(null);

  // Persist cart, addresses, and local support tickets in localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      /* ignore storage quota errors */
    }
  }, [cart]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ADDRESSES_STORAGE_KEY, JSON.stringify(guestAddresses));
    } catch {
      /* ignore storage quota errors */
    }
  }, [guestAddresses]);

  useEffect(() => {
    try {
      if (selectedAddressId) {
        window.localStorage.setItem(SELECTED_ADDRESS_STORAGE_KEY, selectedAddressId);
      }
    } catch {
      /* ignore storage quota errors */
    }
  }, [selectedAddressId]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SUPPORT_TICKETS_STORAGE_KEY, JSON.stringify(localSupportTickets));
    } catch {
      /* ignore storage quota errors */
    }
  }, [localSupportTickets]);

  useEffect(() => {
    const uid = firebaseUser?.uid ?? authData?.profile.id;
    setSavedPersonalization(loadSavedPersonalization(uid));
    setSavedPromoConsent(loadSavedPromoConsent(uid));
  }, [firebaseUser?.uid, authData?.profile.id]);

  const showToast = useCallback(
    (
      message: string,
      opts?: boolean | { celebrate?: boolean; undoLabel?: string; onUndo?: () => void },
    ) => {
      if (typeof opts === 'boolean') {
        setToast({ message, celebrate: opts });
      } else {
        setToast({
          message,
          celebrate: opts?.celebrate,
          undoLabel: opts?.undoLabel,
          onUndo: opts?.onUndo,
        });
      }
    },
    [],
  );

  useEffect(() => {
    if (!toast) return;
    const ms = toast.onUndo ? 5000 : 3200;
    const id = window.setTimeout(() => setToast(null), ms);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Browser back/forward navigation support + Product Detail Page scroll restoration
  useEffect(() => {
    const onPopState = (e: PopStateEvent) => {
      setPathname(window.location.pathname);
      const state = e.state as { easyEatsPdp?: unknown } | null;
      const pdpId = state && typeof state.easyEatsPdp === 'string' ? state.easyEatsPdp : null;
      if (!pdpId) {
        setPdpDish((curr) => {
          if (curr) shouldRestoreHomeScrollRef.current = true;
          return null;
        });
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!pdpDish && shouldRestoreHomeScrollRef.current) {
      shouldRestoreHomeScrollRef.current = false;
      const targetY = homeScrollYRef.current;
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: targetY, left: 0, behavior: 'instant' as ScrollBehavior });
      });
    }
  }, [pdpDish]);

  const openProductDetail = useCallback(
    (item: FoodItem) => {
      if (!pdpDish && section === 'menu') {
        homeScrollYRef.current = window.scrollY;
      }
      setSection('menu');
      setPdpDish(item);
      try {
        const currentState =
          window.history.state && typeof window.history.state === 'object'
            ? (window.history.state as Record<string, unknown>)
            : {};
        if (currentState.easyEatsPdp) {
          window.history.replaceState(
            { ...currentState, easyEatsPdp: item.id },
            '',
            window.location.pathname + window.location.search,
          );
        } else {
          window.history.pushState(
            { ...currentState, easyEatsPdp: item.id },
            '',
            window.location.pathname + window.location.search,
          );
        }
      } catch {
        /* ignore history errors */
      }
    },
    [pdpDish, section],
  );

  const closeProductDetail = useCallback(() => {
    shouldRestoreHomeScrollRef.current = true;
    setPdpDish(null);
    try {
      const currentState =
        window.history.state && typeof window.history.state === 'object'
          ? { ...(window.history.state as Record<string, unknown>) }
          : null;
      if (currentState && 'easyEatsPdp' in currentState) {
        delete currentState.easyEatsPdp;
        window.history.replaceState(
          currentState,
          '',
          window.location.pathname + window.location.search,
        );
      }
    } catch {
      /* ignore history errors */
    }
  }, []);

  // Global Cmd/Ctrl + K Quick Search shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Google Maps Demo Project Key quota-exceeded event listener
  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Dynamic SEO canonical URL, OpenGraph URLs, title, and Search Console verification tag
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const canonicalUrl = window.location.origin + window.location.pathname;
    const socialImageUrl = `${window.location.origin}/pwa-512x512.png`;

    document.title = pdpDish
      ? `${pdpDish.name} — Easy Eats Manendragarh`
      : 'Easy Eats — Food Delivery & Tiffin in Manendragarh';

    const canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonicalLink) canonicalLink.href = canonicalUrl;

    const upsertMeta = (attr: 'property' | 'name', key: string, value: string) => {
      let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', value);
    };

    upsertMeta('property', 'og:url', canonicalUrl);
    upsertMeta('property', 'og:image', socialImageUrl);
    upsertMeta('name', 'twitter:image', socialImageUrl);

    const gscToken = import.meta.env.VITE_GOOGLE_SITE_VERIFICATION?.trim();
    if (gscToken) {
      upsertMeta('name', 'google-site-verification', gscToken);
    }
  }, [pdpDish]);

  const applyBootstrapData = useCallback((res: AppBootstrapData) => {
    setAuthData(res);
    const nextCatalog: PublicCatalogData = {
      sources: res.sources,
      categories: res.categories,
      catalogue: res.catalogue,
      coupons: res.coupons,
      settings: res.settings,
    };
    setCatalog(nextCatalog);
    saveCachedCatalog(nextCatalog);
    setUsingCachedMenu(false);
    prevOrderStatusesRef.current = new Map(res.orders.map((o) => [o.id, o.status]));
    setSelectedAddressId((prev) => {
      if (prev && res.addresses.some((a) => a.id === prev)) return prev;
      return res.addresses.find((a) => a.isDefault)?.id ?? res.addresses[0]?.id ?? null;
    });
  }, []);

  const refreshConsents = useCallback(async () => {
    try {
      const res = await api.getConsents();
      setConsents(res.consents);
    } catch {
      /* ignore non-fatal consent fetch errors */
    }
  }, []);

  const loadInitialApp = useCallback(async () => {
    try {
      setLoadError(null);
      // 1. Always load the public read-only menu catalogue immediately (zero demo auth!)
      const publicData = await api.getCatalog();
      setCatalog(publicData);
      saveCachedCatalog(publicData);
      setUsingCachedMenu(false);

      // 2. Silently restore an existing real user session if a valid HttpOnly refresh cookie exists
      try {
        const restored = await api.refreshSession();
        applyBootstrapData(restored.bootstrap);
        void refreshConsents();
      } catch {
        // Expected for first-time guest visitors — stay cleanly in guest mode
        setAuthData(null);
      }
    } catch (err) {
      const cached = loadCachedCatalog();
      if (cached) {
        setCatalog(cached);
        setUsingCachedMenu(true);
        setLoadError(null);
      } else {
        setLoadError(err instanceof Error ? err.message : 'Unable to reach Easy Eats server.');
      }
    } finally {
      setLoading(false);
    }
  }, [applyBootstrapData, refreshConsents]);

  const handleRefreshCatalog = useCallback(async () => {
    try {
      const publicData = await api.getCatalog();
      setCatalog(publicData);
      saveCachedCatalog(publicData);
      setUsingCachedMenu(false);
      if (authData) {
        const fresh = await api.getBootstrap().catch(() => null);
        if (fresh) applyBootstrapData(fresh);
      }
      showToast('Menu refreshed');
    } catch (err) {
      setUsingCachedMenu(true);
      showToast(
        err instanceof Error
          ? err.message
          : 'Could not refresh right now. Showing saved menu.',
      );
    }
  }, [applyBootstrapData, isAuthenticated, showToast]);

  useEffect(() => {
    loadInitialApp();
  }, [loadInitialApp]);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const minDuration = prefersReduced ? 350 : 1200;
    const id = window.setTimeout(() => setSplashMinElapsed(true), minDuration);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    if (loadError) {
      setSplashExiting(false);
      setSplashVisible(false);
      return;
    }
    if (!loading && splashMinElapsed && splashVisible && !splashExiting) {
      setSplashExiting(true);
    }
  }, [loading, loadError, splashMinElapsed, splashVisible, splashExiting]);

  useEffect(() => {
    if (!splashExiting) return;
    const id = window.setTimeout(() => {
      setSplashVisible(false);
      setSplashExiting(false);
    }, 320);
    return () => window.clearTimeout(id);
  }, [splashExiting]);

  const handleDismissSplash = useCallback(() => {
    if (loading || splashExiting) return;
    setSplashExiting(true);
  }, [loading, splashExiting]);

  const finishAuthTransition = useCallback(
    (
      bootstrap: AppBootstrapData,
      welcomeMessage: string,
      celebrate = false,
      promptOnboardingIfNew = false,
    ) => {
      applyBootstrapData(bootstrap);
      void refreshConsents();
      showToast(welcomeMessage, celebrate);
      if (promptOnboardingIfNew && !bootstrap.profile.personalization?.onboardingCompleted) {
        setOnboardingInitialStep('permissions');
        setOnboardingOpen(true);
      }
      if (returnToCheckoutAfterAuth) {
        setReturnToCheckoutAfterAuth(false);
        setSection('menu');
        setCartOpen(true);
      }
    },
    [applyBootstrapData, refreshConsents, returnToCheckoutAfterAuth, showToast],
  );

  // Live Firebase Auth state listener & customer profile merge into users/{uid}
  useEffect(() => {
    const unsub = subscribeFirebaseAuth((user) => {
      setFirebaseUser(user);
      if (!user) {
        setFbProfile(null);
        setFbOrders([]);
        setFbAdminOrders([]);
        setFbReviews([]);
        syncedBackendUidRef.current = null;
        prevFbOrderStatusesRef.current = new Map();
        return;
      }
      void (async () => {
        const existing = await getCustomerProfileFromFirestore(user.uid);
        if (existing) {
          setFbProfile(existing);
        } else {
          try {
            const merged = await mergeCustomerProfileInFirestore(user);
            setFbProfile(merged);
          } catch {
            setFbProfile({
              uid: user.uid,
              name: user.displayName || 'Easy Eats Customer',
              email: user.email || '',
              phone: user.phoneNumber || '',
            });
          }
        }
        if (syncedBackendUidRef.current !== user.uid) {
          syncedBackendUidRef.current = user.uid;
          try {
            const idToken = await user.getIdToken();
            const res = await api.authenticateWithFirebase({ idToken, acceptedTerms: true });
            applyBootstrapData(res.bootstrap);
          } catch {
            /* ignore backend sync failures when offline or running Firebase-only */
          }
        }
      })();
    });
    return unsub;
  }, [applyBootstrapData]);

  // Live Firestore Catalog, Promos, Popup Campaigns, and Restaurant/Referral Settings
  useEffect(() => {
    const unsubCats = subscribeLiveCategories(setLiveCategories);
    const unsubProds = subscribeLiveProducts(setLiveProducts);
    const unsubCoupons = subscribeLiveCoupons(setLiveCoupons);
    const unsubPopups = subscribePopupCampaigns(setPopupCampaigns);
    const unsubSettings = subscribeRestaurantSettings(setRestaurantSettingsPatch);
    const unsubRefSettings = subscribeReferralSettings(setReferralSettings);
    return () => {
      unsubCats();
      unsubProds();
      unsubCoupons();
      unsubPopups();
      unsubSettings();
      unsubRefSettings();
    };
  }, []);

  // Live Firestore Notifications (audience in ['all', 'customers'] or targetUserId == uid)
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) {
      setNotifications([]);
      seenNotifIdsRef.current = null;
      return;
    }
    const unsub = subscribeNotifications(uid, (items) => {
      setNotifications(items);
      if (seenNotifIdsRef.current === null) {
        seenNotifIdsRef.current = new Set(items.map((n) => n.id));
        return;
      }
      const newest = items.find((n) => !seenNotifIdsRef.current!.has(n.id));
      for (const n of items) seenNotifIdsRef.current.add(n.id);
      if (newest) {
        showToast(`${newest.title}${newest.body ? ` · ${newest.body}` : ''}`, true);
      }
    });
    return unsub;
  }, [firebaseUser?.uid, showToast]);

  // Live Firestore Orders, Reviews, User Profile (wallet/referrals), and Referrals
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) {
      setFbLiveProfile(null);
      setFbReferrals([]);
      return;
    }
    let initialOrdersLoaded = false;
    const unsubOrders = subscribeUserOrders(uid, (orders) => {
      if (initialOrdersLoaded) {
        const prevMap = prevFbOrderStatusesRef.current;
        for (const order of orders) {
          const prevStatus = prevMap.get(order.id);
          if (prevStatus && prevStatus !== order.status) {
            const msg = ORDER_STATUS_TOAST[order.status];
            if (msg) {
              showToast(`${order.orderNumber}: ${msg}`, order.status === 'DELIVERED');
            }
          }
        }
      }
      initialOrdersLoaded = true;
      prevFbOrderStatusesRef.current = new Map(orders.map((o) => [o.id, o.status]));
      setFbOrders(orders);
    });
    const unsubReviews = subscribeUserReviews(uid, setFbReviews);
    const unsubProfile = subscribeUserProfileDoc(uid, setFbLiveProfile);
    const unsubReferrals = subscribeUserReferrals(uid, setFbReferrals);
    return () => {
      unsubOrders();
      unsubReviews();
      unsubProfile();
      unsubReferrals();
    };
  }, [firebaseUser?.uid, showToast]);

  // Live order tracking: refresh every 4s while backend-session user has an order in progress
  const hasActiveBackendOrder = !!authData?.orders.some(
    (o) => !['DELIVERED', 'CANCELLED'].includes(o.status),
  );
  useEffect(() => {
    if (!authData || !hasActiveBackendOrder) return;
    const id = window.setInterval(async () => {
      try {
        const next = await api.getBootstrap();
        const prevMap = prevOrderStatusesRef.current;
        for (const order of next.orders) {
          const prevStatus = prevMap.get(order.id);
          if (prevStatus && prevStatus !== order.status) {
            const msg = ORDER_STATUS_TOAST[order.status];
            if (msg) {
              showToast(`${order.orderNumber}: ${msg}`, order.status === 'DELIVERED');
            }
          }
        }
        prevOrderStatusesRef.current = new Map(next.orders.map((o) => [o.id, o.status]));
        setAuthData(next);
      } catch {
        /* keep last known state if refresh fails */
      }
    }, 4000);
    return () => window.clearInterval(id);
  }, [authData, hasActiveBackendOrder, showToast]);

  const effectiveProfile: CustomerProfile | null = useMemo(() => {
    if (authData?.profile) {
      return {
        ...authData.profile,
        name: fbLiveProfile?.name || fbProfile?.name || authData.profile.name,
        email: fbLiveProfile?.email || fbProfile?.email || authData.profile.email,
        phone: fbLiveProfile?.phone || fbProfile?.phone || authData.profile.phone,
        promotionalConsent:
          savedPromoConsent !== null ? savedPromoConsent : authData.profile.promotionalConsent,
        personalization: savedPersonalization ?? authData.profile.personalization,
        referralCode: fbLiveProfile?.referralCode || authData.profile.referralCode,
        referredByCode: fbLiveProfile?.referredByCode ?? authData.profile.referredByCode,
        referralRewardPending:
          fbLiveProfile?.referralRewardPending || authData.profile.referralRewardPending,
        referralsCount: Math.max(
          fbLiveProfile?.referralsCount ?? 0,
          authData.profile.referralsCount,
        ),
        referralEarnedPaise: Math.max(
          fbLiveProfile?.referralEarnedPaise ?? 0,
          authData.profile.referralEarnedPaise,
        ),
        walletBalancePaise: Math.max(
          fbLiveProfile?.walletBalancePaise ?? 0,
          authData.profile.walletBalancePaise,
        ),
        walletEarnedPaise: Math.max(
          fbLiveProfile?.walletEarnedPaise ?? 0,
          authData.profile.walletEarnedPaise,
        ),
        walletUsedPaise: Math.max(
          fbLiveProfile?.walletUsedPaise ?? 0,
          authData.profile.walletUsedPaise,
        ),
      };
    }
    if (!firebaseUser) return null;
    const uid = firebaseUser.uid;
    return {
      id: uid,
      name: fbLiveProfile?.name || fbProfile?.name || firebaseUser.displayName || 'Easy Eats Customer',
      phone: fbLiveProfile?.phone || fbProfile?.phone || firebaseUser.phoneNumber || '',
      email: fbLiveProfile?.email || fbProfile?.email || firebaseUser.email || '',
      walletBalancePaise: fbLiveProfile?.walletBalancePaise ?? 0,
      walletEarnedPaise: fbLiveProfile?.walletEarnedPaise ?? 0,
      walletUsedPaise: fbLiveProfile?.walletUsedPaise ?? 0,
      referralCode: fbLiveProfile?.referralCode || `EASY${uid.slice(0, 6).toUpperCase()}`,
      referredByCode: fbLiveProfile?.referredByCode ?? null,
      referralRewardPending: fbLiveProfile?.referralRewardPending ?? false,
      referralsCount: fbLiveProfile?.referralsCount ?? 0,
      referralEarnedPaise: fbLiveProfile?.referralEarnedPaise ?? 0,
      promotionalConsent: savedPromoConsent ?? false,
      termsAcceptedVersion: CURRENT_TERMS_VERSION,
      personalization: savedPersonalization ?? undefined,
      accountStatus: 'ACTIVE',
      createdAt: firebaseUser.metadata.creationTime || new Date().toISOString(),
    };
  }, [authData?.profile, fbLiveProfile, fbProfile, firebaseUser, savedPersonalization, savedPromoConsent]);

  const activeCatalogue = useMemo(() => {
    if (liveProducts.length > 0) return liveProducts;
    return authData?.catalogue ?? catalog?.catalogue ?? [];
  }, [liveProducts, authData?.catalogue, catalog?.catalogue]);

  const activeCategories = useMemo(() => {
    if (liveCategories.length > 0) return liveCategories;
    return authData?.categories ?? catalog?.categories ?? [];
  }, [liveCategories, authData?.categories, catalog?.categories]);

  const activeCoupons = useMemo(() => {
    if (liveCoupons.length > 0) return liveCoupons;
    return authData?.coupons ?? catalog?.coupons ?? [];
  }, [liveCoupons, authData?.coupons, catalog?.coupons]);

  const activeSettings = useMemo(() => {
    const base = authData?.settings ?? catalog?.settings ?? null;
    if (!base) return null;
    const patched = applyRestaurantSettingsPatch(base, restaurantSettingsPatch);
    if (referralSettings) {
      return {
        ...patched,
        referralRewardPaise: referralSettings.rewardPaise,
      };
    }
    return patched;
  }, [authData?.settings, catalog?.settings, restaurantSettingsPatch, referralSettings]);

  const visibleOrders = useMemo(() => {
    const map = new Map<string, ParentOrder>();
    for (const o of authData?.orders ?? []) map.set(o.id, o);
    for (const o of fbOrders) map.set(o.id, o);
    return Array.from(map.values()).sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
  }, [authData?.orders, fbOrders]);

  const isAdminUser = Boolean(
    fbProfile?.role === 'admin' ||
      fbProfile?.role === 'super_admin' ||
      firebaseUser?.email?.toLowerCase() === 'manishhprvt@gmail.com' ||
      effectiveProfile?.isAdmin,
  );

  const refreshBackendAdminOrders = useCallback(async () => {
    if (!authData || !isAdminUser) return;
    try {
      const res = await api.getPendingManualPayments();
      setBackendAdminOrders(res.orders);
    } catch {
      /* ignore if backend admin authorization is unavailable */
    }
  }, [authData, isAdminUser]);

  useEffect(() => {
    if (!isAdminUser) {
      setFbAdminOrders([]);
      setBackendAdminOrders([]);
      return;
    }
    const unsubAdmin = firebaseUser
      ? subscribeAdminOrders(setFbAdminOrders, () => setFbAdminOrders([]))
      : () => {};
    void refreshBackendAdminOrders();
    const intervalId =
      authData && section === 'account' && accountTab === 'payment-review'
        ? window.setInterval(() => {
            void refreshBackendAdminOrders();
          }, 8000)
        : null;
    return () => {
      unsubAdmin();
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [isAdminUser, firebaseUser, authData, section, accountTab, refreshBackendAdminOrders]);

  const adminReviewOrders = useMemo(() => {
    if (!isAdminUser) return [];
    const map = new Map<string, ParentOrder>();
    for (const o of backendAdminOrders) map.set(o.id, o);
    for (const o of fbAdminOrders) map.set(o.id, o);
    for (const o of visibleOrders) {
      if (o.manualVerificationStatus || o.paymentMethod === 'UPI') {
        map.set(o.id, o);
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const aPending = a.manualVerificationStatus === 'PENDING_VERIFICATION' ? 0 : 1;
      const bPending = b.manualVerificationStatus === 'PENDING_VERIFICATION' ? 0 : 1;
      if (aPending !== bPending) return aPending - bPending;
      return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    });
  }, [isAdminUser, backendAdminOrders, fbAdminOrders, visibleOrders]);

  const visibleReferrals = useMemo(() => {
    const map = new Map<string, ReferralRecord>();
    for (const r of authData?.referrals ?? []) map.set(r.id, r);
    for (const r of fbReferrals) map.set(r.id, r);
    return Array.from(map.values()).sort(
      (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
    );
  }, [authData?.referrals, fbReferrals]);

  const activePopupCampaign = useMemo(() => {
    return (
      popupCampaigns.find((c) => c.active && !dismissedPopupIds.includes(c.id)) ?? null
    );
  }, [popupCampaigns, dismissedPopupIds]);

  const unreadNotificationsCount = useMemo(() => {
    const readSet = new Set(readNotificationIds);
    return notifications.filter((n) => !readSet.has(n.id)).length;
  }, [notifications, readNotificationIds]);

  const handleMarkAllNotificationsRead = useCallback(() => {
    const allIds = Array.from(new Set([...readNotificationIds, ...notifications.map((n) => n.id)]));
    setReadNotificationIds(allIds);
    try {
      window.localStorage.setItem(READ_NOTIFS_STORAGE_KEY, JSON.stringify(allIds.slice(-200)));
    } catch {
      /* ignore storage quota errors */
    }
  }, [notifications, readNotificationIds]);

  const handleDismissPopup = useCallback((campaignId: string) => {
    setDismissedPopupIds((prev) => {
      const next = prev.includes(campaignId) ? prev : [...prev, campaignId];
      try {
        window.sessionStorage.setItem(DISMISSED_POPUPS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore storage quota errors */
      }
      return next;
    });
  }, []);

  const itemMap = useMemo(
    () => new Map(activeCatalogue.map((i) => [i.id, i])),
    [activeCatalogue],
  );

  const cartStats = useMemo(() => {
    let count = 0;
    let subtotalPaise = 0;
    for (const line of cart) {
      const item = itemMap.get(line.foodItemId);
      if (!item) continue;
      const { unitPricePaise } = calculateItemUnitPricePaise(item, line.variantId, line.addOnIds);
      count += line.quantity;
      subtotalPaise += unitPricePaise * line.quantity;
    }
    return { count, subtotalPaise };
  }, [cart, itemMap]);

  const visibleAddresses =
    authData && authData.addresses.length > 0 ? authData.addresses : guestAddresses;

  const activeAddress = useMemo(() => {
    return (
      visibleAddresses.find((a) => a.id === selectedAddressId) ??
      visibleAddresses.find((a) => a.isDefault) ??
      visibleAddresses[0] ??
      null
    );
  }, [visibleAddresses, selectedAddressId]);

  const activeOrdersCount = useMemo(() => {
    return visibleOrders.filter(
      (o) => !['DELIVERED', 'CANCELLED'].includes(o.status),
    ).length;
  }, [visibleOrders]);

  const restoreCartLine = useCallback((removedLine: CartSelection) => {
    setCart((prev) => {
      if (prev.some((l) => l.cartKey === removedLine.cartKey)) return prev;
      return [...prev, removedLine];
    });
    setCartPulseKey((k) => k + 1);
    setToast(null);
  }, []);

  const handleAddToCart = (params: {
    foodItemId: string;
    variantId: string | null;
    addOnIds: string[];
    quantity: number;
  }) => {
    const key = makeCartKey(params.foodItemId, params.variantId, params.addOnIds);
    setCart((prev) => {
      const existing = prev.find((l) => l.cartKey === key);
      if (existing) {
        return prev.map((l) =>
          l.cartKey === key
            ? { ...l, quantity: Math.min(20, l.quantity + params.quantity) }
            : l,
        );
      }
      return [...prev, { cartKey: key, ...params, quantity: Math.min(20, params.quantity) }];
    });
    setCartPulseKey((k) => k + 1);
    const dish = itemMap.get(params.foodItemId);
    if (dish) showToast(`Added ${dish.name} to cart`);
  };

  const handleQuickAdd = (item: FoodItem) => {
    handleAddToCart({
      foodItemId: item.id,
      variantId: item.variants[0]?.id ?? null,
      addOnIds: [],
      quantity: 1,
    });
  };

  const handleUpdateDishQty = (foodItemId: string, delta: number) => {
    let removedLine: CartSelection | null = null;
    setCart((prev) => {
      const idx = prev.findIndex((l) => l.foodItemId === foodItemId);
      if (idx === -1) return prev;
      const target = prev[idx];
      const nextQty = Math.min(20, target.quantity + delta);
      if (nextQty <= 0) {
        removedLine = target;
        return prev.filter((_, i) => i !== idx);
      }
      return prev.map((l, i) => (i === idx ? { ...l, quantity: nextQty } : l));
    });
    if (delta > 0) setCartPulseKey((k) => k + 1);
    if (removedLine) {
      const captured = removedLine as CartSelection;
      const dish = itemMap.get(captured.foodItemId);
      showToast(`Removed ${dish?.name ?? 'item'} from cart`, {
        undoLabel: 'Undo',
        onUndo: () => restoreCartLine(captured),
      });
    }
  };

  const handleUpdateCartLineQty = (cartKey: string, delta: number) => {
    let removedLine: CartSelection | null = null;
    setCart((prev) => {
      const next: CartSelection[] = [];
      for (const l of prev) {
        if (l.cartKey !== cartKey) {
          next.push(l);
          continue;
        }
        const nextQty = Math.min(20, l.quantity + delta);
        if (nextQty <= 0) {
          removedLine = l;
        } else {
          next.push({ ...l, quantity: nextQty });
        }
      }
      return next;
    });
    if (delta > 0) setCartPulseKey((k) => k + 1);
    if (removedLine) {
      const captured = removedLine as CartSelection;
      const dish = itemMap.get(captured.foodItemId);
      showToast(`Removed ${dish?.name ?? 'item'} from cart`, {
        undoLabel: 'Undo',
        onUndo: () => restoreCartLine(captured),
      });
    }
  };

  const handleRemoveCartLine = (cartKey: string) => {
    const existing = cart.find((l) => l.cartKey === cartKey) ?? null;
    setCart((prev) => prev.filter((l) => l.cartKey !== cartKey));
    if (existing) {
      const dish = itemMap.get(existing.foodItemId);
      showToast(`Removed ${dish?.name ?? 'item'} from cart`, {
        undoLabel: 'Undo',
        onUndo: () => restoreCartLine(existing),
      });
    }
  };

  const handlePlaceOrder = async (payload: {
    couponCode: string | null;
    applyWallet: boolean;
    paymentMethod: PaymentMethod;
    instructions: string;
  }) => {
    if (!isAuthenticated) {
      setReturnToCheckoutAfterAuth(true);
      setCartOpen(false);
      setSection('account');
      return;
    }
    if (!activeAddress) {
      setLocationOpen(true);
      throw new Error('Please add and select a Manendragarh delivery address first.');
    }

    // Primary shared Firestore flow whenever customer is signed in with Firebase Auth
    if (firebaseUser && activeSettings) {
      const orderItems: Array<{
        productId: string;
        name: string;
        qty: number;
        unitPricePaise: number;
        mrpUnitPaise: number;
        sourceName: string | null;
        variantName: string | null;
        addOnNames: string[];
      }> = [];

      for (const line of cart) {
        const dish = itemMap.get(line.foodItemId);
        if (!dish) continue;
        const pricing = calculateItemUnitPricePaise(dish, line.variantId, line.addOnIds);
        orderItems.push({
          productId: dish.id,
          name: dish.name,
          qty: line.quantity,
          unitPricePaise: pricing.unitPricePaise,
          mrpUnitPaise: pricing.mrpUnitPaise,
          sourceName: dish.sourceName,
          variantName: pricing.variantName,
          addOnNames: pricing.addOnNames,
        });
      }

      if (orderItems.length === 0) {
        throw new Error('Your cart has no available items.');
      }

      const matchedCoupon = payload.couponCode
        ? activeCoupons.find(
            (c) => c.code.toUpperCase() === payload.couponCode!.toUpperCase(),
          ) ?? null
        : null;

      const bill = calculateOrderBill({
        lines: orderItems.map((it) => ({
          unitPricePaise: it.unitPricePaise,
          mrpUnitPaise: it.mrpUnitPaise,
          quantity: it.qty,
        })),
        coupon: matchedCoupon,
        applyWallet: payload.applyWallet,
        walletBalancePaise: effectiveProfile?.walletBalancePaise ?? 0,
        settings: activeSettings,
      });

      const isOnline = payload.paymentMethod !== 'COD';
      const fullAddressText = [
        activeAddress.line1,
        activeAddress.area,
        activeAddress.city,
        activeAddress.pincode,
      ]
        .filter(Boolean)
        .join(', ');

      const created = await createSharedOrder({
        uid: firebaseUser.uid,
        customerName:
          effectiveProfile?.name || firebaseUser.displayName || 'Easy Eats Customer',
        customerPhone: effectiveProfile?.phone || firebaseUser.phoneNumber || '',
        address: fullAddressText,
        addressObj: activeAddress,
        lat: activeAddress.lat,
        lng: activeAddress.lng,
        items: orderItems.map((it) => ({
          productId: it.productId,
          name: it.name,
          qty: it.qty,
          unitPricePaise: it.unitPricePaise,
          sourceName: it.sourceName,
          variantName: it.variantName,
          addOnNames: it.addOnNames,
        })),
        paymentMethod: isOnline ? 'online' : 'cod',
        uiPaymentMethod: payload.paymentMethod,
        paid: isOnline,
        subtotalPaise: bill.itemsSubtotalPaise,
        discountPaise: bill.couponDiscountPaise,
        deliveryPaise: bill.deliveryFeePaise + bill.smallOrderFeePaise,
        taxPaise: bill.taxPaise,
        walletUsedPaise: bill.walletUsedPaise,
        totalPaise: bill.payableTotalPaise,
        couponCode: bill.couponCode,
        instructions: payload.instructions,
      });

      if (isOnline) {
        await savePaymentRecord({
          orderId: created.orderId,
          uid: firebaseUser.uid,
          amountPaise: bill.payableTotalPaise,
          method: payload.paymentMethod,
        });
      }

      setCart([]);
      pendingOrderRedirectRef.current = {
        orderId: created.orderId,
        orderNumber: created.orderNumber,
        verified: isOnline,
      };
      return { orderNumber: created.orderNumber };
    }

    // Legacy backend-only session fallback (Phone OTP without Firebase Auth)
    const idempotencyKey = `chk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    if (payload.paymentMethod === 'COD') {
      const res = await api.placeOrder({
        selections: cart,
        addressId: activeAddress.id,
        couponCode: payload.couponCode,
        applyWallet: payload.applyWallet,
        paymentMethod: payload.paymentMethod,
        instructions: payload.instructions,
        idempotencyKey,
      });
      applyBootstrapData(res.bootstrap);
      setCart([]);
      pendingOrderRedirectRef.current = {
        orderId: res.order.id,
        orderNumber: res.order.orderNumber,
        verified: false,
      };
      return { orderNumber: res.order.orderNumber };
    }

    // Verified Razorpay UPI / Card checkout flow
    const created = await api.createRazorpayOrder({
      selections: cart,
      addressId: activeAddress.id,
      couponCode: payload.couponCode,
      applyWallet: payload.applyWallet,
      paymentMethod: payload.paymentMethod,
      instructions: payload.instructions,
      idempotencyKey,
    });

    let finalOrder = created.order;
    let finalBootstrap = created.bootstrap;

    if (
      created.order.status === 'PENDING_PAYMENT' &&
      created.razorpayOrder.testVerification
    ) {
      const verified = await api.verifyRazorpayPayment({
        orderId: created.order.id,
        razorpayOrderId: created.razorpayOrder.id,
        razorpayPaymentId: created.razorpayOrder.testVerification.razorpayPaymentId,
        razorpaySignature: created.razorpayOrder.testVerification.razorpaySignature,
      });
      finalOrder = verified.order;
      finalBootstrap = verified.bootstrap;
    } else if (created.order.status === 'PENDING_PAYMENT' && created.razorpayOrder.liveGateway) {
      const win = window as Window & {
        Razorpay?: new (opts: Record<string, unknown>) => { open: () => void };
      };
      if (!win.Razorpay || !created.razorpayOrder.keyId) {
        throw new Error(
          'Razorpay checkout script is unavailable right now. Please try Cash on Delivery or refresh.',
        );
      }
      const razorpayResponse = await new Promise<{
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }>((resolve, reject) => {
        const instance = new win.Razorpay!({
          key: created.razorpayOrder.keyId,
          amount: created.razorpayOrder.amountPaise,
          currency: created.razorpayOrder.currency,
          name: 'Easy Eats',
          description: `Order ${created.order.orderNumber}`,
          order_id: created.razorpayOrder.id,
          prefill: {
            name: effectiveProfile?.name,
            email: effectiveProfile?.email,
            contact: effectiveProfile?.phone,
          },
          theme: { color: '#ff2f2f' },
          handler: (resp: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) => resolve(resp),
          modal: {
            ondismiss: () => reject(new Error('Payment window closed before completion.')),
          },
        });
        instance.open();
      });

      const verified = await api.verifyRazorpayPayment({
        orderId: created.order.id,
        razorpayOrderId: razorpayResponse.razorpay_order_id,
        razorpayPaymentId: razorpayResponse.razorpay_payment_id,
        razorpaySignature: razorpayResponse.razorpay_signature,
      });
      finalOrder = verified.order;
      finalBootstrap = verified.bootstrap;
    }

    applyBootstrapData(finalBootstrap);
    setCart([]);
    pendingOrderRedirectRef.current = {
      orderId: finalOrder.id,
      orderNumber: finalOrder.orderNumber,
      verified: true,
    };
    return { orderNumber: finalOrder.orderNumber };
  };

  const handleCheckoutSuccessComplete = useCallback(() => {
    const pending = pendingOrderRedirectRef.current;
    pendingOrderRedirectRef.current = null;
    shouldRestoreHomeScrollRef.current = false;
    setPdpDish(null);
    setCartOpen(false);
    if (pending) {
      setSelectedOrderId(pending.orderId);
      setAccountTab('orders');
      setSection('account');
      window.scrollTo(0, 0);
      showToast(
        pending.verified
          ? `Payment verified · Order ${pending.orderNumber} placed!`
          : `Order ${pending.orderNumber} placed!`,
        true,
      );
    }
  }, [showToast]);

  const handleProceedToUpiPayment = (draft: {
    couponCode: string | null;
    applyWallet: boolean;
    instructions: string;
    payableTotalPaise: number;
    itemCount: number;
  }) => {
    if (!isAuthenticated) {
      setReturnToCheckoutAfterAuth(true);
      setCartOpen(false);
      setSection('account');
      return;
    }
    if (!activeAddress) {
      setLocationOpen(true);
      showToast('Please add and select a Manendragarh delivery address first.');
      return;
    }
    setPendingCheckoutDraft(draft);
    setCartOpen(false);
    setPaymentPageOpen(true);
    window.scrollTo(0, 0);
  };

  const handleSubmitManualUpiPayment = async (proof: {
    utrNumber: string;
    screenshotDataUrl: string;
  }): Promise<{ orderId: string; orderNumber: string }> => {
    if (!isAuthenticated || !activeAddress || !pendingCheckoutDraft) {
      throw new Error('Checkout session expired. Please return to your cart and try again.');
    }

    if (firebaseUser && activeSettings) {
      const orderItems: Array<{
        productId: string;
        name: string;
        qty: number;
        unitPricePaise: number;
        mrpUnitPaise: number;
        sourceName: string | null;
        variantName: string | null;
        addOnNames: string[];
      }> = [];

      for (const line of cart) {
        const dish = itemMap.get(line.foodItemId);
        if (!dish) continue;
        const pricing = calculateItemUnitPricePaise(dish, line.variantId, line.addOnIds);
        orderItems.push({
          productId: dish.id,
          name: dish.name,
          qty: line.quantity,
          unitPricePaise: pricing.unitPricePaise,
          mrpUnitPaise: pricing.mrpUnitPaise,
          sourceName: dish.sourceName,
          variantName: pricing.variantName,
          addOnNames: pricing.addOnNames,
        });
      }

      if (orderItems.length === 0) {
        throw new Error('Your cart has no available items.');
      }

      const matchedCoupon = pendingCheckoutDraft.couponCode
        ? activeCoupons.find(
            (c) => c.code.toUpperCase() === pendingCheckoutDraft.couponCode!.toUpperCase(),
          ) ?? null
        : null;

      const bill = calculateOrderBill({
        lines: orderItems.map((it) => ({
          unitPricePaise: it.unitPricePaise,
          mrpUnitPaise: it.mrpUnitPaise,
          quantity: it.qty,
        })),
        coupon: matchedCoupon,
        applyWallet: pendingCheckoutDraft.applyWallet,
        walletBalancePaise: effectiveProfile?.walletBalancePaise ?? 0,
        settings: activeSettings,
      });

      const fullAddressText = [
        activeAddress.line1,
        activeAddress.area,
        activeAddress.city,
        activeAddress.pincode,
      ]
        .filter(Boolean)
        .join(', ');

      const submittedAt = new Date().toISOString();
      const created = await createSharedOrder({
        uid: firebaseUser.uid,
        customerName:
          effectiveProfile?.name || firebaseUser.displayName || 'Easy Eats Customer',
        customerPhone: effectiveProfile?.phone || firebaseUser.phoneNumber || '',
        address: fullAddressText,
        addressObj: activeAddress,
        lat: activeAddress.lat,
        lng: activeAddress.lng,
        items: orderItems.map((it) => ({
          productId: it.productId,
          name: it.name,
          qty: it.qty,
          unitPricePaise: it.unitPricePaise,
          sourceName: it.sourceName,
          variantName: it.variantName,
          addOnNames: it.addOnNames,
        })),
        paymentMethod: 'online',
        uiPaymentMethod: 'UPI',
        paid: false,
        status: 'PENDING_PAYMENT',
        manualVerificationStatus: 'PENDING_VERIFICATION',
        utrNumber: proof.utrNumber,
        paymentScreenshotUrl: proof.screenshotDataUrl,
        paymentSubmittedAt: submittedAt,
        subtotalPaise: bill.itemsSubtotalPaise,
        discountPaise: bill.couponDiscountPaise,
        deliveryPaise: bill.deliveryFeePaise + bill.smallOrderFeePaise,
        taxPaise: bill.taxPaise,
        walletUsedPaise: bill.walletUsedPaise,
        totalPaise: bill.payableTotalPaise,
        couponCode: bill.couponCode,
        instructions: pendingCheckoutDraft.instructions,
      });

      await savePaymentRecord({
        orderId: created.orderId,
        uid: firebaseUser.uid,
        amountPaise: bill.payableTotalPaise,
        method: 'UPI',
        status: 'PENDING_VERIFICATION',
        utrNumber: proof.utrNumber,
        screenshotUrl: proof.screenshotDataUrl,
        gateway: 'MANUAL_UPI',
      });

      setCart([]);
      return { orderId: created.orderId, orderNumber: created.orderNumber };
    }

    const idempotencyKey = `upi_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const res = await api.submitManualUpiPayment({
      selections: cart,
      addressId: activeAddress.id,
      couponCode: pendingCheckoutDraft.couponCode,
      applyWallet: pendingCheckoutDraft.applyWallet,
      instructions: pendingCheckoutDraft.instructions,
      utrNumber: proof.utrNumber,
      screenshotDataUrl: proof.screenshotDataUrl,
      idempotencyKey,
    });
    applyBootstrapData(res.bootstrap);
    setCart([]);
    return { orderId: res.order.id, orderNumber: res.order.orderNumber };
  };

  const handleReviewManualPayment = async (
    order: ParentOrder,
    decision: 'SUCCESS' | 'FAILED',
    note?: string,
  ) => {
    const isFirestoreOrder =
      fbAdminOrders.some((o) => o.id === order.id) ||
      fbOrders.some((o) => o.id === order.id);

    if (isFirestoreOrder) {
      await reviewSharedOrderPayment({
        orderId: order.id,
        customerId: order.customerId,
        orderNumber: order.orderNumber,
        decision,
        adminEmail:
          effectiveProfile?.email || firebaseUser?.email || 'manishhprvt@gmail.com',
        note,
      });
    }

    if (
      backendAdminOrders.some((o) => o.id === order.id) ||
      (!isFirestoreOrder && authData)
    ) {
      await api.reviewManualPayment(order.id, { decision, note });
      await refreshBackendAdminOrders();
      const fresh = await api.getBootstrap().catch(() => null);
      if (fresh) applyBootstrapData(fresh);
    }

    showToast(
      decision === 'SUCCESS'
        ? `Order ${order.orderNumber} marked Success & Confirmed`
        : `Order ${order.orderNumber} marked Failed`,
      decision === 'SUCCESS',
    );
  };

  const handleReorder = (order: ParentOrder) => {
    const restored: CartSelection[] = [];
    for (const group of order.fulfilmentGroups) {
      for (const snap of group.items) {
        const liveItem = itemMap.get(snap.foodItemId);
        if (!liveItem || !liveItem.available) continue;
        restored.push({
          cartKey: makeCartKey(liveItem.id, liveItem.variants[0]?.id ?? null, []),
          foodItemId: liveItem.id,
          variantId: liveItem.variants[0]?.id ?? null,
          addOnIds: [],
          quantity: Math.min(20, snap.quantity),
        });
      }
    }
    if (restored.length === 0) {
      showToast('Items from this order are currently unavailable.');
      return;
    }
    setCart(restored);
    setCartPulseKey((k) => k + 1);
    setCartOpen(true);
    showToast(`Loaded ${restored.length} item(s) into your cart`);
  };

  const handleActivateTrainDelivery = () => {
    const stationAddr = visibleAddresses.find(
      (a) =>
        a.id === 'addr_station' ||
        a.id === 'guest_station' ||
        a.label.toLowerCase().includes('railway') ||
        a.label.toLowerCase().includes('train'),
    );
    if (stationAddr) {
      setSelectedAddressId(stationAddr.id);
      showToast('Train Delivery selected · Manendragarh Railway Station');
    } else {
      setLocationOpen(true);
    }
  };

  const handleReturnHomeFrom404 = () => {
    window.history.pushState({}, '', '/');
    setPathname('/');
    setSection('menu');
    window.scrollTo(0, 0);
  };

  // Branded 404 screen for unrecognized frontend paths
  if (!isKnownFrontendPath(pathname)) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] flex flex-col items-center justify-center p-6 text-center space-y-5">
        <EasyEatsLogo variant="stacked-light" className="w-28 h-28" />
        <div className="space-y-1.5 max-w-md">
          <p className="text-xs font-mono font-bold uppercase tracking-widest text-[#ff2f2f]">
            404 · Page Not Found
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-zinc-950 text-balance">
            We couldn&apos;t find that page on Easy Eats
          </h1>
          <p className="text-sm text-zinc-600">
            The link you opened doesn&apos;t match an active menu or account view. Head back to our
            Manendragarh kitchens to browse fresh dishes.
          </p>
        </div>
        <button
          type="button"
          onClick={handleReturnHomeFrom404}
          data-testid="not-found-back-btn"
          className="inline-flex items-center gap-2 px-5 h-11 rounded-xl bg-[#ff2b2b] hover:bg-[#e02020] text-white text-sm font-bold shadow-xs cursor-pointer active:scale-95 transition-all"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Home</span>
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <>
        <SplashScreen
          visible={splashVisible}
          exiting={splashExiting}
          canDismiss={false}
        />
        <div
          className="min-h-screen bg-[#F8F9FA] flex flex-col"
          aria-busy="true"
          aria-label="Loading Easy Eats menu"
          data-testid="menu-skeleton-loader"
        >
          <div className="h-14 md:h-16 bg-white border-b border-zinc-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between">
            <EasyEatsLogo variant="light" />
            <div className="h-9 w-24 rounded-xl ee-shimmer" />
          </div>
        <div className="bg-[#ff2b2b] px-3 sm:px-6 lg:px-8 py-3 space-y-2.5">
          <div className="max-w-7xl mx-auto space-y-2">
            <div className="h-4 w-44 rounded-lg bg-white/25" />
            <div className="h-10 w-full max-w-xl rounded-xl bg-white/90" />
          </div>
        </div>
        <div className="max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-5 space-y-6">
          <div className="h-40 sm:h-52 rounded-2xl sm:rounded-3xl ee-shimmer" />
          <div className="space-y-3">
            <div className="h-5 w-36 rounded-lg ee-shimmer" />
            <div className="flex gap-3 overflow-hidden">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="w-[152px] sm:w-[180px] shrink-0 rounded-2xl bg-white border border-zinc-200/80 overflow-hidden"
                >
                  <div className="aspect-[16/10] ee-shimmer" />
                  <div className="p-2.5 space-y-2">
                    <div className="h-2.5 w-16 rounded ee-shimmer" />
                    <div className="h-3.5 w-28 rounded ee-shimmer" />
                    <div className="flex items-center justify-between pt-1">
                      <div className="h-4 w-12 rounded ee-shimmer" />
                      <div className="h-7 w-14 rounded-lg ee-shimmer" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="bg-white rounded-2xl sm:rounded-3xl p-4 border border-zinc-100 space-y-3">
            <div className="h-5 w-32 rounded-lg ee-shimmer" />
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-3">
              {Array.from({ length: 16 }).map((_, i) => (
                <div key={i} className="space-y-2 flex flex-col items-center">
                  <div className="w-14 h-14 sm:w-18 sm:h-18 rounded-xl ee-shimmer" />
                  <div className="h-2.5 w-12 rounded ee-shimmer" />
                </div>
              ))}
            </div>
          </div>
        </div>
        </div>
      </>
    );
  }

  if (loadError || !activeSettings) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <EasyEatsLogo variant="stacked-light" className="w-28 h-28" />
        <h1 className="text-xl font-bold text-zinc-950">Unable to connect to Easy Eats</h1>
        <p className="text-sm text-zinc-600 max-w-md">{loadError ?? 'Please try again.'}</p>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            void loadInitialApp();
          }}
          data-testid="load-error-retry-btn"
          className="inline-flex items-center gap-2 px-5 h-11 rounded-xl bg-[#ff2b2b] hover:bg-[#e02020] text-white text-sm font-bold cursor-pointer active:scale-95 transition-all"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FA] text-[#18181B]">
      <SplashScreen
        visible={splashVisible}
        exiting={splashExiting}
        canDismiss={!loading}
        onDismiss={handleDismissSplash}
      />
      {/* Google Maps Demo Key Quota-Exceeded Sticky Banner */}
      {gmpQuotaExceeded && (
        <div
          role="alert"
          className="sticky top-0 z-50 bg-amber-50 border-b border-amber-300 px-4 py-2.5 text-xs sm:text-sm text-amber-950 flex flex-wrap items-center justify-between gap-2"
        >
          <span>
            Google Maps demo key quota has been reached for now. Location pins still work with
            saved Manendragarh zones, or you can switch to your own Google Cloud API key.
          </span>
          <a
            href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold underline text-amber-900 whitespace-nowrap"
          >
            Learn about quota limits
          </a>
        </div>
      )}

      {/* Top Header: hidden on payment page, unauthenticated auth screen, and dedicated Product Detail Page */}
      {!paymentPageOpen &&
        !(section === 'account' && !isAuthenticated) &&
        !(section === 'menu' && pdpDish) && (
          <Header
            activeSection={section}
            onNavigate={(next) => {
              setSection(next);
              if (next === 'account') {
                setAccountTab((curr) => curr || 'profile');
              } else {
                setReturnToCheckoutAfterAuth(false);
              }
              window.scrollTo(0, 0);
            }}
            activeOrdersCount={activeOrdersCount}
            isAuthenticated={isAuthenticated}
            userName={effectiveProfile?.name}
            notifications={notifications}
            unreadNotificationsCount={unreadNotificationsCount}
            onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
            onOpenOrderFromNotification={(orderId) => {
              setSelectedOrderId(orderId);
              setAccountTab('orders');
              setSection('account');
              window.scrollTo(0, 0);
            }}
          />
        )}

      <main className="flex-1">
        {paymentPageOpen && pendingCheckoutDraft ? (
          <PaymentPage
            open={paymentPageOpen}
            amountPaise={pendingCheckoutDraft.payableTotalPaise}
            itemCount={pendingCheckoutDraft.itemCount}
            activeAddress={activeAddress}
            onBack={() => {
              setPaymentPageOpen(false);
              setPendingCheckoutDraft(null);
              setCartOpen(true);
            }}
            onSubmitUpiPayment={handleSubmitManualUpiPayment}
            onSubmittedComplete={({ orderId, orderNumber }) => {
              setPaymentPageOpen(false);
              setPendingCheckoutDraft(null);
              setSelectedOrderId(orderId);
              setAccountTab('orders');
              setSection('account');
              window.scrollTo(0, 0);
              showToast(`Order ${orderNumber} submitted for manual recheck`, true);
            }}
          />
        ) : (
          <>
            {section === 'menu' && (
          <>
            <div className={pdpDish ? 'hidden' : 'block'}>
              <CustomerHome
                catalogue={activeCatalogue}
                categories={activeCategories}
                settings={activeSettings}
                activeAddress={activeAddress}
                isAuthenticated={isAuthenticated}
                userName={effectiveProfile?.name}
                userPhone={effectiveProfile?.phone}
                personalization={effectiveProfile?.personalization ?? null}
                walletBalancePaise={effectiveProfile?.walletBalancePaise ?? 0}
                cart={cart}
                cartCount={cartStats.count}
                cartSubtotalPaise={cartStats.subtotalPaise}
                cartPulseKey={cartPulseKey}
                onOpenLocationPicker={() => setLocationOpen(true)}
                onOpenCommandMenu={() => setCommandSearchOpen(true)}
                onSelectDish={openProductDetail}
                onQuickAdd={handleQuickAdd}
                onUpdateCartQty={handleUpdateDishQty}
                onOpenCart={() => setCartOpen(true)}
                onOpenProfileTab={(tab) => {
                  setAccountTab(tab);
                  setSection('account');
                  window.scrollTo(0, 0);
                }}
            onOpenSurvey={() => {
              setOnboardingInitialStep('survey');
              setOnboardingOpen(true);
            }}
            onActivateTrainDelivery={handleActivateTrainDelivery}
            onSubmitTrainBooking={async (booking) => {
              await createTrainDeliveryRequest({
                id: booking.id,
                uid: firebaseUser?.uid ?? null,
                customerName:
                  effectiveProfile?.name || firebaseUser?.displayName || 'Train Passenger',
                phone: booking.phone,
                pnr: booking.pnr,
                train: booking.train,
                date: booking.date,
                time: booking.time,
                arrival: booking.arrival,
                coach: booking.coach,
                seat: booking.seat,
              });
            }}
            onSubmitTiffinBooking={async (booking) => {
              await createTiffinSubscription({
                id: booking.id,
                uid: firebaseUser?.uid ?? null,
                name: booking.name,
                phone: booking.phone,
                address: booking.address,
                planId: booking.planId,
                plan: booking.plan,
                food: booking.food,
                startDate: booking.startDate,
                months: booking.months,
                totalRupees: booking.totalRupees,
                note: booking.note,
              });
            }}
            onSubmitScheduleBooking={async (booking) => {
              await createScheduledDelivery({
                id: booking.id,
                uid: firebaseUser?.uid ?? null,
                name: booking.name,
                phone: booking.phone,
                address: booking.address,
                date: booking.date,
                dayLabel: booking.dayLabel,
                time: booking.time,
                items: booking.items,
                paymentMethod: booking.paymentMethod,
                note: booking.note,
              });
            }}
            onNotify={(msg, celebrate) => showToast(msg, celebrate)}
            onRefreshCatalog={handleRefreshCatalog}
            usingCachedMenu={usingCachedMenu}
              />
            </div>

            {pdpDish && (
              <ProductDetailPage
                item={pdpDish}
                catalogue={activeCatalogue}
                categories={activeCategories}
                cart={cart}
                cartCount={cartStats.count}
                onBack={closeProductDetail}
                onSelectSimilar={openProductDetail}
                onAddToCart={handleAddToCart}
                onQuickAdd={handleQuickAdd}
                onUpdateCartQty={handleUpdateDishQty}
                onOpenCart={() => setCartOpen(true)}
              />
            )}
          </>
        )}

        {section === 'account' && (
          <CustomerAccountView
            isAuthenticated={isAuthenticated}
            profile={effectiveProfile}
            orders={visibleOrders}
            reviews={fbReviews}
            selectedOrderId={selectedOrderId}
            addresses={visibleAddresses}
            coupons={activeCoupons}
            walletTransactions={authData?.walletTransactions ?? []}
            referrals={visibleReferrals}
            supportTickets={
              authData?.supportTickets && authData.supportTickets.length > 0
                ? authData.supportTickets
                : localSupportTickets
            }
            consents={consents}
            initialTab={accountTab}
            initialReferralCode={initialReferralCode}
            onOpenOnboarding={(step) => {
              setOnboardingInitialStep(step);
              setOnboardingOpen(true);
            }}
            onBackToMenu={() => {
              setReturnToCheckoutAfterAuth(false);
              setSection('menu');
              window.scrollTo(0, 0);
            }}
            onCancelOrder={async (orderId) => {
              try {
                if (fbOrders.some((o) => o.id === orderId)) {
                  const result = await cancelSharedOrder(orderId);
                  if (result.cancelled) {
                    showToast('Order cancelled');
                  } else if (result.adminManaged) {
                    showToast(
                      'Cancellations are handled by Easy Eats Support — tap Contact Support to cancel.',
                    );
                  }
                  return result;
                }
                const res = await api.cancelOrder(orderId);
                applyBootstrapData(res.bootstrap);
                showToast(`Order ${res.order.orderNumber} cancelled & refunded to wallet`);
                return { cancelled: true };
              } catch (err) {
                const rawMsg = err instanceof Error ? err.message : 'Unable to cancel order.';
                showToast(
                  rawMsg.startsWith('{') ? 'Unable to cancel order right now.' : rawMsg,
                );
                if (authData) {
                  const fresh = await api.getBootstrap().catch(() => null);
                  if (fresh) applyBootstrapData(fresh);
                }
                return { cancelled: false };
              }
            }}
            onSubmitReview={async ({ orderId, rating, comment }) => {
              if (!firebaseUser) {
                throw new Error('Please sign in with Google or Email to submit a review.');
              }
              await submitOrderReview({
                orderId,
                uid: firebaseUser.uid,
                customerName:
                  effectiveProfile?.name || firebaseUser.displayName || 'Easy Eats Customer',
                rating,
                comment,
              });
              showToast('Thank you for your review!', true);
            }}
            onReorder={handleReorder}
            onUpdateProfile={async (payload) => {
              if (firebaseUser) {
                await updateCustomerProfileInFirestore(firebaseUser.uid, {
                  name: payload.name,
                  email: payload.email,
                });
                setFbProfile((prev) =>
                  prev
                    ? {
                        ...prev,
                        name: payload.name?.trim() || prev.name,
                        email: payload.email?.trim() ?? prev.email,
                      }
                    : prev,
                );
              }
              if (authData) {
                const res = await api.updateProfile(payload);
                setAuthData((prev) => (prev ? { ...prev, profile: res.profile } : prev));
              }
              showToast('Account settings updated');
            }}
            onExportMyData={async () => {
              const payload = authData
                ? await api.exportMyData()
                : {
                    exportedAt: new Date().toISOString(),
                    profile: effectiveProfile,
                    addresses: visibleAddresses,
                    orders: visibleOrders,
                    walletTransactions: [],
                    referrals: visibleReferrals,
                    supportTickets: localSupportTickets,
                    consents,
                  };
              const blob = new Blob([JSON.stringify(payload, null, 2)], {
                type: 'application/json',
              });
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = 'easyeats-my-data.json';
              document.body.appendChild(link);
              link.click();
              link.remove();
              URL.revokeObjectURL(url);
              showToast('Your personal data export has been downloaded.', true);
            }}
            onDeleteMyData={async () => {
              if (firebaseUser) {
                await anonymizeCustomerInFirestore(firebaseUser.uid);
                setFbProfile((prev) =>
                  prev
                    ? {
                        ...prev,
                        name: 'Deleted Customer',
                        email: '',
                        phone: '0000000000',
                      }
                    : prev,
                );
              }
              if (authData) {
                const res = await api.deleteMyData();
                applyBootstrapData(res.bootstrap);
              }
              setLocalSupportTickets([]);
              setCart([]);
              showToast('Personal data deleted and historical orders anonymized.');
            }}
            onApplyReferral={async (code) => {
              if (!firebaseUser && !authData) {
                throw new Error('Please sign in to apply a referral code.');
              }
              let appliedViaApi = false;
              if (authData) {
                try {
                  const res = await api.applyReferral(code);
                  setAuthData((prev) =>
                    prev
                      ? {
                          ...prev,
                          profile: res.profile,
                          walletTransactions: res.walletTransactions,
                          referrals: res.referrals ?? prev.referrals,
                        }
                      : prev,
                  );
                  appliedViaApi = true;
                } catch (apiErr) {
                  if (!firebaseUser) throw apiErr;
                }
              }
              if (firebaseUser) {
                await applyReferralInFirestore({
                  uid: firebaseUser.uid,
                  ownReferralCode:
                    effectiveProfile?.referralCode ||
                    `EASY${firebaseUser.uid.slice(0, 6).toUpperCase()}`,
                  referredUserName:
                    effectiveProfile?.name || firebaseUser.displayName || 'Easy Eats Customer',
                  referredPhone: effectiveProfile?.phone || firebaseUser.phoneNumber || '',
                  code,
                  rewardPaise: referralSettings?.rewardPaise ?? 7500,
                });
              }
              const rewardRs = Math.round((referralSettings?.rewardPaise ?? 7500) / 100);
              showToast(
                appliedViaApi || firebaseUser
                  ? `Referral code linked! ₹${rewardRs} reward credits after your first delivered order.`
                  : 'Referral code linked!',
                true,
              );
            }}
            onSubmitSupportTicket={async (subject, message) => {
              if (authData) {
                const res = await api.submitSupportTicket(subject, message);
                setAuthData((prev) =>
                  prev ? { ...prev, supportTickets: res.supportTickets } : prev,
                );
              } else {
                const nextTicket: SupportTicket = {
                  id: `sup_${Date.now()}`,
                  customerName: effectiveProfile?.name || 'Easy Eats Customer',
                  subject: subject.trim() || 'General Order Inquiry',
                  message: message.trim(),
                  status: 'OPEN',
                  createdAt: new Date().toISOString(),
                };
                setLocalSupportTickets((prev) => [nextTicket, ...prev].slice(0, 20));
              }
              showToast('Support request received');
            }}
            onLogin={async (phone, password) => {
              const res = await api.login({ phone, password });
              finishAuthTransition(res.bootstrap, `Welcome back, ${res.profile.name}`);
            }}
            onSignup={async (payload) => {
              const res = await api.signup(payload);
              finishAuthTransition(
                res.bootstrap,
                `Welcome to Easy Eats, ${res.profile.name}!`,
                true,
                true,
              );
            }}
            onSendPhoneCode={(payload) => api.sendPhoneCode(payload)}
            onVerifyPhoneCode={async (payload) => {
              const res = await api.verifyPhoneCode(payload);
              finishAuthTransition(res.bootstrap, `Signed in as ${res.profile.name}!`, true, true);
            }}
            onFirebaseGoogleLogin={async (payload) => {
              if (payload.firebaseUser) {
                setFbProfile({
                  uid: payload.firebaseUser.uid,
                  name: payload.firebaseUser.name,
                  email: payload.firebaseUser.email,
                  phone: payload.firebaseUser.phone,
                });
                if (payload.referralCode && payload.referralCode.trim()) {
                  void applyReferralInFirestore({
                    uid: payload.firebaseUser.uid,
                    ownReferralCode: `EASY${payload.firebaseUser.uid.slice(0, 6).toUpperCase()}`,
                    referredUserName: payload.firebaseUser.name,
                    referredPhone: payload.firebaseUser.phone,
                    code: payload.referralCode,
                    rewardPaise: referralSettings?.rewardPaise ?? 7500,
                  }).catch(() => {});
                }
              }
              try {
                const res = await api.authenticateWithFirebase({
                  idToken: payload.idToken,
                  referralCode: payload.referralCode,
                  acceptedTerms: payload.acceptedTerms,
                  promotionalConsent: payload.promotionalConsent,
                });
                finishAuthTransition(res.bootstrap, `Signed in as ${res.profile.name}!`, true, true);
              } catch {
                showToast(
                  `Signed in as ${payload.firebaseUser?.name || 'Easy Eats Customer'}!`,
                  true,
                );
                const existingPrefs = payload.firebaseUser?.uid
                  ? loadSavedPersonalization(payload.firebaseUser.uid)
                  : null;
                if (!existingPrefs?.onboardingCompleted) {
                  setOnboardingInitialStep('permissions');
                  setOnboardingOpen(true);
                }
                if (returnToCheckoutAfterAuth) {
                  setReturnToCheckoutAfterAuth(false);
                  setSection('menu');
                  setCartOpen(true);
                }
              }
            }}
            onFirebaseEmailAuth={async ({ user, isNewAccount, referralCode, promotionalConsent }) => {
              setFbProfile({
                uid: user.uid,
                name: user.name,
                email: user.email,
                phone: user.phone,
              });
              if (typeof promotionalConsent === 'boolean') {
                setSavedPromoConsent(promotionalConsent);
                try {
                  window.localStorage.setItem(
                    promoConsentStorageKey(user.uid),
                    String(promotionalConsent),
                  );
                } catch {
                  /* ignore storage errors */
                }
              }
              if (referralCode && referralCode.trim()) {
                void applyReferralInFirestore({
                  uid: user.uid,
                  ownReferralCode: `EASY${user.uid.slice(0, 6).toUpperCase()}`,
                  referredUserName: user.name,
                  referredPhone: user.phone,
                  code: referralCode,
                  rewardPaise: referralSettings?.rewardPaise ?? 7500,
                }).catch(() => {});
              }
              try {
                const res = await api.authenticateWithFirebase({
                  idToken: user.idToken,
                  referralCode,
                  acceptedTerms: true,
                  promotionalConsent,
                });
                finishAuthTransition(
                  res.bootstrap,
                  isNewAccount ? `Welcome to Easy Eats, ${user.name}!` : `Welcome back, ${user.name}!`,
                  true,
                  isNewAccount,
                );
              } catch {
                showToast(
                  isNewAccount ? `Welcome to Easy Eats, ${user.name}!` : `Welcome back, ${user.name}!`,
                  true,
                );
                if (isNewAccount) {
                  setOnboardingInitialStep('permissions');
                  setOnboardingOpen(true);
                }
                if (returnToCheckoutAfterAuth) {
                  setReturnToCheckoutAfterAuth(false);
                  setSection('menu');
                  setCartOpen(true);
                }
              }
            }}
            onLogout={async () => {
              await signOutFirebase().catch(() => {});
              if (authData) {
                await api.logout().catch(() => {});
              }
              setAuthData(null);
              setFbProfile(null);
              setFbOrders([]);
              setFbAdminOrders([]);
              setBackendAdminOrders([]);
              setFbReviews([]);
              setConsents([]);
              setCart([]);
              setPaymentPageOpen(false);
              setPendingCheckoutDraft(null);
              setSelectedAddressId(guestAddresses[0]?.id ?? null);
              showToast('Signed out');
            }}
            onLogoutAll={async () => {
              await signOutFirebase().catch(() => {});
              if (authData) {
                await api.logoutAll().catch(() => {});
              }
              setAuthData(null);
              setFbProfile(null);
              setFbOrders([]);
              setFbAdminOrders([]);
              setBackendAdminOrders([]);
              setFbReviews([]);
              setConsents([]);
              setCart([]);
              setPaymentPageOpen(false);
              setPendingCheckoutDraft(null);
              setSelectedAddressId(guestAddresses[0]?.id ?? null);
              showToast('Signed out from all devices');
            }}
            onTogglePromoConsent={async (accepted) => {
              const uid = firebaseUser?.uid ?? authData?.profile.id;
              setSavedPromoConsent(accepted);
              if (uid) {
                try {
                  window.localStorage.setItem(promoConsentStorageKey(uid), String(accepted));
                } catch {
                  /* ignore storage errors */
                }
              }
              if (firebaseUser) {
                void syncConsentToFirestore(`promotional_${Date.now()}`, {
                  type: 'promotional',
                  accepted,
                  documentVersion: CURRENT_TERMS_VERSION,
                });
              }
              if (authData) {
                const res = await api.recordConsent({
                  type: 'PROMOTIONAL_MESSAGING',
                  accepted,
                  documentVersion: CURRENT_TERMS_VERSION,
                });
                setConsents(res.consents);
                const profRes = await api.updateProfile({ promotionalConsent: accepted });
                setAuthData((prev) => (prev ? { ...prev, profile: profRes.profile } : prev));
              }
              showToast(
                accepted
                  ? 'Subscribed to WhatsApp & SMS offers'
                  : 'Unsubscribed from promotional offers',
              );
            }}
            onOpenLegalModal={(sec = 'terms') => {
              setLegalModalSection(sec);
              setLegalModalOpen(true);
            }}
            onOpenLocationPicker={() => setLocationOpen(true)}
            onCopyCouponAndShop={(code) => {
              navigator.clipboard?.writeText(code).catch(() => {});
              setSection('menu');
              showToast(`Copied ${code} — apply it in your cart`);
            }}
            canSyncCatalog={Boolean(firebaseUser)}
            isAdminUser={isAdminUser}
            adminReviewOrders={adminReviewOrders}
            onReviewManualPayment={handleReviewManualPayment}
            onRefreshAdminOrders={refreshBackendAdminOrders}
            sharedCatalogCounts={{
              categories: liveCategories.length,
              products: liveProducts.length,
            }}
            onSyncCatalogToFirestore={async () => {
              const res = await syncCustomerCatalogToSharedFirestore();
              showToast(
                `Synced ${res.categoriesCount} categories & ${res.productsCount} products to shared Firestore!`,
                true,
              );
              return res;
            }}
          />
        )}
          </>
        )}
      </main>

      {/* Modals & Slide-Over Drawers */}
      <CommandSearchModal
        open={commandSearchOpen}
        onClose={() => setCommandSearchOpen(false)}
        catalogue={activeCatalogue}
        categories={activeCategories}
        onSelectDish={(item) => {
          openProductDetail(item);
        }}
        onQuickAdd={handleQuickAdd}
        onJumpToSection={(sectionId) => {
          shouldRestoreHomeScrollRef.current = false;
          setPdpDish(null);
          setSection('menu');
          window.requestAnimationFrame(() => {
            document.getElementById(sectionId)?.scrollIntoView({
              behavior: 'smooth',
              block: 'start',
            });
          });
        }}
      />

      <CartCheckoutDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        isAuthenticated={isAuthenticated}
        onRequireSignIn={() => {
          shouldRestoreHomeScrollRef.current = false;
          setPdpDish(null);
          setReturnToCheckoutAfterAuth(true);
          setCartOpen(false);
          setSection('account');
          window.scrollTo(0, 0);
        }}
        cart={cart}
        catalogue={activeCatalogue}
        coupons={activeCoupons}
        profile={effectiveProfile}
        activeAddress={activeAddress}
        settings={activeSettings}
        onUpdateCartLineQty={handleUpdateCartLineQty}
        onRemoveCartLine={handleRemoveCartLine}
        onQuickAddBeverage={handleQuickAdd}
        onOpenLocationPicker={() => setLocationOpen(true)}
        onProceedToUpiPayment={handleProceedToUpiPayment}
        onPlaceOrder={handlePlaceOrder}
        onCheckoutSuccessComplete={handleCheckoutSuccessComplete}
      />

      <LocationPickerModal
        open={locationOpen}
        onClose={() => setLocationOpen(false)}
        isAuthenticated={isAuthenticated}
        addresses={visibleAddresses}
        selectedAddressId={activeAddress?.id ?? null}
        settings={activeSettings}
        onSelectAddress={(id) => {
          setSelectedAddressId(id);
          showToast('Delivery location updated');
        }}
        onCreateAddress={async (payload) => {
          if (!authData) {
            const svc = checkServiceability(payload.lat, payload.lng, activeSettings);
            const localAddr: UserAddress = {
              id: `guest_addr_${Date.now()}`,
              ...payload,
              distanceKm: svc.distanceKm,
              isDefault: true,
            };
            setGuestAddresses((prev) => [
              localAddr,
              ...prev.map((a) => ({ ...a, isDefault: false })),
            ]);
            setSelectedAddressId(localAddr.id);
            showToast('Delivery location updated');
            return;
          }
          const res = await api.createAddress(payload);
          setAuthData((prev) => (prev ? { ...prev, addresses: res.addresses } : prev));
          setSelectedAddressId(res.address.id);
          showToast('New address saved');
        }}
        onDeleteAddress={async (id) => {
          if (!authData) {
            setGuestAddresses((prev) => prev.filter((a) => a.id !== id));
            showToast('Address removed');
            return;
          }
          const res = await api.deleteAddress(id);
          setAuthData((prev) => (prev ? { ...prev, addresses: res.addresses } : prev));
          showToast('Address removed');
        }}
      />

      <LegalDocumentModal
        open={legalModalOpen}
        initialSection={legalModalSection}
        onClose={() => setLegalModalOpen(false)}
      />

      {section === 'menu' && !pdpDish && activePopupCampaign && (
        <PromoPopupModal
          campaign={activePopupCampaign}
          onDismiss={handleDismissPopup}
          onCopyCoupon={(code) => {
            navigator.clipboard?.writeText(code).catch(() => {});
            showToast(`Copied ${code} — apply it in your cart`, true);
          }}
        />
      )}

      {isAuthenticated && effectiveProfile && (
        <PostSignupOnboarding
          open={onboardingOpen}
          userName={effectiveProfile.name}
          initialPersonalization={effectiveProfile.personalization}
          initialStep={onboardingInitialStep}
          onLocationGranted={({ lat, lng, city }) => {
            if (!activeSettings) return;
            const svc = checkServiceability(lat, lng, activeSettings);
            if (!svc.serviceable) return;
            const gpsAddr: UserAddress = {
              id: 'gps_current_location',
              label: 'Current GPS',
              line1: city ? `GPS Pin · ${city}` : 'Live GPS Location',
              area: city || 'Manendragarh',
              city: 'Manendragarh',
              pincode: '497442',
              lat,
              lng,
              distanceKm: svc.distanceKm,
              isDefault: true,
            };
            if (!authData) {
              setGuestAddresses((prev) => [
                gpsAddr,
                ...prev.filter((a) => a.id !== gpsAddr.id).map((a) => ({ ...a, isDefault: false })),
              ]);
              setSelectedAddressId(gpsAddr.id);
            } else {
              void api
                .createAddress({
                  label: gpsAddr.label,
                  line1: gpsAddr.line1,
                  area: gpsAddr.area,
                  city: gpsAddr.city,
                  pincode: gpsAddr.pincode,
                  lat,
                  lng,
                  isDefault: true,
                })
                .then((res) => {
                  setAuthData((prev) => (prev ? { ...prev, addresses: res.addresses } : prev));
                  setSelectedAddressId(res.address.id);
                })
                .catch(() => {});
            }
          }}
          onSave={async (personalization) => {
            const uid = firebaseUser?.uid ?? authData?.profile.id;
            setSavedPersonalization(personalization);
            if (uid) {
              try {
                window.localStorage.setItem(
                  personalizationStorageKey(uid),
                  JSON.stringify(personalization),
                );
              } catch {
                /* ignore storage errors */
              }
            }
            if (authData) {
              const res = await api.updateProfile({ personalization });
              setAuthData((prev) => (prev ? { ...prev, profile: res.profile } : prev));
            }
            showToast('Preferences & privacy controls saved!', true);
          }}
          onClose={() => setOnboardingOpen(false)}
        />
      )}

      <InstallBanner hasFloatingCart={cartStats.count > 0 || Boolean(pdpDish)} />

      {/* Subtle Toast Confirmation with Optional Undo Action */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="app-toast"
          className={`fixed ${
            cartStats.count > 0 || pdpDish ? 'bottom-20' : 'bottom-4'
          } left-3.5 right-18 sm:right-auto sm:left-6 z-50 bg-zinc-950 text-white text-xs font-semibold px-3.5 py-2.5 rounded-xl shadow-lg flex items-center gap-2.5 animate-modal-in ${
            toast.onUndo ? 'pointer-events-auto' : 'pointer-events-none'
          }`}
        >
          {toast.celebrate && (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 animate-check-pop" />
          )}
          <span>{toast.message}</span>
          {toast.onUndo && (
            <button
              type="button"
              onClick={toast.onUndo}
              data-testid="toast-undo-btn"
              className="ml-1 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>{toast.undoLabel ?? 'Undo'}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
