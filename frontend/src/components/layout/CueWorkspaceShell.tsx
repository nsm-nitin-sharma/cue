"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { VoiceDeskView } from "@/features/views/VoiceDeskView";
import { InventoryView } from "@/features/views/InventoryView";
import { SalesView } from "@/features/views/SalesView";
import { CustomersView } from "@/features/views/CustomersView";
import { ExpensesView } from "@/features/views/ExpensesView";
import { ReportsView } from "@/features/views/ReportsView";

const TAB_ORDER = ["/", "/inventory", "/sales", "/customers", "/expenses", "/reports"] as const;
type PrimaryTabPath = (typeof TAB_ORDER)[number];

function isPrimaryTabPath(path: string): path is PrimaryTabPath {
  return (TAB_ORDER as readonly string[]).includes(path);
}

/**
 * Persistent zero-latency tab host so switching or swiping across Cue's 6 core
 * sections happens in a single React frame without unmounting AppShell or stalling
 * on Next.js route compilation.
 */
export function CueWorkspaceShell({ initialPath = "/" }: { initialPath?: PrimaryTabPath }) {
  const router = useRouter();
  const [activeTabPath, setActiveTabPath] = useState<PrimaryTabPath>(initialPath);
  const [slideDirection, setSlideDirection] = useState<"next" | "prev" | "none">("none");

  const navigateTo = useCallback(
    (rawTarget: string, explicitDir?: "next" | "prev" | "none") => {
      try {
        const url = new URL(rawTarget, typeof window !== "undefined" ? window.location.origin : "http://localhost");
        const nextPath = url.pathname;
        if (!isPrimaryTabPath(nextPath)) {
          router.push(nextPath + url.search);
          return;
        }
        const curIdx = TAB_ORDER.indexOf(activeTabPath);
        const nextIdx = TAB_ORDER.indexOf(nextPath);
        const dir: "next" | "prev" | "none" =
          explicitDir ??
          (curIdx === -1 || nextIdx === -1 || curIdx === nextIdx
            ? "none"
            : nextIdx > curIdx
              ? "next"
              : "prev");
        setSlideDirection(dir);
        setActiveTabPath(nextPath);

        if (typeof window !== "undefined") {
          const nextUrl = nextPath + url.search;
          const currentUrl = window.location.pathname + window.location.search;
          if (currentUrl !== nextUrl) {
            window.history.pushState(null, "", nextUrl);
          }
          const qParam = url.searchParams.get("q");
          if (nextPath === "/inventory" && qParam) {
            window.dispatchEvent(new CustomEvent("cue:inventory-search", { detail: qParam }));
          }
        }
      } catch {
        // ignore malformed navigation targets
      }
    },
    [activeTabPath, router]
  );

  useEffect(() => {
    const onPopState = () => {
      const p = window.location.pathname;
      if (isPrimaryTabPath(p)) {
        setSlideDirection("none");
        setActiveTabPath(p);
      }
    };
    const onCustomNavigate = (ev: Event) => {
      const target = (ev as CustomEvent<string>).detail;
      if (typeof target === "string" && target.trim()) {
        navigateTo(target);
      }
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("cue:navigate", onCustomNavigate);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("cue:navigate", onCustomNavigate);
    };
  }, [navigateTo]);

  // Intercept any internal <Link> click to one of the 6 primary tabs for 0ms switching
  const handleLinkCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    const anchor = (e.target as HTMLElement | null)?.closest("a");
    if (!anchor) return;
    if (anchor.target === "_blank" || anchor.hasAttribute("download")) return;
    const href = anchor.getAttribute("href");
    if (!href || href.startsWith("http") || href.startsWith("mailto:") || href.startsWith("https://wa.me")) {
      return;
    }
    try {
      const url = new URL(href, window.location.origin);
      if (url.origin === window.location.origin && isPrimaryTabPath(url.pathname)) {
        e.preventDefault();
        navigateTo(url.pathname + url.search);
      }
    } catch {
      // let default handler proceed
    }
  };

  return (
    <div
      onClickCapture={handleLinkCapture}
      className="h-screen overflow-hidden flex flex-col bg-paper text-ink"
    >
      <AppShell
        activeTabPath={activeTabPath}
        onNavigateTab={navigateTo}
        slideDirection={slideDirection}
      >
        {activeTabPath === "/" && <VoiceDeskView />}
        {activeTabPath === "/inventory" && <InventoryView />}
        {activeTabPath === "/sales" && <SalesView />}
        {activeTabPath === "/customers" && <CustomersView />}
        {activeTabPath === "/expenses" && <ExpensesView />}
        {activeTabPath === "/reports" && <ReportsView />}
      </AppShell>
    </div>
  );
}
