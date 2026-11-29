"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Mic,
  ShieldCheck,
  Sparkles,
  FileText,
  RefreshCw,
  Users,
  Layers,
  AudioLines,
} from "lucide-react";
import { CueMascot, MASCOT_CATALOG, type CueMood, type MascotVariant } from "@/features/voice/CueMascot";
import { useCueWorkspace } from "@/store/CueWorkspaceContext";

interface DemoScenario {
  id: string;
  spoken: string;
  tag: string;
  reply: string;
  total: number;
  cashPct: number;
  slipTitle: string;
  slipMeta: string;
}

const DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: "price",
    spoken: "2 Maggi 10 rupaye wali bik gayi",
    tag: "Price Variant Match",
    reply: "2 Maggi Masala 70g (₹10) Cash sale record ho gayi. Updated stock: 22.",
    total: 20,
    cashPct: 100,
    slipTitle: "Sale · Maggi Masala 70g",
    slipMeta: "2 piece · ₹20 Cash",
  },
  {
    id: "split",
    spoken: "Nitin ne 500 ka saaman liya, 200 cash aur 300 udhaar",
    tag: "One-Breath Split",
    reply: "Nitin ke liye ₹500 split sale saved: ₹200 Cash + ₹300 Khata Udhaar.",
    total: 500,
    cashPct: 40,
    slipTitle: "Split Sale · Nitin",
    slipMeta: "₹200 Cash · ₹300 Udhaar",
  },
  {
    id: "supplier",
    spoken: "Supplier Sharma ji se 5,000 ka maal udhaar aaya",
    tag: "Wholesale Payable",
    reply: "Supplier Sharma ji ke payable mein ₹5,000 add ho gaya (₹5,000+ confirmed).",
    total: 5000,
    cashPct: 0,
    slipTitle: "Supplier Credit · Sharma ji",
    slipMeta: "Accounts Payable · ₹5,000",
  },
];

const CHAPTERS = [
  {
    num: "01",
    mascot: "classic" as MascotVariant,
    mascotName: "Cue · The Listener",
    handoffTo: "Hands transcript to Kiko →",
    title: "Act I — Cue catches your voice",
    subtitle: 'Say "Hey Cue", "OK Cue", "Suno Cue" — or tap Space.',
    detail:
      "Cue wakes first at the counter, filters shop chatter in Hinglish, Hindi, or English, and auto-sends after 1.4s of silence.",
    owlBubble: "Cue heard: '2 Maggi 10 wali…'",
    mood: "listening" as CueMood,
    ctaLabel: "Open Voice Console",
    ctaHref: "/",
  },
  {
    num: "02",
    mascot: "fox" as MascotVariant,
    mascotName: "Kiko · The Counter Fox",
    handoffTo: "Hands matched SKU to Ollie →",
    title: "Act II — Kiko matches exact stock & price",
    subtitle: '"Maggi 10 rupaye wali" resolves the ₹10 SKU.',
    detail:
      "Kiko checks your live catalog. Unique price? Recorded instantly. Two flavors at ₹10? Kiko pauses with clickable chips.",
    owlBubble: "Kiko matched: Maggi 70g (₹10)",
    mood: "thinking" as CueMood,
    ctaLabel: "Explore Inventory",
    ctaHref: "/inventory",
  },
  {
    num: "03",
    mascot: "owl" as MascotVariant,
    mascotName: "Ollie · The Ledger Guardian",
    handoffTo: "Hands verified slip to Bloop →",
    title: "Act III — Ollie balances every ledger",
    subtitle: "Sales, Customer Khata & Wholesale Suppliers stay in sync.",
    detail:
      "Ollie separates retail Customer Udhaar from Supplier Payables, enforces the ₹5,000+ confirmation gate, and commits atomically.",
    owlBubble: "Ollie verified: ₹5,000+ gate armed",
    mood: "listening" as CueMood,
    ctaLabel: "Inspect Sales & Khata",
    ctaHref: "/customers",
  },
  {
    num: "04",
    mascot: "axolotl" as MascotVariant,
    mascotName: "Bloop · The Memory Keeper",
    handoffTo: "Loops back to Cue for your next turn ↺",
    title: "Act IV — Bloop remembers for 30 days",
    subtitle: '"Cash nahi online tha" or one-tap Reverse anytime.',
    detail:
      "Bloop holds 30-day context so variant swaps, Wapsi returns, and multi-day queries ('Parso?') work in one breath.",
    owlBubble: "Bloop archived 30d context!",
    mood: "idle" as CueMood,
    ctaLabel: "View Reports",
    ctaHref: "/reports",
  },
];

export default function LandingPage() {
  const { mascot, setMascot } = useCueWorkspace();

  const [activeScenarioIdx, setActiveScenarioIdx] = useState(0);
  const [cursorLookX, setCursorLookX] = useState(0);
  const [heroPulse, setHeroPulse] = useState(0);

  const [scrollChapter, setScrollChapter] = useState(0);
  const [bloopVisible, setBloopVisible] = useState(false);
  const [bloopHovered, setBloopHovered] = useState(false);
  const [footerPeek, setFooterPeek] = useState(false);
  const [crewActive, setCrewActive] = useState<MascotVariant>(mascot);

  const storyRef = useRef<HTMLDivElement | null>(null);
  const bentoRef = useRef<HTMLDivElement | null>(null);
  const footerRef = useRef<HTMLDivElement | null>(null);

  // Set Atelier Paper palette cleanly on the landing page
  useEffect(() => {
    const prev = document.documentElement.dataset.uiTheme;
    document.documentElement.dataset.uiTheme = "atelier";
    return () => {
      if (prev) document.documentElement.dataset.uiTheme = prev;
      else delete document.documentElement.dataset.uiTheme;
    };
  }, []);

  // Eyes track pointer smoothly across the hero
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const ratio = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      setCursorLookX(Math.max(-1, Math.min(1, ratio)));
    };
    window.addEventListener("mousemove", onMove, { passive: true });
    return () => window.removeEventListener("mousemove", onMove);
  }, []);

  // Scroll-driven surprises for Ollie, Bloop, and Classic Cue
  useEffect(() => {
    const onScroll = () => {
      if (storyRef.current) {
        const rect = storyRef.current.getBoundingClientRect();
        const total = Math.max(1, rect.height - window.innerHeight * 0.55);
        const progress = Math.max(0, Math.min(0.999, (window.innerHeight * 0.35 - rect.top) / total));
        setScrollChapter(Math.min(CHAPTERS.length - 1, Math.floor(progress * CHAPTERS.length)));
      }
      if (bentoRef.current) {
        const bRect = bentoRef.current.getBoundingClientRect();
        setBloopVisible(bRect.top < window.innerHeight * 0.62 && bRect.bottom > 120);
      }
      if (footerRef.current) {
        const fRect = footerRef.current.getBoundingClientRect();
        setFooterPeek(fRect.top < window.innerHeight * 0.92);
      }
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const scenario = DEMO_SCENARIOS[activeScenarioIdx];
  const chapter = CHAPTERS[scrollChapter];

  const handleSelectScenario = (idx: number) => {
    setActiveScenarioIdx(idx);
    setHeroPulse(0.85);
    setTimeout(() => setHeroPulse(0), 900);
  };

  return (
    <div className="min-h-screen bg-[#F4F1EA] text-[#1C1917] atelier-canvas-bg selection:bg-[#C2410C]/15 selection:text-[#C2410C]">
      {/* Floating Atelier Navigation Capsule */}
      <header className="sticky top-0 z-40 px-4 sm:px-8 pt-3.5 pb-2">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <Link
            href="/landing"
            className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-[#FCFBF7]/95 border border-[#DDD6C8] shadow-slip backdrop-blur-md"
          >
            <span className="w-5 h-5 rounded-full bg-[#C2410C] text-white flex items-center justify-center text-[10px] font-mono font-bold">
              C
            </span>
            <span className="text-xs font-semibold tracking-tight">Cue</span>
            <span className="hidden sm:inline text-[10px] font-mono uppercase tracking-widest text-[#78716C]">
              Voice OS
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-0.5 p-1 rounded-full bg-[#EAE5DA]/85 border border-[#DDD6C8] shadow-slip backdrop-blur-md text-xs">
            {[
              { href: "/", num: "01", label: "Voice" },
              { href: "/inventory", num: "02", label: "Inventory" },
              { href: "/sales", num: "03", label: "Sales" },
              { href: "/customers", num: "04", label: "Khata" },
              { href: "/expenses", num: "05", label: "Expenses" },
              { href: "/reports", num: "06", label: "Reports" },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[#57534E] hover:text-[#1C1917] hover:bg-[#FCFBF7] transition-all"
              >
                <span className="font-mono text-[9px] text-[#C2410C] font-semibold">{item.num}</span>
                <span>{item.label}</span>
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href="/login"
              className="hidden sm:inline-flex px-3.5 py-1.5 rounded-full text-xs font-medium bg-[#FCFBF7]/90 border border-[#DDD6C8] hover:border-[#1C1917] transition-colors"
            >
              Sign In
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium bg-[#1C1917] text-[#FCFBF7] hover:bg-[#C2410C] transition-colors shadow-slip"
            >
              <span>Open Console</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* SECTION 1 — EDITORIAL HERO WITH CURSOR-TRACKING KIKO FOX */}
      <section className="max-w-6xl mx-auto px-4 sm:px-8 pt-10 sm:pt-16 pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-10 lg:gap-12 items-center">
          {/* Left Typography & CTAs */}
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FFF7ED] border border-[#C2410C]/25 text-[#C2410C] text-[11px] font-mono uppercase tracking-[0.14em]">
              <AudioLines className="w-3.5 h-3.5" />
              <span>Hinglish · Hindi · English Voice Ledger</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-[54px] font-semibold tracking-tight leading-[1.06] text-[#1C1917]">
              Speak your shop.
              <br />
              <span className="text-[#C2410C]">Watch your ledger move.</span>
            </h1>

            <p className="text-base sm:text-lg text-[#57534E] leading-relaxed max-w-xl">
              Cue turns natural counter speech into verified inventory updates, split Cash &amp; Udhaar bills,
              customer returns, and wholesale supplier khata — with zero guessing and one-tap reversals.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-full text-sm font-medium bg-[#1C1917] text-[#FCFBF7] hover:bg-[#C2410C] transition-all shadow-dock active:scale-95"
              >
                <Mic className="w-4 h-4" />
                <span>Launch Voice Console</span>
              </Link>
              <a
                href="#how"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-full text-sm font-medium bg-[#FCFBF7] border border-[#C9C0AF] text-[#1C1917] hover:border-[#1C1917] transition-colors"
              >
                <span>See How It Works</span>
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-5 pt-2 text-xs font-mono text-[#78716C]">
              <span>· 30-Day Rolling Context</span>
              <span>· ₹5,000+ Safety Gate</span>
              <span>· Offline Queue Sync</span>
            </div>
          </div>

          {/* Right: Interactive Register Preview + Kiko Mascot Surprise #1 */}
          <div className="relative pt-8">
            {/* Kiko peeking over the top-right corner, eyes tracking cursor! */}
            <div className="absolute -top-2 right-5 z-20 flex items-end gap-2">
              <div className="px-3 py-1 rounded-full bg-[#FCFBF7] border border-[#DDD6C8] shadow-slip text-[11px] font-mono text-[#57534E] hidden sm:block">
                Kiko · {heroPulse > 0 ? "Recording!" : "Watching counter"}
              </div>
              <div className="w-20 h-20 rounded-full bg-[#0F172A] border-2 border-[#FCFBF7] shadow-orb overflow-hidden">
                <CueMascot
                  variant="fox"
                  mood={heroPulse > 0 ? "listening" : "idle"}
                  lookX={cursorLookX}
                  audioEnergy={heroPulse}
                />
              </div>
            </div>

            <div className="rounded-3xl bg-[#FCFBF7] border border-[#DDD6C8] shadow-dock p-6 space-y-5">
              <div className="flex items-center justify-between pr-20">
                <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#78716C]">
                  Interactive Counter Simulation
                </span>
              </div>

              {/* Clickable spoken sample pills */}
              <div className="flex flex-wrap gap-2">
                {DEMO_SCENARIOS.map((sc, idx) => {
                  const active = idx === activeScenarioIdx;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => handleSelectScenario(idx)}
                      className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
                        active
                          ? "bg-[#1C1917] text-[#FCFBF7] border-[#1C1917]"
                          : "bg-[#EAE5DA]/75 border-[#DDD6C8] text-[#57534E] hover:text-[#1C1917]"
                      }`}
                    >
                      {sc.tag}
                    </button>
                  );
                })}
              </div>

              {/* Simulated User Utterance */}
              <div className="flex justify-end">
                <div className="rounded-2xl rounded-br-sm bg-[#EAE5DA] border border-[#C9C0AF] px-4 py-2.5 max-w-[90%]">
                  <p className="text-xs font-medium text-[#1C1917]">&ldquo;{scenario.spoken}&rdquo;</p>
                </div>
              </div>

              {/* Simulated Cue Reply + Voucher Slip */}
              <div className="space-y-3">
                <p className="text-xs text-[#57534E] leading-relaxed">{scenario.reply}</p>
                <div className="receipt-slip rounded-2xl p-4 space-y-2.5" style={{ ["--slip-accent" as string]: "#15803D" }}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#1C1917]">{scenario.slipTitle}</span>
                    <span className="px-2 py-0.5 rounded-full bg-[#F0FDF4] text-[#15803D] text-[10px] font-mono">
                      Verified
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#57534E]">
                    <span>{scenario.slipMeta}</span>
                    <span className="font-mono font-semibold text-[#1C1917] tabular-nums">
                      ₹{scenario.total.toLocaleString("en-IN")}
                    </span>
                  </div>
                  {/* Animated proportion bar */}
                  <div className="h-1.5 w-full rounded-full bg-[#EAE5DA] overflow-hidden flex">
                    <div
                      className="h-full bg-[#15803D] transition-all duration-500"
                      style={{ width: `${scenario.cashPct}%` }}
                    />
                    <div
                      className="h-full bg-[#A16207] transition-all duration-500"
                      style={{ width: `${100 - scenario.cashPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2 — INTERCONNECTED MASCOT RELAY STORY */}
      <section id="how" ref={storyRef} className="border-t border-[#DDD6C8] bg-[#FCFBF7]/70 py-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-10 items-start">
          <div className="space-y-5">
            <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#C2410C]">
              01 · The 4-Mascot Relay Story
            </p>
            <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight text-[#1C1917]">
              Four companions pass every voice turn along.
            </h2>

            <div className="relative pl-6 space-y-4 pt-4">
              {/* Vertical relay thread connecting all 4 mascots */}
              <div className="absolute left-2 top-6 bottom-6 w-0.5 bg-[#DDD6C8] rounded-full overflow-hidden">
                <div
                  className="w-full bg-[#C2410C] transition-all duration-500"
                  style={{ height: `${((scrollChapter + 1) / CHAPTERS.length) * 100}%` }}
                />
              </div>

              {CHAPTERS.map((ch, idx) => {
                const active = idx === scrollChapter;
                return (
                  <button
                    key={ch.num}
                    type="button"
                    onClick={() => setScrollChapter(idx)}
                    className={`relative w-full text-left p-5 rounded-2xl border transition-all duration-300 ${
                      active
                        ? "bg-[#FCFBF7] border-[#C2410C] shadow-slip scale-[1.01]"
                        : "bg-[#F4F1EA]/60 border-[#DDD6C8] opacity-75 hover:opacity-100"
                    }`}
                  >
                    <span
                      className={`absolute -left-[22px] top-6 w-3 h-3 rounded-full border-2 transition-colors ${
                        idx <= scrollChapter
                          ? "bg-[#C2410C] border-[#FCFBF7]"
                          : "bg-[#EAE5DA] border-[#C9C0AF]"
                      }`}
                    />
                    <div className="flex items-baseline gap-3">
                      <span className="font-mono text-xs font-bold text-[#C2410C]">{ch.num}</span>
                      <div className="space-y-1 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-base font-semibold text-[#1C1917]">{ch.title}</h3>
                          <span className="text-[10px] font-mono text-[#78716C] hidden sm:inline">
                            {ch.mascotName}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-[#57534E]">{ch.subtitle}</p>
                        {active && (
                          <div className="pt-2 space-y-2">
                            <p className="text-xs text-[#78716C] leading-relaxed">{ch.detail}</p>
                            <div className="flex items-center justify-between pt-1">
                              <span className="text-[10px] font-mono text-[#C2410C]">{ch.handoffTo}</span>
                              <Link
                                href={ch.ctaHref}
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1C1917] hover:text-[#C2410C]"
                              >
                                <span>{ch.ctaLabel}</span>
                                <ArrowRight className="w-3 h-3" />
                              </Link>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sticky Right Stage: Morphs between Cue -> Kiko -> Ollie -> Bloop as you scroll! */}
          <div className="lg:sticky lg:top-24 rounded-3xl bg-[#FCFBF7] border border-[#DDD6C8] shadow-dock p-6 space-y-5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#78716C]">
                Relay {chapter.num} / 04
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-[#FFF7ED] text-[#C2410C] text-[10px] font-mono">
                {chapter.mascotName}
              </span>
            </div>

            <div className="flex flex-col items-center py-3 space-y-3">
              <div className="px-3.5 py-1.5 rounded-full bg-[#EAE5DA] border border-[#C9C0AF] text-xs font-mono text-[#1C1917]">
                {chapter.owlBubble}
              </div>
              <div className="w-28 h-28 rounded-full bg-[#0F172A] shadow-orb border-4 border-[#EAE5DA] overflow-hidden transition-transform duration-500">
                <CueMascot
                  variant={chapter.mascot}
                  mood={chapter.mood}
                  lookX={(scrollChapter - 1.5) * 0.55}
                  audioEnergy={chapter.mood === "listening" ? 0.45 : 0.12}
                />
              </div>
              <p className="text-[10px] font-mono text-[#C2410C]">{chapter.handoffTo}</p>
            </div>

            <div className="p-4 rounded-2xl bg-[#F4F1EA] border border-[#DDD6C8] space-y-2">
              <p className="text-xs font-semibold text-[#1C1917]">{chapter.title}</p>
              <p className="text-xs text-[#57534E] leading-relaxed">{chapter.detail}</p>
              <Link
                href={chapter.ctaHref}
                className="inline-flex items-center gap-1.5 pt-1 text-xs font-medium text-[#C2410C] hover:underline"
              >
                <span>{chapter.ctaLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3 — CAPABILITIES BENTO MOSAIC + SURPRISE POP-UP BLOOP */}
      <section id="capabilities" ref={bentoRef} className="relative max-w-6xl mx-auto px-4 sm:px-8 py-20 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#C2410C]">
              02 · Built For Real Kirana Chaos
            </p>
            <h2 className="text-3xl sm:text-4xl font-semibold tracking-tight text-[#1C1917] mt-1">
              Everything your counter runs on.
            </h2>
          </div>
          <p className="text-xs font-mono text-[#78716C]">Zero manual forms required.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-6 gap-4">
          <div className="md:col-span-3 p-6 rounded-3xl bg-[#FCFBF7] border border-[#DDD6C8] shadow-slip space-y-2.5">
            <Sparkles className="w-5 h-5 text-[#C2410C]" />
            <h3 className="text-base font-semibold">Price-Aware Variant Matching</h3>
            <p className="text-xs text-[#57534E] leading-relaxed">
              Say &ldquo;Maggi 10 rupaye wali&rdquo; and Cue picks the ₹10 SKU automatically. If two flavors share ₹10, Cue asks confirmation with chips.
            </p>
          </div>

          <div className="md:col-span-3 p-6 rounded-3xl bg-[#FCFBF7] border border-[#DDD6C8] shadow-slip space-y-2.5">
            <Layers className="w-5 h-5 text-[#15803D]" />
            <h3 className="text-base font-semibold">Combined Bills &amp; Split Payments</h3>
            <p className="text-xs text-[#57534E] leading-relaxed">
              &ldquo;2 Maggi aur 1 Coke ek saath 100 mein&rdquo; or &ldquo;200 cash aur 300 udhaar&rdquo; — grouped invoices and partial khata in one sentence.
            </p>
          </div>

          <div className="md:col-span-2 p-6 rounded-3xl bg-[#FCFBF7] border border-[#DDD6C8] shadow-slip space-y-2.5">
            <RefreshCw className="w-5 h-5 text-[#A16207]" />
            <h3 className="text-base font-semibold">Wapsi &amp; Variant Swaps</h3>
            <p className="text-xs text-[#57534E] leading-relaxed">
              Partial customer returns and instant swaps (&ldquo;70g nahi 250g wali thi&rdquo;) without voiding whole bills manually.
            </p>
          </div>

          <div className="md:col-span-2 p-6 rounded-3xl bg-[#FCFBF7] border border-[#DDD6C8] shadow-slip space-y-2.5">
            <Users className="w-5 h-5 text-[#C2410C]" />
            <h3 className="text-base font-semibold">Customer &amp; Supplier Khata</h3>
            <p className="text-xs text-[#57534E] leading-relaxed">
              Customer receivables and wholesale supplier payables stay cleanly separated — even when names overlap.
            </p>
          </div>

          <div className="md:col-span-2 p-6 rounded-3xl bg-[#FCFBF7] border border-[#DDD6C8] shadow-slip space-y-2.5">
            <FileText className="w-5 h-5 text-[#15803D]" />
            <h3 className="text-base font-semibold">Multi-Day Queries &amp; PDF Bills</h3>
            <p className="text-xs text-[#57534E] leading-relaxed">
              Ask &ldquo;Is hafte kitni sale hui?&rdquo; or &ldquo;Parso?&rdquo; and export clean printable A4 PDF bills in one tap.
            </p>
          </div>
        </div>

        {/* Mascot Surprise #3: Bloop pops up from the bottom-right when you scroll into Capabilities! */}
        <div
          onMouseEnter={() => setBloopHovered(true)}
          onMouseLeave={() => setBloopHovered(false)}
          className={`hidden md:flex items-center gap-3 fixed bottom-6 right-6 z-30 transition-all duration-500 ${
            bloopVisible ? "translate-y-0 opacity-100" : "translate-y-24 opacity-0 pointer-events-none"
          }`}
        >
          <div className="px-3.5 py-2 rounded-2xl bg-[#FCFBF7] border border-[#C9C0AF] shadow-dock text-xs text-[#1C1917] max-w-[210px]">
            <span className="font-mono text-[10px] text-[#C2410C] block">Bloop · Surprise check</span>
            {bloopHovered ? "Tap below to meet all 4 of us!" : "Even Wapsi & Split Udhaar work in one breath."}
          </div>
          <div className="w-16 h-16 rounded-full bg-[#0F172A] border-2 border-[#FCFBF7] shadow-orb overflow-hidden cursor-pointer">
            <CueMascot
              variant="axolotl"
              mood={bloopHovered ? "listening" : "idle"}
              lookX={-0.6}
              audioEnergy={bloopHovered ? 0.65 : 0.15}
            />
          </div>
        </div>
      </section>

      {/* SECTION 4 — MEET YOUR COUNTER CREW (ALL 4 MASCOTS INTERACTIVE) */}
      <section id="crew" className="border-t border-[#DDD6C8] bg-[#EAE5DA]/45 py-20">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#C2410C]">
                03 · Meet Your Counter Crew
              </p>
              <h2 className="text-3xl font-semibold tracking-tight text-[#1C1917] mt-1">
                Pick the voice companion you like best.
              </h2>
            </div>
            <p className="text-xs text-[#57534E]">Click any mascot to set them live on your Voice Console.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {MASCOT_CATALOG.map((m) => {
              const selected = crewActive === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setCrewActive(m.id);
                    setMascot(m.id);
                  }}
                  className={`p-6 rounded-3xl border text-left transition-all duration-300 flex flex-col items-center gap-4 ${
                    selected
                      ? "bg-[#FCFBF7] border-[#C2410C] shadow-dock -translate-y-1"
                      : "bg-[#FCFBF7]/75 border-[#DDD6C8] hover:border-[#1C1917]"
                  }`}
                >
                  <div className="w-24 h-24 rounded-full bg-[#0F172A] shadow-orb overflow-hidden border-2 border-[#EAE5DA]">
                    <CueMascot
                      variant={m.id}
                      mood={selected ? "listening" : "idle"}
                      lookX={cursorLookX}
                      audioEnergy={selected ? 0.45 : 0}
                    />
                  </div>
                  <div className="text-center space-y-1">
                    <p className="text-sm font-semibold text-[#1C1917]">{m.name}</p>
                    <p className="text-xs text-[#78716C]">{m.tagline}</p>
                    <span
                      className={`inline-block mt-2 px-2.5 py-0.5 rounded-full text-[10px] font-mono ${
                        selected ? "bg-[#FFF7ED] text-[#C2410C]" : "bg-[#EAE5DA] text-[#57534E]"
                      }`}
                    >
                      {selected ? "Active Companion" : "Select"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* SECTION 5 — PLANS & FOOTER WITH CLASSIC CUE PEEK SURPRISE #4 */}
      <section id="plans" className="max-w-6xl mx-auto px-4 sm:px-8 py-20">
        <div className="mb-10">
          <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#C2410C]">
            04 · Simple Store Plans
          </p>
          <h2 className="text-3xl font-semibold tracking-tight text-[#1C1917] mt-1">
            Start free. Upgrade as your counter grows.
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[
            {
              name: "Free",
              price: "₹0",
              sub: "Single-store starter",
              feats: ["60 voice turns / day", "Inventory & Sales ledger", "Customer & Supplier Khata", "PDF bill export"],
              accent: false,
            },
            {
              name: "Growth",
              price: "₹499",
              sub: "Per month · Busy counters",
              feats: ["500 voice turns / day", "Hey Cue hands-free wake mode", "30-day rolling AI memory", "Multi-item & split billing"],
              accent: true,
            },
            {
              name: "Pro",
              price: "₹1,499",
              sub: "Per month · High-volume retail",
              feats: ["Unlimited voice turns", "Priority Whisper + Gemini routing", "₹5,000+ audit confirmation", "Multi-device cloud sync"],
              accent: false,
            },
          ].map((plan) => (
            <div
              key={plan.name}
              className={`p-6 rounded-3xl border flex flex-col justify-between space-y-6 ${
                plan.accent
                  ? "bg-[#FCFBF7] border-[#C2410C] shadow-dock"
                  : "bg-[#FCFBF7]/80 border-[#DDD6C8] shadow-slip"
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">{plan.name}</span>
                  {plan.accent && (
                    <span className="px-2 py-0.5 rounded-full bg-[#FFF7ED] text-[#C2410C] text-[10px] font-mono">
                      Popular
                    </span>
                  )}
                </div>
                <p className="text-3xl font-mono font-semibold tabular-nums">
                  {plan.price}
                  <span className="text-xs font-sans font-normal text-[#78716C]"> /mo</span>
                </p>
                <p className="text-xs text-[#78716C]">{plan.sub}</p>
                <ul className="pt-4 space-y-2 border-t border-[#DDD6C8]">
                  {plan.feats.map((f) => (
                    <li key={f} className="flex items-center gap-2 text-xs text-[#57534E]">
                      <Check className="w-3.5 h-3.5 text-[#15803D] shrink-0" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Link
                href="/"
                className={`w-full py-2.5 rounded-full text-xs font-medium text-center transition-colors ${
                  plan.accent
                    ? "bg-[#1C1917] text-[#FCFBF7] hover:bg-[#C2410C]"
                    : "bg-[#EAE5DA] text-[#1C1917] hover:bg-[#1C1917] hover:text-[#FCFBF7]"
                }`}
              >
                Open Voice Console
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* Final Footer with Classic Cue Peeking Up on Scroll */}
      <footer ref={footerRef} className="border-t border-[#DDD6C8] bg-[#FCFBF7] overflow-hidden">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 py-12 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            <div
              className={`w-16 h-16 rounded-full bg-[#0F172A] shadow-orb overflow-hidden transition-all duration-700 ${
                footerPeek ? "translate-y-0 opacity-100 scale-100" : "translate-y-8 opacity-0 scale-90"
              }`}
            >
              <CueMascot variant="classic" mood={footerPeek ? "listening" : "idle"} lookX={cursorLookX} audioEnergy={0.35} />
            </div>
            <div>
              <p className="text-base font-semibold text-[#1C1917]">Ready to run your counter by voice?</p>
              <p className="text-xs text-[#78716C]">
                Built with zero-guessing safety ·{" "}
                <span className="inline-flex items-center gap-1 text-[#15803D]">
                  <ShieldCheck className="w-3 h-3" /> Verified Audit Trail
                </span>
              </p>
            </div>
          </div>

          <Link
            href="/"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-xs font-medium bg-[#C2410C] text-white hover:bg-[#9A3412] transition-colors shadow-slip"
          >
            <span>Start Now</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </footer>
    </div>
  );
}
