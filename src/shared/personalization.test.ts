import { describe, it, expect } from 'vitest';
import {
  SUPPORTED_LANGUAGES,
  getLanguageMeta,
  rankDishesForUser,
} from './personalization';
import type { FoodItem } from './types';

describe('personalization engine', () => {
  it('includes all 8 required languages with native scripts', () => {
    const names = SUPPORTED_LANGUAGES.map((l) => l.englishName);
    for (const required of [
      'Hindi',
      'English',
      'Marathi',
      'Bengali',
      'Odia',
      'Telugu',
      'Tamil',
      'Punjabi',
    ]) {
      expect(names).toContain(required);
    }
    expect(getLanguageMeta('hi').nativeLabel).toBe('हिन्दी');
    expect(getLanguageMeta('pa').nativeLabel).toBe('ਪੰਜਾਬੀ');
    expect(getLanguageMeta('unknown').code).toBe('en');
  });

  it('ranks dishes strictly respecting dietary preference and favorite foods', () => {
    const sample: FoodItem[] = [
      {
        id: 'd1',
        name: 'Chicken Dum Biryani',
        description: 'Spicy hyderabadi chicken biryani',
        categoryId: 'cat_biryani',
        sourceId: 's1',
        sourceName: 'Kitchen A',
        imageUrl: null,
        pricePaise: 24900,
        mrpPaise: null,
        dietType: 'non-veg',
        servingLabel: '1 bowl',
        prepTimeMins: 20,
        available: true,
        tags: ['trending'],
        variants: [],
        addOns: [],
      },
      {
        id: 'd2',
        name: 'Malai Paneer Pizza',
        description: 'Creamy cheese paneer pizza',
        categoryId: 'cat_pizza',
        sourceId: 's1',
        sourceName: 'Kitchen A',
        imageUrl: null,
        pricePaise: 21500,
        mrpPaise: null,
        dietType: 'veg',
        servingLabel: '1 pizza',
        prepTimeMins: 18,
        available: true,
        tags: ['most-loved'],
        variants: [],
        addOns: [],
      },
      {
        id: 'd3',
        name: 'Steamed Veg Momos',
        description: 'Fresh steamed veg momos with chilli dip',
        categoryId: 'cat_momos',
        sourceId: 's1',
        sourceName: 'Kitchen A',
        imageUrl: null,
        pricePaise: 12000,
        mrpPaise: null,
        dietType: 'veg',
        servingLabel: '8 pcs',
        prepTimeMins: 12,
        available: true,
        tags: [],
        variants: [],
        addOns: [],
      },
    ];

    const vegMomosPick = rankDishesForUser(sample, {
      language: 'hi',
      dietaryPreference: 'veg',
      spiceLevel: 'spicy',
      favoriteFoods: ['momos'],
      cravingVibes: ['quick-bites'],
      onboardingCompleted: true,
    });

    expect(vegMomosPick.some((d) => d.dietType === 'non-veg')).toBe(false);
    expect(vegMomosPick[0]?.id).toBe('d3');
  });
});
