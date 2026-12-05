import { describe, expect, it } from "vitest";
import { acceptsSamplingParams } from "@/lib/providers/anthropic";

describe("acceptsSamplingParams", () => {
  it.each([
    "claude-3-5-haiku-20241022",
    "claude-3-7-sonnet-20250219",
    "claude-3-opus-20240229",
    "claude-sonnet-4-20250514",
    "claude-opus-4-1",
    "claude-sonnet-4-5",
    "claude-haiku-4-5",
    "claude-haiku-4-5-20251001",
    "claude-opus-4-6",
    "claude-sonnet-4-6",
  ])("keeps temperature for %s", (id) => {
    expect(acceptsSamplingParams(id)).toBe(true);
  });

  it.each([
    "claude-opus-4-7",
    "claude-opus-4-8",
    "claude-opus-5",
    "claude-opus-5-5",
    "claude-sonnet-5",
    "claude-sonnet-5-5",
    "claude-haiku-5-5",
    "claude-fable-5",
    "claude-fable-5-2",
    "some-unknown-model",
  ])("drops temperature for %s", (id) => {
    expect(acceptsSamplingParams(id)).toBe(false);
  });
});
