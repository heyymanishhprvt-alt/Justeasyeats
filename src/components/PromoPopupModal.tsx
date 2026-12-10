import React, { useState } from 'react';
import { Check, Copy, Sparkles, X } from 'lucide-react';
import type { PopupCampaign } from '../shared/types';

interface PromoPopupModalProps {
  campaign: PopupCampaign | null;
  onDismiss: (campaignId: string) => void;
  onCopyCoupon?: (code: string) => void;
}

export const PromoPopupModal: React.FC<PromoPopupModalProps> = ({
  campaign,
  onDismiss,
  onCopyCoupon,
}) => {
  const [copied, setCopied] = useState(false);

  if (!campaign) return null;

  const handleCopy = () => {
    if (!campaign.couponCode) return;
    navigator.clipboard?.writeText(campaign.couponCode).catch(() => {});
    setCopied(true);
    onCopyCoupon?.(campaign.couponCode);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={campaign.title}
      data-testid="promo-popup-modal"
      className="fixed inset-0 z-50 bg-zinc-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => onDismiss(campaign.id)}
    >
      <div
        className="w-full max-w-sm bg-white rounded-3xl overflow-hidden shadow-2xl border border-zinc-200 animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative bg-[#ff2b2b] text-white">
          <button
            type="button"
            onClick={() => onDismiss(campaign.id)}
            aria-label="Close offer popup"
            data-testid="promo-popup-close-btn"
            className="absolute top-3 right-3 z-10 w-8 h-8 rounded-full bg-black/25 hover:bg-black/40 text-white flex items-center justify-center cursor-pointer active:scale-95 transition-all"
          >
            <X className="w-4 h-4" />
          </button>

          {campaign.imageUrl ? (
            <div className="aspect-[16/9] w-full overflow-hidden bg-zinc-900">
              <img
                src={campaign.imageUrl}
                alt={campaign.title}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          ) : (
            <div className="px-6 pt-7 pb-5 flex items-center gap-3">
              <span className="w-11 h-11 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5 text-white" />
              </span>
              <span className="text-xs font-extrabold uppercase tracking-widest text-white/90">
                Easy Eats Offer
              </span>
            </div>
          )}
        </div>

        <div className="p-5 space-y-4 text-center">
          <div className="space-y-1.5">
            <h2 className="text-lg sm:text-xl font-extrabold text-zinc-950 text-balance">
              {campaign.title}
            </h2>
            {campaign.message && (
              <p className="text-xs sm:text-sm text-zinc-600 leading-relaxed">{campaign.message}</p>
            )}
          </div>

          {campaign.couponCode && (
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-[#fff1f1] border border-dashed border-[#ff2b2b]/40">
              <span className="font-mono text-sm font-extrabold tracking-wider text-[#ff2b2b]">
                {campaign.couponCode}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-xl bg-[#ff2b2b] hover:bg-[#e02020] text-white text-xs font-bold cursor-pointer active:scale-95 transition-all"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy Code'}</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => onDismiss(campaign.id)}
            className="w-full h-11 rounded-2xl bg-[#ff2b2b] hover:bg-[#e02020] text-white text-sm font-bold shadow-xs cursor-pointer active:scale-95 transition-all"
          >
            {campaign.ctaLabel || 'Order Now'}
          </button>
        </div>
      </div>
    </div>
  );
};
