import { useQuery } from "@tanstack/react-query";
import { usePublicClient } from "wagmi";
import { chain } from "../deployment";

/** Horodatage (en secondes) de chaque bloc demandé. */
export function useBlockTimes(blockNumbers: bigint[]) {
  const client = usePublicClient({ chainId: chain.id });
  const unique = [...new Set(blockNumbers.map((b) => b.toString()))].slice(0, 100);

  return useQuery({
    queryKey: ["block-times", unique.join(",")],
    enabled: !!client && unique.length > 0,
    staleTime: Infinity,
    queryFn: async () => {
      const entries = await Promise.all(
        unique.map(async (n) => {
          const block = await client!.getBlock({ blockNumber: BigInt(n) });
          return [n, Number(block.timestamp)] as const;
        }),
      );
      return Object.fromEntries(entries) as Record<string, number>;
    },
  });
}
