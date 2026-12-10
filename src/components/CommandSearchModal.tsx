import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X, ArrowRight, Compass, Utensils, Plus } from 'lucide-react';
import { formatPaise } from '../shared/pricing';
import { searchFoodCatalogue } from '../shared/orderEngine';
import { CategoryVisual } from './DishVisual';
import type { Category, FoodItem } from '../shared/types';

interface CommandSearchModalProps {
  open: boolean;
  onClose: () => void;
  catalogue: FoodItem[];
  categories: Category[];
  onSelectDish: (item: FoodItem) => void;
  onQuickAdd: (item: FoodItem) => void;
  onJumpToSection: (sectionId: string) => void;
}

const QUICK_SECTIONS = [
  { id: 'sec-trending', label: 'Trending Now' },
  { id: 'sec-pizza', label: 'Hot Cheesy Pizzas' },
  { id: 'sec-biryani', label: 'Royal Dum Biryani' },
  { id: 'sec-momos', label: 'Steaming Hot Momos' },
  { id: 'sec-platter', label: 'Meal Platters & Thalis' },
  { id: 'sec-snacks', label: 'Crispy Snacks & Chaat' },
  { id: 'sec-desserts', label: 'Desserts & Sweets' },
  { id: 'sec-beverages', label: 'Beverages, Chai & Shakes' },
];

export const CommandSearchModal: React.FC<CommandSearchModalProps> = ({
  open,
  onClose,
  catalogue,
  categories,
  onSelectDish,
  onQuickAdd,
  onJumpToSection,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const matchedDishes = useMemo(() => {
    if (!query.trim()) {
      return catalogue.filter((i) => i.available && i.tags.includes('trending')).slice(0, 6);
    }
    return searchFoodCatalogue(catalogue, categories, query).slice(0, 8);
  }, [catalogue, categories, query]);

  const matchedSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return QUICK_SECTIONS.slice(0, 5);
    return QUICK_SECTIONS.filter((s) => s.label.toLowerCase().includes(q));
  }, [query]);

  const totalNavigable = matchedDishes.length + matchedSections.length;

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (totalNavigable > 0) {
          setActiveIndex((prev) => (prev + 1) % totalNavigable);
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (totalNavigable > 0) {
          setActiveIndex((prev) => (prev - 1 + totalNavigable) % totalNavigable);
        }
      } else if (e.key === 'Enter' && totalNavigable > 0) {
        e.preventDefault();
        if (activeIndex < matchedDishes.length) {
          onSelectDish(matchedDishes[activeIndex]);
          onClose();
        } else {
          const sec = matchedSections[activeIndex - matchedDishes.length];
          if (sec) {
            onJumpToSection(sec.id);
            onClose();
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, totalNavigable, activeIndex, matchedDishes, matchedSections, onSelectDish, onJumpToSection, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick search menu"
      data-testid="command-search-modal"
      className="fixed inset-0 z-50 flex items-start justify-center bg-zinc-950/55 backdrop-blur-xs px-3 pt-16 sm:pt-24 pb-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-zinc-200 overflow-hidden animate-modal-in flex flex-col max-h-[75vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-zinc-200">
          <Search className="w-4 h-4 text-[#ff2f2f] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search dishes, kitchens, or jump to section..."
            aria-label="Quick search dishes and menu sections"
            className="flex-1 text-sm font-medium text-zinc-950 placeholder:text-zinc-400 focus:outline-none bg-transparent"
          />
          <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-md border border-zinc-200 bg-zinc-50 text-[10px] font-mono text-zinc-500">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick search"
            className="w-8 h-8 rounded-lg hover:bg-zinc-100 text-zinc-500 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results List */}
        <div className="overflow-y-auto divide-y divide-zinc-100">
          {matchedDishes.length > 0 && (
            <div className="p-2 space-y-1">
              <div className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                <Utensils className="w-3 h-3" aria-hidden="true" />
                <span>{query.trim() ? 'Matching Dishes' : 'Trending Dishes'}</span>
              </div>
              {matchedDishes.map((dish, idx) => {
                const isSelected = activeIndex === idx;
                return (
                  <div
                    key={dish.id}
                    className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl transition-colors ${
                      isSelected ? 'bg-[#fff1f1]' : 'hover:bg-zinc-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectDish(dish);
                        onClose();
                      }}
                      className="flex-1 min-w-0 text-left flex items-center gap-3 cursor-pointer"
                    >
                      <div className="w-10 h-10 rounded-lg overflow-hidden bg-stone-100 shrink-0">
                        <CategoryVisual
                          src={dish.imageUrl}
                          name={dish.name}
                          categoryId={dish.categoryId}
                          className="w-full h-full"
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-zinc-950 truncate">{dish.name}</div>
                        <div className="text-[11px] text-zinc-500 truncate">
                          {dish.sourceName ?? 'Easy Eats Kitchen'} · {dish.prepTimeMins}m
                        </div>
                      </div>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-extrabold text-zinc-900 tabular-nums">
                        {formatPaise(dish.pricePaise)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onQuickAdd(dish);
                          onClose();
                        }}
                        aria-label={`Quick add ${dish.name}`}
                        className="h-8 px-2.5 rounded-xl bg-[#FFEBEB] hover:bg-[#FFD9D9] border-[1.5px] border-[#B91C1C] text-[#B91C1C] text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer shadow-[3px_3px_0px_0px_#991B1B] active:translate-x-[1.5px] active:translate-y-[1.5px] active:shadow-[1px_1px_0px_0px_#991B1B] transition-all"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {matchedSections.length > 0 && (
            <div className="p-2 space-y-1">
              <div className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                <Compass className="w-3 h-3" aria-hidden="true" />
                <span>Jump to Section</span>
              </div>
              {matchedSections.map((sec, idx) => {
                const flatIndex = matchedDishes.length + idx;
                const isSelected = activeIndex === flatIndex;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => {
                      onJumpToSection(sec.id);
                      onClose();
                    }}
                    className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between text-xs font-bold cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#fff1f1] text-[#ff2f2f]'
                        : 'text-zinc-800 hover:bg-zinc-50'
                    }`}
                  >
                    <span>{sec.label}</span>
                    <ArrowRight className="w-3.5 h-3.5 opacity-60" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          )}

          {matchedDishes.length === 0 && matchedSections.length === 0 && (
            <div className="p-8 text-center space-y-1">
              <p className="text-sm font-bold text-zinc-900">No results found</p>
              <p className="text-xs text-zinc-500">
                Try searching for Biryani, Pizza, Momos, Thali, or Chai.
              </p>
            </div>
          )}
        </div>

        {/* Keyboard Hints Footer */}
        <div className="hidden sm:flex items-center justify-between px-4 py-2 bg-zinc-50 border-t border-zinc-100 text-[11px] text-zinc-500">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="font-mono px-1 py-0.5 rounded bg-white border border-zinc-200">↑↓</kbd> Navigate
            </span>
            <span>
              <kbd className="font-mono px-1 py-0.5 rounded bg-white border border-zinc-200">↵</kbd> Open
            </span>
          </div>
          <span>Easy Eats Quick Search</span>
        </div>
      </div>
    </div>
  );
};
