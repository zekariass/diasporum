import { useEffect, useState } from "react";

import { remainingSeconds } from "../utils/ticket-order-state";

/**
 * Live seconds remaining until `expiresAt` (ISO). Ticks once a second and
 * stops at 0. State only changes inside the interval callback.
 */
export function useCountdown(expiresAt: string | null | undefined): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!expiresAt) return;
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (remainingSeconds(expiresAt, t) <= 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);

  return remainingSeconds(expiresAt, now);
}
