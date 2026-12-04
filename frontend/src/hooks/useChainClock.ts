import { useCallback, useRef } from "react";
import { useBlock } from "wagmi";
import { chain } from "../deployment";

/**
 * Heure de la BLOCKCHAIN (et non celle de l'ordinateur).
 * Le contrat compare les dates au `block.timestamp` : le formulaire doit
 * donc calculer « maintenant + 5 minutes » avec la même horloge.
 * Retourne une fonction qui donne l'heure actuelle de la chaîne, en secondes.
 */
export function useChainClock() {
  const { data } = useBlock({ chainId: chain.id, query: { refetchInterval: 10_000 } });
  const offset = useRef(0);

  if (data) {
    // écart entre l'horloge de la chaîne et celle de l'ordinateur
    offset.current = Number(data.timestamp) - Math.floor(Date.now() / 1000);
  }

  return useCallback(() => Math.floor(Date.now() / 1000) + offset.current, []);
}
