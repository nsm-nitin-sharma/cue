"use client";

import React from "react";

interface CueLogoProps {
  size?: "sm" | "md" | "lg";
  subtitle?: string;
  className?: string;
}

export function CueLogo({ size = "md", subtitle, className = "" }: CueLogoProps) {
  const wordmarkClasses =
    size === "lg"
      ? "text-[1.5rem] tracking-[-0.032em] font-bold"
      : size === "sm"
        ? "text-[0.9375rem] tracking-[-0.022em] font-semibold"
        : "text-[1.125rem] tracking-[-0.028em] font-bold";

  const markSize =
    size === "lg"
      ? "w-[0.4375rem] h-[0.4375rem]"
      : size === "sm"
        ? "w-[0.3125rem] h-[0.3125rem]"
        : "w-[0.375rem] h-[0.375rem]";

  return (
    <span className={`inline-flex items-baseline gap-1.5 select-none group ${className}`}>
      <span
        className={`relative inline-flex items-center gap-[0.3125rem] text-ink leading-none ${wordmarkClasses}`}
        style={{ fontOpticalSizing: "auto" }}
      >
        <span
          aria-hidden="true"
          className={`inline-block rounded-full bg-vermilion ring-2 ring-vermilion/20 shrink-0 transition-transform duration-150 group-hover:scale-110 ${markSize}`}
        />
        <span>Cue</span>
      </span>
      {subtitle && (
        <span className="ml-1 text-[0.625rem] font-mono uppercase tracking-[0.14em] text-ink-muted leading-none">
          {subtitle}
        </span>
      )}
    </span>
  );
}
