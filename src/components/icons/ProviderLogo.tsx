/*
 * Real provider marks (OpenAI, Anthropic, Google Gemini), served from /brand/providers.
 * Source: gilbarbara/logos (CC0 drawings); the marks remain trademarks of their owners
 * and are shown only to name the providers Attentra routes to. See credits.json there.
 */
import { cn } from "@/lib/utils";

export type ProviderKey = "openai" | "anthropic" | "google";

const MARKS: Record<ProviderKey, { src: string; label: string; ink: boolean; ratio: number }> = {
  openai: { src: "/brand/providers/openai.svg", label: "OpenAI", ink: true, ratio: 256 / 260 },
  anthropic: { src: "/brand/providers/anthropic.svg", label: "Anthropic", ink: true, ratio: 256 / 176 },
  google: { src: "/brand/providers/gemini.svg", label: "Google", ink: false, ratio: 1 },
};

export function providerKey(name: string): ProviderKey | null {
  const n = name.toLowerCase();
  if (n.includes("openai") || n.startsWith("gpt") || n.startsWith("o1") || n.startsWith("o3") || n.startsWith("o4")) return "openai";
  if (n.includes("anthropic") || n.includes("claude")) return "anthropic";
  if (n.includes("google") || n.includes("gemini")) return "google";
  return null;
}

/**
 * `tone="dark"` turns the black marks white for dark grounds.
 * Decorative by default (the provider is named in text next to it); pass `label` to announce it.
 */
export function ProviderLogo({
  provider,
  size = 16,
  tone = "light",
  label,
  className,
}: {
  provider: string;
  size?: number;
  tone?: "light" | "dark";
  label?: boolean;
  className?: string;
}) {
  const key = providerKey(provider);
  if (!key) return null;
  const mark = MARKS[key];
  const w = Math.round(size * Math.max(1, mark.ratio));
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={mark.src}
      width={w}
      height={size}
      alt={label ? mark.label : ""}
      aria-hidden={label ? undefined : true}
      draggable={false}
      className={cn("inline-block shrink-0 object-contain", mark.ink && tone === "dark" && "invert", className)}
      style={{ width: w, height: size }}
    />
  );
}
