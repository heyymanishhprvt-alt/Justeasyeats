import React, { useState } from 'react';
import { Download, Share, PlusSquare, X, WifiOff, SignalLow } from 'lucide-react';
import {
  useInstallPrompt,
  useOnlineStatus,
  useSlowConnection,
} from '../hooks/useInstallPrompt';

interface InstallBannerProps {
  hasFloatingCart?: boolean;
}

export const InstallBanner: React.FC<InstallBannerProps> = ({ hasFloatingCart = false }) => {
  const {
    canPromptNative,
    isIosSafari,
    installing,
    shouldShowBanner,
    promptInstall,
    dismiss,
  } = useInstallPrompt();
  const isOnline = useOnlineStatus();
  const isSlowConnection = useSlowConnection();
  const [iosGuideExpanded, setIosGuideExpanded] = useState(false);
  const [slowDismissed, setSlowDismissed] = useState(false);

  return (
    <>
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          data-testid="pwa-offline-indicator"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-full bg-zinc-900 text-white px-4 py-2 text-xs font-semibold shadow-lg border border-white/10 whitespace-nowrap"
        >
          <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
          <span>No internet, reconnecting…</span>
        </div>
      )}

      {isOnline && isSlowConnection && !slowDismissed && (
        <div
          role="status"
          aria-live="polite"
          data-testid="slow-connection-notice"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-full bg-amber-950 text-amber-50 px-3.5 py-1.5 text-xs font-semibold shadow-lg border border-amber-400/30 whitespace-nowrap"
        >
          <SignalLow className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
          <span>Slow connection — showing lightweight view</span>
          <button
            type="button"
            onClick={() => setSlowDismissed(true)}
            aria-label="Dismiss slow connection notice"
            className="ml-0.5 text-amber-200 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {shouldShowBanner && (
        <aside
          role="region"
          aria-label="Install EasyEats app"
          data-testid="pwa-install-banner"
          className={`fixed ${
            hasFloatingCart ? 'bottom-20 sm:bottom-6' : 'bottom-4 sm:bottom-6'
          } left-3 right-3 sm:left-auto sm:right-6 sm:w-[372px] z-40 rounded-2xl bg-white border border-zinc-200 shadow-xl p-3.5 animate-sheet-up`}
        >
          <div className="flex items-start gap-3">
            <img
              src="/pwa-192x192.png"
              alt="EasyEats app icon"
              loading="lazy"
              className="w-11 h-11 rounded-xl shrink-0 shadow-xs"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-zinc-950 leading-tight">
                    Install EasyEats App
                  </h2>
                  <p className="text-xs text-zinc-600 mt-0.5 leading-snug">
                    {canPromptNative
                      ? 'Faster ordering, instant cart access & live delivery updates.'
                      : 'Add EasyEats to your iPhone Home Screen for an app-like experience.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={dismiss}
                  aria-label="Dismiss install banner"
                  data-testid="pwa-install-dismiss"
                  className="w-7 h-7 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {canPromptNative ? (
                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    disabled={installing}
                    onClick={async () => {
                      await promptInstall();
                    }}
                    data-testid="pwa-install-button"
                    className="inline-flex items-center justify-center gap-1.5 px-4 h-9 rounded-xl bg-[#ff2b2b] hover:bg-[#e01f1f] disabled:opacity-60 text-white text-xs font-bold cursor-pointer active:scale-95 transition-all whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{installing ? 'Opening...' : 'Install'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={dismiss}
                    className="px-3 h-9 rounded-xl text-xs font-semibold text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer transition-colors"
                  >
                    Not now
                  </button>
                </div>
              ) : isIosSafari ? (
                <div className="mt-2.5 space-y-2">
                  <div
                    data-testid="pwa-ios-hint"
                    className="rounded-xl bg-[#fff1f1] border border-[#ff2b2b]/20 px-3 py-2 text-[11px] text-zinc-800 space-y-1.5"
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-zinc-950">
                      <Share className="w-3.5 h-3.5 text-[#ff2b2b] shrink-0" aria-hidden="true" />
                      <span>1. Tap the Share button in Safari</span>
                    </div>
                    <div className="flex items-center gap-1.5 font-semibold text-zinc-950">
                      <PlusSquare
                        className="w-3.5 h-3.5 text-[#ff2b2b] shrink-0"
                        aria-hidden="true"
                      />
                      <span>2. Choose &ldquo;Add to Home Screen&rdquo;</span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setIosGuideExpanded((v) => !v)}
                      className="text-[11px] font-bold text-[#ff2b2b] hover:underline cursor-pointer"
                    >
                      {iosGuideExpanded ? 'Hide tip' : 'Where is Share?'}
                    </button>
                    <button
                      type="button"
                      onClick={dismiss}
                      className="text-[11px] font-semibold text-zinc-500 hover:text-zinc-800 cursor-pointer"
                    >
                      Got it
                    </button>
                  </div>
                  {iosGuideExpanded && (
                    <p className="text-[11px] text-zinc-600 leading-relaxed">
                      Look for the square icon with an upward arrow at the bottom bar of iPhone
                      Safari (or top right on iPad), then scroll down and tap{' '}
                      <strong>Add to Home Screen</strong>.
                    </p>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        </aside>
      )}
    </>
  );
};
