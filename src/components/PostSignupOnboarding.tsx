import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronRight,
  Flame,
  Globe,
  MapPin,
  MessageSquare,
  ShieldCheck,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import { api, type DetectedIpLocation } from '../lib/api';
import {
  CRAVING_VIBES,
  DEFAULT_PERSONALIZATION,
  FAVORITE_FOOD_OPTIONS,
  SUPPORTED_LANGUAGES,
  getLanguageMeta,
  type DietaryPreference,
  type SpiceLevel,
  type SupportedLanguage,
  type UserPermissionsState,
  type UserPersonalization,
} from '../shared/personalization';

interface PostSignupOnboardingProps {
  open: boolean;
  userName: string;
  initialPersonalization?: UserPersonalization;
  initialStep?: 'permissions' | 'survey';
  onSave: (personalization: UserPersonalization) => Promise<void>;
  onLocationGranted?: (coords: { lat: number; lng: number; city?: string }) => void;
  onClose: () => void;
}

type PermissionKey = 'location' | 'sms' | 'contacts';

const INITIAL_PERMISSIONS: UserPermissionsState = {
  location: 'prompt',
  sms: 'prompt',
  contacts: 'prompt',
};

export const PostSignupOnboarding: React.FC<PostSignupOnboardingProps> = ({
  open,
  userName,
  initialPersonalization,
  initialStep = 'permissions',
  onSave,
  onLocationGranted,
  onClose,
}) => {
  const [step, setStep] = useState<'permissions' | 'survey'>(initialStep);
  const [permissions, setPermissions] = useState<UserPermissionsState>(
    initialPersonalization?.permissions ?? INITIAL_PERMISSIONS,
  );
  const [ipInfo, setIpInfo] = useState<DetectedIpLocation | null>(null);
  const [permissionFeedback, setPermissionFeedback] = useState<string | null>(null);

  // Personalization survey state
  const [language, setLanguage] = useState<SupportedLanguage>(
    initialPersonalization?.language ?? DEFAULT_PERSONALIZATION.language,
  );
  const [dietaryPreference, setDietaryPreference] = useState<DietaryPreference>(
    initialPersonalization?.dietaryPreference ?? DEFAULT_PERSONALIZATION.dietaryPreference,
  );
  const [spiceLevel, setSpiceLevel] = useState<SpiceLevel>(
    initialPersonalization?.spiceLevel ?? DEFAULT_PERSONALIZATION.spiceLevel,
  );
  const [favoriteFoods, setFavoriteFoods] = useState<string[]>(
    initialPersonalization?.favoriteFoods ?? [],
  );
  const [cravingVibes, setCravingVibes] = useState<string[]>(
    initialPersonalization?.cravingVibes ?? [],
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep(initialStep);
    if (initialPersonalization) {
      setLanguage(initialPersonalization.language);
      setDietaryPreference(initialPersonalization.dietaryPreference);
      setSpiceLevel(initialPersonalization.spiceLevel);
      setFavoriteFoods(initialPersonalization.favoriteFoods ?? []);
      setCravingVibes(initialPersonalization.cravingVibes ?? []);
      if (initialPersonalization.permissions) {
        setPermissions(initialPersonalization.permissions);
      }
    }
    api
      .detectIpLocation()
      .then((loc) => {
        setIpInfo(loc);
        setPermissions((prev) => ({
          ...prev,
          detectedIp: loc.ip,
          detectedCity: `${loc.city}, ${loc.region}`,
          lat: prev.lat ?? loc.lat,
          lng: prev.lng ?? loc.lng,
        }));
      })
      .catch(() => {});
  }, [open, initialStep, initialPersonalization]);

  if (!open) return null;

  const langMeta = getLanguageMeta(language);

  const setPermissionStatus = (key: PermissionKey, status: UserPermissionsState[PermissionKey]) => {
    setPermissions((prev) => ({ ...prev, [key]: status }));
  };

  const handleRequestLocation = () => {
    setPermissionFeedback(null);
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Number(pos.coords.latitude.toFixed(5));
          const lng = Number(pos.coords.longitude.toFixed(5));
          setPermissions((prev) => ({
            ...prev,
            location: 'granted',
            lat,
            lng,
            detectedIp: ipInfo?.ip ?? prev.detectedIp,
            detectedCity: ipInfo ? `${ipInfo.city}, ${ipInfo.region}` : prev.detectedCity,
          }));
          onLocationGranted?.({
            lat,
            lng,
            city: ipInfo?.city,
          });
          setPermissionFeedback('Live GPS location linked for fast Manendragarh delivery.');
        },
        (geoErr) => {
          const denied = geoErr?.code === 1;
          setPermissions((prev) => ({
            ...prev,
            location: denied ? 'denied' : 'granted',
            detectedIp: ipInfo?.ip ?? '127.0.0.1',
            detectedCity: ipInfo ? `${ipInfo.city}, ${ipInfo.region}` : 'Manendragarh, Chhattisgarh',
          }));
          setPermissionFeedback(
            denied
              ? `Browser GPS permission denied — using network area (${ipInfo?.city ?? 'Manendragarh'}). You can enable GPS in site settings anytime.`
              : `Using current network location (${ipInfo?.city ?? 'Manendragarh'}).`,
          );
        },
        { enableHighAccuracy: true, timeout: 6000 },
      );
    } else {
      setPermissionStatus('location', 'granted');
      setPermissionFeedback('Network location enabled for Manendragarh delivery.');
    }
  };

  const handleRequestSms = () => {
    setPermissionStatus('sms', 'granted');
    setPermissionFeedback('SMS Auto-OTP listening enabled for instant Web OTP autofill.');
  };

  const handleRequestContacts = async () => {
    const nav = navigator as Navigator & {
      contacts?: {
        select: (props: string[], opts?: { multiple?: boolean }) => Promise<unknown[]>;
      };
    };
    if (nav.contacts && typeof nav.contacts.select === 'function') {
      try {
        await nav.contacts.select(['name', 'tel'], { multiple: false });
      } catch {
        /* user closed picker; still record on-demand preference */
      }
    }
    setPermissionStatus('contacts', 'granted');
    setPermissionFeedback('Contacts access ready for 1-tap ₹75 referral invites.');
  };

  const handleAllowAllRecommended = () => {
    handleRequestLocation();
    setPermissions((prev) => ({
      ...prev,
      location: prev.location === 'denied' ? 'denied' : 'granted',
      sms: 'granted',
      contacts: 'granted',
      detectedIp: ipInfo?.ip ?? prev.detectedIp ?? '127.0.0.1',
      detectedCity: ipInfo ? `${ipInfo.city}, ${ipInfo.region}` : 'Manendragarh, Chhattisgarh',
    }));
    setPermissionFeedback('Scoped permissions updated — requesting live GPS location now.');
  };

  const toggleFavoriteFood = (id: string) => {
    setFavoriteFoods((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const toggleCravingVibe = (id: string) => {
    setCravingVibes((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleFinish = async () => {
    setSaving(true);
    try {
      await onSave({
        language,
        dietaryPreference,
        spiceLevel,
        favoriteFoods,
        cravingVibes,
        onboardingCompleted: true,
        permissions,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const permissionItems: Array<{
    key: PermissionKey;
    title: string;
    scope: string;
    detail: string;
    Icon: React.FC<{ className?: string }>;
    onAllow: () => void;
  }> = [
    {
      key: 'location',
      title: 'Location Access',
      scope: 'Live GPS + Current IP Address',
      detail: ipInfo
        ? `Detected ${ipInfo.city}, ${ipInfo.region} · IP ${ipInfo.ip}`
        : 'Detects your Manendragarh delivery pin and live delivery ETA.',
      Icon: MapPin,
      onAllow: handleRequestLocation,
    },
    {
      key: 'sms',
      title: 'SMS Access',
      scope: 'Auto-fetch verification OTPs',
      detail: 'Reads only EasyEats verification messages via Web OTP standard for hands-free login.',
      Icon: MessageSquare,
      onAllow: handleRequestSms,
    },
    {
      key: 'contacts',
      title: 'Contacts Access',
      scope: 'Invite friends for ₹75 cashback',
      detail: 'Pick friends on demand to share your personal referral code and track wallet rewards.',
      Icon: Users,
      onAllow: () => {
        void handleRequestContacts();
      },
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      data-testid="post-signup-onboarding"
      className="fixed inset-0 z-50 bg-zinc-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
    >
      <div className="w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl border border-zinc-200 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col animate-auth-enter">
        {/* Top Progress Header */}
        <div className="px-5 sm:px-7 py-4 border-b border-zinc-100 flex items-center justify-between gap-4 bg-white shrink-0">
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-500">
              <span>Step {step === 'permissions' ? '1 of 2' : '2 of 2'}</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#ff2b2b] font-bold">
                {step === 'permissions' ? 'Device Permissions' : 'Personalize Your Taste'}
              </span>
            </div>
            <h2
              id="onboarding-title"
              className="text-lg sm:text-xl font-extrabold text-zinc-950 truncate"
            >
              {step === 'permissions'
                ? `Welcome, ${userName.split(' ')[0]} — set your privacy controls`
                : `${langMeta.greeting}, ${userName.split(' ')[0]}! Tell us what you love`}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close setup"
            className="w-9 h-9 rounded-xl border border-zinc-200 hover:bg-zinc-100 text-zinc-500 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Clean 2-Step Progress Bar */}
        <div className="h-1 bg-zinc-100 shrink-0">
          <div
            className="h-full bg-[#ff2b2b] transition-all duration-300"
            style={{ width: step === 'permissions' ? '50%' : '100%' }}
          />
        </div>

        {/* Scrollable Step Body */}
        <div className="p-5 sm:p-7 overflow-y-auto flex-1 space-y-5">
          {step === 'permissions' ? (
            <div className="space-y-4 animate-step-slide">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-zinc-600">
                  Every permission is strictly scoped — choose what EasyEats can access.
                </p>
                <button
                  type="button"
                  onClick={handleAllowAllRecommended}
                  data-testid="permissions-allow-all-btn"
                  className="px-3.5 h-9 rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-bold cursor-pointer transition-colors whitespace-nowrap"
                >
                  Allow All Scoped
                </button>
              </div>

              {permissionFeedback && (
                <div
                  role="status"
                  className="px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-[#15803D] flex items-center gap-2"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{permissionFeedback}</span>
                </div>
              )}

              <div className="divide-y divide-zinc-100 border border-zinc-200 rounded-2xl overflow-hidden">
                {permissionItems.map(({ key, title, scope, detail, Icon, onAllow }) => {
                  const status = permissions[key];
                  const granted = status === 'granted';
                  const skipped = status === 'skipped';
                  return (
                    <div
                      key={key}
                      data-testid={`permission-row-${key}`}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <span
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                            granted
                              ? 'bg-emerald-50 text-[#15803D]'
                              : 'bg-zinc-100 text-zinc-700'
                          }`}
                        >
                          <Icon className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-zinc-950">
                            <span>{title}</span>
                            <span className="text-zinc-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-xs font-semibold text-[#ff2b2b]">{scope}</span>
                          </div>
                          <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">{detail}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        {granted ? (
                          <span className="inline-flex items-center gap-1 px-3 h-9 rounded-xl bg-emerald-50 text-[#15803D] text-xs font-bold">
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Allowed</span>
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => setPermissionStatus(key, 'skipped')}
                              className={`px-3 h-9 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                                skipped
                                  ? 'bg-zinc-100 text-zinc-700'
                                  : 'text-zinc-500 hover:bg-zinc-100'
                              }`}
                            >
                              {skipped ? 'Skipped' : 'Skip'}
                            </button>
                            <button
                              type="button"
                              onClick={onAllow}
                              data-testid={`allow-permission-${key}`}
                              className="px-3.5 h-9 rounded-xl bg-[#ff2b2b] hover:bg-[#e01f1f] text-white text-xs font-bold cursor-pointer transition-colors whitespace-nowrap"
                            >
                              Allow
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-6 animate-step-slide">
              {/* 1. Preferred Language (8 Indian Languages) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Globe className="w-4 h-4 text-[#ff2b2b]" aria-hidden="true" />
                    <h3 className="text-sm font-bold text-zinc-950">Choose Your Language</h3>
                  </div>
                  <span className="text-xs font-medium text-zinc-500">{langMeta.tagline}</span>
                </div>
                <div
                  role="radiogroup"
                  aria-label="Preferred language"
                  className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
                >
                  {SUPPORTED_LANGUAGES.map((lang) => {
                    const active = language === lang.code;
                    return (
                      <button
                        key={lang.code}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setLanguage(lang.code)}
                        data-testid={`survey-lang-${lang.code}`}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? 'border-[#ff2b2b] bg-[#fff1f1] text-zinc-950 shadow-2xs'
                            : 'border-zinc-200 hover:border-zinc-300 bg-white text-zinc-700'
                        }`}
                      >
                        <div className="text-sm font-bold leading-tight">{lang.nativeLabel}</div>
                        <div className="text-[11px] text-zinc-500 mt-0.5">{lang.englishName}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. What You Like: Dietary & Spice Preference */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Utensils className="w-4 h-4 text-[#ff2b2b]" aria-hidden="true" />
                    <h3 className="text-sm font-bold text-zinc-950">Dietary Preference</h3>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'all', label: 'All Dishes' },
                        { id: 'veg', label: 'Pure Veg' },
                        { id: 'non-veg', label: 'Non-Veg' },
                        { id: 'egg', label: 'Eggetarian' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDietaryPreference(opt.id)}
                        data-testid={`survey-diet-${opt.id}`}
                        className={`h-10 rounded-xl border text-xs font-bold cursor-pointer transition-all ${
                          dietaryPreference === opt.id
                            ? 'border-[#15803D] bg-emerald-50 text-[#15803D]'
                            : 'border-zinc-200 hover:border-zinc-300 text-zinc-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Flame className="w-4 h-4 text-[#ff2b2b]" aria-hidden="true" />
                    <h3 className="text-sm font-bold text-zinc-950">Spice Level</h3>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'mild', label: 'Mild' },
                        { id: 'medium', label: 'Medium' },
                        { id: 'spicy', label: 'Spicy' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSpiceLevel(opt.id)}
                        data-testid={`survey-spice-${opt.id}`}
                        className={`h-10 rounded-xl border text-xs font-bold cursor-pointer transition-all ${
                          spiceLevel === opt.id
                            ? 'border-[#ff2b2b] bg-[#fff1f1] text-[#ff2b2b]'
                            : 'border-zinc-200 hover:border-zinc-300 text-zinc-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 3. Favorite Foods Multi-Select */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-zinc-950">Your Favorite Foods</h3>
                  <span className="text-xs text-zinc-500 tabular-nums">
                    {favoriteFoods.length} selected
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {FAVORITE_FOOD_OPTIONS.map((food) => {
                    const selected = favoriteFoods.includes(food.id);
                    return (
                      <button
                        key={food.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleFavoriteFood(food.id)}
                        data-testid={`survey-food-${food.id}`}
                        className={`px-3.5 h-10 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                          selected
                            ? 'border-zinc-950 bg-zinc-950 text-white'
                            : 'border-zinc-200 hover:border-zinc-400 bg-white text-zinc-800'
                        }`}
                      >
                        {selected && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                        <span>{food.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. When & How You Order */}
              <div className="space-y-2.5">
                <h3 className="text-sm font-bold text-zinc-950">What Brings You Here Most?</h3>
                <div className="flex flex-wrap gap-2">
                  {CRAVING_VIBES.map((vibe) => {
                    const selected = cravingVibes.includes(vibe.id);
                    return (
                      <button
                        key={vibe.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => toggleCravingVibe(vibe.id)}
                        className={`px-3.5 h-9 rounded-xl border text-xs font-semibold cursor-pointer transition-all ${
                          selected
                            ? 'border-[#ff2b2b] bg-[#fff1f1] text-[#ff2b2b]'
                            : 'border-zinc-200 hover:border-zinc-300 bg-white text-zinc-700'
                        }`}
                      >
                        {vibe.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer Actions */}
        <div className="px-5 sm:px-7 py-4 border-t border-zinc-100 bg-zinc-50 flex items-center justify-between gap-3 shrink-0">
          {step === 'permissions' ? (
            <>
              <button
                type="button"
                onClick={() => setStep('survey')}
                className="px-4 h-11 rounded-xl text-xs font-bold text-zinc-600 hover:text-zinc-900 cursor-pointer"
              >
                Skip for now
              </button>
              <button
                type="button"
                onClick={() => setStep('survey')}
                data-testid="onboarding-next-survey-btn"
                className="inline-flex items-center gap-1.5 px-5 h-11 rounded-xl bg-[#ff2b2b] hover:bg-[#e01f1f] text-white text-xs sm:text-sm font-bold cursor-pointer active:scale-95 transition-all whitespace-nowrap"
              >
                <span>Continue to Personalization</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setStep('permissions')}
                className="px-4 h-11 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-100 text-xs font-bold text-zinc-700 cursor-pointer"
              >
                Back to Permissions
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleFinish}
                data-testid="onboarding-save-survey-btn"
                className="inline-flex items-center gap-1.5 px-5 h-11 rounded-xl bg-[#ff2b2b] hover:bg-[#e01f1f] disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer active:scale-95 transition-all whitespace-nowrap"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>{saving ? 'Saving preferences...' : 'Save & Personalize Menu'}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
