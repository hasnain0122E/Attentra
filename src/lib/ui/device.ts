"use client";

import { useEffect, useState } from "react";

/** Low-end or data-saving device: few cores, little memory, or the Save-Data hint. */
export function isLiteDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const n = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return (
    (n.hardwareConcurrency ?? 8) <= 4 ||
    (n.deviceMemory !== undefined && n.deviceMemory <= 4) ||
    Boolean(n.connection?.saveData)
  );
}

export type DeviceTier = {
  /** Narrower than 768px: lighter layouts and animations. */
  phone: boolean;
  /** Heavy effects (WebGL, text scramble, glows) are allowed. */
  rich: boolean;
};

/**
 * Only call from components that render on the client alone (ssr: false), or read
 * the value after mount, so server and client markup agree.
 */
export function useDeviceTier(): DeviceTier {
  const [tier, setTier] = useState<DeviceTier>(() => {
    if (typeof window === "undefined") return { phone: false, rich: false };
    const phone = !window.matchMedia("(min-width: 768px)").matches;
    return { phone, rich: !phone && !isLiteDevice() };
  });
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const update = () => setTier({ phone: !mq.matches, rich: mq.matches && !isLiteDevice() });
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return tier;
}
