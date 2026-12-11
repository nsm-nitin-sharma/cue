"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ArrowRight, Store, Loader2 } from "lucide-react";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";
import { fetchWorkspaceBootstrap, onboardStoreRemote } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { triggerHaptic } from "@/lib/applePhysics";
import { CueLogo } from "@/components/ui/CueLogo";
import {
  AppleBadge,
  AppleButton,
  AppleCard,
  AppleInput,
} from "@/components/ui/LedgerPrimitives";
import type { SubscriptionTierCode } from "@/types/cue";

const PLANS: {
  code: SubscriptionTierCode;
  name: string;
  tag: string;
  priceLabel: string;
  description: string;
  features: string[];
}[] = [
  {
    code: "free",
    name: "Free Pilot",
    tag: "Start Testing Today",
    priceLabel: "₹0 · Active Free Tier",
    description: "Built for solo shopkeepers to test voice-first khata & stock tracking immediately.",
    features: [
      "250 voice transactions / month",
      "1 store · 1 owner seat",
      "30-day rolling daily chat memory",
      "Hindi, Hinglish & English voice desk",
      "Offline IndexedDB queue & audit trail",
    ],
  },
  {
    code: "growth",
    name: "Growth",
    tag: "Busy Kirana & Retail",
    priceLabel: "Pricing Coming Soon",
    description: "Higher daily voice volume, staff seats, and full Business Day Replay automation.",
    features: [
      "2,500 voice transactions / month",
      "1 store · up to 3 staff seats",
      "30-day memory + full historical ledger",
      "Custom unit conversions (peti, darjan, kg)",
      "Priority cloud transcription & backups",
    ],
  },
  {
    code: "pro",
    name: "Pro",
    tag: "Multi-Store & Wholesalers",
    priceLabel: "Custom Enterprise",
    description: "Designed for wholesalers, multi-branch shops, and predictive restocking insights.",
    features: [
      "15,000 voice transactions / month",
      "Up to 5 stores · unlimited staff roles",
      "Future BI: low-stock & anomaly alerts",
      "Regional Indian language pack readiness",
      "Dedicated onboarding & export APIs",
    ],
  },
];

export default function OnboardingPage() {
  const router = useRouter();
  const { store, authUser, setStoreTier, updateStoreProfile, refreshWorkspace } = useCueWorkspace();
  const [checkingStore, setCheckingStore] = useState(true);
  const [selectedTier, setSelectedTier] = useState<SubscriptionTierCode>(store.tier);
  const [storeName, setStoreName] = useState(store.name === "My Store" ? "" : store.name);
  const [ownerName, setOwnerName] = useState(authUser?.name || store.ownerName || "");
  const [city, setCity] = useState(store.city || "");
  const [seedSampleCatalog, setSeedSampleCatalog] = useState(false);
  const [activating, setActivating] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    let active = true;
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function verifyOnboardingNeeded() {
      if (!supabase) {
        if (active) setCheckingStore(false);
        return;
      }
      const client = supabase;
      try {
        const result = await Promise.race([
          (async () => {
            const { data } = await client.auth.getSession();
            if (!data.session) return "show-onboarding" as const;
            try {
              await fetchWorkspaceBootstrap();
              await refreshWorkspace();
              return "home" as const;
            } catch {
              // Signed in, no store yet -> show onboarding
              return "show-onboarding" as const;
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
      } catch {
        // Offline/local fallback
      } finally {
        if (timer) clearTimeout(timer);
      }
      if (active) setCheckingStore(false);
    }

    verifyOnboardingNeeded();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [refreshWorkspace, router]);

  const storeNameError = submitted && !storeName.trim() ? "Store name is required." : undefined;
  const ownerNameError = submitted && !ownerName.trim() ? "Owner name is required." : undefined;
  const cityError = submitted && !city.trim() ? "City or market is required." : undefined;

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (activating) return;
    setSubmitted(true);

    if (!storeName.trim() || !ownerName.trim() || !city.trim()) {
      triggerHaptic("error");
      return;
    }

    setActivating(true);
    setStoreTier(selectedTier);
    updateStoreProfile({
      name: storeName.trim(),
      ownerName: ownerName.trim(),
      city: city.trim(),
    });
    try {
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        if (data.session) {
          await onboardStoreRemote({
            name: storeName.trim(),
            city: city.trim(),
            plan_code: selectedTier,
            seed_sample_catalog: seedSampleCatalog,
          });
          await refreshWorkspace();
        }
      }
      triggerHaptic("success");
      router.push("/");
    } catch {
      // Smooth local continuation if DB migrations haven't been run yet
      triggerHaptic("success");
      router.push("/");
    }
  };

  if (checkingStore) {
    return (
      <div className="min-h-[100dvh] bg-paper flex flex-col items-center justify-center gap-3 px-4">
        <CueLogo size="md" />
        <div className="flex items-center gap-2 type-footnote text-ink-muted font-mono">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-vermilion" />
          <span>Opening your store…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-paper atelier-canvas-bg py-6 px-4 sm:py-10 sm:px-8 pb-safe">
      <div className="max-w-5xl mx-auto space-y-7 sm:space-y-8">
        <header className="flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center apple-focus-ring rounded-lg">
            <CueLogo size="md" />
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full apple-material-pill type-footnote text-ink-secondary hover:text-ink apple-pressable apple-hit-target apple-focus-ring"
          >
            <span>Back to Voice Desk</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </header>

        <div className="max-w-2xl space-y-2">
          <p className="type-caption uppercase tracking-[0.08em] text-vermilion">
            Subscription &amp; Store Onboarding
          </p>
          <h1 className="type-large-title text-ink">
            Choose your tier &amp; launch your store
          </h1>
          <p className="type-body text-ink-secondary">
            Start immediately on the <span className="font-medium text-ink">Free Pilot</span> tier
            with zero credit card, or preview Growth &amp; Pro capacity tiers before launching in your store.
          </p>
        </div>

        {/* 3 Subscription Tiers */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4" role="radiogroup" aria-label="Subscription Tier">
          {PLANS.map((plan) => {
            const active = selectedTier === plan.code;
            return (
              <button
                key={plan.code}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  if (selectedTier !== plan.code) {
                    triggerHaptic("selection");
                    setSelectedTier(plan.code);
                  }
                }}
                className={`text-left p-5 sm:p-6 rounded-[1.125rem] border transition-all flex flex-col justify-between apple-pressable apple-focus-ring ${
                  active
                    ? "bg-paper-elevated border-vermilion ring-2 ring-vermilion/20 shadow-[0_8px_28px_rgba(0,113,227,0.12)]"
                    : "apple-material-card hover:border-rule-strong"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="type-caption font-mono uppercase tracking-[0.06em] text-ink-muted">
                      {plan.tag}
                    </span>
                    {active ? (
                      <span className="w-5 h-5 rounded-full bg-vermilion text-white flex items-center justify-center shrink-0">
                        <Check className="w-3 h-3" />
                      </span>
                    ) : (
                      <span className="w-5 h-5 rounded-full border border-rule-strong shrink-0" />
                    )}
                  </div>
                  <h2 className="type-title-2 text-ink mt-2">{plan.name}</h2>
                  <p className="type-footnote font-mono text-vermilion mt-1">{plan.priceLabel}</p>
                  <p className="type-subheadline text-ink-secondary mt-3">
                    {plan.description}
                  </p>

                  <ul className="mt-5 pt-4 border-t border-rule space-y-2">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2 type-footnote text-ink-secondary">
                        <Check className="w-3.5 h-3.5 text-sage shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </button>
            );
          })}
        </div>

        {/* Store Profile Form */}
        <AppleCard variant="elevated" padding="lg" className="rounded-[1.25rem]">
          <form onSubmit={handleActivate} noValidate>
            <div className="flex items-center gap-3 mb-5">
              <div className="w-9 h-9 rounded-[0.75rem] bg-paper-subtle border border-rule flex items-center justify-center text-ink shrink-0">
                <Store className="w-4 h-4" />
              </div>
              <div>
                <h3 className="type-title-3 text-ink">Store Details</h3>
                <p className="type-footnote text-ink-muted">
                  Used to isolate your business ledger, timezone (IST), and product catalog.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <AppleInput
                label="Store / Dukaan Name"
                type="text"
                required
                placeholder="e.g. Gupta Kirana Store"
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                error={storeNameError}
              />
              <AppleInput
                label="Owner Name"
                type="text"
                required
                placeholder="e.g. Nitin Sharma"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                error={ownerNameError}
              />
              <AppleInput
                label="City / Market"
                type="text"
                required
                placeholder="e.g. Delhi"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                error={cityError}
              />
            </div>

            <label className="mt-4 flex items-center gap-2.5 type-subheadline text-ink-secondary cursor-pointer select-none apple-hit-target">
              <input
                type="checkbox"
                checked={seedSampleCatalog}
                onChange={(e) => {
                  triggerHaptic("selection");
                  setSeedSampleCatalog(e.target.checked);
                }}
                className="w-4 h-4 rounded border-rule-strong text-vermilion focus:ring-vermilion"
              />
              <span>
                Load sample kirana catalog (Pepsi, Maggi, Tata Salt) for testing — leave unchecked for an empty store
              </span>
            </label>

            <div className="mt-6 pt-5 border-t border-rule flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 type-footnote text-ink-muted">
                <span>Selected tier:</span>
                <AppleBadge tone="vermilion" dot size="sm" className="font-mono uppercase">
                  {selectedTier}
                </AppleBadge>
                <span className="hidden sm:inline">· Ready for immediate store testing</span>
              </div>
              <AppleButton
                type="submit"
                variant="primary"
                size="lg"
                disabled={activating}
              >
                {activating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Activating Store…</span>
                  </>
                ) : (
                  <>
                    <span>Activate &amp; Open Voice Desk</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </AppleButton>
            </div>
          </form>
        </AppleCard>
      </div>
    </div>
  );
}
