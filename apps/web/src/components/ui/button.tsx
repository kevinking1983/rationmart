"use client";

import type { ButtonHTMLAttributes } from "react";

// Its own file so components/ai/ReportAi can use it without importing the whole of ui (which shows ReportAi in AiBadge).

type Variant = "primary" | "accent" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const variantClass: Record<Variant, string> = {
  primary: "bg-primary text-on-primary hover:bg-primary-dark",
  accent: "bg-gold text-on-gold hover:brightness-95",
  secondary: "bg-card text-primary-ink border-[1.5px] border-primary-ink hover:bg-mint",
  ghost: "bg-transparent text-primary-ink hover:bg-mint",
  danger: "bg-danger text-on-primary hover:brightness-95",
};
const sizeClass: Record<Size, string> = { sm: "h-9 px-3 text-label", md: "h-11 px-4 text-title", lg: "h-13 px-5 text-base" };

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  full?: boolean;
}

export function Button({ variant = "primary", size = "md", loading, full, className = "", children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading}
      className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl font-extrabold transition disabled:cursor-not-allowed disabled:opacity-50 ${variantClass[variant]} ${sizeClass[size]} ${full ? "w-full" : ""} ${className}`}
    >
      {loading ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden /> : null}
      {children}
    </button>
  );
}

