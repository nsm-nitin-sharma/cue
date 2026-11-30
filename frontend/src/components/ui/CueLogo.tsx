"use client";

import React from "react";

interface CueLogoProps {
  size?: "sm" | "md" | "lg";
  subtitle?: string;
}

export function CueLogo({ size = "md", subtitle }: CueLogoProps) {
  const textSize =
    size === "lg"
      ? "text-2xl"
      : size === "sm"
        ? "text-[15px]"
        : "text-lg";

  return (
    <span className="inline-flex items-baseline gap-1.5 select-none group">
      <span
        className={`relative inline-flex items-baseline font-bold tracking-[-0.05em] text-ink ${textSize} leading-none`}
      >
        Cue
      </span>
      {subtitle && (
        <span className="ml-1.5 text-[10px] font-mono uppercase tracking-[0.16em] text-ink-muted">
          {subtitle}
        </span>
      )}
    </span>
  );
}
