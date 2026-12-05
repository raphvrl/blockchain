import assert from "node:assert/strict";
import { describe, it } from "node:test";

// Le scénario de bout en bout et la démo locale sont des scripts : on les
// exécute ici et on vérifie leur résultat. Ils ont leurs propres assertions.

// Chargés dynamiquement (chemins en variables) : le typecheck racine ne suit pas les scripts.
const SCENARIO = "../scripts/openbounty-scenario.ts";
const SEED = "../scripts/seed-local.ts";

describe("scripts de démonstration", function () {
  it("le scénario de bout en bout (parcours A et B) va jusqu'au bout", async function () {
    await import(SCENARIO);
  });

  it("la démo locale crée 5 primes aux statuts attendus par le frontend", async function () {
    process.env.SEED_NETWORK = "hardhatMainnet";
    const seed = (await import(SEED)) as {
      statuses: number[];
      contractAddress: string;
    };
    // OPEN, REVIEW, AWARDED, EXPIRED, DISPUTED
    assert.deepEqual(seed.statuses, [0, 1, 2, 3, 4]);
    // Le frontend local attend le premier contrat déployé sur un nœud neuf
    assert.equal(seed.contractAddress.toLowerCase(), "0x5fbdb2315678afecb367f032d93f642f64180aa3");
  });
});
