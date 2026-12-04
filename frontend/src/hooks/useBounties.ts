import { useReadContract, useReadContracts } from "wagmi";
import { openBountyAbi } from "../contract/openBountyAbi";
import type { BountyView } from "../contract/types";
import { chain, OPEN_BOUNTY_ADDRESS } from "../deployment";

const base = {
  address: OPEN_BOUNTY_ADDRESS,
  abi: openBountyAbi,
  chainId: chain.id,
} as const;

/** Liste de toutes les primes, lues directement sur la blockchain. */
export function useBounties() {
  const count = useReadContract({
    ...base,
    functionName: "bountyCount",
    query: { refetchInterval: 10_000 },
  });

  const ids = Array.from({ length: Number(count.data ?? 0n) }, (_, i) => BigInt(i));

  const details = useReadContracts({
    contracts: ids.map((id) => ({
      ...base,
      functionName: "getBounty" as const,
      args: [id] as const,
    })),
    query: { enabled: ids.length > 0, refetchInterval: 10_000 },
  });

  const bounties: BountyView[] = (details.data ?? [])
    .map((r) => (r.status === "success" ? (r.result as BountyView) : undefined))
    .filter((b): b is BountyView => !!b);

  return {
    bounties,
    isLoading: count.isLoading || (ids.length > 0 && details.isLoading),
    error: count.error ?? details.error,
  };
}

export { base as contractBase };
