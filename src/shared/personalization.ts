import type { FoodItem } from './types.ts';

export type SupportedLanguage =
  | 'en'
  | 'hi'
  | 'mr'
  | 'bn'
  | 'or'
  | 'te'
  | 'ta'
  | 'pa';

export type DietaryPreference = 'all' | 'veg' | 'non-veg' | 'egg';
export type SpiceLevel = 'mild' | 'medium' | 'spicy';

export interface LanguageOption {
  code: SupportedLanguage;
  englishName: string;
  nativeLabel: string;
  greeting: string;
  tagline: string;
}

export const SUPPORTED_LANGUAGES: readonly LanguageOption[] = [
  {
    code: 'en',
    englishName: 'English',
    nativeLabel: 'English',
    greeting: 'Welcome back',
    tagline: 'Fresh from Manendragarh kitchens',
  },
  {
    code: 'hi',
    englishName: 'Hindi',
    nativeLabel: 'हिन्दी',
    greeting: 'नमस्ते',
    tagline: 'मनेंद्रगढ़ के ताज़ा स्वादिष्ट व्यंजन',
  },
  {
    code: 'mr',
    englishName: 'Marathi',
    nativeLabel: 'मराठी',
    greeting: 'नमस्कार',
    tagline: 'ताजे आणि स्वादिष्ट जेवण थेट दारात',
  },
  {
    code: 'bn',
    englishName: 'Bengali',
    nativeLabel: 'বাংলা',
    greeting: 'নমস্কার',
    tagline: 'টাটকা ও সুস্বাদু খাবার এক কার্টে',
  },
  {
    code: 'or',
    englishName: 'Odia',
    nativeLabel: 'ଓଡ଼ିଆ',
    greeting: 'ନମସ୍କାର',
    tagline: 'ତାଜା ଓ ସୁଆଦିଆ ଖାଦ୍ୟ ଶୀଘ୍ର ପହଞ୍ଚିବ',
  },
  {
    code: 'te',
    englishName: 'Telugu',
    nativeLabel: 'తెలుగు',
    greeting: 'నమస్కారం',
    tagline: 'తాజా రుచికరమైన వంటకాలు మీ ఇంటికే',
  },
  {
    code: 'ta',
    englishName: 'Tamil',
    nativeLabel: 'தமிழ்',
    greeting: 'வணக்கம்',
    tagline: 'சுவையான உணவு உடனடி டெலிவரி',
  },
  {
    code: 'pa',
    englishName: 'Punjabi',
    nativeLabel: 'ਪੰਜਾਬੀ',
    greeting: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ',
    tagline: 'ਤਾਜ਼ਾ ਤੇ ਸਵਾਦਿਸ਼ਟ ਖਾਣਾ ਸਿੱਧਾ ਘਰ',
  },
];

export interface FavoriteFoodOption {
  id: string;
  label: string;
  keywords: string[];
  categoryIds: string[];
}

export const FAVORITE_FOOD_OPTIONS: readonly FavoriteFoodOption[] = [
  { id: 'biryani', label: 'Biryani', keywords: ['biryani', 'dum', 'handi'], categoryIds: ['cat_biryani'] },
  { id: 'pizza', label: 'Wood-Fired Pizza', keywords: ['pizza', 'cheese', 'margherita'], categoryIds: ['cat_pizza'] },
  { id: 'momos', label: 'Momos & Dimsums', keywords: ['momo', 'steamed', 'tandoori'], categoryIds: ['cat_momos'] },
  { id: 'burgers', label: 'Burgers & Fries', keywords: ['burger', 'fries', 'crispy'], categoryIds: ['cat_burgers'] },
  { id: 'platters', label: 'Thalis & Platters', keywords: ['thali', 'platter', 'paratha', 'dal'], categoryIds: ['cat_meal_platter', 'cat_parathe'] },
  { id: 'street_food', label: 'Chaat & Street Food', keywords: ['chaat', 'samosa', 'pav', 'poha', 'dosa', 'maggi'], categoryIds: ['cat_street_food', 'cat_snacks'] },
  { id: 'chinese', label: 'Indo-Chinese', keywords: ['noodles', 'manchurian', 'chilli', 'fried rice'], categoryIds: ['cat_chinese'] },
  { id: 'desserts', label: 'Sweets & Cakes', keywords: ['cake', 'gulab', 'jamun', 'rasmalai', 'brownie'], categoryIds: ['cat_snacks'] },
  { id: 'beverages', label: 'Chai, Coffee & Shakes', keywords: ['chai', 'coffee', 'shake', 'juice', 'lassi'], categoryIds: ['cat_tea_coffee', 'cat_shakes', 'cat_juice'] },
  { id: 'healthy', label: 'Healthy Bowls', keywords: ['bowl', 'salad', 'paneer', 'healthy'], categoryIds: ['cat_healthy', 'cat_paneer'] },
];

export const CRAVING_VIBES = [
  { id: 'quick-bites', label: 'Quick Evening Snacks' },
  { id: 'family-feast', label: 'Family Dinner Feast' },
  { id: 'comfort-meals', label: 'Everyday Comfort Meals' },
  { id: 'late-night', label: 'Late-Night Cravings' },
  { id: 'train-travel', label: 'Railway Station Delivery' },
] as const;

export interface UserPermissionsState {
  location: 'granted' | 'denied' | 'skipped' | 'prompt';
  sms: 'granted' | 'denied' | 'skipped' | 'prompt';
  contacts: 'granted' | 'denied' | 'skipped' | 'prompt';
  detectedIp?: string;
  detectedCity?: string;
  lat?: number;
  lng?: number;
}

export interface UserPersonalization {
  language: SupportedLanguage;
  dietaryPreference: DietaryPreference;
  spiceLevel: SpiceLevel;
  favoriteFoods: string[];
  cravingVibes: string[];
  onboardingCompleted: boolean;
  permissions?: UserPermissionsState;
}

export const DEFAULT_PERSONALIZATION: UserPersonalization = {
  language: 'en',
  dietaryPreference: 'all',
  spiceLevel: 'medium',
  favoriteFoods: [],
  cravingVibes: [],
  onboardingCompleted: false,
};

export function getLanguageMeta(code?: string | null): LanguageOption {
  return (
    SUPPORTED_LANGUAGES.find((lang) => lang.code === code) ?? SUPPORTED_LANGUAGES[0]
  );
}

export function rankDishesForUser(
  catalogue: FoodItem[],
  prefs: UserPersonalization | null | undefined,
  limit = 8,
): FoodItem[] {
  if (!prefs) return [];
  const favOptions = FAVORITE_FOOD_OPTIONS.filter((opt) =>
    prefs.favoriteFoods.includes(opt.id),
  );
  const favCategoryIds = new Set(favOptions.flatMap((opt) => opt.categoryIds));
  const favKeywords = favOptions.flatMap((opt) => opt.keywords);

  const scored = catalogue
    .filter((item) => {
      if (!item.available) return false;
      if (prefs.dietaryPreference === 'veg' && item.dietType !== 'veg') return false;
      if (prefs.dietaryPreference === 'egg' && item.dietType === 'non-veg') return false;
      return true;
    })
    .map((item) => {
      let score = 0;
      if (favCategoryIds.has(item.categoryId)) score += 5;
      const haystack = `${item.name} ${item.description}`.toLowerCase();
      for (const kw of favKeywords) {
        if (haystack.includes(kw)) score += 3;
      }
      if (prefs.dietaryPreference !== 'all' && item.dietType === prefs.dietaryPreference) {
        score += 2;
      }
      if (prefs.spiceLevel === 'spicy' && /spicy|peri|masala|chilli|tikka|tandoori/i.test(haystack)) {
        score += 2;
      } else if (prefs.spiceLevel === 'mild' && /butter|creamy|malai|classic|sweet|cheese/i.test(haystack)) {
        score += 2;
      }
      if (item.tags.includes('most-loved')) score += 1;
      if (item.tags.includes('trending')) score += 1;
      return { item, score };
    })
    .filter((entry) => entry.score > 0 || favOptions.length === 0)
    .sort((a, b) => b.score - a.score || a.item.pricePaise - b.item.pricePaise);

  return scored.slice(0, limit).map((entry) => entry.item);
}
