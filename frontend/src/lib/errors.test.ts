import { describe, expect, it } from "vitest";
import { ContractFunctionRevertedError, UserRejectedRequestError } from "viem";
import { openBountyAbi } from "../contract/openBountyAbi";
import { describeError } from "./errors";

/** Erreur de contrat « revert » avec un nom et des arguments décodés. */
function revert(errorName: string, args: readonly unknown[] = []) {
  const error = new ContractFunctionRevertedError({
    abi: openBountyAbi,
    functionName: "voteDispute",
  });
  (error as unknown as { data: unknown }).data = { errorName, args };
  return error;
}

describe("describeError", () => {
  it("traduit une erreur de contrat connue", () => {
    const r = describeError(revert("NotCandidate", [0n, 2n]));
    expect(r.rejected).toBe(false);
    expect(r.message).toContain("pas reçu de vote");
  });

  it("traduit un vote de validateur refusé au litige", () => {
    const r = describeError(revert("ValidatorCannotVoteDispute"));
    expect(r.message).toContain("ne vote pas dans le litige");
  });

  it("explique le statut quand la prime n'est pas dans le bon état", () => {
    const r = describeError(revert("WrongStatus", [4]));
    expect(r.message).toContain("En litige");
  });

  it("signale un refus dans le portefeuille sans rien envoyer", () => {
    const r = describeError(new UserRejectedRequestError(new Error("User rejected")));
    expect(r.rejected).toBe(true);
    expect(r.message).toContain("Rien n'a été envoyé");
  });

  it("garde le message d'origine pour une erreur inconnue", () => {
    expect(describeError(new Error("boom"))).toEqual({ rejected: false, message: "boom" });
  });

  it("gère une valeur qui n'est pas une erreur", () => {
    const r = describeError("texte");
    expect(r.rejected).toBe(false);
    expect(typeof r.message).toBe("string");
  });
});
