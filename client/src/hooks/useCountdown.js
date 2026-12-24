import { useEffect, useState } from 'react';

export function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.ceil((ms || 0) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function useCountdown(etaMs, syncKey, enabled = true) {
  const [remainingMs, setRemainingMs] = useState(etaMs || 0);

  useEffect(() => {
    setRemainingMs(etaMs || 0);
  }, [etaMs, syncKey]);

  useEffect(() => {
    if (!enabled) return undefined;
    const timer = setInterval(() => {
      setRemainingMs((prev) => Math.max(0, prev - 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [enabled, syncKey]);

  return {
    remainingMs,
    formatted: formatCountdown(remainingMs),
  };
}
