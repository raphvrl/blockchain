/**
 * Règles du litige, côté interface. Miroir de `voteDispute` dans le contrat :
 * seul un sponsor non validateur, qui n'a pas encore voté, peut voter, et une
 * solution gagne si elle dépasse strictement 50 % du total.
 */

export type DisputeEligibility = { canVote: boolean; reason: string };

export function disputeEligibility(input: {
  connected: boolean;
  isValidator: boolean;
  sponsorAmount: bigint;
  alreadyVoted: boolean;
}): DisputeEligibility {
  if (!input.connected) {
    return { canVote: false, reason: "Connecte-toi pour trancher le litige." };
  }
  if (input.isValidator) {
    return {
      canVote: false,
      reason: "Les validateurs ne votent pas dans le litige : ils ont déjà voté.",
    };
  }
  if (input.alreadyVoted) {
    return { canVote: false, reason: "Tu as déjà voté dans ce litige." };
  }
  if (input.sponsorAmount === 0n) {
    return {
      canVote: false,
      reason: "Seuls les sponsors de cette prime peuvent trancher le litige.",
    };
  }
  return { canVote: true, reason: "" };
}

/** Vrai si `weight` dépasse strictement la moitié de `total`. */
export function isMajority(weight: bigint, total: bigint): boolean {
  return total > 0n && weight * 2n > total;
}

/** Part de `weight` dans `total`, en pourcentage avec une décimale. */
export function disputeShare(weight: bigint, total: bigint): number {
  return total > 0n ? Number((weight * 1000n) / total) / 10 : 0;
}
