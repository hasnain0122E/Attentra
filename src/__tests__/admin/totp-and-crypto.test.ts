import { beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";

import {
  AdminKeyMissingError,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  loadAdminKey,
} from "@/lib/admin/crypto";
import { clientIp, ipAllowed } from "@/lib/admin/ip";
import { base32Encode, otpauthUrl, timeStep, totpAt, verifyTotp } from "@/lib/admin/totp";

// RFC 6238 Appendix B secret (ASCII "12345678901234567890"), SHA-1.
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));

beforeAll(() => {
  process.env.ADMIN_TOTP_KEY = randomBytes(32).toString("base64");
});

describe("TOTP (RFC 6238)", () => {
  it("matches the RFC test vectors (last 6 digits)", () => {
    expect(totpAt(RFC_SECRET, Math.floor(59 / 30))).toBe("287082");
    expect(totpAt(RFC_SECRET, Math.floor(1111111109 / 30))).toBe("081804");
    expect(totpAt(RFC_SECRET, Math.floor(1234567890 / 30))).toBe("005924");
  });

  it("accepts ±1 step and nothing wider", () => {
    const now = 1_700_000_000_000;
    const step = timeStep(now);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step - 1), { nowMs: now })).toBe(step - 1);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step + 1), { nowMs: now })).toBe(step + 1);
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, step + 2), { nowMs: now })).toBeNull();
    expect(verifyTotp(RFC_SECRET, "12345", { nowMs: now })).toBeNull();
    expect(verifyTotp(RFC_SECRET, "abcdef", { nowMs: now })).toBeNull();
  });

  it("refuses a code from a step already used", () => {
    const now = 1_700_000_000_000;
    const step = timeStep(now);
    const code = totpAt(RFC_SECRET, step);
    expect(verifyTotp(RFC_SECRET, code, { nowMs: now, lastUsedStep: step })).toBeNull();
    expect(verifyTotp(RFC_SECRET, code, { nowMs: now, lastUsedStep: step - 1 })).toBe(step);
  });

  it("builds a standard otpauth link", () => {
    const url = otpauthUrl("ABC", "a@x.com");
    expect(url.startsWith("otpauth://totp/Attentra%20Admin%3Aa%40x.com?")).toBe(true);
    expect(url).toContain("period=30");
    expect(url).toContain("digits=6");
  });
});

describe("secrets at rest", () => {
  it("round-trips with AES-256-GCM and rejects tampering", () => {
    const sample = base32Encode(randomBytes(10));
    const enc = encryptSecret(sample);
    expect(enc).not.toContain(sample);
    expect(decryptSecret(enc)).toBe(sample);
    const [iv, tag, body] = enc.split(".");
    const tampered = [iv, tag, Buffer.from("x" + body).toString("base64url")].join(".");
    expect(() => decryptSecret(tampered)).toThrow();
  });

  it("refuses to work without a 32-byte ADMIN_TOTP_KEY", () => {
    expect(() => loadAdminKey("")).toThrow(AdminKeyMissingError);
    expect(() => loadAdminKey(Buffer.from("short").toString("base64"))).toThrow(AdminKeyMissingError);
  });

  it("generates 10 distinct recovery codes and hashes them case-insensitively", () => {
    const codes = generateRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    expect(codes[0]).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(hashRecoveryCode(codes[0]!.toLowerCase().replace(/-/g, " "))).toBe(hashRecoveryCode(codes[0]!));
    expect(hashRecoveryCode(codes[0]!)).not.toContain(codes[0]!.replace(/-/g, ""));
  });
});

describe("IP allowlist", () => {
  it("allows everyone when empty and matches IPs and IPv4 CIDRs", () => {
    expect(ipAllowed("1.2.3.4", "")).toBe(true);
    expect(ipAllowed("10.0.5.9", "10.0.0.0/16")).toBe(true);
    expect(ipAllowed("10.1.5.9", "10.0.0.0/16")).toBe(false);
    expect(ipAllowed("::ffff:192.168.1.7", "192.168.1.7")).toBe(true);
    expect(ipAllowed(null, "1.2.3.4")).toBe(false);
  });

  it("reads the first forwarded address", () => {
    const h = new Headers({ "x-forwarded-for": "203.0.113.5, 10.0.0.1" });
    expect(clientIp(h)).toBe("203.0.113.5");
  });
});
