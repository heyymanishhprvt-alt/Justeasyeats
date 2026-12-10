import React from 'react';
import { EASY_EATS_LOGOS } from './EasyEatsLogo';

interface SplashScreenProps {
  visible: boolean;
  exiting: boolean;
  canDismiss: boolean;
  onDismiss?: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({
  visible,
  exiting,
  canDismiss,
  onDismiss,
}) => {
  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading Easy Eats"
      data-testid="splash-screen"
      onClick={canDismiss ? onDismiss : undefined}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-between bg-[#ff2f2f] text-white px-6 py-10 pb-safe select-none transition-all duration-300 ease-out ${
        exiting ? 'opacity-0 scale-[1.02] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      <div className="h-6" aria-hidden="true" />

      <div className="flex flex-col items-center text-center animate-splash-logo">
        <div className="w-52 h-52 sm:w-64 sm:h-64 flex items-center justify-center overflow-hidden">
          <img
            src={EASY_EATS_LOGOS.stackedWhiteOnRed}
            alt="Easy Eats"
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain"
          />
        </div>

        <p className="mt-2 text-sm sm:text-base font-semibold tracking-wide text-white/95 text-balance">
          Manendragarh&apos;s Multi-Kitchen Food Delivery
        </p>

        <div
          aria-hidden="true"
          className="mt-7 h-1 w-32 rounded-full bg-white/25 overflow-hidden"
        >
          <div className="h-full w-1/2 rounded-full bg-white animate-splash-progress" />
        </div>
      </div>

      <p className="text-xs font-medium text-white/85 tracking-wide text-center">
        Fresh meals from local kitchens · One unified cart
      </p>
    </div>
  );
};
