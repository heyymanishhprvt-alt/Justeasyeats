import React from 'react';
import type { DietType, FoodItem } from '../shared/types';

export function getFoodEmojiFallback(name?: string, categoryId?: string): string {
  const hay = `${categoryId ?? ''} ${name ?? ''}`.toLowerCase();
  if (/pizza/.test(hay)) return '🍕';
  if (/biryani|rice|pulao/.test(hay)) return '🍛';
  if (/momo|dumpling|dimsum/.test(hay)) return '🥟';
  if (/burger|tikki/.test(hay)) return '🍔';
  if (/parath|naan|roti|thali|platter|dal/.test(hay)) return '🫓';
  if (/noodle|chowmein|chinese|manchurian|maggi/.test(hay)) return '🍜';
  if (/chai|tea|coffee/.test(hay)) return '☕';
  if (/juice/.test(hay)) return '🧃';
  if (/shake|lassi|cold coffee/.test(hay)) return '🥤';
  if (/cake|gulab|jamun|rasmalai|sweet|dessert|ice/.test(hay)) return '🍰';
  if (/chicken|tandoori|tikka|egg/.test(hay)) return '🍗';
  if (/salad|healthy|veg|sprout|bowl/.test(hay)) return '🥗';
  if (/samosa|chaat|pav|bhaji|snack|street|vada|poha|dosa|idli|corn/.test(hay)) return '🥘';
  if (/paneer|curry/.test(hay)) return '🍲';
  return '🍽️';
}

export const DietMark: React.FC<{ dietType: DietType; className?: string }> = ({
  dietType,
  className = '',
}) => {
  const color =
    dietType === 'veg'
      ? 'border-[#15803D] text-[#15803D]'
      : dietType === 'egg'
        ? 'border-amber-600 text-amber-600'
        : 'border-[#B91C1C] text-[#B91C1C]';
  const dotColor =
    dietType === 'veg'
      ? 'bg-[#15803D]'
      : dietType === 'egg'
        ? 'bg-amber-600'
        : 'bg-[#B91C1C]';
  const label =
    dietType === 'veg' ? 'Vegetarian' : dietType === 'egg' ? 'Contains egg' : 'Non-vegetarian';

  return (
    <span
      title={label}
      aria-label={label}
      className={`inline-flex items-center justify-center w-4 h-4 rounded-[3px] border bg-white/95 shadow-xs ${color} ${className}`}
    >
      <span className={`w-2 h-2 rounded-full ${dotColor}`} />
    </span>
  );
};

interface DishVisualProps {
  item: FoodItem;
  className?: string;
  showDietBadge?: boolean;
  dietBadgePosition?: 'top-left' | 'bottom-left';
}

export const DishVisual: React.FC<DishVisualProps> = ({
  item,
  className = '',
  showDietBadge = true,
  dietBadgePosition = 'top-left',
}) => {
  const [loaded, setLoaded] = React.useState(false);
  const [failed, setFailed] = React.useState(!item.imageUrl);

  React.useEffect(() => {
    setLoaded(false);
    setFailed(!item.imageUrl);
  }, [item.imageUrl]);

  const emoji = getFoodEmojiFallback(item.name, item.categoryId);

  return (
    <div className={`relative overflow-hidden bg-stone-100 ${className}`}>
      {!loaded && !failed && (
        <div
          aria-hidden="true"
          className="absolute inset-0 ee-shimmer"
        />
      )}

      {failed ? (
        <div
          role="img"
          aria-label={item.name}
          data-testid="food-emoji-fallback"
          className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#fff5f5] via-stone-50 to-amber-50/70 select-none"
        >
          <span className="text-3xl sm:text-4xl leading-none" aria-hidden="true">
            {emoji}
          </span>
        </div>
      ) : (
        <img
          ref={(el) => {
            if (el && el.complete && el.naturalWidth > 0 && !loaded) {
              setLoaded(true);
            }
          }}
          src={item.imageUrl ?? undefined}
          alt={item.name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => {
            setFailed(true);
            setLoaded(true);
          }}
          className={`w-full h-full object-cover transition-all duration-300 ease-out group-hover:scale-[1.03] ${
            loaded ? 'opacity-100 blur-0 scale-100' : 'opacity-0 blur-xs scale-[1.03]'
          }`}
        />
      )}

      {showDietBadge && (
        <div
          className={`absolute left-2.5 z-10 ${
            dietBadgePosition === 'bottom-left' ? 'bottom-2.5' : 'top-2.5'
          }`}
        >
          <DietMark dietType={item.dietType} />
        </div>
      )}
    </div>
  );
};

export function resolveCategoryImageUrl(
  categoryId?: string,
  name?: string,
  src?: string | null,
): string {
  const trimmed = typeof src === 'string' ? src.trim() : '';
  if (trimmed) return trimmed;
  const hay = `${categoryId ?? ''} ${name ?? ''}`.toLowerCase();
  if (/tea|coffee|chai/.test(hay)) return '/images/explore_tea_coffee.jpg';
  if (/snack|samosa|chaat|namkeen/.test(hay)) return '/images/explore_snacks.jpg';
  if (/chinese|noodle|chowmein|manchurian/.test(hay)) return '/images/explore_chinese.jpg';
  if (/platter|thali|combo/.test(hay)) return '/images/explore_meal_platter.jpg';
  if (/healthy|salad|bowl|diet/.test(hay)) return '/images/explore_healthy.jpg';
  if (/juice/.test(hay)) return '/images/explore_juice.jpg';
  if (/shake|beverage|drink|lassi/.test(hay)) return '/images/explore_shakes.jpg';
  if (/pizza/.test(hay)) return '/images/explore_pizzas.jpg';
  if (/burger/.test(hay)) return '/images/explore_burger.jpg';
  if (/paneer/.test(hay)) return '/images/explore_paneer.jpg';
  if (/chicken|egg|non-veg/.test(hay)) return '/images/explore_chicken.jpg';
  if (/biryani|rice|pulao/.test(hay)) return '/images/explore_biryani.jpg';
  if (/parath|roti|naan/.test(hay)) return '/images/explore_parathe.jpg';
  if (/momo|dumpling|dimsum/.test(hay)) return '/images/explore_momos.jpg';
  if (/street|pav|bhaji|vada|dosa|idli|poha/.test(hay)) return '/images/explore_street_food.jpg';
  if (/veg/.test(hay)) return '/images/explore_vegs.jpg';
  if (/dessert|sweet|cake|gulab|jamun|ice/.test(hay)) return '/images/food_indian_sweets_1795972345180.jpg';
  return '/images/explore_meal_platter.jpg';
}

interface CategoryVisualProps {
  src?: string | null;
  name: string;
  categoryId?: string;
  className?: string;
}

export const CategoryVisual: React.FC<CategoryVisualProps> = ({
  src,
  name,
  categoryId,
  className = '',
}) => {
  const mappedFallback = resolveCategoryImageUrl(categoryId, name);
  const initialSrc = resolveCategoryImageUrl(categoryId, name, src);
  const [activeSrc, setActiveSrc] = React.useState(initialSrc);
  const [loaded, setLoaded] = React.useState(false);
  const [failed, setFailed] = React.useState(false);

  React.useEffect(() => {
    setActiveSrc(initialSrc);
    setLoaded(false);
    setFailed(false);
  }, [initialSrc]);

  const emoji = getFoodEmojiFallback(name, categoryId);

  return (
    <div className={`relative w-full h-full flex items-center justify-center overflow-hidden rounded-lg ${className}`}>
      {!loaded && !failed && (
        <div aria-hidden="true" className="absolute inset-0 rounded-lg ee-shimmer" />
      )}
      {failed ? (
        <span
          role="img"
          aria-label={name}
          className="text-2xl sm:text-3xl leading-none select-none"
        >
          {emoji}
        </span>
      ) : (
        <img
          ref={(el) => {
            if (el && el.complete && el.naturalWidth > 0 && !loaded) {
              setLoaded(true);
            }
          }}
          src={activeSrc}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => {
            if (activeSrc !== mappedFallback) {
              setActiveSrc(mappedFallback);
              setLoaded(false);
            } else {
              setFailed(true);
              setLoaded(true);
            }
          }}
          className={`w-full h-full object-contain mix-blend-multiply transition-all duration-300 ${
            loaded ? 'opacity-100 blur-0' : 'opacity-0 blur-xs'
          }`}
        />
      )}
    </div>
  );
};
