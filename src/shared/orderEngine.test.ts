import { describe, expect, it } from 'vitest';
import { createSeedData } from './seedData';
import {
  calculateItemUnitPricePaise,
  calculateOrderBill,
  formatPaise,
  validateCoupon,
} from './pricing';
import {
  buildMultiSourceOrderDraft,
  checkServiceability,
  searchFoodCatalogue,
} from './orderEngine';

describe('Easy Eats pricing & order engine', () => {
  it('formats whole rupees and paise cleanly', () => {
    expect(formatPaise(17500)).toBe('₹175');
    expect(formatPaise(14950)).toBe('₹149.50');
    expect(formatPaise(0)).toBe('₹0');
  });

  it('publishes verified Manendragarh items across all 16 (4x4) Explore Menu categories with real food photos', () => {
    const seed = createSeedData();
    expect(seed.catalogue.length).toBeGreaterThanOrEqual(38);
    expect(seed.categories.length).toBe(16);
    for (const cat of seed.categories) {
      expect(cat.imageUrl?.startsWith('/images/')).toBe(true);
      const hasDish = seed.catalogue.some((item) => item.categoryId === cat.id);
      expect(hasDish).toBe(true);
    }
    for (const item of seed.catalogue) {
      expect(item.imageUrl?.startsWith('/images/')).toBe(true);
    }
  });

  it('matches dish name, category, source subtitle, and tolerates typos (Postel law fuzzy search)', () => {
    const seed = createSeedData();

    const bySource = searchFoodCatalogue(seed.catalogue, seed.categories, 'Hasdeo Inn');
    expect(bySource.length).toBeGreaterThanOrEqual(2);
    expect(bySource.every((item) => item.sourceName === 'Hasdeo Inn')).toBe(true);

    const byCategory = searchFoodCatalogue(seed.catalogue, seed.categories, 'maggi');
    expect(byCategory.length).toBeGreaterThanOrEqual(4);

    const vegPizzas = searchFoodCatalogue(seed.catalogue, seed.categories, 'pizza', {
      vegOnly: true,
    });
    expect(vegPizzas.length).toBe(4);
    expect(vegPizzas.every((i) => i.dietType === 'veg')).toBe(true);

    // Fuzzy typo tolerance: "burgar" finds Burgers, "piza" finds Pizzas
    const fuzzyBurgers = searchFoodCatalogue(seed.catalogue, seed.categories, 'burgar');
    const burgerCatMatches = fuzzyBurgers.filter((i) => i.categoryId === 'cat_burgers');
    expect(burgerCatMatches.length).toBeGreaterThanOrEqual(3);

    const fuzzyPizza = searchFoodCatalogue(seed.catalogue, seed.categories, 'piza');
    expect(fuzzyPizza.length).toBeGreaterThanOrEqual(4);
  });

  it('enforces coupon active status, min order, max discount cap, perUserLimit, and totalLimit', () => {
    const seed = createSeedData();
    const easy50 = seed.coupons.find((c) => c.code === 'EASY50')!;
    const welcome75 = seed.coupons.find((c) => c.code === 'WELCOME75')!;

    expect(validateCoupon(easy50, 15000).valid).toBe(false);
    expect(validateCoupon(easy50, 25000)).toMatchObject({ valid: true, discountPaise: 5000 });

    // 20% of ₹500 = ₹100, capped at ₹75 (7500 paise)
    expect(validateCoupon(welcome75, 50000)).toMatchObject({ valid: true, discountPaise: 7500 });

    // perUserLimit & totalLimit enforcement
    const nowIso = new Date().toISOString();
    const userCapped = validateCoupon(welcome75, 50000, nowIso, {
      userRedemptions: welcome75.perUserLimit ?? 1,
      totalRedemptions: 1,
    });
    expect(userCapped.valid).toBe(false);

    const totalCapped = validateCoupon(
      { ...easy50, totalLimit: 1 },
      30000,
      nowIso,
      { userRedemptions: 0, totalRedemptions: 1 },
    );
    expect(totalCapped.valid).toBe(false);
  });

  it('partitions multi-source orders and freezes immutable snapshots', () => {
    const seed = createSeedData();
    const easy50 = seed.coupons.find((c) => c.code === 'EASY50')!;
    const draft = buildMultiSourceOrderDraft({
      selections: [
        {
          cartKey: 'k1',
          foodItemId: 'food_paneer_tikki_burger', // ₹90 + Cheese Slice ₹20 = ₹110
          variantId: null,
          addOnIds: ['a_cheese_slice'],
          quantity: 1,
        },
        {
          cartKey: 'k2',
          foodItemId: 'food_paneer_pizza', // Hasdeo Inn ₹215
          variantId: null,
          addOnIds: [],
          quantity: 1,
        },
        {
          cartKey: 'k3',
          foodItemId: 'food_cheesy_blast_maggi', // Easy Eats Kitchen ₹79 x 2 = ₹158
          variantId: null,
          addOnIds: [],
          quantity: 2,
        },
      ],
      catalogue: seed.catalogue,
      sources: seed.sources,
      coupon: easy50,
      applyWallet: true,
      walletBalancePaise: 5000,
      settings: seed.settings,
    });

    expect(draft.ok).toBe(true);
    if (!draft.ok) return;

    expect(draft.fulfilmentGroups).toHaveLength(3);
    expect(draft.fulfilmentGroups[0].sourceName).toBe("Dream's Food Point");
    expect(draft.fulfilmentGroups[1].sourceName).toBe('Hasdeo Inn');
    expect(draft.fulfilmentGroups[2].sourceName).toBe('Easy Eats Kitchen');

    const burgerUnit = calculateItemUnitPricePaise(
      seed.catalogue.find((i) => i.id === 'food_paneer_tikki_burger')!,
      null,
      ['a_cheese_slice'],
    );
    expect(burgerUnit.unitPricePaise).toBe(11000);
    expect(draft.bill.itemsSubtotalPaise).toBe(48300);
    expect(draft.bill.couponDiscountPaise).toBe(5000);
    expect(draft.bill.deliveryFeePaise).toBe(0);
    expect(draft.bill.walletUsedPaise).toBe(5000);

    // Mutating catalogue afterwards must not mutate the frozen snapshot
    const origBurger = seed.catalogue.find((i) => i.id === 'food_paneer_tikki_burger')!;
    origBurger.pricePaise = 99900;
    origBurger.sourceName = 'Renamed Source';
    expect(draft.fulfilmentGroups[0].items[0].unitPricePaise).toBe(11000);
    expect(draft.fulfilmentGroups[0].items[0].sourceName).toBe("Dream's Food Point");
  });

  it('rejects invalid quantities, unavailable items, closed global kitchen, and closed partner source', () => {
    const seed = createSeedData();

    for (const badQty of [-1, 0, 21, 2.5]) {
      const res = buildMultiSourceOrderDraft({
        selections: [
          {
            cartKey: 'bad',
            foodItemId: 'food_samosa',
            variantId: null,
            addOnIds: [],
            quantity: badQty,
          },
        ],
        catalogue: seed.catalogue,
        sources: seed.sources,
        coupon: null,
        applyWallet: false,
        walletBalancePaise: 0,
        settings: seed.settings,
      });
      expect(res.ok).toBe(false);
    }

    const unavailable = buildMultiSourceOrderDraft({
      selections: [
        {
          cartKey: 'u1',
          foodItemId: 'food_samosa',
          variantId: null,
          addOnIds: [],
          quantity: 1,
        },
      ],
      catalogue: seed.catalogue.map((i) =>
        i.id === 'food_samosa' ? { ...i, available: false } : i,
      ),
      sources: seed.sources,
      coupon: null,
      applyWallet: false,
      walletBalancePaise: 0,
      settings: seed.settings,
    });
    expect(unavailable.ok).toBe(false);

    const closedGlobal = buildMultiSourceOrderDraft({
      selections: [
        {
          cartKey: 'c1',
          foodItemId: 'food_paneer_paratha',
          variantId: null,
          addOnIds: [],
          quantity: 1,
        },
      ],
      catalogue: seed.catalogue,
      sources: seed.sources,
      coupon: null,
      applyWallet: false,
      walletBalancePaise: 0,
      settings: { ...seed.settings, kitchenOpen: false },
    });
    expect(closedGlobal.ok).toBe(false);

    const paneerPizza = seed.catalogue.find((i) => i.id === 'food_paneer_pizza')!;
    const closedPartner = buildMultiSourceOrderDraft({
      selections: [
        {
          cartKey: 'c2',
          foodItemId: paneerPizza.id,
          variantId: null,
          addOnIds: [],
          quantity: 1,
        },
      ],
      catalogue: seed.catalogue,
      sources: seed.sources.map((s) =>
        s.id === paneerPizza.sourceId ? { ...s, active: false } : s,
      ),
      coupon: null,
      applyWallet: false,
      walletBalancePaise: 0,
      settings: seed.settings,
    });
    expect(closedPartner.ok).toBe(false);
  });

  it('enforces 8km Manendragarh serviceability and small order fee math', () => {
    const seed = createSeedData();
    const inside = checkServiceability(23.2065, 82.1972, seed.settings);
    expect(inside.serviceable).toBe(true);
    expect(inside.distanceKm).toBeLessThanOrEqual(8);

    const outside = checkServiceability(23.135, 82.31, seed.settings);
    expect(outside.serviceable).toBe(false);
    expect(outside.distanceKm).toBeGreaterThan(8);

    const smallBill = calculateOrderBill({
      lines: [{ unitPricePaise: 10000, mrpUnitPaise: 10000, quantity: 1 }],
      coupon: null,
      applyWallet: false,
      walletBalancePaise: 0,
      settings: seed.settings,
    });
    expect(smallBill.deliveryFeePaise).toBe(2500);
    expect(smallBill.smallOrderFeePaise).toBe(2000);
    expect(smallBill.freeDeliveryGapPaise).toBe(9900);
  });
});
