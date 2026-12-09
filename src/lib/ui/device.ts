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
 * Starts as the plain desktop tier on the server and on the first client render so
 * server-rendered markup hydrates cleanly, then reads the real device after mount.
 */
export function useDeviceTier(): DeviceTier {
  const [tier, setTier] = useState<DeviceTier>({ phone: false, rich: false });
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const update = () => setTier({ phone: !mq.matches, rich: mq.matches && !isLiteDevice() });
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return tier;
}
