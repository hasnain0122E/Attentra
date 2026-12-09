/**
 * Attentra — Admin secrets at rest.
 *
 * TOTP secrets are encrypted with AES-256-GCM under ADMIN_TOTP_KEY
 * (32 random bytes, base64). Session tokens and recovery codes are stored
 * only as SHA-256 hashes.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";

export class AdminKeyMissingError extends Error {
  constructor() {
    super("ADMIN_TOTP_KEY is not set (or is not 32 bytes of base64). Admin sign-in is disabled until it is configured.");
    this.name = "AdminKeyMissingError";
  }
}

export function loadAdminKey(raw = process.env.ADMIN_TOTP_KEY): Buffer {
  if (!raw) throw new AdminKeyMissingError();
  const key = Buffer.from(raw.trim(), "base64");
  if (key.length !== 32) throw new AdminKeyMissingError();
  return key;
}

export function adminKeyConfigured(raw = process.env.ADMIN_TOTP_KEY): boolean {
  try {
    loadAdminKey(raw);
    return true;
  } catch {
    return false;
  }
}

/** iv.tag.ciphertext, each base64url. */
export function encryptSecret(plain: string, key = loadAdminKey()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", new Uint8Array(key), new Uint8Array(iv));
  const enc = Buffer.concat([new Uint8Array(cipher.update(plain, "utf8")), new Uint8Array(cipher.final())]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}

export function decryptSecret(payload: string, key = loadAdminKey()): string {
  const [iv, tag, enc] = payload.split(".").map((p) => Buffer.from(p, "base64url"));
  if (!iv || !tag || !enc) throw new Error("Malformed encrypted secret");
  const decipher = createDecipheriv("aes-256-gcm", new Uint8Array(key), new Uint8Array(iv));
  decipher.setAuthTag(new Uint8Array(tag));
  return Buffer.concat([new Uint8Array(decipher.update(new Uint8Array(enc))), new Uint8Array(decipher.final())]).toString("utf8");
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ab.length === bb.length && ab.length > 0 && timingSafeEqual(new Uint8Array(ab), new Uint8Array(bb));
}

const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** 10 codes like "K7Q2-M9XD-4TPA". Show once; store only hashes. */
export function generateRecoveryCodes(count = 10): string[] {
  return Array.from({ length: count }, () => {
    const bytes = randomBytes(12);
    const chars = [...bytes].map((b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]).join("");
    return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
  });
}

export function normalizeRecoveryCode(code: string): string {
  return code.replace(/[\s-]/g, "").toUpperCase();
}

export function hashRecoveryCode(code: string): string {
  return sha256(`recovery:${normalizeRecoveryCode(code)}`);
}
