import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MapPin,
  Search,
  ChevronDown,
  Clock,
  Plus,
  Minus,
  X,
  ShoppingBag,
  ChevronRight,
  Check,
  Heart,
  Train,
  Coins,
  Leaf,
  UtensilsCrossed,
  Utensils,
  ArrowUp,
  RefreshCw,
  History,
  SearchX,
} from 'lucide-react';
import { CategoryVisual, DishVisual } from './DishVisual';
import { formatPaise } from '../shared/pricing';
import { searchFoodCatalogue } from '../shared/orderEngine';
import { getLanguageMeta, rankDishesForUser, type UserPersonalization } from '../shared/personalization';
import type {
  BusinessSettings,
  CartSelection,
  Category,
  DietType,
  FoodItem,
  UserAddress,
} from '../shared/types';
import { EasyEatsLogo } from './EasyEatsLogo';
import {
  FooterServiceSheet,
  type FooterServiceMode,
  type ScheduleBookingPayload,
  type TiffinBookingPayload,
  type TrainBookingPayload,
} from './FooterServiceSheet';
import exploreMenuBanner from '../assets/images/regenerated_image_1796642709980.webp';

interface CustomerHomeProps {
  catalogue: FoodItem[];
  categories: Category[];
  settings: BusinessSettings;
  activeAddress: UserAddress | null;
  isAuthenticated: boolean;
  userName?: string;
  userPhone?: string;
  personalization?: UserPersonalization | null;
  walletBalancePaise: number;
  cart: CartSelection[];
  cartCount: number;
  cartSubtotalPaise: number;
  cartPulseKey?: number;
  onOpenLocationPicker: () => void;
  onOpenCommandMenu: () => void;
  onSelectDish: (item: FoodItem) => void;
  onQuickAdd: (item: FoodItem) => void;
  onUpdateCartQty: (foodItemId: string, delta: number) => void;
  onOpenCart: () => void;
  onOpenProfileTab: (tab: 'orders' | 'wallet' | 'offers' | 'support' | 'privacy') => void;
  onOpenSurvey?: () => void;
  onActivateTrainDelivery: () => void;
  onSubmitTrainBooking?: (booking: TrainBookingPayload) => Promise<void> | void;
  onSubmitTiffinBooking?: (booking: TiffinBookingPayload) => Promise<void> | void;
  onSubmitScheduleBooking?: (booking: ScheduleBookingPayload) => Promise<void> | void;
  onNotify?: (message: string, celebrate?: boolean) => void;
  onRefreshCatalog?: () => Promise<void>;
  usingCachedMenu?: boolean;
}

const DESSERT_IDS = new Set(['food_choco_lava_cake', 'food_gulab_jamun', 'food_kesar_rasmalai']);
const BEVERAGE_CATEGORIES = new Set(['cat_tea_coffee', 'cat_juice', 'cat_shakes']);

type QuickSectionId =
  | 'sec-trending'
  | 'sec-explore'
  | 'sec-pizza'
  | 'sec-biryani'
  | 'sec-momos'
  | 'sec-platter'
  | 'sec-snacks'
  | 'sec-desserts'
  | 'sec-beverages'
  | 'sec-footer';

const DIET_PREF_STORAGE_KEY = 'easyeats_diet_pref_v1';
const RECENT_SEARCHES_STORAGE_KEY = 'easyeats_recent_searches_v1';
const POPULAR_SEARCH_TERMS = ['Pizza', 'Biryani', 'Momos', 'Thali', 'Chai'];

const VEGGIE_DROPS = [
  { emoji: '🥦', left: '5%', delay: '0ms', duration: '1650ms', drift: '-22px', spin: '180deg', size: 'text-2xl sm:text-3xl' },
  { emoji: '🥬', left: '11%', delay: '110ms', duration: '1850ms', drift: '28px', spin: '-210deg', size: 'text-2xl' },
  { emoji: '🥕', left: '16%', delay: '40ms', duration: '1550ms', drift: '-14px', spin: '240deg', size: 'text-2xl sm:text-3xl' },
  { emoji: '🫑', left: '22%', delay: '220ms', duration: '1950ms', drift: '32px', spin: '-170deg', size: 'text-xl sm:text-2xl' },
  { emoji: '🍅', left: '28%', delay: '70ms', duration: '1700ms', drift: '-26px', spin: '210deg', size: 'text-2xl' },
  { emoji: '🌿', left: '34%', delay: '310ms', duration: '2050ms', drift: '24px', spin: '-240deg', size: 'text-2xl sm:text-3xl' },
  { emoji: '🥒', left: '40%', delay: '150ms', duration: '1750ms', drift: '-18px', spin: '195deg', size: 'text-2xl' },
  { emoji: '🥗', left: '46%', delay: '20ms', duration: '1600ms', drift: '20px', spin: '-160deg', size: 'text-2xl sm:text-3xl' },
  { emoji: '🌽', left: '52%', delay: '270ms', duration: '1900ms', drift: '-30px', spin: '230deg', size: 'text-2xl' },
  { emoji: '🫛', left: '58%', delay: '90ms', duration: '1680ms', drift: '18px', spin: '-190deg', size: 'text-xl sm:text-2xl' },
  { emoji: '🥦', left: '64%', delay: '360ms', duration: '2100ms', drift: '-24px', spin: '250deg', size: 'text-2xl sm:text-3xl' },
  { emoji: '🥕', left: '70%', delay: '140ms', duration: '1720ms', drift: '26px', spin: '-200deg', size: 'text-2xl' },
  { emoji: '🍅', left: '76%', delay: '420ms', duration: '1980ms', drift: '-16px', spin: '175deg', size: 'text-xl sm:text-2xl' },
  { emoji: '🥬', left: '82%', delay: '60ms', duration: '1640ms', drift: '22px', spin: '-220deg', size: 'text-2xl sm:text-3xl' },
  { emoji: '🫑', left: '88%', delay: '240ms', duration: '1880ms', drift: '-28px', spin: '205deg', size: 'text-2xl' },
  { emoji: '🌿', left: '93%', delay: '180ms', duration: '1820ms', drift: '-18px', spin: '-185deg', size: 'text-2xl' },
  { emoji: '🥑', left: '19%', delay: '460ms', duration: '2150ms', drift: '16px', spin: '215deg', size: 'text-2xl' },
  { emoji: '🥦', left: '49%', delay: '390ms', duration: '2020ms', drift: '-20px', spin: '-230deg', size: 'text-2xl' },
  { emoji: '🍅', left: '67%', delay: '490ms', duration: '2120ms', drift: '24px', spin: '190deg', size: 'text-2xl' },
  { emoji: '🥬', left: '85%', delay: '330ms', duration: '1960ms', drift: '-26px', spin: '-175deg', size: 'text-2xl' },
];

function loadSavedDietPref(): 'all' | 'veg' | 'non-veg' {
  if (typeof window === 'undefined') return 'all';
  try {
    const val = window.localStorage.getItem(DIET_PREF_STORAGE_KEY);
    if (val === 'veg' || val === 'non-veg') return val;
    return 'all';
  } catch {
    return 'all';
  }
}

function loadRecentSearches(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 6);
  } catch {
    return [];
  }
}

export const CustomerHome: React.FC<CustomerHomeProps> = ({
  catalogue,
  categories,
  settings,
  activeAddress,
  isAuthenticated,
  userName,
  userPhone,
  personalization,
  walletBalancePaise,
  cart,
  cartCount,
  cartSubtotalPaise,
  cartPulseKey = 0,
  onOpenLocationPicker,
  onOpenCommandMenu,
  onSelectDish,
  onQuickAdd,
  onUpdateCartQty,
  onOpenCart,
  onOpenProfileTab,
  onOpenSurvey,
  onActivateTrainDelivery,
  onSubmitTrainBooking,
  onSubmitTiffinBooking,
  onSubmitScheduleBooking,
  onNotify,
  onRefreshCatalog,
  usingCachedMenu = false,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(loadRecentSearches);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);

  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [customGroupFilter, setCustomGroupFilter] = useState<'desserts' | 'beverages' | null>(null);
  const [vegOnly, setVegOnly] = useState<boolean>(() => loadSavedDietPref() === 'veg');
  const [dietFilter, setDietFilter] = useState<DietType | 'all'>(() =>
    loadSavedDietPref() === 'non-veg' ? 'non-veg' : 'all',
  );
  const [tagFilter, setTagFilter] = useState<'trending' | 'most-loved' | 'new' | 'under-199' | null>(
    null,
  );
  const [closedBannerDismissed, setClosedBannerDismissed] = useState(false);
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [serviceSheetMode, setServiceSheetMode] = useState<FooterServiceMode | null>(null);
  const [showFallingVeggies, setShowFallingVeggies] = useState(false);
  const [veggieBurstKey, setVeggieBurstKey] = useState(0);

  // Explore grid scroll-reveal state
  const exploreGridRef = useRef<HTMLDivElement | null>(null);
  const [exploreVisible, setExploreVisible] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  });

  // Scroll-to-top visibility
  const [showScrollTop, setShowScrollTop] = useState(false);

  // Pull-to-refresh state
  const pullStartYRef = useRef<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Active diet mode derived for VEG switch + cross-fade + localStorage persistence
  const isVegSwitchOn = vegOnly || dietFilter === 'veg';
  const activeDietMode: 'all' | 'veg' | 'non-veg' =
    isVegSwitchOn ? 'veg' : dietFilter === 'non-veg' ? 'non-veg' : 'all';

  useEffect(() => {
    try {
      window.localStorage.setItem(DIET_PREF_STORAGE_KEY, activeDietMode);
    } catch {
      /* ignore storage errors */
    }
  }, [activeDietMode]);

  useEffect(() => {
    if (!showFallingVeggies) return;
    const timer = window.setTimeout(() => {
      setShowFallingVeggies(false);
    }, 2650);
    return () => window.clearTimeout(timer);
  }, [showFallingVeggies, veggieBurstKey]);

  // Close recent searches dropdown on outside click
  useEffect(() => {
    if (!searchFocused) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [searchFocused]);

  // IntersectionObserver for Explore Menu cards fade & rise on enter
  useEffect(() => {
    if (exploreVisible) return;
    const node = exploreGridRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setExploreVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setExploreVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.05, rootMargin: '0px 0px -24px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [exploreVisible]);

  // Scroll-to-top button visibility
  useEffect(() => {
    const onScroll = () => {
      setShowScrollTop(window.scrollY > 360);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const saveRecentSearch = (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) return;
    setRecentSearches((prev) => {
      const next = [
        trimmed,
        ...prev.filter((item) => item.toLowerCase() !== trimmed.toLowerCase()),
      ].slice(0, 6);
      try {
        window.localStorage.setItem(RECENT_SEARCHES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore storage errors */
      }
      return next;
    });
  };

  const removeRecentSearch = (term: string) => {
    setRecentSearches((prev) => {
      const next = prev.filter((item) => item !== term);
      try {
        window.localStorage.setItem(RECENT_SEARCHES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore storage errors */
      }
      return next;
    });
  };

  const clearRecentSearches = () => {
    setRecentSearches([]);
    try {
      window.localStorage.removeItem(RECENT_SEARCHES_STORAGE_KEY);
    } catch {
      /* ignore storage errors */
    }
  };

  const handleToggleVegSwitch = () => {
    if (isVegSwitchOn) {
      setVegOnly(false);
      setDietFilter('all');
      setShowFallingVeggies(false);
    } else {
      setVegOnly(true);
      setDietFilter('all');
      setVeggieBurstKey((k) => k + 1);
      setShowFallingVeggies(true);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (window.scrollY <= 2 && !isRefreshing && e.touches.length === 1) {
      pullStartYRef.current = e.touches[0].clientY;
    } else {
      pullStartYRef.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (pullStartYRef.current === null || isRefreshing) return;
    const delta = e.touches[0].clientY - pullStartYRef.current;
    if (delta > 0 && window.scrollY <= 2) {
      setPullDistance(Math.min(84, Math.round(delta * 0.5)));
    } else {
      setPullDistance(0);
    }
  };

  const handleTouchEnd = async () => {
    if (pullStartYRef.current === null) return;
    pullStartYRef.current = null;
    if (pullDistance >= 56 && onRefreshCatalog && !isRefreshing) {
      setIsRefreshing(true);
      setPullDistance(48);
      try {
        await onRefreshCatalog();
      } finally {
        setIsRefreshing(false);
        setPullDistance(0);
      }
    } else {
      setPullDistance(0);
    }
  };

  const applyDietAndVeg = (items: FoodItem[]) => {
    return items.filter((item) => {
      if (!item.available) return false;
      if (vegOnly && item.dietType !== 'veg') return false;
      if (dietFilter !== 'all' && item.dietType !== dietFilter) return false;
      return true;
    });
  };

  const filteredItems = useMemo(() => {
    let base = searchFoodCatalogue(catalogue, categories, searchQuery, {
      categoryId: selectedCategoryId,
      vegOnly,
      dietType: dietFilter,
      tag: tagFilter,
    });
    if (customGroupFilter === 'desserts') {
      base = base.filter(
        (i) =>
          DESSERT_IDS.has(i.id) ||
          /cake|gulab|jamun|rasmalai|dessert/i.test(i.name),
      );
    } else if (customGroupFilter === 'beverages') {
      base = base.filter((i) => BEVERAGE_CATEGORIES.has(i.categoryId));
    }
    return base;
  }, [
    catalogue,
    categories,
    searchQuery,
    selectedCategoryId,
    customGroupFilter,
    vegOnly,
    dietFilter,
    tagFilter,
  ]);

  // Curated section datasets (always respecting Veg/Diet filter!)
  const curatedSections = useMemo(() => {
    const visible = applyDietAndVeg(catalogue);
    const trending = visible.filter((i) => i.tags.includes('trending')).slice(0, 10);
    const pizza = visible.filter((i) => i.categoryId === 'cat_pizza');
    const biryani = visible.filter((i) => i.categoryId === 'cat_biryani');
    const momos = visible.filter((i) => i.categoryId === 'cat_momos');
    const platter = visible.filter(
      (i) => i.categoryId === 'cat_meal_platter' || i.categoryId === 'cat_parathe',
    );
    const desserts = visible.filter(
      (i) => DESSERT_IDS.has(i.id) || /cake|gulab|jamun|rasmalai|dessert/i.test(i.name),
    );
    const snacks = visible.filter(
      (i) =>
        (i.categoryId === 'cat_snacks' ||
          i.categoryId === 'cat_street_food' ||
          i.categoryId === 'cat_burgers') &&
        !DESSERT_IDS.has(i.id),
    );
    const beverages = visible.filter((i) => BEVERAGE_CATEGORIES.has(i.categoryId));
    const pickedForYou =
      isAuthenticated && personalization?.onboardingCompleted
        ? rankDishesForUser(visible, personalization, 8)
        : [];
    return { trending, pizza, biryani, momos, platter, snacks, desserts, beverages, pickedForYou };
  }, [catalogue, vegOnly, dietFilter, isAuthenticated, personalization]);

  const qtyByFoodId = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of cart) {
      map.set(line.foodItemId, (map.get(line.foodItemId) ?? 0) + line.quantity);
    }
    return map;
  }, [cart]);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) ?? null,
    [categories, selectedCategoryId],
  );

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    Boolean(selectedCategoryId) ||
    Boolean(customGroupFilter) ||
    vegOnly ||
    dietFilter !== 'all' ||
    Boolean(tagFilter);

  const clearAllFilters = () => {
    setSearchQuery('');
    setSelectedCategoryId(null);
    setCustomGroupFilter(null);
    setVegOnly(false);
    setDietFilter('all');
    setTagFilter(null);
  };

  const scrollToSection = (sectionId: QuickSectionId) => {
    setQuickMenuOpen(false);
    // Clear search filters if jumping to a curated section below so it's visible
    if (sectionId !== 'sec-explore' && searchQuery.trim()) {
      setSearchQuery('');
    }
    window.requestAnimationFrame(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const triggerQuickAdd = (item: FoodItem) => {
    onQuickAdd(item);
    setJustAddedId(item.id);
    window.setTimeout(() => {
      setJustAddedId((curr) => (curr === item.id ? null : curr));
    }, 280);
  };

  const sortedCategories = useMemo(
    () => categories.filter((c) => c.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [categories],
  );

  const renderCompactDishCard = (item: FoodItem, compact = true) => {
    const qty = qtyByFoodId.get(item.id) ?? 0;
    const savingsPaise =
      item.mrpPaise && item.mrpPaise > item.pricePaise ? item.mrpPaise - item.pricePaise : 0;
    const hasCustomizations = item.variants.length > 0 || item.addOns.length > 0;
    const isJustAdded = justAddedId === item.id;
    const shortDesc = (item.subtitle || item.description || '').trim();

    return (
      <article
        key={item.id}
        className={`group flex flex-col ${
          compact ? 'w-[152px] sm:w-[178px] shrink-0' : ''
        }`}
      >
        <div className="relative w-full aspect-square rounded-2xl overflow-hidden bg-stone-100">
          <button
            type="button"
            onClick={() => onSelectDish(item)}
            aria-label={`View details for ${item.name}`}
            className="block w-full h-full text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#ff2f2f]"
          >
            <DishVisual
              item={item}
              dietBadgePosition="bottom-left"
              className={`w-full h-full transition-transform duration-300 ease-out group-hover:scale-105 ${
                !item.available ? 'opacity-65' : ''
              }`}
            />
          </button>

          {isJustAdded && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-5 bottom-5 z-20 w-2.5 h-2.5 rounded-full bg-[#D91B1B] animate-arc-dot"
            />
          )}

          {!item.available ? (
            <span className="absolute bottom-2 right-2 z-10 px-2.5 h-7 rounded-lg bg-white/95 text-[10px] font-bold text-zinc-500 flex items-center shadow-xs">
              Sold out
            </span>
          ) : qty > 0 ? (
            <div className="absolute bottom-2 right-2 z-10 inline-flex items-center bg-[#D91B1B] text-white rounded-xl overflow-hidden shadow-md shrink-0">
              <button
                type="button"
                onClick={() => onUpdateCartQty(item.id, -1)}
                aria-label={`Decrease quantity of ${item.name}`}
                className="w-7 h-8 flex items-center justify-center hover:bg-black/15 active:scale-90 transition-all cursor-pointer"
              >
                <Minus className="w-3 h-3" />
              </button>
              <span className="px-0.5 text-[11px] font-bold tabular-nums min-w-[18px] text-center">
                {isJustAdded ? (
                  <Check className="w-3 h-3 inline animate-check-pop" aria-hidden="true" />
                ) : (
                  qty
                )}
              </span>
              <button
                type="button"
                onClick={() =>
                  hasCustomizations ? onSelectDish(item) : triggerQuickAdd(item)
                }
                aria-label={`Increase quantity of ${item.name}`}
                className="w-7 h-8 flex items-center justify-center hover:bg-black/15 active:scale-90 transition-all cursor-pointer"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() =>
                hasCustomizations ? onSelectDish(item) : triggerQuickAdd(item)
              }
              aria-label={`Add ${item.name} to cart`}
              className="absolute bottom-2.5 right-2.5 z-10 inline-flex items-center justify-center gap-0.5 px-3 h-8 text-xs font-extrabold text-[#B91C1C] bg-[#FFEBEB] border-[1.5px] border-[#B91C1C] hover:bg-[#FFD9D9] rounded-xl shadow-[3px_3px_0px_0px_#991B1B] active:translate-x-[1.5px] active:translate-y-[1.5px] active:shadow-[1px_1px_0px_0px_#991B1B] transition-all duration-150 whitespace-nowrap cursor-pointer"
            >
              <span>Add</span>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => onSelectDish(item)}
          className="pt-2 text-left flex flex-col flex-1 gap-1 cursor-pointer"
        >
          {item.servingLabel && item.servingLabel.trim() && (
            <span className="self-start inline-flex items-center px-1.5 py-0.5 rounded-md bg-zinc-100 border border-zinc-200/80 text-[10.5px] font-semibold text-zinc-600 leading-tight">
              {item.servingLabel.trim()}
            </span>
          )}

          <h3 className="text-[13.5px] sm:text-[14.5px] font-extrabold text-zinc-950 leading-snug line-clamp-2 group-hover:text-[#D91B1B] transition-colors">
            {item.name}
          </h3>

          {shortDesc && (
            <p className="text-[11px] sm:text-xs text-zinc-500 leading-snug line-clamp-2">
              {shortDesc}
            </p>
          )}

          <div className="pt-0.5 flex flex-wrap items-baseline gap-1.5 tabular-nums">
            <span className="text-sm sm:text-[15px] font-extrabold text-zinc-950">
              {formatPaise(item.pricePaise)}
            </span>
            {item.mrpPaise && item.mrpPaise > item.pricePaise && (
              <>
                <span className="text-[11px] text-zinc-400 line-through">
                  {formatPaise(item.mrpPaise)}
                </span>
                <span className="text-[10.5px] font-bold text-[#15803D]">
                  Save {formatPaise(savingsPaise)}
                </span>
              </>
            )}
          </div>
        </button>
      </article>
    );
  };

  const renderCuratedStrip = (opts: {
    id: QuickSectionId;
    title: string;
    categoryImage: string;
    categoryId?: string;
    items: FoodItem[];
    onSeeAll: () => void;
    testId: string;
  }) => {
    if (opts.items.length === 0) return null;
    return (
      <section
        id={opts.id}
        aria-labelledby={`${opts.id}-heading`}
        className="scroll-mt-28 space-y-2 animate-section-in"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-white border border-zinc-100 shadow-2xs p-0.5 flex items-center justify-center shrink-0 overflow-hidden">
              <CategoryVisual
                src={opts.categoryImage}
                name={opts.title}
                categoryId={opts.categoryId}
                className="w-full h-full"
              />
            </span>
            <h2
              id={`${opts.id}-heading`}
              className="text-[15px] sm:text-lg font-extrabold tracking-tight text-zinc-950 leading-tight truncate"
            >
              {opts.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={opts.onSeeAll}
            className="inline-flex items-center gap-0.5 px-2.5 h-8 rounded-lg text-[11px] sm:text-xs font-bold text-[#ff2f2f] hover:bg-[#fff1f1] active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>See all</span>
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
        <div
          data-testid={opts.testId}
          className="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar pb-1"
        >
          {opts.items.map((item) => renderCompactDishCard(item, true))}
        </div>
      </section>
    );
  };

  return (
    <div
      className={cartCount > 0 ? 'bg-white pb-24' : 'bg-white pb-16'}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* Pull-to-refresh indicator */}
      {(pullDistance > 0 || isRefreshing) && (
        <div
          data-testid="pull-to-refresh-indicator"
          style={{ height: `${isRefreshing ? 44 : pullDistance}px` }}
          className="bg-[#F41A19] text-white flex items-center justify-center gap-2 text-xs font-bold overflow-hidden transition-[height] duration-150"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
            style={
              !isRefreshing
                ? { transform: `rotate(${Math.min(180, pullDistance * 3)}deg)` }
                : undefined
            }
            aria-hidden="true"
          />
          <span>
            {isRefreshing
              ? 'Refreshing menu…'
              : pullDistance >= 56
                ? 'Release to refresh'
                : 'Pull to refresh'}
          </span>
        </div>
      )}

      {/* 1. Merged Search Bar + Hero Banner (top artwork as crisp background, no white blur) */}
      <section className="relative text-white">
        <div
          style={{
            backgroundImage:
              "url('/assets/aistudio/T__2000_x_540_px___2000_x_540_px__20261207_113041_0000_fd66cab9.webp')",
          }}
          className="relative z-30 w-full bg-[#F41A19] bg-no-repeat bg-top bg-[length:260%_auto] sm:bg-[length:220%_auto]"
        >
          <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-2 pb-1 space-y-2">
            <h1 className="sr-only">Easy Eats Menu</h1>
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
            {/* Google Maps Location Trigger */}
            <div className="flex items-center min-w-0">
              <button
                type="button"
                onClick={onOpenLocationPicker}
                aria-label="Change delivery location"
                data-testid="location-picker-trigger"
                className="inline-flex items-center gap-1.5 text-left text-xs sm:text-sm text-white hover:text-white/90 transition-colors max-w-full sm:max-w-md cursor-pointer"
              >
                <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate font-semibold">
                  {activeAddress
                    ? `${activeAddress.label} · ${activeAddress.area}, ${activeAddress.city}`
                    : 'Select delivery location on Google Maps'}
                </span>
                <ChevronDown className="w-4 h-4 shrink-0 opacity-90" aria-hidden="true" />
              </button>
            </div>

            {/* Expanding Search Bar with Recent Searches + Sliding Veg/Non-Veg Switch */}
            <div className="flex items-center gap-1.5 w-full lg:max-w-2xl">
              <div
                ref={searchContainerRef}
                className={`relative flex-1 min-w-0 transition-all duration-200 ease-out ${
                  searchFocused ? 'z-40 scale-[1.01]' : ''
                }`}
              >
                <Search
                  className="w-4 h-4 text-[#F41A19] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  data-testid="home-search-input"
                  onFocus={() => setSearchFocused(true)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchQuery.trim()) {
                      saveRecentSearch(searchQuery);
                      setSearchFocused(false);
                      document
                        .getElementById('filtered-results')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    } else if (e.key === 'Escape') {
                      setSearchFocused(false);
                    }
                  }}
                  aria-label="Search food, categories, or kitchens"
                  placeholder='Search "Pizza", "Biryani"...'
                  className={`w-full h-10 pl-8 sm:pl-9 ${
                    searchQuery ? 'pr-9 sm:pr-18' : 'pr-3 sm:pr-12'
                  } rounded-xl bg-white text-zinc-900 placeholder:text-zinc-400 text-xs sm:text-sm font-medium border focus:outline-none transition-all duration-200 ${
                    searchFocused
                      ? 'border-white shadow-lg ring-2 ring-white/40'
                      : 'border-transparent shadow-xs'
                  }`}
                />

                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-1.5 sm:right-10 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-zinc-400 hover:text-zinc-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={onOpenCommandMenu}
                  aria-label="Open quick command search (Ctrl+K)"
                  data-testid="quick-search-shortcut-btn"
                  title="Quick search (Ctrl+K / ⌘K)"
                  className="hidden sm:inline-flex items-center px-1.5 h-6 rounded-md border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-[10px] font-mono font-bold text-zinc-500 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer transition-colors"
                >
                  ⌘K
                </button>

                {/* Recent & Popular Searches Dropdown on Focus */}
                {searchFocused && (
                  <div
                    data-testid="search-suggestions-dropdown"
                    className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 bg-white text-zinc-900 rounded-2xl shadow-xl border border-zinc-200 p-3 space-y-2.5 animate-modal-in"
                  >
                    {recentSearches.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-bold text-zinc-500">
                          <span className="inline-flex items-center gap-1 uppercase tracking-wider">
                            <History className="w-3 h-3" aria-hidden="true" />
                            <span>Recent searches</span>
                          </span>
                          <button
                            type="button"
                            onClick={clearRecentSearches}
                            className="text-[#ff2b2b] hover:underline cursor-pointer"
                          >
                            Clear
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {recentSearches.map((term) => (
                            <div
                              key={term}
                              className="inline-flex items-center rounded-full bg-zinc-100 hover:bg-zinc-200/80 text-zinc-800 text-xs font-semibold overflow-hidden"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setSearchQuery(term);
                                  saveRecentSearch(term);
                                  setSearchFocused(false);
                                }}
                                className="pl-2.5 pr-1.5 py-1 cursor-pointer"
                              >
                                {term}
                              </button>
                              <button
                                type="button"
                                onClick={() => removeRecentSearch(term)}
                                aria-label={`Remove ${term} from recent searches`}
                                className="pr-2 pl-0.5 py-1 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                        Popular searches
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {POPULAR_SEARCH_TERMS.map((term) => (
                          <button
                            key={term}
                            type="button"
                            onClick={() => {
                              setSearchQuery(term);
                              saveRecentSearch(term);
                              setSearchFocused(false);
                            }}
                            className="px-2.5 py-1 rounded-full bg-[#fff1f1] hover:bg-[#ffe4e4] text-[#ff2b2b] text-xs font-bold cursor-pointer active:scale-95 transition-all"
                          >
                            {term}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* VEG Mode On/Off Switch */}
              <button
                type="button"
                role="switch"
                aria-checked={isVegSwitchOn}
                aria-label="Veg only mode"
                data-testid="veg-mode-switch"
                onClick={handleToggleVegSwitch}
                className={`h-10 px-2.5 rounded-xl bg-white shadow-xs shrink-0 flex items-center gap-2 cursor-pointer transition-all duration-200 border ${
                  searchFocused ? 'hidden sm:flex' : 'flex'
                } ${
                  isVegSwitchOn
                    ? 'border-[#15803D] ring-1 ring-[#15803D]/25'
                    : 'border-white/90 hover:bg-zinc-50'
                }`}
              >
                <span
                  className={`text-[11px] font-extrabold tracking-wide transition-colors ${
                    isVegSwitchOn ? 'text-[#15803D]' : 'text-zinc-600'
                  }`}
                >
                  VEG
                </span>
                <span
                  aria-hidden="true"
                  className={`relative inline-flex items-center w-9 h-5 rounded-full p-0.5 transition-colors duration-200 ${
                    isVegSwitchOn ? 'bg-[#15803D]' : 'bg-zinc-300'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full bg-white shadow-xs flex items-center justify-center transition-transform duration-200 ease-out ${
                      isVegSwitchOn ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full transition-colors ${
                        isVegSwitchOn ? 'bg-[#15803D]' : 'bg-zinc-400'
                      }`}
                    />
                  </span>
                </span>
              </button>
            </div>
          </div>
          </div>
        </div>

        {!searchQuery.trim() && (
          <button
            type="button"
            aria-label="50 rupees off unlocked on orders above 299, use code EASY50"
            data-testid="hero-offer-banner"
            onClick={() => {
              try {
                void navigator.clipboard?.writeText('EASY50');
              } catch {
                /* ignore clipboard errors */
              }
              onNotify?.('Coupon EASY50 copied · ₹50 Off on orders above ₹299', true);
            }}
            className="relative z-10 -mt-4 sm:-mt-5 lg:-mt-7 block w-full overflow-hidden cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
          >
            <img
              src="/assets/aistudio/T__2000_x_540_px___2000_x_540_px__20261207_113041_0000_fd66cab9.webp"
              alt="50₹ OFF Unlocked on orders above 299 — Use Code EASY50"
              loading="eager"
              fetchPriority="high"
              decoding="async"
              className="w-full h-[212px] sm:h-[235px] md:h-[275px] lg:h-auto object-cover object-bottom lg:object-contain block select-none"
            />
          </button>
        )}
      </section>

      {/* Cached Offline Menu Retry Bar */}
      {usingCachedMenu && onRefreshCatalog && (
        <div
          role="status"
          data-testid="cached-menu-banner"
          className="bg-amber-50 border-b border-amber-200"
        >
          <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-2 flex items-center justify-between gap-3 text-xs text-amber-950">
            <span className="font-medium">
              Showing last saved menu while reconnecting.
            </span>
            <button
              type="button"
              disabled={isRefreshing}
              onClick={async () => {
                setIsRefreshing(true);
                try {
                  await onRefreshCatalog();
                } finally {
                  setIsRefreshing(false);
                }
              }}
              data-testid="retry-catalog-btn"
              className="inline-flex items-center gap-1 px-2.5 h-7 rounded-lg bg-[#ff2b2b] text-white font-bold cursor-pointer active:scale-95 transition-all shrink-0 disabled:opacity-60"
            >
              <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>Retry</span>
            </button>
          </div>
        </div>
      )}

      {/* Kitchen Closed Notice */}
      {!settings.kitchenOpen && !closedBannerDismissed && (
        <div className="bg-amber-50 border-b border-amber-200">
          <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-2 flex items-center justify-between gap-3 text-xs text-amber-950">
            <div>
              <span className="font-semibold">Kitchens are currently closed.</span> Hours:{' '}
              <span className="font-medium">{settings.operatingHoursLabel}</span>.
            </div>
            <button
              type="button"
              onClick={() => setClosedBannerDismissed(true)}
              aria-label="Dismiss closed notice"
              className="text-amber-800 hover:text-amber-950 font-bold whitespace-nowrap cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Compact Sections Container (~20% tighter vertical rhythm) */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-2 sm:pt-4 space-y-4 sm:space-y-6">

        {/* Cross-fade wrapper keyed by active Veg / Non-Veg diet filter */}
        <div
          key={activeDietMode}
          className="space-y-4 sm:space-y-6 animate-menu-crossfade"
        >

        {/* PERSONALIZED GREETING + PICKED FOR YOU (after completing taste survey) */}
        {!searchQuery.trim() &&
          isAuthenticated &&
          personalization?.onboardingCompleted &&
          curatedSections.pickedForYou.length > 0 && (() => {
            const langMeta = getLanguageMeta(personalization.language);
            const firstName = (userName || 'Friend').split(' ')[0];
            return (
              <section
                aria-labelledby="picked-for-you-heading"
                data-testid="personalized-home-section"
                className="space-y-2.5 animate-section-in"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-white border border-zinc-100 shadow-2xs p-0.5 flex items-center justify-center shrink-0 overflow-hidden">
                      <CategoryVisual
                        src={curatedSections.pickedForYou[0]?.imageUrl || '/images/explore_meal_platter.jpg'}
                        name="Picked for You"
                        categoryId={curatedSections.pickedForYou[0]?.categoryId}
                        className="w-full h-full"
                      />
                    </span>
                    <div className="min-w-0">
                      <h2
                        id="picked-for-you-heading"
                        className="text-[15px] sm:text-lg font-extrabold tracking-tight text-zinc-950 leading-tight truncate"
                      >
                        {langMeta.greeting}, {firstName} · Picked for You
                      </h2>
                      <p className="text-[11px] text-zinc-500 leading-tight truncate">
                        {langMeta.tagline} · {langMeta.nativeLabel}
                      </p>
                    </div>
                  </div>
                  {onOpenSurvey && (
                    <button
                      type="button"
                      onClick={onOpenSurvey}
                      className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg text-[11px] sm:text-xs font-bold text-[#ff2b2b] hover:bg-[#fff1f1] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Edit Taste</span>
                    </button>
                  )}
                </div>
                <div className="flex gap-2.5 sm:gap-3 overflow-x-auto no-scrollbar pb-1">
                  {curatedSections.pickedForYou.map((item) => renderCompactDishCard(item, true))}
                </div>
              </section>
            );
          })()}

        {/* SECTION 1: TRENDING */}
        {!searchQuery.trim() &&
          renderCuratedStrip({
            id: 'sec-trending',
            title: 'Trending Now',
            categoryImage: '/images/explore_burger.jpg',
            categoryId: 'cat_burgers',
            items: curatedSections.trending,
            testId: 'trending-strip',
            onSeeAll: () => {
              setSelectedCategoryId(null);
              setCustomGroupFilter(null);
              setTagFilter('trending');
              document
                .getElementById('filtered-results')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            },
          })}

        {/* SECTION 2: EXPLORE MENU (4×4 = 16 Pure-White Studio Cutout Categories + Filters) */}
        <section
          id="sec-explore"
          aria-label="Explore Menu"
          className="scroll-mt-28 bg-white animate-section-in space-y-3"
        >
          <div className="-mx-3 sm:mx-0 overflow-hidden">
            <img
              src={exploreMenuBanner}
              alt="Explore Menu"
              loading="lazy"
              decoding="async"
              className="w-full h-[212px] sm:h-[235px] md:h-[275px] lg:h-auto object-cover object-bottom lg:object-contain block select-none"
            />
          </div>

          <div className="space-y-3">

          <div
            ref={exploreGridRef}
            data-testid="explore-menu-grid"
            className="grid grid-cols-4 sm:grid-cols-8 gap-x-2 gap-y-2.5 sm:gap-x-3 sm:gap-y-4"
          >
            {sortedCategories.map((cat, idx) => {
              const isSelected = selectedCategoryId === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setCustomGroupFilter(null);
                    setSelectedCategoryId(isSelected ? null : cat.id);
                    document
                      .getElementById('filtered-results')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  aria-pressed={isSelected}
                  style={{ transitionDelay: exploreVisible ? `${Math.min(idx * 24, 240)}ms` : '0ms' }}
                  className={`group flex flex-col items-center text-center gap-1 cursor-pointer active:scale-95 transition-all duration-300 ease-out focus-visible:outline-2 focus-visible:outline-[#ff2b2b] rounded-xl ${
                    exploreVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'
                  }`}
                >
                  <div
                    className={`w-[58px] h-[58px] sm:w-[70px] sm:h-[70px] md:w-[76px] md:h-[76px] rounded-xl bg-white flex items-center justify-center p-0.5 transition-all duration-200 overflow-hidden ${
                      isSelected
                        ? 'ring-2 ring-[#ff2b2b] ring-offset-1 scale-105'
                        : 'group-hover:scale-105'
                    }`}
                  >
                    <CategoryVisual
                      src={cat.imageUrl}
                      name={cat.name}
                      categoryId={cat.id}
                      className="w-full h-full"
                    />
                  </div>
                  <span
                    className={`text-[10px] sm:text-[11px] font-bold leading-tight line-clamp-2 ${
                      isSelected ? 'text-[#ff2b2b]' : 'text-zinc-800 group-hover:text-zinc-950'
                    }`}
                  >
                    {cat.name}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Compact Filter Chips directly below Explore Menu */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-zinc-100">
            <button
              type="button"
              onClick={clearAllFilters}
              className={`px-3 h-8 text-[11px] font-bold rounded-full border whitespace-nowrap shrink-0 transition-all active:scale-95 cursor-pointer ${
                !hasActiveFilters
                  ? 'bg-[#fff1f1] text-[#ff2f2f] border-[#ff2f2f]/30'
                  : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:border-zinc-300'
              }`}
            >
              All ({catalogue.length})
            </button>
            {(
              [
                { id: 'veg', label: 'Veg', kind: 'diet' as const },
                { id: 'non-veg', label: 'Non-Veg', kind: 'diet' as const },
                { id: 'trending', label: 'Trending', kind: 'tag' as const },
                { id: 'most-loved', label: 'Most-loved', kind: 'tag' as const },
                { id: 'under-199', label: 'Under ₹199', kind: 'tag' as const },
              ] as const
            ).map((chip) => {
              const active =
                chip.kind === 'diet'
                  ? dietFilter === chip.id || (chip.id === 'veg' && vegOnly)
                  : tagFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => {
                    if (chip.kind === 'diet') {
                      setVegOnly(false);
                      setDietFilter(dietFilter === chip.id ? 'all' : chip.id);
                    } else {
                      setTagFilter(tagFilter === chip.id ? null : chip.id);
                    }
                  }}
                  className={`px-3 h-8 text-[11px] font-bold rounded-full border whitespace-nowrap shrink-0 transition-all active:scale-95 cursor-pointer flex items-center gap-1.5 ${
                    active
                      ? 'bg-zinc-950 text-white border-zinc-950'
                      : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:border-zinc-300'
                  }`}
                >
                  {chip.id === 'veg' && (
                    <span className="w-2 h-2 rounded-full bg-[#15803D]" aria-hidden="true" />
                  )}
                  {chip.id === 'non-veg' && (
                    <span className="w-2 h-2 rounded-full bg-[#B91C1C]" aria-hidden="true" />
                  )}
                  <span>{chip.label}</span>
                </button>
              );
            })}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-2.5 h-8 text-[11px] font-bold text-[#ff2f2f] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
          </div>
        </section>

        {/* Active Search / Category Filter Results */}
        <section id="filtered-results" className="scroll-mt-28">
          {hasActiveFilters && (
            <div className="space-y-2.5 animate-section-in">
              <div className="flex items-baseline justify-between gap-3">
                <div>
                  <h2 className="text-base sm:text-lg font-extrabold text-zinc-950">
                    {selectedCategory
                      ? selectedCategory.name
                      : customGroupFilter === 'desserts'
                        ? 'Desserts & Sweets'
                        : customGroupFilter === 'beverages'
                          ? 'Beverages, Chai & Shakes'
                          : searchQuery.trim()
                            ? `Results for "${searchQuery.trim()}"`
                            : 'Filtered Menu'}
                  </h2>
                  <p className="text-[11px] text-zinc-500">
                    {filteredItems.length} {filteredItems.length === 1 ? 'dish' : 'dishes'} matched
                  </p>
                </div>
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="text-xs font-bold text-[#ff2f2f] hover:underline cursor-pointer"
                >
                  Show all sections
                </button>
              </div>

              {filteredItems.length === 0 ? (
                <div
                  data-testid="empty-search-state"
                  className="bg-white rounded-2xl border border-zinc-200 p-8 text-center flex flex-col items-center gap-2.5"
                >
                  <div className="w-12 h-12 rounded-2xl bg-[#fff1f1] text-[#ff2b2b] flex items-center justify-center">
                    <SearchX className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-sm font-extrabold text-zinc-950">No results found</p>
                    <p className="text-xs text-zinc-500">
                      Try another dish name or clear your active filters.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="px-4 h-9 rounded-xl bg-[#ff2b2b] hover:bg-[#e02020] text-white text-xs font-bold cursor-pointer active:scale-95 transition-all"
                  >
                    Clear Filters
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-5 sm:gap-x-4 sm:gap-y-6">
                  {filteredItems.map((item) => renderCompactDishCard(item, false))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* CURATED SECTIONS IN EXACT REQUESTED ORDER: Pizza → Biryani → Momos → Platter → Snacks → Desserts → Beverages */}
        {!searchQuery.trim() && (
          <>
            {/* SECTION 3: PIZZA */}
            {renderCuratedStrip({
              id: 'sec-pizza',
              title: 'Hot Cheesy Pizzas',
              categoryImage: '/images/explore_pizzas.jpg',
              categoryId: 'cat_pizza',
              items: curatedSections.pizza,
              testId: 'section-pizza',
              onSeeAll: () => {
                setCustomGroupFilter(null);
                setSelectedCategoryId('cat_pizza');
                document
                  .getElementById('filtered-results')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              },
            })}

            {/* SECTION 4: BIRYANI */}
            {renderCuratedStrip({
              id: 'sec-biryani',
              title: 'Royal Dum Biryani',
              categoryImage: '/images/explore_biryani.jpg',
              categoryId: 'cat_biryani',
              items: curatedSections.biryani,
              testId: 'section-biryani',
              onSeeAll: () => {
                setCustomGroupFilter(null);
                setSelectedCategoryId('cat_biryani');
                document
                  .getElementById('filtered-results')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              },
            })}

            {/* SECTION 5: MOMOS */}
            {renderCuratedStrip({
              id: 'sec-momos',
              title: 'Steaming Hot Momos',
              categoryImage: '/images/explore_momos.jpg',
              categoryId: 'cat_momos',
              items: curatedSections.momos,
              testId: 'section-momos',
              onSeeAll: () => {
                setCustomGroupFilter(null);
                setSelectedCategoryId('cat_momos');
                document
                  .getElementById('filtered-results')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              },
            })}

            {/* SECTION 6: PLATTER */}
            {renderCuratedStrip({
              id: 'sec-platter',
              title: 'Meal Platters & Thalis',
              categoryImage: '/images/explore_meal_platter.jpg',
              categoryId: 'cat_meal_platter',
              items: curatedSections.platter,
              testId: 'section-platter',
              onSeeAll: () => {
                setCustomGroupFilter(null);
                setSelectedCategoryId('cat_meal_platter');
                document
                  .getElementById('filtered-results')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              },
            })}

            {/* SECTION 7: SNACKS */}
            {renderCuratedStrip({
              id: 'sec-snacks',
              title: 'Crispy Snacks & Chaat',
              categoryImage: '/images/explore_snacks.jpg',
              categoryId: 'cat_snacks',
              items: curatedSections.snacks,
              testId: 'section-snacks',
              onSeeAll: () => {
                setCustomGroupFilter(null);
                setSelectedCategoryId('cat_snacks');
                document
                  .getElementById('filtered-results')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              },
            })}

            {/* SECTION 8: DESSERTS */}
            {renderCuratedStrip({
              id: 'sec-desserts',
              title: 'Desserts & Sweets',
              categoryImage: '/images/food_indian_sweets_1795972345180.jpg',
              categoryId: 'cat_desserts',
              items: curatedSections.desserts,
              testId: 'section-desserts',
              onSeeAll: () => {
                setSelectedCategoryId(null);
                setCustomGroupFilter('desserts');
                document
                  .getElementById('filtered-results')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              },
            })}

            {/* SECTION 9: BEVERAGES */}
            {renderCuratedStrip({
              id: 'sec-beverages',
              title: 'Beverages, Chai & Shakes',
              categoryImage: '/images/explore_shakes.jpg',
              categoryId: 'cat_shakes',
              items: curatedSections.beverages,
              testId: 'section-beverages',
              onSeeAll: () => {
                setSelectedCategoryId(null);
                setCustomGroupFilter('beverages');
                document
                  .getElementById('filtered-results')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              },
            })}
          </>
        )}
        </div>

        {/* SECTION 10: BRAND-RED FOOTER FEATURE HUB (Focus Mode #ff2b2b with high-contrast white UI) */}
        <footer
          id="sec-footer"
          aria-label="Easy Eats highlights and footer"
          data-testid="home-feature-footer"
          className="scroll-mt-28 rounded-2xl sm:rounded-3xl bg-[#ff2b2b] text-white p-5 sm:p-7 space-y-5 shadow-md animate-section-in"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-white text-balance">
                More Ways to Order on Easy Eats
              </h2>
              <p className="text-[11px] sm:text-xs text-white/90">
                Manendragarh&apos;s own multi-kitchen food delivery network
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenProfileTab('offers')}
              className="shrink-0 self-start sm:self-center px-4 h-9 rounded-xl bg-white text-[#ff2b2b] hover:bg-white/95 text-xs font-extrabold cursor-pointer active:scale-95 transition-all shadow-2xs"
            >
              View All Coupons
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3 items-stretch">
            <button
              type="button"
              onClick={() => setServiceSheetMode('tiffin')}
              data-testid="footer-tiffin-service-btn"
              className="h-full w-full flex flex-col items-start justify-start text-left p-3.5 sm:p-4 rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 transition-all active:scale-[0.98] cursor-pointer"
            >
              <span className="w-8 h-8 mb-2.5 rounded-lg bg-white/20 text-white flex items-center justify-center shrink-0">
                <Utensils className="w-4 h-4" />
              </span>
              <div className="text-xs sm:text-sm font-bold text-white mb-1">Tiffin Service</div>
              <p className="text-[10px] sm:text-[11px] text-white/85 leading-snug">
                Monthly menu, fresh home-style meals daily.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setServiceSheetMode('schedule')}
              data-testid="footer-schedule-delivery-btn"
              className="h-full w-full flex flex-col items-start justify-start text-left p-3.5 sm:p-4 rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 transition-all active:scale-[0.98] cursor-pointer"
            >
              <span className="w-8 h-8 mb-2.5 rounded-lg bg-white/20 text-white flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4" />
              </span>
              <div className="text-xs sm:text-sm font-bold text-white mb-1">Schedule Delivery</div>
              <p className="text-[10px] sm:text-[11px] text-white/85 leading-snug">
                Pick any time today. Pay first, we deliver on time.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setServiceSheetMode('train')}
              data-testid="footer-train-delivery-btn"
              className="h-full w-full flex flex-col items-start justify-start text-left p-3.5 sm:p-4 rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 transition-all active:scale-[0.98] cursor-pointer"
            >
              <span className="w-8 h-8 mb-2.5 rounded-lg bg-white/20 text-white flex items-center justify-center shrink-0">
                <Train className="w-4 h-4" />
              </span>
              <div className="text-xs sm:text-sm font-bold text-white mb-1">Train Delivery</div>
              <p className="text-[10px] sm:text-[11px] text-white/85 leading-snug">
                Hot meals to your seat at Manendragarh Station.
              </p>
            </button>

            <button
              type="button"
              onClick={() => onOpenProfileTab('wallet')}
              className="h-full w-full flex flex-col items-start justify-start text-left p-3.5 sm:p-4 rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 transition-all active:scale-[0.98] cursor-pointer"
            >
              <span className="w-8 h-8 mb-2.5 rounded-lg bg-white/20 text-white flex items-center justify-center shrink-0">
                <Coins className="w-4 h-4" />
              </span>
              <div className="text-xs sm:text-sm font-bold text-white mb-1">Coins &amp; Wallet</div>
              <p className="text-[10px] sm:text-[11px] text-white/85 leading-snug">
                {isAuthenticated ? (
                  <>
                    Balance: <strong className="text-white tabular-nums">{formatPaise(walletBalancePaise)}</strong>{' '}
                    · ₹75 referral bonus.
                  </>
                ) : (
                  'Sign in to earn ₹75 referral wallet cashback.'
                )}
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setVegOnly(false);
                setSelectedCategoryId(null);
                setCustomGroupFilter(null);
                setDietFilter(dietFilter === 'non-veg' ? 'veg' : 'non-veg');
                document
                  .getElementById('filtered-results')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="h-full w-full flex flex-col items-start justify-start text-left p-3.5 sm:p-4 rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 transition-all active:scale-[0.98] cursor-pointer"
            >
              <span className="w-8 h-8 mb-2.5 rounded-lg bg-white/20 text-white flex items-center justify-center shrink-0">
                <Leaf className="w-4 h-4" />
              </span>
              <div className="text-xs sm:text-sm font-bold text-white mb-1">Veg &amp; Non-Veg</div>
              <p className="text-[10px] sm:text-[11px] text-white/85 leading-snug">
                Tap to switch Veg &amp; Non-Veg menus instantly.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedCategoryId(null);
                setCustomGroupFilter(null);
                setTagFilter('most-loved');
                document
                  .getElementById('filtered-results')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="h-full w-full flex flex-col items-start justify-start text-left p-3.5 sm:p-4 rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 transition-all active:scale-[0.98] cursor-pointer"
            >
              <span className="w-8 h-8 mb-2.5 rounded-lg bg-white/20 text-white flex items-center justify-center shrink-0">
                <Heart className="w-4 h-4" />
              </span>
              <div className="text-xs sm:text-sm font-bold text-white mb-1">Most Loved</div>
              <p className="text-[10px] sm:text-[11px] text-white/85 leading-snug">
                Top-rated local favorites across 10+ kitchens.
              </p>
            </button>
          </div>

          <div className="pt-4 border-t border-white/20 flex flex-col sm:flex-row items-center justify-between gap-3.5 text-xs text-white/90">
            <EasyEatsLogo
              variant="brand"
              className="h-6 w-[100px] shrink-0"
              imgClassName="w-[106px] h-[106px]"
            />
            <nav
              aria-label="Footer quick links"
              className="flex flex-wrap items-center justify-center sm:justify-end gap-x-5 gap-y-2 font-semibold text-white"
            >
              <button
                type="button"
                onClick={() => onOpenProfileTab('orders')}
                className="hover:underline underline-offset-4 cursor-pointer transition-opacity hover:opacity-90"
              >
                Track Orders
              </button>
              <button
                type="button"
                onClick={() => onOpenProfileTab('support')}
                className="hover:underline underline-offset-4 cursor-pointer transition-opacity hover:opacity-90"
              >
                Help &amp; Support
              </button>
              <button
                type="button"
                onClick={() => onOpenProfileTab('privacy')}
                className="hover:underline underline-offset-4 cursor-pointer transition-opacity hover:opacity-90"
              >
                Privacy &amp; Terms
              </button>
            </nav>
          </div>
        </footer>
      </div>

      {/* Easy Thumb-Access Quick-Menu Popover + Floating Action Button (Bottom-Right) */}
      {quickMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-zinc-950/45 backdrop-blur-[2px] flex items-end justify-end p-4"
          onClick={() => setQuickMenuOpen(false)}
        >
          <div
            role="dialog"
            aria-label="Quick Menu Jump"
            onClick={(e) => e.stopPropagation()}
            className={`w-64 bg-white rounded-2xl shadow-2xl border border-zinc-200 overflow-hidden animate-modal-in ${
              cartCount > 0 ? 'mb-16' : 'mb-14'
            }`}
          >
            <div className="px-4 py-2.5 bg-[#ff2f2f] text-white flex items-center justify-between">
              <span className="text-xs font-extrabold tracking-wide uppercase">Quick Menu Jump</span>
              <button
                type="button"
                onClick={() => setQuickMenuOpen(false)}
                aria-label="Close quick menu"
                className="w-6 h-6 rounded-full hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="divide-y divide-zinc-100 max-h-[60vh] overflow-y-auto">
              {[
                { id: 'sec-trending' as QuickSectionId, label: 'Trending Now', count: curatedSections.trending.length },
                { id: 'sec-explore' as QuickSectionId, label: 'Explore 16 Categories', count: 16 },
                { id: 'sec-pizza' as QuickSectionId, label: 'Pizza', count: curatedSections.pizza.length },
                { id: 'sec-biryani' as QuickSectionId, label: 'Biryani', count: curatedSections.biryani.length },
                { id: 'sec-momos' as QuickSectionId, label: 'Momos', count: curatedSections.momos.length },
                { id: 'sec-platter' as QuickSectionId, label: 'Platter & Thali', count: curatedSections.platter.length },
                { id: 'sec-snacks' as QuickSectionId, label: 'Snacks & Chaat', count: curatedSections.snacks.length },
                { id: 'sec-desserts' as QuickSectionId, label: 'Desserts & Sweets', count: curatedSections.desserts.length },
                { id: 'sec-beverages' as QuickSectionId, label: 'Beverages & Shakes', count: curatedSections.beverages.length },
              ].map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => scrollToSection(row.id)}
                  className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-bold text-zinc-800 hover:bg-[#fff1f1] hover:text-[#ff2f2f] cursor-pointer transition-colors"
                >
                  <span>{row.label}</span>
                  <span className="text-[11px] font-mono text-zinc-400 tabular-nums">
                    {row.count}
                  </span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setQuickMenuOpen(false);
                  setServiceSheetMode('train');
                }}
                className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-bold text-[#15803D] hover:bg-emerald-50 cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Train className="w-3.5 h-3.5" />
                  <span>Train Delivery</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scroll-to-Top Floating Button */}
      {showScrollTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Scroll to top"
          data-testid="scroll-to-top-btn"
          className={`fixed right-4 z-35 w-11 h-11 rounded-full bg-white hover:bg-[#fff1f1] text-[#ff2b2b] border border-[#ff2b2b]/25 shadow-lg flex items-center justify-center transition-all duration-200 active:scale-95 cursor-pointer animate-modal-in ${
            cartCount > 0 ? 'bottom-35' : 'bottom-19'
          }`}
        >
          <ArrowUp className="w-4 h-4" aria-hidden="true" />
        </button>
      )}

      {/* Thumb-Access Menu FAB (bottom-right, smoothly elevates above cart bar when cart has items) */}
      <button
        type="button"
        onClick={() => setQuickMenuOpen((v) => !v)}
        aria-label="Open quick menu sections"
        aria-expanded={quickMenuOpen}
        data-testid="quick-menu-fab"
        className={`fixed right-4 z-35 w-12 h-12 rounded-full bg-[#ff2b2b] hover:bg-[#e02020] text-white border-2 border-white flex items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer animate-fab-halo ${
          cartCount > 0 ? 'bottom-20' : 'bottom-4'
        }`}
      >
        {quickMenuOpen ? (
          <X className="w-5 h-5" aria-hidden="true" />
        ) : (
          <UtensilsCrossed className="w-5 h-5" aria-hidden="true" />
        )}
      </button>

      {/* Floating Bottom Cart Bar (ONLY visible when cart has items — zero bottom nav tab icons) */}
      {cartCount > 0 && (
        <div className="fixed bottom-3 inset-x-3 sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-lg z-35 pb-safe animate-sheet-up">
          <button
            type="button"
            onClick={onOpenCart}
            data-testid="floating-cart-bar"
            className="w-full px-4 py-3 rounded-2xl bg-[#15803D] hover:bg-emerald-800 text-white shadow-xl flex items-center justify-between gap-3 cursor-pointer active:scale-[0.98] transition-all"
          >
            <div className="flex items-center gap-2.5 tabular-nums">
              <span
                key={cartPulseKey}
                data-testid="cart-icon-badge"
                className="w-7 h-7 rounded-xl bg-white/15 flex items-center justify-center animate-cart-bounce"
              >
                <ShoppingBag className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="text-xs sm:text-sm font-bold">
                {cartCount} {cartCount === 1 ? 'item' : 'items'} · {formatPaise(cartSubtotalPaise)}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-extrabold">
              <span>View Cart</span>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </span>
          </button>
        </div>
      )}
      {/* Train Delivery, Tiffin Service & Schedule Delivery Form Sheet */}
      <FooterServiceSheet
        mode={serviceSheetMode}
        defaultName={userName}
        defaultPhone={userPhone}
        defaultAddress={activeAddress ? `${activeAddress.line1}, ${activeAddress.area}` : ''}
        onClose={() => setServiceSheetMode(null)}
        onTrainConfirmed={(booking) => {
          onActivateTrainDelivery();
          void onSubmitTrainBooking?.(booking);
          onNotify?.(
            `Train delivery saved · PNR ${booking.pnr} (${booking.coach}-${booking.seat})`,
            true,
          );
        }}
        onTiffinConfirmed={(booking) => {
          void onSubmitTiffinBooking?.(booking);
          onNotify?.(
            `Tiffin ${booking.plan} subscription saved · ₹${booking.totalRupees.toLocaleString('en-IN')}`,
            true,
          );
        }}
        onScheduleConfirmed={(booking) => {
          void onSubmitScheduleBooking?.(booking);
          onNotify?.(
            `Delivery slot reserved for ${booking.time} ${booking.dayLabel}`,
            true,
          );
        }}
      />

      {/* Falling Veggies Burst when VEG Switch turns ON */}
      {showFallingVeggies && (
        <div
          key={veggieBurstKey}
          aria-hidden="true"
          data-testid="falling-veggies-overlay"
          className="fixed inset-0 z-50 pointer-events-none overflow-hidden select-none"
        >
          {VEGGIE_DROPS.map((drop, idx) => (
            <span
              key={idx}
              style={
                {
                  left: drop.left,
                  top: '-48px',
                  animationDelay: drop.delay,
                  animationDuration: drop.duration,
                  '--drift-x': drop.drift,
                  '--spin': drop.spin,
                } as React.CSSProperties
              }
              className={`absolute leading-none animate-veggie-fall ${drop.size}`}
            >
              {drop.emoji}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
