"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck, Mail, Lock, Sparkles, ArrowRight, Loader2 } from "lucide-react";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { fetchWorkspaceBootstrap, loginAsEvaluatorRemote } from "@/lib/api";
import { triggerHaptic } from "@/lib/applePhysics";
import { CueLogo } from "@/components/ui/CueLogo";
import {
  AppleBadge,
  AppleButton,
  AppleCard,
  AppleInput,
  AppleSegmentedControl,
} from "@/components/ui/LedgerPrimitives";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginPage() {
  const router = useRouter();
  const { enableDemoPreview } = useCueWorkspace();
  const [checkingSession, setCheckingSession] = useState(true);
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ tone: "sage" | "crimson"; text: string } | null>(null);

  const showEmailError = (emailTouched || submitted) && email.trim().length > 0 && !EMAIL_PATTERN.test(email.trim());
  const showPasswordError =
    (passwordTouched || submitted) && password.length > 0 && password.length < 6;

  useEffect(() => {
    let active = true;
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function checkExistingSession() {
      if (!supabase || !isSupabaseConfigured) {
        if (active) setCheckingSession(false);
        return;
      }
      const client = supabase;
      try {
        const result = await Promise.race([
          (async () => {
            const { data } = await client.auth.getSession();
            if (!data.session) return "no-session" as const;
            try {
              await fetchWorkspaceBootstrap();
              return "home" as const;
            } catch {
              return "onboarding" as const;
            }
          })(),
          new Promise<"timeout">((resolve) => {
            timer = setTimeout(() => {
              timedOut = true;
              resolve("timeout");
            }, 1500);
          }),
        ]);

        if (!active) return;
        if (result === "home" && !timedOut) {
          router.replace("/");
          return;
        }
        if (result === "onboarding" && !timedOut) {
          router.replace("/onboarding");
          return;
        }
      } catch {
        // Not signed in
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (active) setCheckingSession(false);
    }

    checkExistingSession();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [router]);

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);

    if (!EMAIL_PATTERN.test(email.trim()) || password.length < 6) {
      triggerHaptic("error");
      return;
    }

    if (!supabase || !isSupabaseConfigured) {
      triggerHaptic("error");
      setMessage({ tone: "crimson", text: "Supabase client is not configured." });
      return;
    }
    setLoading(true);
    setMessage(null);
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
        if (error) throw error;
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          triggerHaptic("error");
          setMode("signin");
          setMessage({
            tone: "crimson",
            text: "An account with this email is already registered. Please sign in instead.",
          });
          return;
        }
        if (data.session) {
          triggerHaptic("success");
          try {
            await fetchWorkspaceBootstrap();
            router.replace("/");
          } catch {
            router.replace("/onboarding");
          }
          return;
        }
        triggerHaptic("success");
        setMessage({
          tone: "sage",
          text: "Account created! Check your inbox to confirm your email, then sign in.",
        });
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        triggerHaptic("success");
        try {
          await fetchWorkspaceBootstrap();
          router.replace("/");
        } catch {
          router.replace("/onboarding");
        }
      }
    } catch (err) {
      triggerHaptic("error");
      setMessage({
        tone: "crimson",
        text: err instanceof Error ? err.message : "Authentication failed.",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (!supabase) return;
    triggerHaptic("light");
    setLoading(true);
    setMessage(null);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/onboarding`,
        },
      });
      if (error) throw error;
    } catch (err) {
      triggerHaptic("error");
      setMessage({
        tone: "crimson",
        text:
          err instanceof Error
            ? `${err.message} (Enable Google provider in Supabase Auth settings when ready.)`
            : "Google OAuth not enabled yet.",
      });
      setLoading(false);
    }
  };

  const handleEvaluatorLogin = async () => {
    triggerHaptic("light");
    setMessage(null);
    setLoading(true);
    try {
      if (supabase && isSupabaseConfigured) {
        const session = await loginAsEvaluatorRemote();
        const { error } = await supabase.auth.setSession({
          access_token: session.access_token,
          refresh_token: session.refresh_token,
        });
        if (error) throw error;
        triggerHaptic("success");
        router.replace("/");
        return;
      }
    } catch {
      // Fall back to local demo preview when offline or backend/Supabase is unconfigured
    } finally {
      setLoading(false);
    }
    triggerHaptic("success");
    enableDemoPreview();
    router.replace("/");
  };

  if (checkingSession) {
    return (
      <div className="min-h-[100dvh] bg-paper flex flex-col items-center justify-center gap-3 px-4">
        <CueLogo size="md" />
        <div className="flex items-center gap-2 type-footnote text-ink-muted font-mono">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-vermilion" />
          <span>Checking session…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-paper atelier-canvas-bg flex flex-col justify-between px-4 py-6 sm:px-8 sm:py-10 pb-safe">
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between">
        <CueLogo size="lg" />
        <Link
          href="/onboarding"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full apple-material-pill type-footnote text-ink-secondary hover:text-ink apple-pressable apple-hit-target apple-focus-ring"
        >
          <span>View Plans</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </header>

      <main className="max-w-[27rem] w-full mx-auto my-6 sm:my-10">
        <AppleCard variant="elevated" padding="lg" className="rounded-[1.375rem]">
          <div className="space-y-2 mb-5">
            <div className="flex items-center justify-between gap-2">
              <p className="type-caption uppercase tracking-[0.08em] text-vermilion">
                Store Owner Access
              </p>
              <AppleBadge tone="sage" dot size="sm">
                Encrypted
              </AppleBadge>
            </div>
            <h1 className="type-large-title text-ink">
              {mode === "signin" ? "Sign in to your khata" : "Create your store"}
            </h1>
            <p className="type-body text-ink-secondary">
              Private store ledger with instant cloud sync. Start free with zero card required.
            </p>
          </div>

          {/* Mode Switcher */}
          <div className="mb-5">
            <AppleSegmentedControl
              ariaLabel="Authentication mode"
              value={mode}
              onChange={(next) => {
                setMode(next);
                setMessage(null);
              }}
              className="w-full grid grid-cols-2"
              options={[
                { value: "signin", label: "Sign In" },
                { value: "signup", label: "Create Account" },
              ]}
            />
          </div>

          {/* One-Click Evaluator Login */}
          <AppleButton
            variant="tinted"
            size="lg"
            onClick={handleEvaluatorLogin}
            disabled={loading}
            className="w-full mb-2.5"
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>One-Click Evaluator Login</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </AppleButton>

          {/* Google OAuth Button */}
          <AppleButton
            variant="secondary"
            size="lg"
            onClick={handleGoogleLogin}
            disabled={loading}
            className="w-full"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>Continue with Google</span>
          </AppleButton>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-rule" />
            <span className="type-caption font-mono text-ink-muted uppercase tracking-[0.06em]">
              Or Email
            </span>
            <div className="h-px flex-1 bg-rule" />
          </div>

          <form onSubmit={handleEmailAuth} noValidate className="space-y-3.5">
            <AppleInput
              label="Email Address"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => setEmailTouched(true)}
              placeholder="nitin@sharmakirana.in"
              leftIcon={<Mail className="w-4 h-4" />}
              error={showEmailError ? "Enter a valid email address." : undefined}
            />

            <AppleInput
              label="Password"
              type="password"
              required
              minLength={6}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onBlur={() => setPasswordTouched(true)}
              placeholder="••••••••"
              leftIcon={<Lock className="w-4 h-4" />}
              error={
                showPasswordError
                  ? "Password must be at least 6 characters."
                  : undefined
              }
              hint={
                !showPasswordError && mode === "signup"
                  ? "Minimum 6 characters for store encryption."
                  : undefined
              }
            />

            {message && (
              <div
                role={message.tone === "crimson" ? "alert" : "status"}
                className={`p-3 rounded-[0.75rem] type-footnote border ${
                  message.tone === "sage"
                    ? "bg-sage-soft border-sage/25 text-sage"
                    : "bg-crimson-soft border-crimson/25 text-crimson"
                }`}
              >
                {message.text}
              </div>
            )}

            <AppleButton
              type="submit"
              variant="primary"
              size="lg"
              disabled={loading}
              className="w-full mt-1"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Please wait…</span>
                </>
              ) : mode === "signin" ? (
                "Sign In"
              ) : (
                "Create Account"
              )}
            </AppleButton>
          </form>

          <div className="mt-5 pt-4 border-t border-rule flex items-center justify-between gap-2 type-footnote">
            <button
              type="button"
              onClick={() => {
                triggerHaptic("selection");
                setMode(mode === "signin" ? "signup" : "signin");
                setMessage(null);
              }}
              className="text-ink-secondary hover:text-ink apple-pressable apple-hit-target apple-focus-ring rounded"
            >
              {mode === "signin"
                ? "New shopkeeper? Create account"
                : "Already registered? Sign in"}
            </button>

            <Link
              href="/onboarding"
              className="text-vermilion font-medium hover:underline apple-hit-target apple-focus-ring rounded"
            >
              View Plans →
            </Link>
          </div>
        </AppleCard>
      </main>

      <footer className="max-w-5xl w-full mx-auto flex items-center justify-center gap-2 type-footnote text-ink-muted">
        <ShieldCheck className="w-3.5 h-3.5 text-sage shrink-0" />
        <span>Isolated multi-tenant ledger · Row Level Security enabled</span>
      </footer>
    </div>
  );
}
