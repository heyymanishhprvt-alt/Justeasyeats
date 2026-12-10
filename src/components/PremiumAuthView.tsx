import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Gift,
  Loader2,
  Lock,
  Mail,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  PhoneCall,
  Smartphone,
  User,
} from 'lucide-react';
import { EasyEatsLogo } from './EasyEatsLogo';
import { api, type DetectedIpLocation, type SendPhoneCodeResponse } from '../lib/api';
import {
  signInWithEmailFirebase,
  signInWithGoogleFirebase,
  signUpWithEmailFirebase,
  type FirebaseAuthUserSummary,
} from '../lib/firebase';
import { normalizeReferralCode, validateReferralCodeFormat } from '../shared/referralRules';

export interface PremiumAuthViewProps {
  initialReferralCode?: string;
  onBackToMenu: () => void;
  onOpenLegalModal: (section?: 'terms' | 'privacy' | 'cookies' | 'refunds') => void;
  onLogin: (phone: string, password: string) => Promise<void>;
  onSignup: (payload: {
    name: string;
    phone: string;
    email?: string;
    password: string;
    referralCode?: string;
    acceptedTerms?: boolean;
    promotionalConsent?: boolean;
  }) => Promise<void>;
  onSendPhoneCode: (payload: {
    phone: string;
    channel: 'SMS' | 'WHATSAPP' | 'VOICE_CALL';
  }) => Promise<SendPhoneCodeResponse>;
  onVerifyPhoneCode: (payload: {
    phone: string;
    code: string;
    name?: string;
    email?: string;
    referralCode?: string;
    acceptedTerms: boolean;
    promotionalConsent?: boolean;
  }) => Promise<void>;
  onFirebaseGoogleLogin: (payload: {
    idToken: string;
    referralCode?: string;
    acceptedTerms?: boolean;
    promotionalConsent?: boolean;
    firebaseUser?: FirebaseAuthUserSummary;
  }) => Promise<void>;
  onFirebaseEmailAuth?: (payload: {
    user: FirebaseAuthUserSummary;
    isNewAccount: boolean;
    referralCode?: string;
    promotionalConsent?: boolean;
  }) => Promise<void>;
}

function formatFirebaseAuthError(err: unknown, fallback: string): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: string }).code ?? '')
      : '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Incorrect email or password. Please check your details and try again.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account already exists with this email. Switch to Sign In instead.';
  }
  if (code === 'auth/weak-password') {
    return 'Password should be at least 6 characters long.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is not enabled yet in Firebase Console. Use Google Sign-In or enable Email/Password in Firebase Auth.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Google sign-in popup was closed. Please try again.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

const ROTATING_TAGLINES = [
  'Fresh. Fast. EasyEats.',
  'Quality delivered daily',
  "Let's Crave It, EasyEats It",
  'Hot from Manendragarh Kitchens',
] as const;

const GoogleMark: React.FC = () => (
  <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
    />
  </svg>
);

export const PremiumAuthView: React.FC<PremiumAuthViewProps> = ({
  initialReferralCode = '',
  onBackToMenu,
  onOpenLegalModal,
  onLogin,
  onSignup,
  onSendPhoneCode,
  onVerifyPhoneCode,
  onFirebaseGoogleLogin,
  onFirebaseEmailAuth,
}) => {
  const [step, setStep] = useState<'entry' | 'verify-otp'>('entry');
  const [authMethod, setAuthMethod] = useState<'email' | 'otp' | 'password'>('email');
  const [emailMode, setEmailMode] = useState<'signin' | 'signup'>('signin');
  const [passwordMode, setPasswordMode] = useState<'signup' | 'signin'>('signup');
  const [otpChannel, setOtpChannel] = useState<'SMS' | 'VOICE_CALL' | 'WHATSAPP'>('SMS');
  const [taglineIdx, setTaglineIdx] = useState(0);

  // Form fields
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode, setReferralCode] = useState(
    initialReferralCode ? normalizeReferralCode(initialReferralCode) : '',
  );
  const [showOptionalExtras, setShowOptionalExtras] = useState(Boolean(initialReferralCode));
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [optInPromo, setOptInPromo] = useState(false);

  // Delivery / OTP / Call states
  const [codeSentMeta, setCodeSentMeta] = useState<SendPhoneCodeResponse | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [autoFetchingOtp, setAutoFetchingOtp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Auto-fetched location (IP + live GPS upgrade)
  const [ipLoc, setIpLoc] = useState<DetectedIpLocation | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'fetching' | 'locked' | 'denied'>('idle');
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number } | null>(null);

  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const webOtpAbortRef = useRef<AbortController | null>(null);

  // Cycle changing taglines smoothly every 2.8 seconds
  useEffect(() => {
    const timer = window.setInterval(() => {
      setTaglineIdx((prev) => (prev + 1) % ROTATING_TAGLINES.length);
    }, 2800);
    return () => window.clearInterval(timer);
  }, []);

  // Auto-fetch current IP location on mount
  useEffect(() => {
    let mounted = true;
    api
      .detectIpLocation()
      .then((loc) => {
        if (mounted) setIpLoc(loc);
      })
      .catch(() => {
        /* ignore non-fatal IP location fallback */
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    return () => {
      webOtpAbortRef.current?.abort();
    };
  }, []);

  const otpString = otpDigits.join('');
  const normalizedPhoneDigits = phone.replace(/\D/g, '').slice(-10);

  const fillOtpCode = (rawCode: string) => {
    const clean = rawCode.replace(/\D/g, '').slice(0, 6);
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < clean.length; i += 1) {
      next[i] = clean[i];
    }
    setOtpDigits(next);
    if (clean.length < 6) {
      otpRefs.current[clean.length]?.focus();
    } else {
      otpRefs.current[5]?.focus();
    }
  };

  const startWebSmsAutofill = () => {
    if (typeof window === 'undefined' || !('OTPCredential' in window) || !navigator.credentials) {
      return;
    }
    webOtpAbortRef.current?.abort();
    const ac = new AbortController();
    webOtpAbortRef.current = ac;
    setAutoFetchingOtp(true);
    (
      navigator.credentials.get as (opts: Record<string, unknown>) => Promise<{ code?: string } | null>
    )({
      otp: { transport: ['sms'] },
      signal: ac.signal,
    })
      .then((cred) => {
        if (cred?.code) {
          fillOtpCode(cred.code);
        }
      })
      .catch(() => {
        /* dismissed or unsupported */
      })
      .finally(() => {
        setAutoFetchingOtp(false);
      });
  };

  const handleFetchLiveGps = () => {
    if (!('geolocation' in navigator)) {
      setGpsStatus('denied');
      return;
    }
    setGpsStatus('fetching');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsCoords({
          lat: Number(pos.coords.latitude.toFixed(4)),
          lng: Number(pos.coords.longitude.toFixed(4)),
        });
        setGpsStatus('locked');
      },
      () => {
        setGpsStatus('denied');
      },
      { timeout: 4500 },
    );
  };

  const handleRequestOtp = async (channelOverride?: 'SMS' | 'VOICE_CALL' | 'WHATSAPP') => {
    const targetChannel = channelOverride ?? otpChannel;
    setError(null);
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) {
      setError('Enter a valid 10-digit mobile number.');
      return;
    }
    if (referralCode.trim()) {
      const check = validateReferralCodeFormat(referralCode);
      if (!check.valid) {
        setError(check.error ?? 'Invalid referral code format.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = await onSendPhoneCode({ phone, channel: targetChannel });
      setOtpChannel(targetChannel);
      setCodeSentMeta(res);
      setResendCooldown(res.resendAfterSec || 30);
      setStep('verify-otp');
      setOtpDigits(['', '', '', '', '', '']);
      if (targetChannel === 'SMS') {
        startWebSmsAutofill();
      }
      window.setTimeout(() => otpRefs.current[0]?.focus(), 140);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send verification code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^\d{6}$/.test(otpString)) {
      setError('Please enter all 6 digits of your verification code.');
      return;
    }
    if (!acceptedTerms) {
      setError('Please agree to the Terms & Conditions and Privacy Policy to continue.');
      return;
    }
    setSubmitting(true);
    try {
      await onVerifyPhoneCode({
        phone,
        code: otpString,
        name: name.trim() || undefined,
        email: email.trim() || undefined,
        referralCode: referralCode.trim() ? normalizeReferralCode(referralCode) : undefined,
        acceptedTerms,
        promotionalConsent: optInPromo,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify code. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) {
      setError('Enter a valid 10-digit mobile number.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (passwordMode === 'signup') {
      if (name.trim().length < 2) {
        setError('Please enter your full name.');
        return;
      }
      if (!acceptedTerms) {
        setError('Please agree to the Terms & Conditions and Privacy Policy first.');
        return;
      }
      if (referralCode.trim()) {
        const check = validateReferralCodeFormat(referralCode);
        if (!check.valid) {
          setError(check.error ?? 'Invalid referral code format.');
          return;
        }
      }
    }

    setSubmitting(true);
    try {
      if (passwordMode === 'signin') {
        await onLogin(phone, password);
      } else {
        await onSignup({
          name: name.trim(),
          phone,
          email: email.trim() || undefined,
          password,
          referralCode: referralCode.trim() ? normalizeReferralCode(referralCode) : undefined,
          acceptedTerms,
          promotionalConsent: optInPromo,
        });
      }
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (emailMode === 'signup') {
      if (name.trim().length < 2) {
        setError('Please enter your full name.');
        return;
      }
      if (!acceptedTerms) {
        setError('Please agree to the Terms & Conditions and Privacy Policy first.');
        return;
      }
      if (referralCode.trim()) {
        const check = validateReferralCodeFormat(referralCode);
        if (!check.valid) {
          setError(check.error ?? 'Invalid referral code format.');
          return;
        }
      }
    }

    setSubmitting(true);
    try {
      const fbUser =
        emailMode === 'signin'
          ? await signInWithEmailFirebase(trimmedEmail, password)
          : await signUpWithEmailFirebase({
              name: name.trim(),
              email: trimmedEmail,
              phone: phone.trim() || undefined,
              password,
            });
      if (onFirebaseEmailAuth) {
        await onFirebaseEmailAuth({
          user: fbUser,
          isNewAccount: emailMode === 'signup',
          referralCode: referralCode.trim() ? normalizeReferralCode(referralCode) : undefined,
          promotionalConsent: optInPromo,
        });
      }
      setPassword('');
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'Email authentication failed. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleAuth = async () => {
    setError(null);
    if (referralCode.trim()) {
      const check = validateReferralCodeFormat(referralCode);
      if (!check.valid) {
        setError(check.error ?? 'Invalid referral code format.');
        return;
      }
    }
    setGoogleBusy(true);
    try {
      const fbUser = await signInWithGoogleFirebase(phone.trim() || undefined);
      await onFirebaseGoogleLogin({
        idToken: fbUser.idToken,
        referralCode: referralCode.trim() ? normalizeReferralCode(referralCode) : undefined,
        acceptedTerms: true,
        promotionalConsent: optInPromo,
        firebaseUser: fbUser,
      });
    } catch (err) {
      setError(
        formatFirebaseAuthError(
          err,
          'Google sign-in popup was closed or blocked. Please allow popups or sign in with Email & Password.',
        ),
      );
    } finally {
      setGoogleBusy(false);
    }
  };

  return (
    <div
      data-testid="premium-auth-view"
      className="min-h-screen bg-white flex flex-col justify-between px-4 sm:px-6 py-3 sm:py-5"
    >
      {/* Top-Left Clean Back Arrow (matching reference) */}
      <div className="max-w-md w-full mx-auto flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            if (step === 'verify-otp') {
              setStep('entry');
              setError(null);
            } else {
              onBackToMenu();
            }
          }}
          data-testid="auth-back-to-menu-btn"
          aria-label={step === 'verify-otp' ? 'Back to phone entry' : 'Back to Menu'}
          className="w-9 h-9 -ml-1.5 rounded-full hover:bg-zinc-100 text-zinc-800 flex items-center justify-center transition-colors cursor-pointer active:scale-95"
        >
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
        </button>

        {/* Subtle Auto-Detected Location Readout */}
        <button
          type="button"
          onClick={handleFetchLiveGps}
          data-testid="auth-detect-gps-btn"
          title="Tap to lock live GPS coordinates"
          className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 hover:text-zinc-900 transition-colors cursor-pointer"
        >
          {gpsStatus === 'fetching' ? (
            <Loader2 className="w-3.5 h-3.5 text-[#ff2b2b] animate-spin" aria-hidden="true" />
          ) : gpsStatus === 'locked' ? (
            <Navigation className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
          ) : (
            <MapPin className="w-3.5 h-3.5 text-[#ff2b2b]" aria-hidden="true" />
          )}
          <span className="truncate max-w-[190px]">
            {gpsStatus === 'locked' && gpsCoords
              ? `Live GPS · ${gpsCoords.lat}, ${gpsCoords.lng}`
              : ipLoc
                ? `${ipLoc.city} · IP ${ipLoc.ip}`
                : 'Manendragarh'}
          </span>
        </button>
      </div>

      {/* Main Centered Auth Stage */}
      <div className="max-w-[410px] w-full mx-auto my-auto py-2 sm:py-3 flex flex-col items-center animate-auth-enter">
        {step === 'entry' ? (
          <>
            {/* 1. Centered Logo */}
            <div className="mb-1.5">
              <EasyEatsLogo variant="stacked-light" className="w-14 h-14 sm:w-16 sm:h-16" />
            </div>

            {/* 2. Welcome Heading & Tagline */}
            <div className="text-center space-y-1 mb-1.5">
              <h1 className="text-[26px] sm:text-[30px] font-extrabold tracking-tight text-zinc-950 leading-tight">
                Welcome to <span className="text-[#ff2b2b]">EasyEats</span>
              </h1>
              <p className="text-[13px] sm:text-sm font-medium text-zinc-600">
                Fresh Food delivered in{' '}
                <span className="font-bold text-[#ff2b2b]">15 minutes</span>
              </p>
            </div>

            {/* 3. Animated Changing Taglines */}
            <div
              className="h-6 flex items-center justify-center overflow-hidden mb-3.5"
              aria-live="polite"
            >
              <p
                key={taglineIdx}
                data-testid="auth-rotating-tagline"
                className="text-sm font-bold text-[#ff2b2b] animate-tagline-swap text-center"
              >
                {ROTATING_TAGLINES[taglineIdx]}
              </p>
            </div>

            {/* 4. Clean Elevated White Auth Card */}
            <div className="w-full bg-white rounded-[26px] border border-zinc-100 shadow-[0_12px_40px_-10px_rgba(15,23,42,0.09)] p-5 sm:p-6 space-y-3.5 animate-step-slide">
              <div className="text-center space-y-1">
                <h2 className="text-xl font-extrabold text-zinc-950 tracking-tight">
                  {authMethod === 'email'
                    ? emailMode === 'signin'
                      ? 'Sign In'
                      : 'Create Account'
                    : authMethod === 'otp'
                      ? 'Enter Phone Number'
                      : passwordMode === 'signup'
                        ? 'Create Account'
                        : 'Sign In'}
                </h2>
                <p className="text-xs sm:text-[13px] text-zinc-500">
                  {authMethod === 'email'
                    ? emailMode === 'signin'
                      ? 'Sign in with Google or Email & Password'
                      : 'Create your Easy Eats customer account'
                    : authMethod === 'otp'
                      ? "We'll send you a verification code"
                      : 'Sign in with your mobile number & password'}
                </p>
              </div>

              {/* Google Firebase Auth Button */}
              <button
                type="button"
                disabled={googleBusy || submitting}
                onClick={handleGoogleAuth}
                data-testid="auth-google-firebase-btn"
                className="w-full h-12 rounded-2xl border border-zinc-200 hover:border-zinc-300 hover:bg-zinc-50 bg-white text-zinc-900 text-sm font-bold flex items-center justify-center gap-2.5 shadow-2xs transition-all cursor-pointer active:scale-[0.99] disabled:opacity-60"
              >
                {googleBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#ff2b2b]" aria-hidden="true" />
                ) : (
                  <GoogleMark />
                )}
                <span>{googleBusy ? 'Connecting Google...' : 'Continue with Google'}</span>
              </button>

              {/* Clean OR Divider */}
              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-zinc-200" />
                <span className="text-[11px] font-bold uppercase tracking-widest text-zinc-400">
                  OR
                </span>
                <div className="h-px flex-1 bg-zinc-200" />
              </div>

              {authMethod === 'email' ? (
                <form
                  onSubmit={handleEmailAuthSubmit}
                  data-testid="auth-firebase-email-form"
                  className="space-y-3"
                >
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-zinc-100/90">
                    <button
                      type="button"
                      onClick={() => {
                        setEmailMode('signin');
                        setError(null);
                      }}
                      data-testid="auth-email-mode-signin"
                      className={`h-9 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        emailMode === 'signin'
                          ? 'bg-white text-[#ff2b2b] shadow-2xs'
                          : 'text-zinc-600 hover:text-zinc-900'
                      }`}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEmailMode('signup');
                        setError(null);
                      }}
                      data-testid="auth-email-mode-signup"
                      className={`h-9 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        emailMode === 'signup'
                          ? 'bg-white text-[#ff2b2b] shadow-2xs'
                          : 'text-zinc-600 hover:text-zinc-900'
                      }`}
                    >
                      Create Account
                    </button>
                  </div>

                  {emailMode === 'signup' && (
                    <>
                      <div className="relative">
                        <User
                          className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          type="text"
                          autoComplete="name"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Full Name"
                          aria-label="Full Name"
                          data-testid="auth-email-name-input"
                          className="w-full h-11 pl-11 pr-4 rounded-2xl border border-zinc-200 bg-zinc-50/40 focus:bg-white text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-[#ff2b2b] focus:outline-none transition-colors"
                        />
                      </div>
                      <div className="relative">
                        <Phone
                          className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          type="tel"
                          inputMode="numeric"
                          autoComplete="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="Mobile number (for delivery updates)"
                          aria-label="Mobile number"
                          data-testid="auth-email-phone-input"
                          className="w-full h-11 pl-11 pr-4 rounded-2xl border border-zinc-200 bg-zinc-50/40 focus:bg-white text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-[#ff2b2b] focus:outline-none transition-colors"
                        />
                      </div>
                    </>
                  )}

                  <div className="relative">
                    <Mail
                      className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email address"
                      aria-label="Email address"
                      data-testid="auth-email-input"
                      className="w-full h-12 pl-11 pr-4 rounded-2xl border border-zinc-200 bg-zinc-50/40 focus:bg-white text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-[#ff2b2b] focus:outline-none transition-colors"
                    />
                  </div>

                  <div className="relative">
                    <Lock
                      className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="password"
                      autoComplete={emailMode === 'signin' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password (min 6 characters)"
                      aria-label="Password"
                      data-testid="auth-email-password-input"
                      className="w-full h-12 pl-11 pr-4 rounded-2xl border border-zinc-200 bg-zinc-50/40 focus:bg-white text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-[#ff2b2b] focus:outline-none transition-colors"
                    />
                  </div>

                  {emailMode === 'signup' && (
                    <label className="flex items-start gap-2.5 text-xs text-zinc-600 cursor-pointer pt-0.5">
                      <input
                        type="checkbox"
                        checked={acceptedTerms}
                        onChange={(e) => setAcceptedTerms(e.target.checked)}
                        data-testid="auth-email-accept-terms"
                        className="mt-0.5 accent-[#ff2b2b] w-4 h-4 shrink-0"
                      />
                      <span>
                        I agree to the{' '}
                        <button
                          type="button"
                          onClick={() => onOpenLegalModal('terms')}
                          className="font-bold text-[#ff2b2b] underline cursor-pointer"
                        >
                          Terms
                        </button>{' '}
                        &amp;{' '}
                        <button
                          type="button"
                          onClick={() => onOpenLegalModal('privacy')}
                          className="font-bold text-[#ff2b2b] underline cursor-pointer"
                        >
                          Privacy Policy
                        </button>
                        .
                      </span>
                    </label>
                  )}

                  {error && (
                    <p
                      role="alert"
                      className="text-xs font-semibold text-[#ff2b2b] text-center bg-[#fff1f1] rounded-xl px-3 py-2"
                    >
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || googleBusy}
                    data-testid="auth-email-submit-btn"
                    className="w-full h-[52px] rounded-2xl bg-[#ff2b2b] hover:bg-[#e01f1f] disabled:opacity-60 text-white text-[15px] font-bold flex items-center justify-center gap-2 shadow-[0_10px_24px_-6px_rgba(255,43,43,0.45)] cursor-pointer active:scale-[0.98] transition-all"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>{emailMode === 'signin' ? 'Signing in...' : 'Creating account...'}</span>
                      </>
                    ) : (
                      <>
                        <span>{emailMode === 'signin' ? 'Sign In with Email' : 'Create Account'}</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </>
                    )}
                  </button>
                </form>
              ) : authMethod === 'otp' ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleRequestOtp();
                  }}
                  className="space-y-3.5"
                >
                  {/* Name Field */}
                  <div className="relative">
                    <User
                      className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="auth-name-input"
                      type="text"
                      autoComplete="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Full Name (for new accounts)"
                      aria-label="Full Name"
                      className="w-full h-12 pl-11 pr-4 rounded-2xl border border-zinc-200 bg-zinc-50/40 focus:bg-white text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-[#ff2b2b] focus:outline-none transition-colors"
                    />
                  </div>

                  {/* Phone Number Field (matching screenshot styling) */}
                  <div className="relative">
                    <Phone
                      className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="auth-phone-input"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="9876543210"
                      aria-label="Phone Number"
                      data-testid="auth-phone-input"
                      className="w-full h-12 pl-11 pr-4 rounded-2xl border border-zinc-200 bg-zinc-50/40 focus:bg-white text-[15px] font-medium text-zinc-900 placeholder:text-zinc-400 tracking-wide focus:border-[#ff2b2b] focus:outline-none transition-colors"
                    />
                  </div>

                  {/* Optional Email & Referral Code Toggle */}
                  {!showOptionalExtras ? (
                    <div className="flex items-center justify-between px-1 text-xs">
                      <button
                        type="button"
                        onClick={() => setShowOptionalExtras(true)}
                        className="font-semibold text-zinc-500 hover:text-[#ff2b2b] transition-colors cursor-pointer"
                      >
                        + Add email or referral code (₹75)
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5 animate-step-slide">
                      <div className="relative">
                        <Mail
                          className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          id="auth-email-input"
                          type="email"
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="Email address (optional)"
                          aria-label="Email address"
                          className="w-full h-11 pl-11 pr-4 rounded-2xl border border-zinc-200 bg-zinc-50/40 focus:bg-white text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-[#ff2b2b] focus:outline-none transition-colors"
                        />
                      </div>
                      <div className="relative">
                        <Gift
                          className="w-4 h-4 text-[#ff2b2b] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                          aria-hidden="true"
                        />
                        <input
                          id="auth-referral-input"
                          type="text"
                          value={referralCode}
                          onChange={(e) => setReferralCode(normalizeReferralCode(e.target.value))}
                          placeholder="Referral code (optional · ₹75 wallet)"
                          aria-label="Referral code"
                          data-testid="auth-referral-input"
                          className="w-full h-11 pl-11 pr-4 rounded-2xl border border-zinc-200 bg-zinc-50/40 focus:bg-white text-xs font-mono uppercase tracking-wider text-zinc-900 placeholder:font-sans placeholder:normal-case placeholder:tracking-normal placeholder:text-zinc-400 focus:border-[#ff2b2b] focus:outline-none transition-colors"
                        />
                      </div>
                    </div>
                  )}

                  {/* Clean Compact Delivery Channel Selector: SMS · Call (Telegram-style) · WhatsApp */}
                  <div
                    role="radiogroup"
                    aria-label="OTP verification method"
                    className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-zinc-100/90"
                  >
                    {(
                      [
                        { id: 'SMS', label: 'SMS OTP', Icon: Smartphone },
                        { id: 'VOICE_CALL', label: 'Voice Call', Icon: PhoneCall },
                        { id: 'WHATSAPP', label: 'WhatsApp', Icon: MessageCircle },
                      ] as const
                    ).map(({ id, label, Icon }) => {
                      const active = otpChannel === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-testid={`auth-channel-${id.toLowerCase()}`}
                          onClick={() => setOtpChannel(id)}
                          className={`h-9 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                            active
                              ? 'bg-white text-[#ff2b2b] shadow-2xs'
                              : 'text-zinc-600 hover:text-zinc-900'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {error && (
                    <p
                      role="alert"
                      className="text-xs font-semibold text-[#ff2b2b] text-center bg-[#fff1f1] rounded-xl px-3 py-2"
                    >
                      {error}
                    </p>
                  )}

                  {/* Primary Coral-Rose CTA matching Screenshot */}
                  <button
                    type="submit"
                    disabled={submitting}
                    data-testid="auth-send-otp-btn"
                    className="w-full h-[52px] rounded-2xl bg-[#ff2b2b] hover:bg-[#e01f1f] disabled:opacity-60 text-white text-[15px] font-bold flex items-center justify-center gap-2 shadow-[0_10px_24px_-6px_rgba(255,43,43,0.45)] cursor-pointer active:scale-[0.98] transition-all"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>
                          {otpChannel === 'VOICE_CALL' ? 'Placing Call...' : 'Sending OTP...'}
                        </span>
                      </>
                    ) : (
                      <>
                        <span>
                          {otpChannel === 'VOICE_CALL' ? 'Call with OTP' : 'Send OTP'}
                        </span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </>
                    )}
                  </button>
                </form>
              ) : (
                <form onSubmit={handlePasswordSubmit} className="space-y-3">
                  <div className="flex items-center justify-center gap-4 text-xs pb-1">
                    <button
                      type="button"
                      onClick={() => setPasswordMode('signup')}
                      className={`font-bold cursor-pointer ${
                        passwordMode === 'signup' ? 'text-[#ff2b2b] underline' : 'text-zinc-500'
                      }`}
                    >
                      New Account
                    </button>
                    <span className="text-zinc-300" aria-hidden="true">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() => setPasswordMode('signin')}
                      className={`font-bold cursor-pointer ${
                        passwordMode === 'signin' ? 'text-[#ff2b2b] underline' : 'text-zinc-500'
                      }`}
                    >
                      Existing Account
                    </button>
                  </div>

                  {passwordMode === 'signup' && (
                    <div className="relative">
                      <User className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Full Name"
                        className="w-full h-11 pl-11 pr-4 rounded-2xl border border-zinc-200 text-sm focus:border-[#ff2b2b] focus:outline-none"
                      />
                    </div>
                  )}

                  <div className="relative">
                    <Phone className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="10-digit mobile number"
                      className="w-full h-11 pl-11 pr-4 rounded-2xl border border-zinc-200 text-sm focus:border-[#ff2b2b] focus:outline-none"
                    />
                  </div>

                  <div className="relative">
                    <Lock className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password (min 6 chars)"
                      className="w-full h-11 pl-11 pr-4 rounded-2xl border border-zinc-200 text-sm focus:border-[#ff2b2b] focus:outline-none"
                    />
                  </div>

                  {passwordMode === 'signup' && (
                    <label className="flex items-start gap-2.5 text-xs text-zinc-600 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={acceptedTerms}
                        onChange={(e) => setAcceptedTerms(e.target.checked)}
                        className="mt-0.5 accent-[#ff2b2b] w-4 h-4 shrink-0"
                      />
                      <span>
                        I agree to the{' '}
                        <button
                          type="button"
                          onClick={() => onOpenLegalModal('terms')}
                          className="font-bold text-[#ff2b2b] underline cursor-pointer"
                        >
                          Terms
                        </button>{' '}
                        &amp;{' '}
                        <button
                          type="button"
                          onClick={() => onOpenLegalModal('privacy')}
                          className="font-bold text-[#ff2b2b] underline cursor-pointer"
                        >
                          Privacy Policy
                        </button>
                        .
                      </span>
                    </label>
                  )}

                  {error && (
                    <p role="alert" className="text-xs font-semibold text-[#ff2b2b] text-center">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-[50px] rounded-2xl bg-[#ff2b2b] hover:bg-[#e01f1f] disabled:opacity-60 text-white text-sm font-bold shadow-[0_10px_24px_-6px_rgba(255,43,43,0.4)] cursor-pointer active:scale-[0.98] transition-all"
                  >
                    {submitting
                      ? 'Please wait...'
                      : passwordMode === 'signup'
                        ? 'Sign Up'
                        : 'Sign In'}
                  </button>
                </form>
              )}

              <div className="flex items-center justify-center gap-3 pt-1 text-xs">
                {authMethod !== 'email' && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMethod('email');
                      setError(null);
                    }}
                    className="font-semibold text-zinc-500 hover:text-zinc-900 cursor-pointer"
                  >
                    Use Email &amp; Password
                  </button>
                )}
                {authMethod !== 'otp' && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMethod('otp');
                      setError(null);
                    }}
                    className="font-semibold text-zinc-500 hover:text-zinc-900 cursor-pointer"
                  >
                    Use Phone OTP
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          /* STEP 2: VERIFY OTP (matching Screenshot 2 exactly!) */
          <div className="w-full flex flex-col items-center animate-step-slide">
            <div className="text-center space-y-1.5 mb-7">
              <h1 className="text-[28px] sm:text-[32px] font-extrabold tracking-tight text-zinc-950">
                Verify <span className="text-[#ff2b2b]">OTP</span>
              </h1>
              <p className="text-sm text-zinc-500">
                {codeSentMeta?.channel === 'VOICE_CALL'
                  ? 'Enter the code spoken on your verification call'
                  : 'Enter the code sent to your phone'}
              </p>
            </div>

            <form
              onSubmit={handleVerifyOtpSubmit}
              className="w-full bg-white rounded-[28px] border border-zinc-100 shadow-[0_12px_40px_-10px_rgba(15,23,42,0.09)] p-6 sm:p-7 space-y-5"
            >
              <div className="text-center space-y-1.5">
                <h2 className="text-xl font-extrabold text-zinc-950">Enter Verification Code</h2>
                <p className="text-xs text-zinc-500">Code sent to</p>
                <p className="text-sm font-extrabold text-zinc-950 font-mono">
                  +91{normalizedPhoneDigits}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setStep('entry');
                    setError(null);
                  }}
                  className="text-xs font-bold text-[#ff2b2b] hover:underline cursor-pointer"
                >
                  Change Number
                </button>
              </div>

              {/* Telegram-Style Voice Call Banner (when VOICE_CALL selected) */}
              {codeSentMeta?.channel === 'VOICE_CALL' && (
                <div
                  data-testid="auth-voice-call-indicator"
                  className="px-3.5 py-2.5 rounded-2xl bg-[#fff1f1] border border-[#ff2b2b]/20 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-full bg-[#ff2b2b] text-white flex items-center justify-center shrink-0">
                      <PhoneCall className="w-3.5 h-3.5" aria-hidden="true" />
                    </span>
                    <div className="text-left min-w-0">
                      <div className="text-xs font-bold text-zinc-950 truncate">
                        Call from {codeSentMeta.callerHint ?? '+91-77140-XXXXX'}
                      </div>
                      <div className="text-[11px] text-zinc-600">
                        Auto-detecting code like Telegram
                      </div>
                    </div>
                  </div>
                  <div className="flex items-end gap-0.5 h-4 shrink-0" aria-hidden="true">
                    <span className="w-1 bg-[#ff2b2b] rounded-full animate-call-bar h-2.5" />
                    <span className="w-1 bg-[#ff2b2b] rounded-full animate-call-bar [animation-delay:150ms] h-4" />
                    <span className="w-1 bg-[#ff2b2b] rounded-full animate-call-bar [animation-delay:300ms] h-2" />
                  </div>
                </div>
              )}

              {/* Auto-fetch OTP status & 1-tap Auto-Fill when preview code is present */}
              {(autoFetchingOtp || codeSentMeta?.devPreviewCode) && (
                <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#15803D] font-medium">
                    {codeSentMeta?.devPreviewCode ? (
                      <>
                        Auto-detected OTP:{' '}
                        <strong className="font-mono" data-testid="auth-preview-otp">
                          {codeSentMeta.devPreviewCode}
                        </strong>
                      </>
                    ) : (
                      'Listening for SMS OTP...'
                    )}
                  </span>
                  {codeSentMeta?.devPreviewCode && (
                    <button
                      type="button"
                      onClick={() => fillOtpCode(codeSentMeta.devPreviewCode!)}
                      data-testid="auth-autofill-otp-btn"
                      className="px-2.5 h-7 rounded-lg bg-[#15803D] hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
                    >
                      Auto-fill
                    </button>
                  )}
                </div>
              )}

              {/* 6 Tall Rounded OTP Input Boxes (matching Screenshot 2) */}
              <div
                className="grid grid-cols-6 gap-2 sm:gap-2.5"
                onPaste={(e) => {
                  const text = e.clipboardData.getData('text');
                  if (/\d{4,6}/.test(text)) {
                    e.preventDefault();
                    fillOtpCode(text);
                  }
                }}
              >
                {otpDigits.map((digit, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      otpRefs.current[idx] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                    maxLength={1}
                    aria-label={`OTP digit ${idx + 1}`}
                    data-testid={`auth-otp-box-${idx}`}
                    value={digit}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, '').slice(-1);
                      const next = [...otpDigits];
                      next[idx] = val;
                      setOtpDigits(next);
                      if (val && idx < 5) {
                        otpRefs.current[idx + 1]?.focus();
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Backspace' && !otpDigits[idx] && idx > 0) {
                        otpRefs.current[idx - 1]?.focus();
                      }
                    }}
                    className={`h-13 sm:h-14 w-full rounded-2xl border-2 text-center text-lg font-extrabold font-mono transition-all focus:outline-none ${
                      digit
                        ? 'border-[#ff2b2b] bg-[#fff1f1]/40 text-zinc-950 animate-otp-fill'
                        : 'border-zinc-200 bg-white text-zinc-950 focus:border-[#ff2b2b]'
                    }`}
                  />
                ))}
              </div>

              {/* Terms & Optional Offers Checkboxes */}
              <div className="space-y-2 text-xs text-zinc-600 text-left">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    data-testid="auth-accept-terms"
                    className="mt-0.5 accent-[#ff2b2b] w-4 h-4 shrink-0"
                  />
                  <span>
                    I agree to the{' '}
                    <button
                      type="button"
                      onClick={() => onOpenLegalModal('terms')}
                      className="font-bold text-[#ff2b2b] underline cursor-pointer"
                    >
                      Terms &amp; Conditions
                    </button>{' '}
                    and{' '}
                    <button
                      type="button"
                      onClick={() => onOpenLegalModal('privacy')}
                      className="font-bold text-[#ff2b2b] underline cursor-pointer"
                    >
                      Privacy Policy
                    </button>
                    .
                  </span>
                </label>
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={optInPromo}
                    onChange={(e) => setOptInPromo(e.target.checked)}
                    className="mt-0.5 accent-[#15803D] w-4 h-4 shrink-0"
                  />
                  <span className="text-zinc-500">
                    Send me offers on WhatsApp &amp; SMS (Optional)
                  </span>
                </label>
              </div>

              {error && (
                <p
                  role="alert"
                  className="text-xs font-semibold text-[#ff2b2b] text-center bg-[#fff1f1] rounded-xl px-3 py-2"
                >
                  {error}
                </p>
              )}

              {/* Verify & Continue / Sign Up Button (soft pink when incomplete, rich coral when ready) */}
              <button
                type="submit"
                disabled={submitting || otpString.length < 6}
                data-testid="auth-verify-submit-btn"
                className={`w-full h-[52px] rounded-2xl text-white text-[15px] font-bold flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98] ${
                  otpString.length === 6 && !submitting
                    ? 'bg-[#ff2b2b] hover:bg-[#e01f1f] shadow-[0_10px_24px_-6px_rgba(255,43,43,0.45)]'
                    : 'bg-[#ff2b2b]/50 cursor-not-allowed'
                }`}
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Check className="w-4 h-4 stroke-[2.75]" aria-hidden="true" />
                )}
                <span>{submitting ? 'Verifying...' : 'Verify & Sign Up'}</span>
              </button>

              {/* Resend Countdown / Alternate Channel Switch */}
              <div className="text-center space-y-1.5 pt-1">
                <p className="text-xs text-zinc-500">Didn&apos;t receive the code?</p>
                {resendCooldown > 0 ? (
                  <p className="text-xs font-bold text-zinc-400 tabular-nums">
                    Resend in {resendCooldown}s
                  </p>
                ) : (
                  <div className="flex items-center justify-center gap-3 text-xs font-bold text-[#ff2b2b]">
                    <button
                      type="button"
                      onClick={() => void handleRequestOtp('SMS')}
                      className="hover:underline cursor-pointer"
                    >
                      Resend SMS
                    </button>
                    <span className="text-zinc-300" aria-hidden="true">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleRequestOtp('VOICE_CALL')}
                      className="hover:underline cursor-pointer"
                    >
                      Call Instead
                    </button>
                    <span className="text-zinc-300" aria-hidden="true">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleRequestOtp('WHATSAPP')}
                      className="hover:underline cursor-pointer"
                    >
                      WhatsApp
                    </button>
                  </div>
                )}
              </div>
            </form>
          </div>
        )}
      </div>

      {/* Centered Brand Footer (Made with ❤️ + EasyEats Logo) */}
      <footer
        data-testid="auth-brand-footer"
        className="max-w-[260px] w-full mx-auto pt-3 pb-1 flex flex-col items-center text-center space-y-1.5"
      >
        <p className="text-xs font-medium text-zinc-500">
          Made with <span aria-label="love" className="text-[#ff2b2b]">❤️</span> for you
        </p>
        <div className="w-full flex items-center gap-2.5 text-[10px] font-bold tracking-widest text-zinc-400">
          <span className="h-px flex-1 bg-zinc-200" />
          <span>V1.0.0</span>
          <span className="h-px flex-1 bg-zinc-200" />
        </div>
        <div className="flex items-center justify-center">
          <EasyEatsLogo variant="light" className="h-7 w-[112px]" />
        </div>
      </footer>
    </div>
  );
};
