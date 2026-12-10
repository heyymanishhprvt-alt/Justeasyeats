import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  Minus,
  Plus,
  ShoppingBag,
  Check,
} from 'lucide-react';
import { DietMark, DishVisual, getFoodEmojiFallback } from './DishVisual';
import { calculateItemUnitPricePaise, formatPaise } from '../shared/pricing';
import type { CartSelection, Category, FoodItem } from '../shared/types';

interface ProductDetailPageProps {
  item: FoodItem;
  catalogue: FoodItem[];
  categories: Category[];
  cart: CartSelection[];
  cartCount: number;
  onBack: () => void;
  onSelectSimilar: (item: FoodItem) => void;
  onAddToCart: (params: {
    foodItemId: string;
    variantId: string | null;
    addOnIds: string[];
    quantity: number;
  }) => void;
  onQuickAdd: (item: FoodItem) => void;
  onUpdateCartQty: (foodItemId: string, delta: number) => void;
  onOpenCart: () => void;
}

function normalizeTextOrList(val: string[] | string | null | undefined): string {
  if (!val) return '';
  if (Array.isArray(val)) {
    return val.map((x) => x.trim()).filter(Boolean).join(', ');
  }
  return val.trim();
}

export const ProductDetailPage: React.FC<ProductDetailPageProps> = ({
  item,
  catalogue,
  categories,
  cart,
  cartCount,
  onBack,
  onSelectSimilar,
  onAddToCart,
  onQuickAdd,
  onUpdateCartQty,
  onOpenCart,
}) => {
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(
    item.variants[0]?.id ?? null,
  );
  const [selectedAddOnIds, setSelectedAddOnIds] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [scrolledHeaderVisible, setScrolledHeaderVisible] = useState(false);
  const [heroLoaded, setHeroLoaded] = useState(false);
  const [heroFailed, setHeroFailed] = useState(!item.imageUrl);
  const [justAddedMain, setJustAddedMain] = useState(false);
  const [justAddedSimId, setJustAddedSimId] = useState<string | null>(null);

  // Reset local state and scroll cleanly to top whenever the active product changes
  useEffect(() => {
    setSelectedVariantId(item.variants[0]?.id ?? null);
    setSelectedAddOnIds([]);
    setQuantity(1);
    setDetailsExpanded(false);
    setScrolledHeaderVisible(false);
    setHeroLoaded(false);
    setHeroFailed(!item.imageUrl);
    setJustAddedMain(false);
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, [item.id, item.imageUrl, item.variants]);

  // Show compact header when scrolled past hero image
  useEffect(() => {
    const onScroll = () => {
      setScrolledHeaderVisible(window.scrollY > 190);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const { unitPricePaise, mrpUnitPaise } = calculateItemUnitPricePaise(
    item,
    selectedVariantId,
    selectedAddOnIds,
  );
  const lineTotalPaise = unitPricePaise * quantity;

  const resolvedCategoryName = useMemo(() => {
    if (item.categoryName && item.categoryName.trim()) return item.categoryName.trim();
    const matched = categories.find((c) => c.id === item.categoryId);
    return matched?.name?.trim() || '';
  }, [categories, item.categoryId, item.categoryName]);

  const subtitle = useMemo(() => {
    if (item.subtitle && item.subtitle.trim()) return item.subtitle.trim();
    if (item.sourceName && item.sourceName.trim()) {
      return `Prepared fresh by ${item.sourceName.trim()}`;
    }
    return '';
  }, [item.sourceName, item.subtitle]);

  const dietLabel =
    item.dietType === 'veg' ? 'Veg' : item.dietType === 'egg' ? 'Egg' : 'Non-Veg';

  const metadataItems = useMemo(() => {
    const parts: string[] = [];
    if (item.servingLabel && item.servingLabel.trim()) {
      parts.push(item.servingLabel.trim());
    }
    if (item.protein && item.protein.trim()) {
      parts.push(item.protein.trim());
    }
    if (resolvedCategoryName) {
      parts.push(resolvedCategoryName);
    }
    return parts;
  }, [item.protein, item.servingLabel, resolvedCategoryName]);

  const ingredientsText = useMemo(
    () => normalizeTextOrList(item.ingredients),
    [item.ingredients],
  );
  const allergensText = useMemo(
    () => normalizeTextOrList(item.allergens),
    [item.allergens],
  );
  const nutritionInfo = useMemo(() => {
    if (!item.nutrition) return { text: '', entries: [] as Array<[string, string]> };
    if (typeof item.nutrition === 'string') {
      return { text: item.nutrition.trim(), entries: [] as Array<[string, string]> };
    }
    const entries = Object.entries(item.nutrition)
      .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
      .map(([k, v]) => [k.trim(), String(v).trim()] as [string, string]);
    return { text: '', entries };
  }, [item.nutrition]);

  const hasProductDetails = Boolean(
    ingredientsText ||
      allergensText ||
      nutritionInfo.text ||
      nutritionInfo.entries.length > 0,
  );

  const similarProducts = useMemo(() => {
    return catalogue
      .filter(
        (p) =>
          p.available &&
          p.id !== item.id &&
          (p.categoryId === item.categoryId ||
            (resolvedCategoryName &&
              p.categoryName &&
              p.categoryName.toLowerCase() === resolvedCategoryName.toLowerCase())),
      )
      .slice(0, 8);
  }, [catalogue, item.categoryId, item.id, resolvedCategoryName]);

  const qtyByFoodId = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of cart) {
      map.set(line.foodItemId, (map.get(line.foodItemId) ?? 0) + line.quantity);
    }
    return map;
  }, [cart]);

  const toggleAddOn = (id: string) => {
    setSelectedAddOnIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleMainAdd = () => {
    onAddToCart({
      foodItemId: item.id,
      variantId: selectedVariantId,
      addOnIds: selectedAddOnIds,
      quantity,
    });
    setJustAddedMain(true);
    window.setTimeout(() => setJustAddedMain(false), 900);
  };

  const handleSimilarQuickAdd = (sim: FoodItem) => {
    onQuickAdd(sim);
    setJustAddedSimId(sim.id);
    window.setTimeout(() => {
      setJustAddedSimId((curr) => (curr === sim.id ? null : curr));
    }, 350);
  };

  const heroEmoji = getFoodEmojiFallback(item.name, item.categoryId);

  return (
    <div
      data-testid="product-detail-page"
      className="min-h-screen bg-white text-zinc-950 pb-[70px]"
    >
      {/* Compact Sticky Header on Scroll */}
      <header
        data-testid="pdp-compact-header"
        aria-hidden={!scrolledHeaderVisible}
        className={`fixed top-0 inset-x-0 z-40 h-13 bg-white/95 backdrop-blur-md border-b border-zinc-200/80 transition-all duration-200 ${
          scrolledHeaderVisible
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 -translate-y-2 pointer-events-none'
        }`}
      >
        <div className="max-w-3xl mx-auto px-3 sm:px-6 h-full flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            tabIndex={scrolledHeaderVisible ? 0 : -1}
            aria-label="Back to menu"
            data-testid="pdp-sticky-back-btn"
            className="w-11 h-11 -ml-2 rounded-full flex items-center justify-center text-zinc-900 hover:bg-zinc-100 active:scale-95 transition-all cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <span className="flex-1 min-w-0 text-sm sm:text-base font-extrabold text-zinc-950 truncate">
            {item.name}
          </span>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-sm sm:text-base font-extrabold text-zinc-950 tabular-nums">
              {formatPaise(unitPricePaise)}
            </span>
            {cartCount > 0 && (
              <button
                type="button"
                onClick={onOpenCart}
                tabIndex={scrolledHeaderVisible ? 0 : -1}
                aria-label={`Open cart with ${cartCount} items`}
                className="relative w-10 h-10 rounded-full bg-emerald-50 text-[#15803D] hover:bg-emerald-100 flex items-center justify-center cursor-pointer transition-colors"
              >
                <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#15803D] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {cartCount}
                </span>
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="animate-menu-crossfade">
        {/* 1. Large Product Image with Back Button */}
        <div className="max-w-3xl mx-auto sm:pt-4 sm:px-6">
        <div className="relative w-full aspect-[4/3] sm:aspect-[16/10] max-h-[390px] sm:rounded-3xl overflow-hidden bg-stone-100">
          {!heroLoaded && !heroFailed && (
            <div aria-hidden="true" className="absolute inset-0 ee-shimmer" />
          )}

          {heroFailed ? (
            <div
              role="img"
              aria-label={item.name}
              className="w-full h-full flex items-center justify-center bg-gradient-to-br from-emerald-50/70 via-stone-50 to-amber-50/60 select-none"
            >
              <span className="text-6xl sm:text-7xl leading-none" aria-hidden="true">
                {heroEmoji}
              </span>
            </div>
          ) : (
            <img
              ref={(el) => {
                if (el && el.complete && el.naturalWidth > 0 && !heroLoaded) {
                  setHeroLoaded(true);
                }
              }}
              src={item.imageUrl ?? undefined}
              alt={item.name}
              loading="eager"
              decoding="async"
              referrerPolicy="no-referrer"
              onLoad={() => setHeroLoaded(true)}
              onError={() => {
                setHeroFailed(true);
                setHeroLoaded(true);
              }}
              className={`w-full h-full object-cover transition-all duration-300 ease-out ${
                heroLoaded ? 'opacity-100 scale-100' : 'opacity-0 scale-[1.02]'
              }`}
            />
          )}

          <button
            type="button"
            onClick={onBack}
            aria-label="Back to menu"
            data-testid="pdp-back-btn"
            className="absolute top-3.5 left-3.5 z-10 w-11 h-11 rounded-full bg-white/95 hover:bg-white text-zinc-900 shadow-md border border-zinc-200/70 flex items-center justify-center cursor-pointer active:scale-95 transition-all"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          {cartCount > 0 && (
            <button
              type="button"
              onClick={onOpenCart}
              aria-label={`Open cart with ${cartCount} items`}
              data-testid="pdp-hero-cart-btn"
              className="absolute top-3.5 right-3.5 z-10 h-11 px-3.5 rounded-full bg-white/95 hover:bg-white text-[#15803D] shadow-md border border-zinc-200/70 inline-flex items-center gap-1.5 text-xs font-extrabold cursor-pointer active:scale-95 transition-all tabular-nums"
            >
              <ShoppingBag className="w-4 h-4" aria-hidden="true" />
              <span>{cartCount}</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Content Body */}
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-5 space-y-5">
        {/* 2. Tags: veg/non-veg icon, serving size, protein, category */}
        <div
          data-testid="pdp-tags-row"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-zinc-600"
        >
          <span className="inline-flex items-center gap-1.5 text-zinc-800">
            <DietMark dietType={item.dietType} />
            <span>{dietLabel}</span>
          </span>
          {metadataItems.map((meta, idx) => (
            <React.Fragment key={`${meta}-${idx}`}>
              <span aria-hidden="true" className="text-zinc-300">
                ·
              </span>
              <span>{meta}</span>
            </React.Fragment>
          ))}
        </div>

        {/* 3. Product title & 4. Subtitle & 5. Price */}
        <div className="space-y-1.5">
          <h1
            id="pdp-dish-title"
            className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-950 leading-tight text-balance"
          >
            {item.name}
          </h1>

          {subtitle && (
            <p data-testid="pdp-subtitle" className="text-sm text-zinc-500 font-medium truncate">
              {subtitle}
            </p>
          )}

          <div className="flex items-baseline gap-2.5 pt-1.5 tabular-nums">
            <span
              data-testid="pdp-price"
              className="text-2xl font-extrabold text-zinc-950 tracking-tight"
            >
              {formatPaise(unitPricePaise)}
            </span>
            {mrpUnitPaise > unitPricePaise && (
              <>
                <span className="text-sm text-zinc-400 line-through">
                  {formatPaise(mrpUnitPaise)}
                </span>
                <span className="text-xs font-bold text-[#15803D]">
                  Save {formatPaise(mrpUnitPaise - unitPricePaise)}
                </span>
              </>
            )}
          </div>
        </div>

        {/* 6. Full product description */}
        {item.description && item.description.trim() && (
          <p
            data-testid="pdp-description"
            className="text-[15px] text-zinc-600 leading-relaxed max-w-[65ch] pt-1 border-t border-zinc-100"
          >
            {item.description.trim()}
          </p>
        )}

        {/* Variants (only if product has variants) */}
        {item.variants.length > 0 && (
          <fieldset className="space-y-2.5 pt-4 border-t border-zinc-100">
            <legend className="text-sm font-bold text-zinc-950">Choose Size / Style</legend>
            <div className="space-y-2">
              {item.variants.map((variant) => {
                const checked = selectedVariantId === variant.id;
                return (
                  <label
                    key={variant.id}
                    className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                      checked
                        ? 'border-[#15803D] bg-emerald-50/60'
                        : 'border-zinc-200 hover:border-zinc-300'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="pdp-dish-variant"
                        checked={checked}
                        onChange={() => setSelectedVariantId(variant.id)}
                        className="accent-[#15803D] w-4 h-4"
                      />
                      <span className="text-sm font-medium text-zinc-900">{variant.name}</span>
                    </div>
                    <span className="text-xs sm:text-sm font-semibold text-zinc-700 tabular-nums">
                      {variant.priceDeltaPaise === 0
                        ? 'Included'
                        : `+ ${formatPaise(variant.priceDeltaPaise)}`}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}

        {/* Add-ons (only if product has addOns) */}
        {item.addOns.length > 0 && (
          <fieldset className="space-y-2.5 pt-4 border-t border-zinc-100">
            <legend className="text-sm font-bold text-zinc-950">Extras & Add-ons</legend>
            <div className="space-y-2">
              {item.addOns.map((addOn) => {
                const checked = selectedAddOnIds.includes(addOn.id);
                return (
                  <label
                    key={addOn.id}
                    className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                      checked
                        ? 'border-[#15803D] bg-emerald-50/60'
                        : 'border-zinc-200 hover:border-zinc-300'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAddOn(addOn.id)}
                        className="accent-[#15803D] w-4 h-4 rounded"
                      />
                      <span className="text-sm font-medium text-zinc-900">{addOn.name}</span>
                    </div>
                    <span className="text-xs sm:text-sm font-semibold text-[#15803D] tabular-nums">
                      + {formatPaise(addOn.pricePaise)}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}

        {/* 7. "View product details" expandable section: ingredients, nutrition, allergens */}
        {hasProductDetails && (
          <section
            aria-label="Product details"
            data-testid="pdp-details-section"
            className="rounded-2xl border border-zinc-200/90 bg-white overflow-hidden"
          >
            <button
              type="button"
              onClick={() => setDetailsExpanded((v) => !v)}
              aria-expanded={detailsExpanded}
              data-testid="pdp-details-toggle"
              className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-3 text-left text-sm font-bold text-zinc-950 hover:bg-zinc-50 transition-colors cursor-pointer"
            >
              <span>View product details</span>
              <ChevronDown
                className={`w-4 h-4 text-zinc-500 transition-transform duration-200 ${
                  detailsExpanded ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {detailsExpanded && (
              <div
                data-testid="pdp-details-content"
                className="px-4 pb-4 pt-2 border-t border-zinc-100 space-y-3.5 text-sm"
              >
                {ingredientsText && (
                  <div className="space-y-1">
                    <h2 className="text-xs font-bold text-zinc-500">Ingredients</h2>
                    <p className="text-zinc-800 leading-relaxed">{ingredientsText}</p>
                  </div>
                )}

                {(nutritionInfo.text || nutritionInfo.entries.length > 0) && (
                  <div className="space-y-1.5">
                    <h2 className="text-xs font-bold text-zinc-500">Nutrition</h2>
                    {nutritionInfo.text ? (
                      <p className="text-zinc-800 leading-relaxed">{nutritionInfo.text}</p>
                    ) : (
                      <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2">
                        {nutritionInfo.entries.map(([key, val]) => (
                          <div key={key} className="flex items-baseline justify-between gap-2 border-b border-zinc-100 pb-1">
                            <dt className="text-xs text-zinc-500 capitalize">{key}</dt>
                            <dd className="text-xs font-bold text-zinc-900 tabular-nums">{val}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>
                )}

                {allergensText && (
                  <div className="space-y-1">
                    <h2 className="text-xs font-bold text-zinc-500">Allergens</h2>
                    <p className="text-zinc-800 leading-relaxed">{allergensText}</p>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* 8. "People also like": horizontal scrolling cards of similar products */}
        {similarProducts.length > 0 && (
          <section
            aria-labelledby="pdp-similar-heading"
            data-testid="pdp-similar-section"
            className="pt-3 border-t border-zinc-100 space-y-3"
          >
            <h2
              id="pdp-similar-heading"
              className="text-base sm:text-lg font-extrabold tracking-tight text-zinc-950"
            >
              People also like
            </h2>

            <div
              data-testid="pdp-similar-list"
              className="flex gap-3.5 overflow-x-auto no-scrollbar pb-1 snap-x snap-mandatory"
            >
              {similarProducts.map((sim) => {
                const simQty = qtyByFoodId.get(sim.id) ?? 0;
                const isSimJustAdded = justAddedSimId === sim.id;

                return (
                  <article
                    key={sim.id}
                    data-testid={`similar-card-${sim.id}`}
                    className="group w-[150px] sm:w-[174px] shrink-0 snap-start flex flex-col"
                  >
                    <div className="relative w-full aspect-square rounded-2xl overflow-hidden bg-stone-100">
                      <button
                        type="button"
                        onClick={() => onSelectSimilar(sim)}
                        aria-label={`View ${sim.name}`}
                        className="block w-full h-full text-left cursor-pointer"
                      >
                        <DishVisual
                          item={sim}
                          dietBadgePosition="bottom-left"
                          className="w-full h-full transition-transform duration-300 ease-out group-hover:scale-105"
                        />
                      </button>

                      {simQty > 0 ? (
                        <div className="absolute bottom-2 right-2 z-10 inline-flex items-center bg-[#D91B1B] text-white rounded-xl overflow-hidden shadow-md shrink-0">
                          <button
                            type="button"
                            onClick={() => onUpdateCartQty(sim.id, -1)}
                            aria-label={`Decrease quantity of ${sim.name}`}
                            className="w-7 h-8 flex items-center justify-center hover:bg-black/15 active:scale-90 transition-all cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="px-0.5 text-[11px] font-bold tabular-nums min-w-[18px] text-center">
                            {isSimJustAdded ? (
                              <Check className="w-3 h-3 inline animate-check-pop" aria-hidden="true" />
                            ) : (
                              simQty
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleSimilarQuickAdd(sim)}
                            aria-label={`Increase quantity of ${sim.name}`}
                            className="w-7 h-8 flex items-center justify-center hover:bg-black/15 active:scale-90 transition-all cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSimilarQuickAdd(sim)}
                          aria-label={`Add ${sim.name} to cart`}
                          data-testid={`similar-add-${sim.id}`}
                          className="absolute bottom-2.5 right-2.5 z-10 inline-flex items-center justify-center gap-0.5 px-3 h-8 text-xs font-extrabold text-[#B91C1C] bg-[#FFEBEB] border-[1.5px] border-[#B91C1C] hover:bg-[#FFD9D9] rounded-xl shadow-[3px_3px_0px_0px_#991B1B] active:translate-x-[1.5px] active:translate-y-[1.5px] active:shadow-[1px_1px_0px_0px_#991B1B] transition-all duration-150 whitespace-nowrap cursor-pointer"
                        >
                          <span>Add</span>
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectSimilar(sim)}
                      className="pt-2 text-left flex flex-col w-full gap-1 cursor-pointer"
                    >
                      {sim.servingLabel && sim.servingLabel.trim() && (
                        <span className="self-start inline-flex items-center px-1.5 py-0.5 rounded-md bg-zinc-100 border border-zinc-200/80 text-[10.5px] font-semibold text-zinc-600 leading-tight">
                          {sim.servingLabel.trim()}
                        </span>
                      )}

                      <h3 className="text-[13.5px] font-extrabold text-zinc-950 leading-snug line-clamp-2 group-hover:text-[#D91B1B] transition-colors">
                        {sim.name}
                      </h3>

                      <div className="flex items-baseline gap-1.5 tabular-nums">
                        <span className="text-sm font-extrabold text-zinc-950">
                          {formatPaise(sim.pricePaise)}
                        </span>
                        {sim.mrpPaise && sim.mrpPaise > sim.pricePaise && (
                          <span className="text-[11px] text-zinc-400 line-through">
                            {formatPaise(sim.mrpPaise)}
                          </span>
                        )}
                      </div>
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
        )}
        </div>

        {/* Product Page Ending Footer Image */}
        <footer data-testid="pdp-ending-footer" className="w-full max-w-3xl mx-auto mt-6">
          <img
            src="/assets/aistudio/Ending_footer_at_productpage_49e15253.webp"
            alt="Easy to Order, Easy to Eat — Fresh food delivered in 15 minutes"
            loading="lazy"
            decoding="async"
            className="w-full h-auto block select-none"
          />
        </footer>
      </div>

      {/* 9. Sticky Bottom CTA Bar: "Add to Cart • ₹price" */}
      <div className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-zinc-200/80 px-4 py-2.5 pb-safe">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <div className="inline-flex items-center border border-zinc-200 rounded-xl bg-white h-12 shrink-0 overflow-hidden">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label="Decrease quantity"
              className="w-11 h-full flex items-center justify-center text-zinc-700 hover:bg-zinc-100 active:scale-95 cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span
              data-testid="pdp-qty-value"
              className="w-8 text-center text-sm font-bold tabular-nums text-zinc-950"
            >
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(20, q + 1))}
              aria-label="Increase quantity"
              className="w-11 h-full flex items-center justify-center text-zinc-700 hover:bg-zinc-100 active:scale-95 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            disabled={!item.available}
            onClick={handleMainAdd}
            data-testid="pdp-add-to-cart-btn"
            className={`flex-1 h-12 px-5 border-[1.5px] disabled:bg-zinc-200 disabled:border-zinc-300 disabled:text-zinc-500 disabled:shadow-none text-sm sm:text-base font-extrabold rounded-xl shadow-[3px_3px_0px_0px_#991B1B] active:translate-x-[1.5px] active:translate-y-[1.5px] active:shadow-[1px_1px_0px_0px_#991B1B] transition-all cursor-pointer tabular-nums whitespace-nowrap flex items-center justify-center gap-2 ${
              justAddedMain
                ? 'bg-[#B91C1C] border-[#991B1B] text-white'
                : 'bg-[#FFEBEB] hover:bg-[#FFD9D9] border-[#B91C1C] text-[#B91C1C]'
            }`}
          >
            {justAddedMain ? (
              <>
                <Check className="w-4 h-4 animate-check-pop" aria-hidden="true" />
                <span>Added • {formatPaise(lineTotalPaise)}</span>
              </>
            ) : item.available ? (
              <span>Add to Cart • {formatPaise(lineTotalPaise)}</span>
            ) : (
              <span>Currently Unavailable</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
