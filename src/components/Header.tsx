import React, { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, User, X } from 'lucide-react';
import type { AppNotification } from '../shared/types';

export type AppSection = 'menu' | 'account';

interface HeaderProps {
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  activeOrdersCount: number;
  isAuthenticated: boolean;
  userName?: string;
  notifications?: AppNotification[];
  unreadNotificationsCount?: number;
  onMarkAllNotificationsRead?: () => void;
  onOpenOrderFromNotification?: (orderId: string) => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeSection,
  onNavigate,
  activeOrdersCount,
  isAuthenticated,
  userName,
  notifications = [],
  unreadNotificationsCount = 0,
  onMarkAllNotificationsRead,
  onOpenOrderFromNotification,
}) => {
  const isProfileOpen = activeSection === 'account';
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!notifOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [notifOpen]);

  const trimmedName = userName?.trim();
  const greetingName = isAuthenticated && trimmedName ? trimmedName : 'Foodie';

  return (
    <header className="sticky top-0 z-40 bg-[#F41A19]">
      <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 min-h-14 md:min-h-16 py-1.5 bg-[#F41A19] flex items-center justify-between gap-3">
        {/* Left: Personalized Greeting */}
        <div className="flex-1 min-w-0 flex flex-col justify-center gap-0.5">
          <p
            data-testid="header-greeting"
            className="text-[15px] sm:text-lg font-medium tracking-tight text-white leading-tight truncate"
          >
            Heyy <strong className="font-extrabold">{greetingName}</strong>!!
          </p>
          <p className="text-[11px] sm:text-xs font-normal text-white/90 leading-tight truncate">
            What you want to order today?
          </p>
        </div>

        {/* Right: Notifications Bell + Sign In / Profile */}
        <div className="flex items-center gap-2 shrink-0">
          <div ref={notifRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setNotifOpen((v) => !v);
                if (!notifOpen && unreadNotificationsCount > 0) {
                  onMarkAllNotificationsRead?.();
                }
              }}
              aria-label="Notifications"
              aria-expanded={notifOpen}
              data-testid="notifications-bell-btn"
              className={`relative w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center border transition-all duration-150 active:scale-95 cursor-pointer ${
                notifOpen
                  ? 'bg-white text-[#F41A19] border-white'
                  : 'bg-white/15 text-white border-white/25 hover:bg-white/25'
              }`}
            >
              <Bell className="w-4 h-4 sm:w-5 sm:h-5" aria-hidden="true" />
              {unreadNotificationsCount > 0 && (
                <span
                  data-testid="notifications-unread-badge"
                  className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-white text-[#F41A19] text-[10px] font-bold flex items-center justify-center ring-2 ring-[#F41A19] tabular-nums"
                >
                  {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div
                role="dialog"
                aria-label="Live notifications"
                data-testid="notifications-panel"
                className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-16 sm:top-[calc(100%+8px)] sm:w-88 z-50 bg-white rounded-2xl shadow-2xl border border-zinc-200 overflow-hidden animate-modal-in"
              >
                <div className="px-4 py-3 bg-[#ff2b2b] text-white flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bell className="w-4 h-4" aria-hidden="true" />
                    <span className="text-xs font-extrabold tracking-wide uppercase">
                      Notifications
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {notifications.length > 0 && onMarkAllNotificationsRead && (
                      <button
                        type="button"
                        onClick={onMarkAllNotificationsRead}
                        className="inline-flex items-center gap-1 px-2 h-7 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-bold cursor-pointer"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        <span>Read all</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      aria-label="Close notifications"
                      className="w-7 h-7 rounded-lg hover:bg-white/20 flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="max-h-[60vh] overflow-y-auto divide-y divide-zinc-100">
                  {notifications.length === 0 ? (
                    <div className="p-6 text-center space-y-1">
                      <p className="text-xs font-bold text-zinc-900">No notifications yet</p>
                      <p className="text-[11px] text-zinc-500">
                        Order updates and offers from Easy Eats will appear here live.
                      </p>
                    </div>
                  ) : (
                    notifications.slice(0, 20).map((item) => (
                      <div
                        key={item.id}
                        className="p-3.5 hover:bg-zinc-50 transition-colors space-y-1"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-xs font-bold text-zinc-950 leading-snug">
                            {item.title}
                          </h3>
                          <span className="text-[10px] text-zinc-400 whitespace-nowrap tabular-nums">
                            {new Date(item.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        {item.body && (
                          <p className="text-[11px] text-zinc-600 leading-relaxed">{item.body}</p>
                        )}
                        {item.orderId && onOpenOrderFromNotification && (
                          <button
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              onOpenOrderFromNotification(item.orderId!);
                            }}
                            className="text-[11px] font-bold text-[#ff2b2b] hover:underline cursor-pointer pt-0.5"
                          >
                            Track Order →
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {!isAuthenticated ? (
            <button
              type="button"
              onClick={() => onNavigate(isProfileOpen ? 'menu' : 'account')}
              aria-label={isProfileOpen ? 'Return to menu' : 'Sign in to Easy Eats'}
              aria-current={isProfileOpen ? 'page' : undefined}
              data-testid="header-profile-btn"
              className={`inline-flex items-center gap-1.5 px-3.5 min-h-[40px] sm:min-h-[44px] rounded-xl text-xs sm:text-sm font-bold border transition-all duration-150 active:scale-95 shrink-0 cursor-pointer ${
                isProfileOpen
                  ? 'bg-white text-[#F41A19] border-white shadow-xs'
                  : 'bg-white/15 text-white border-white/30 hover:bg-white hover:text-[#F41A19]'
              }`}
            >
              <User className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{isProfileOpen ? 'Menu' : 'Sign In'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate(isProfileOpen ? 'menu' : 'account')}
              aria-label={
                isProfileOpen
                  ? 'Return to menu'
                  : userName
                    ? `Open Profile for ${userName}`
                    : 'Open Profile'
              }
              aria-current={isProfileOpen ? 'page' : undefined}
              data-testid="header-profile-btn"
              className={`relative w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center border transition-all duration-150 active:scale-95 shrink-0 cursor-pointer ${
                isProfileOpen
                  ? 'bg-white text-[#F41A19] border-white shadow-sm'
                  : 'bg-white/15 text-white border-white/30 hover:bg-white hover:text-[#F41A19]'
              }`}
            >
              <User className="w-5 h-5" aria-hidden="true" />
              {activeOrdersCount > 0 && !isProfileOpen && (
                <span
                  aria-label={`${activeOrdersCount} active orders`}
                  className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#15803D] text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-[#F41A19] tabular-nums"
                >
                  {activeOrdersCount}
                </span>
              )}
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
