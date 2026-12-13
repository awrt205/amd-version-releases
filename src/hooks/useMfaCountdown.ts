import { useEffect, useState } from 'react';
import { getMfaTimeRemaining } from '../utils/mfaVault';
import { subscribeUiTick } from '../utils/uiTicker';

/** Tick only while a TOTP preview is visible; shares the single visibility-aware UI clock. */
export function useMfaCountdown(active: boolean): number {
  const [remaining, setRemaining] = useState(getMfaTimeRemaining);
  useEffect(() => {
    if (!active) return;
    // Resuming a dialog uses wall time, not the last hidden countdown value.
    setRemaining(getMfaTimeRemaining());
    return subscribeUiTick(() => {
      const next = getMfaTimeRemaining();
      setRemaining((prev) => (prev === next ? prev : next));
    }, 1);
  }, [active]);
  return remaining;
}
