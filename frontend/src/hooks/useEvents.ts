import { useQuery } from "@tanstack/react-query";
import { createPublicClient, http } from "viem";
import { openBountyAbi } from "../contract/openBountyAbi";
import { chain, DEPLOY_BLOCK, LOG_ENDPOINTS, OPEN_BOUNTY_ADDRESS } from "../deployment";

/** Lit les événements entre deux blocs, par morceaux de `maxRange` blocs. */
async function fetchRange(url: string, maxRange: bigint) {
  const client = createPublicClient({ chain, transport: http(url, { retryCount: 1 }) });
  const latest = await client.getBlockNumber();

  const ranges: [bigint, bigint][] = [];
  for (let from = DEPLOY_BLOCK; from <= latest; from += maxRange) {
    const to = from + maxRange - 1n > latest ? latest : from + maxRange - 1n;
    ranges.push([from, to]);
  }

  const results = [];
  const CONCURRENCY = 4;
  for (let i = 0; i < ranges.length; i += CONCURRENCY) {
    const batch = await Promise.all(
      ranges.slice(i, i + CONCURRENCY).map(([fromBlock, toBlock]) =>
        client.getContractEvents({
          address: OPEN_BOUNTY_ADDRESS,
          abi: openBountyAbi,
          strict: true,
          fromBlock,
          toBlock,
        }),
      ),
    );
    results.push(...batch.flat());
  }
  return results;
}

/**
 * Lit TOUS les événements du contrat depuis son déploiement.
 * Le contrat est la seule source de vérité : pas de base de données.
 */
export function useEvents() {
  return useQuery({
    queryKey: ["events", OPEN_BOUNTY_ADDRESS],
    refetchInterval: 10_000,
    queryFn: async () => {
      let lastError: unknown;
      for (const { url, maxRange } of LOG_ENDPOINTS) {
        try {
          return await fetchRange(url, maxRange);
        } catch (error) {
          lastError = error; // on essaie le RPC suivant
        }
      }
      throw lastError;
    },
  });
}

export type BountyEvent = NonNullable<ReturnType<typeof useEvents>["data"]>[number];

/** Identifiant de prime concerné par un événement (si applicable). */
export function eventBountyId(event: BountyEvent): bigint | undefined {
  return "bountyId" in event.args ? (event.args.bountyId as bigint) : undefined;
}

/** Vrai si l'adresse apparaît dans les arguments de l'événement. */
export function eventInvolves(event: BountyEvent, address?: string) {
  if (!address) return false;
  const a = address.toLowerCase();
  const args = event.args as Record<string, unknown>;
  return ["creator", "sponsor", "developer", "validator", "winner", "account"].some(
    (key) => typeof args[key] === "string" && (args[key] as string).toLowerCase() === a,
  );
}
