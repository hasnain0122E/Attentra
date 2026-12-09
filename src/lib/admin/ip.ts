/**
 * Attentra — Admin IP allowlist (edge-safe, no Node imports).
 *
 * ADMIN_IP_ALLOWLIST: comma-separated IPv4/IPv6 addresses or IPv4 CIDRs.
 * Empty or unset means no restriction.
 */

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

function normalize(ip: string): string {
  const trimmed = ip.trim().toLowerCase();
  return trimmed.startsWith("::ffff:") ? trimmed.slice(7) : trimmed;
}

export function ipAllowed(ip: string | null | undefined, raw = process.env.ADMIN_IP_ALLOWLIST): boolean {
  const entries = (raw ?? "").split(",").map((e) => e.trim()).filter(Boolean);
  if (entries.length === 0) return true;
  if (!ip) return false;
  const addr = normalize(ip);
  return entries.some((entry) => {
    const [base, bitsRaw] = entry.split("/");
    if (bitsRaw === undefined) return normalize(base) === addr;
    const bits = Number(bitsRaw);
    const a = ipv4ToInt(addr);
    const b = ipv4ToInt(normalize(base));
    if (a === null || b === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
    if (bits === 0) return true;
    const mask = (0xffffffff << (32 - bits)) >>> 0;
    return ((a & mask) >>> 0) === ((b & mask) >>> 0);
  });
}

/** First address in x-forwarded-for, else x-real-ip. */
export function clientIp(headers: { get(name: string): string | null }): string | null {
  const fwd = headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim() || null;
  return headers.get("x-real-ip");
}
