import { useEffect, useState } from "react";
import { useChainClock } from "./useChainClock";

/** Heure actuelle de la blockchain en secondes, mise à jour chaque seconde. */
export function useNow() {
  const chainNow = useChainClock();
  const [now, setNow] = useState(() => chainNow());
  useEffect(() => {
    const id = setInterval(() => setNow(chainNow()), 1000);
    return () => clearInterval(id);
  }, [chainNow]);
  return now;
}
