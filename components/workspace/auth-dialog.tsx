'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Loader2,
  AlertCircle,
  Eye,
  EyeOff,
  CheckCircle2,
  ArrowLeft,
  ShieldCheck,
  Mail,
  Smartphone,
} from 'lucide-react';
import type {
  IdentifierChannel,
  OtpRequestResponse,
  OtpVerifyResponse,
} from '@/lib/types';

type AuthMode = 'login' | 'signup';
type SignupStep = 'contact' | 'otp' | 'password';

interface AuthDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLogin: (identifier: string, password: string) => Promise<void>;
  onRequestOtp: (identifier: string) => Promise<OtpRequestResponse>;
  onVerifyOtp: (identifier: string, otp: string) => Promise<OtpVerifyResponse>;
  onRegister: (verificationToken: string, password: string, name: string) => Promise<void>;
  initialMode?: AuthMode;
}

export function AuthDialog({
  open,
  onOpenChange,
  onLogin,
  onRequestOtp,
  onVerifyOtp,
  onRegister,
  initialMode = 'login',
}: AuthDialogProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [signupStep, setSignupStep] = useState<SignupStep>('contact');

  // Login state
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Signup state
  const [signupIdentifier, setSignupIdentifier] = useState('');
  const [canonicalIdentifier, setCanonicalIdentifier] = useState('');
  const [channel, setChannel] = useState<IdentifierChannel>('email');
  const [otpCode, setOtpCode] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [verificationToken, setVerificationToken] = useState('');
  const [signupName, setSignupName] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);

  // Shared UI state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Refs for focus management and WebOTP lifecycle
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const otpFormRef = useRef<HTMLFormElement>(null);
  const otpInputRef = useRef<HTMLInputElement>(null);
  const otpAbortRef = useRef<AbortController | null>(null);

  const stopSmsOtpListener = () => {
    if (otpAbortRef.current) {
      otpAbortRef.current.abort();
      otpAbortRef.current = null;
    }
  };

  const resetForm = () => {
    stopSmsOtpListener();
    setMode(initialMode);
    setSignupStep('contact');
    setLoginIdentifier('');
    setLoginPassword('');
    setShowLoginPassword(false);
    setSignupIdentifier('');
    setCanonicalIdentifier('');
    setChannel('email');
    setOtpCode('');
    setDevOtp(null);
    setResendCooldown(0);
    setVerificationToken('');
    setSignupName('');
    setSignupPassword('');
    setShowSignupPassword(false);
    setErrorMessage(null);
    setStatusMessage(null);
  };

  useEffect(() => {
    if (!open) {
      stopSmsOtpListener();
    }
  }, [open]);

  // Move focus to the step heading when transitioning steps in Create Account
  useEffect(() => {
    if (open && mode === 'signup') {
      const id = requestAnimationFrame(() => {
        stepHeadingRef.current?.focus();
      });
      return () => cancelAnimationFrame(id);
    }
  }, [open, mode, signupStep]);

  // Resend countdown timer
  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  // WebOTP API integration for SMS OTP step
  useEffect(() => {
    if (!open || mode !== 'signup' || signupStep !== 'otp') {
      stopSmsOtpListener();
      return;
    }

    if (typeof window === 'undefined' || !('OTPCredential' in window)) {
      return;
    }

    stopSmsOtpListener();
    const ac = new AbortController();
    otpAbortRef.current = ac;

    navigator.credentials
      .get({
        otp: { transport: ['sms'] },
        signal: ac.signal,
      } as CredentialRequestOptions)
      .then((credential) => {
        const otpCred = credential as (Credential & { code?: string }) | null;
        if (!otpCred?.code) return;
        setOtpCode(otpCred.code);
        if (otpInputRef.current) {
          otpInputRef.current.value = otpCred.code;
        }
        otpFormRef.current?.requestSubmit();
      })
      .catch((err: unknown) => {
        if (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') {
          return;
        }
      });

    return () => {
      ac.abort();
      if (otpAbortRef.current === ac) {
        otpAbortRef.current = null;
      }
    };
  }, [open, mode, signupStep]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) resetForm();
    onOpenChange(nextOpen);
  };

  const switchToSignup = () => {
    stopSmsOtpListener();
    setMode('signup');
    setSignupStep('contact');
    setErrorMessage(null);
    setStatusMessage(null);
  };

  const switchToLogin = () => {
    stopSmsOtpListener();
    setMode('login');
    setSignupStep('contact');
    setErrorMessage(null);
    setStatusMessage(null);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSubmitting(true);

    try {
      await onLogin(loginIdentifier, loginPassword);
      handleOpenChange(false);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSubmitting(true);

    try {
      const res = await onRequestOtp(signupIdentifier);
      setCanonicalIdentifier(res.identifier);
      setChannel(res.channel);
      setDevOtp(res.devOtp ?? null);
      setOtpCode('');
      setResendCooldown(res.resendAfterSeconds || 30);
      setSignupStep('otp');
      setStatusMessage(
        res.channel === 'phone'
          ? `Verification code sent to ${res.identifier}`
          : `Verification code sent to ${res.identifier}`
      );
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to send verification code');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isSubmitting) return;
    stopSmsOtpListener();
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSubmitting(true);

    try {
      const res = await onRequestOtp(canonicalIdentifier || signupIdentifier);
      setDevOtp(res.devOtp ?? null);
      setOtpCode('');
      setResendCooldown(res.resendAfterSeconds || 30);
      setStatusMessage('A new 6-digit code has been sent.');

      // Re-arm WebOTP listener after resend
      if (typeof window !== 'undefined' && 'OTPCredential' in window) {
        const ac = new AbortController();
        otpAbortRef.current = ac;
        navigator.credentials
          .get({
            otp: { transport: ['sms'] },
            signal: ac.signal,
          } as CredentialRequestOptions)
          .then((credential) => {
            const otpCred = credential as (Credential & { code?: string }) | null;
            if (!otpCred?.code) return;
            setOtpCode(otpCred.code);
            if (otpInputRef.current) {
              otpInputRef.current.value = otpCred.code;
            }
            otpFormRef.current?.requestSubmit();
          })
          .catch(() => {});
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not resend code');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    stopSmsOtpListener();
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSubmitting(true);

    try {
      const res = await onVerifyOtp(canonicalIdentifier || signupIdentifier, otpCode.trim());
      setVerificationToken(res.verificationToken);
      setSignupStep('password');
      setStatusMessage(null);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Invalid verification code');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCompleteSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSubmitting(true);

    try {
      await onRegister(verificationToken, signupPassword, signupName);
      handleOpenChange(false);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not create account');
    } finally {
      setIsSubmitting(false);
    }
  };

  const signupStepIndex = signupStep === 'contact' ? 1 : signupStep === 'otp' ? 2 : 3;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[430px] p-0 overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl rounded-2xl">
        <div className="p-6 pb-5">
          {/* Brand Header */}
          <DialogHeader className="space-y-1.5 text-center sm:text-center">
            <div className="size-10 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center text-white font-black text-base mx-auto mb-1 shadow-md shadow-indigo-500/20">
              C
            </div>

            {mode === 'login' ? (
              <>
                <DialogTitle className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Sign in
                </DialogTitle>
                <DialogDescription className="text-sm text-slate-500 dark:text-slate-400">
                  Use your Converge Account
                </DialogDescription>
              </>
            ) : (
              <>
                <DialogTitle
                  ref={stepHeadingRef}
                  tabIndex={-1}
                  className="text-xl font-bold tracking-tight text-slate-900 dark:text-white outline-none"
                >
                  {signupStep === 'contact' && 'Create your account'}
                  {signupStep === 'otp' &&
                    (channel === 'phone' ? 'Verify your phone number' : 'Verify your email')}
                  {signupStep === 'password' && 'Create a strong password'}
                </DialogTitle>
                <DialogDescription className="text-sm text-slate-500 dark:text-slate-400">
                  {signupStep === 'contact' && 'Enter your email address or phone number'}
                  {signupStep === 'otp' && (
                    <span>
                      Enter the 6-digit code sent to{' '}
                      <strong className="font-semibold text-slate-700 dark:text-slate-200">
                        {canonicalIdentifier}
                      </strong>
                    </span>
                  )}
                  {signupStep === 'password' && 'Set your name and password to finish'}
                </DialogDescription>
              </>
            )}
          </DialogHeader>

          {/* Signup Step Progress */}
          {mode === 'signup' && (
            <nav aria-label="Account creation progress" className="mt-4">
              <ol className="grid grid-cols-3 gap-2 text-[11px] font-medium">
                <li
                  aria-current={signupStep === 'contact' ? 'step' : undefined}
                  className={`flex flex-col gap-1 ${
                    signupStepIndex >= 1
                      ? 'text-indigo-600 dark:text-indigo-400'
                      : 'text-slate-400'
                  }`}
                >
                  <div
                    className={`h-1 rounded-full transition-colors ${
                      signupStepIndex >= 1
                        ? 'bg-indigo-600 dark:bg-indigo-400'
                        : 'bg-slate-200 dark:bg-slate-800'
                    }`}
                  />
                  <span>1. Contact</span>
                </li>
                <li
                  aria-current={signupStep === 'otp' ? 'step' : undefined}
                  className={`flex flex-col gap-1 ${
                    signupStepIndex >= 2
                      ? 'text-indigo-600 dark:text-indigo-400'
                      : 'text-slate-400'
                  }`}
                >
                  <div
                    className={`h-1 rounded-full transition-colors ${
                      signupStepIndex >= 2
                        ? 'bg-indigo-600 dark:bg-indigo-400'
                        : 'bg-slate-200 dark:bg-slate-800'
                    }`}
                  />
                  <span>2. OTP</span>
                </li>
                <li
                  aria-current={signupStep === 'password' ? 'step' : undefined}
                  className={`flex flex-col gap-1 ${
                    signupStepIndex >= 3
                      ? 'text-indigo-600 dark:text-indigo-400'
                      : 'text-slate-400'
                  }`}
                >
                  <div
                    className={`h-1 rounded-full transition-colors ${
                      signupStepIndex >= 3
                        ? 'bg-indigo-600 dark:bg-indigo-400'
                        : 'bg-slate-200 dark:bg-slate-800'
                    }`}
                  />
                  <span>3. Password</span>
                </li>
              </ol>
            </nav>
          )}

          {/* Error / Status Live Region */}
          <div aria-live="polite" className="mt-3 space-y-2">
            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-400 text-xs"
              >
                <AlertCircle className="size-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {statusMessage && !errorMessage && (
              <div
                role="status"
                className="flex items-center gap-2 p-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-xs"
              >
                {channel === 'phone' ? (
                  <Smartphone className="size-3.5 shrink-0" />
                ) : (
                  <Mail className="size-3.5 shrink-0" />
                )}
                <span className="truncate">{statusMessage}</span>
              </div>
            )}
          </div>

          {/* ==============================================================
              MODE: LOGIN
             ============================================================== */}
          {mode === 'login' && (
            <div className="mt-4">
              <form onSubmit={handleLoginSubmit} method="POST" className="space-y-4">
                <div className="auth-field space-y-1.5">
                  <Label
                    htmlFor="login-identifier"
                    className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Email or phone
                  </Label>
                  <p
                    id="login-identifier-hint"
                    className="text-[11px] text-slate-500 dark:text-slate-400"
                  >
                    Enter your registered email address or phone number.
                  </p>
                  <Input
                    id="login-identifier"
                    name="identifier"
                    type="text"
                    autoComplete="username"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="none"
                    enterKeyHint="next"
                    aria-describedby="login-identifier-hint"
                    required
                    minLength={3}
                    placeholder="you@company.com or +1 555 123 4567"
                    value={loginIdentifier}
                    onChange={(e) => setLoginIdentifier(e.target.value)}
                    className="auth-input h-10 text-base sm:text-sm"
                  />
                  <p className="auth-field-error items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                    <AlertCircle className="size-3.5 shrink-0" />
                    <span>Please enter your email address or phone number.</span>
                  </p>
                </div>

                <div className="auth-field space-y-1.5">
                  <Label
                    htmlFor="login-password"
                    className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Password
                  </Label>
                  <div className="relative">
                    <Input
                      id="login-password"
                      name="password"
                      type={showLoginPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      enterKeyHint="done"
                      required
                      placeholder="Enter your password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      className="auth-input h-10 pr-10 text-base sm:text-sm"
                    />
                    <button
                      type="button"
                      aria-pressed={showLoginPassword}
                      aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                      aria-describedby="login-password-toggle-warning"
                      onClick={() => setShowLoginPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 focus-visible:outline-2 focus-visible:outline-indigo-600"
                    >
                      {showLoginPassword ? (
                        <EyeOff className="size-4" aria-hidden="true" />
                      ) : (
                        <Eye className="size-4" aria-hidden="true" />
                      )}
                    </button>
                    <span id="login-password-toggle-warning" className="visually-hidden">
                      Warning: showing your password will display it on the screen.
                    </span>
                  </div>
                  <p className="auth-field-error items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                    <AlertCircle className="size-3.5 shrink-0" />
                    <span>Please enter your password.</span>
                  </p>
                </div>

                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full h-10 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-xl shadow-sm transition"
                >
                  {isSubmitting ? <Loader2 className="size-4 animate-spin" /> : 'Sign in'}
                </Button>
              </form>
            </div>
          )}

          {/* ==============================================================
              MODE: SIGNUP — STEP 1 (EMAIL OR PHONE)
             ============================================================== */}
          {mode === 'signup' && signupStep === 'contact' && (
            <form onSubmit={handleRequestOtp} method="POST" className="space-y-4 mt-4">
              <div className="auth-field space-y-1.5">
                <Label
                  htmlFor="signup-identifier"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Email or phone number
                </Label>
                <p
                  id="signup-identifier-hint"
                  className="text-[11px] text-slate-500 dark:text-slate-400"
                >
                  We&apos;ll send a 6-digit OTP code to verify it&apos;s you.
                </p>
                <Input
                  id="signup-identifier"
                  name="identifier"
                  type="text"
                  autoComplete="username"
                  spellCheck={false}
                  autoCorrect="off"
                  autoCapitalize="none"
                  enterKeyHint="next"
                  aria-describedby="signup-identifier-hint"
                  required
                  minLength={3}
                  placeholder="you@company.com or +1 555 123 4567"
                  value={signupIdentifier}
                  onChange={(e) => setSignupIdentifier(e.target.value)}
                  className="auth-input h-10 text-base sm:text-sm"
                />
                <p className="auth-field-error items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                  <AlertCircle className="size-3.5 shrink-0" />
                  <span>Enter a valid email address or phone number.</span>
                </p>
              </div>

              <Button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-10 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-xl shadow-sm transition"
              >
                {isSubmitting ? <Loader2 className="size-4 animate-spin" /> : 'Next'}
              </Button>
            </form>
          )}

          {/* ==============================================================
              MODE: SIGNUP — STEP 2 (OTP VERIFICATION)
             ============================================================== */}
          {mode === 'signup' && signupStep === 'otp' && (
            <div className="mt-4 space-y-4">
              {devOtp && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 text-xs">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="size-4 shrink-0" />
                    <span>
                      Dev OTP: <strong className="font-mono tracking-wider">{devOtp}</strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOtpCode(devOtp)}
                    className="font-semibold underline underline-offset-2 hover:text-amber-950 dark:hover:text-amber-100"
                  >
                    Fill code
                  </button>
                </div>
              )}

              <form
                ref={otpFormRef}
                onSubmit={handleVerifyOtp}
                method="POST"
                className="space-y-4"
              >
                <div className="auth-field space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label
                      htmlFor="signup-otp"
                      className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Verification code
                    </Label>
                    <button
                      type="button"
                      onClick={() => {
                        stopSmsOtpListener();
                        setSignupStep('contact');
                        setErrorMessage(null);
                        setStatusMessage(null);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      <ArrowLeft className="size-3" />
                      Change {channel === 'phone' ? 'number' : 'email'}
                    </button>
                  </div>

                  {/* Place instructional hint above the input so autofill popovers don't obscure it */}
                  <p
                    id="otp-format-hint"
                    className="text-[11px] text-slate-500 dark:text-slate-400"
                  >
                    Enter the 6-digit verification code.
                  </p>

                  {/* Single input per modern-web-guidance sms-otp-form */}
                  <input
                    ref={otpInputRef}
                    id="signup-otp"
                    name="otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="\d{6}"
                    maxLength={6}
                    enterKeyHint="next"
                    aria-describedby="otp-format-hint"
                    required
                    placeholder="000000"
                    value={otpCode}
                    onChange={(e) => {
                      const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 6);
                      setOtpCode(digitsOnly);
                    }}
                    className="auth-input w-full min-h-[48px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-xl tracking-[0.45em] text-center outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:border-indigo-500 transition"
                  />

                  <p className="auth-field-error items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                    <AlertCircle className="size-3.5 shrink-0" />
                    <span>Enter all 6 digits of your verification code.</span>
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={resendCooldown > 0 || isSubmitting}
                    onClick={handleResendOtp}
                    className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 px-2.5"
                  >
                    {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
                  </Button>

                  <Button
                    type="submit"
                    disabled={isSubmitting || otpCode.length !== 6}
                    className="h-10 px-6 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-xl shadow-sm transition"
                  >
                    {isSubmitting ? <Loader2 className="size-4 animate-spin" /> : 'Continue'}
                  </Button>
                </div>
              </form>
            </div>
          )}

          {/* ==============================================================
              MODE: SIGNUP — STEP 3 (SET NAME & PASSWORD)
             ============================================================== */}
          {mode === 'signup' && signupStep === 'password' && (
            <form onSubmit={handleCompleteSignup} method="POST" className="space-y-4 mt-4">
              {/* Verified contact badge */}
              <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span className="truncate font-medium">{canonicalIdentifier}</span>
                </div>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 shrink-0">
                  Verified
                </span>
              </div>

              <div className="auth-field space-y-1.5">
                <Label
                  htmlFor="signup-name"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Full name
                </Label>
                <Input
                  id="signup-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  enterKeyHint="next"
                  required
                  minLength={2}
                  maxLength={80}
                  placeholder="Ada Lovelace"
                  value={signupName}
                  onChange={(e) => setSignupName(e.target.value)}
                  className="auth-input h-10 text-base sm:text-sm"
                />
                <p className="auth-field-error items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                  <AlertCircle className="size-3.5 shrink-0" />
                  <span>Please enter your name (at least 2 characters).</span>
                </p>
              </div>

              <div className="auth-field space-y-1.5">
                <Label
                  htmlFor="signup-password"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Password
                </Label>
                <p
                  id="signup-password-rules"
                  className="text-[11px] text-slate-500 dark:text-slate-400"
                >
                  Use at least 8 characters. Mix letters, numbers, and symbols for a stronger password.
                </p>
                <div className="relative">
                  <Input
                    id="signup-password"
                    name="new-password"
                    type={showSignupPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    enterKeyHint="done"
                    aria-describedby="signup-password-rules"
                    required
                    minLength={8}
                    maxLength={72}
                    placeholder="At least 8 characters"
                    value={signupPassword}
                    onChange={(e) => setSignupPassword(e.target.value)}
                    className="auth-input h-10 pr-10 text-base sm:text-sm"
                  />
                  <button
                    type="button"
                    aria-pressed={showSignupPassword}
                    aria-label={showSignupPassword ? 'Hide password' : 'Show password'}
                    aria-describedby="signup-password-toggle-warning"
                    onClick={() => setShowSignupPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 focus-visible:outline-2 focus-visible:outline-indigo-600"
                  >
                    {showSignupPassword ? (
                      <EyeOff className="size-4" aria-hidden="true" />
                    ) : (
                      <Eye className="size-4" aria-hidden="true" />
                    )}
                  </button>
                  <span id="signup-password-toggle-warning" className="visually-hidden">
                    Warning: showing your password will display it on the screen.
                  </span>
                </div>
                <p className="auth-field-error items-center gap-1.5 text-[11px] text-rose-600 dark:text-rose-400">
                  <AlertCircle className="size-3.5 shrink-0" />
                  <span>Password must be at least 8 characters long.</span>
                </p>
              </div>

              <Button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-10 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-xl shadow-sm transition"
              >
                {isSubmitting ? <Loader2 className="size-4 animate-spin" /> : 'Create account'}
              </Button>
            </form>
          )}
        </div>

        {/* ==============================================================
            BOTTOM FOOTER: CREATE ACCOUNT / BACK TO SIGN IN
           ============================================================== */}
        <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-center gap-1.5 text-xs">
          {mode === 'login' ? (
            <>
              <span className="text-slate-500 dark:text-slate-400">
                Don&apos;t have an account?
              </span>
              <button
                type="button"
                onClick={switchToSignup}
                className="font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:underline underline-offset-2"
              >
                Create account
              </button>
            </>
          ) : (
            <>
              <span className="text-slate-500 dark:text-slate-400">
                Already have an account?
              </span>
              <button
                type="button"
                onClick={switchToLogin}
                className="font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:underline underline-offset-2"
              >
                Sign in
              </button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
