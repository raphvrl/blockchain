import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { network } from "hardhat";
import { parseEther } from "viem";

// Chargés dynamiquement : le frontend a sa propre configuration TypeScript.
const FRONTEND_ABI = "../frontend/src/contract/openBountyAbi.ts";
const FRONTEND_TYPES = "../frontend/src/contract/types.ts";
const { openBountyAbi } = (await import(FRONTEND_ABI)) as { openBountyAbi: unknown };
const { Status } = (await import(FRONTEND_TYPES)) as { Status: Record<string, number> };

/**
 * Tests de cohérence entre le contrat et le frontend. Ils échouent si on
 * modifie le contrat sans relancer `npm --prefix frontend run export-abi`,
 * ou si la durée du litige ou les statuts divergent.
 */

const artifact = JSON.parse(
  readFileSync(
    new URL("../artifacts/contracts/OpenBounty.sol/OpenBounty.json", import.meta.url),
    "utf8",
  ),
);

describe("cohérence contrat / frontend", async function () {
  const { viem, networkHelpers } = await network.create();

  it("l'ABI du frontend est celle du contrat compilé", function () {
    assert.deepEqual(openBountyAbi, artifact.abi);
  });

  it("la durée du litige du frontend est celle du contrat", async function () {
    const deployment = readFileSync(
      new URL("../frontend/src/deployment.ts", import.meta.url),
      "utf8",
    );
    const match = deployment.match(
      /DISPUTE_PERIOD_SECONDS\s*=\s*(\d+)n\s*\*\s*(\d+)n\s*\*\s*(\d+)n/,
    );
    assert.ok(match, "DISPUTE_PERIOD_SECONDS introuvable dans deployment.ts");
    const fromFrontend = BigInt(match[1]) * BigInt(match[2]) * BigInt(match[3]);

    const ob = await viem.deployContract("OpenBounty");
    assert.equal(await ob.read.DISPUTE_PERIOD(), fromFrontend);
  });

  it("les valeurs de Status du frontend correspondent au contrat réel", async function () {
    const ob = await viem.deployContract("OpenBounty");
    const [creator, v1, v2, v3, sponsorA, sponsorB, devAlice, devBob] =
      await viem.getWalletClients();
    const now = BigInt(await networkHelpers.time.latest());
    const subDl = now + 3600n;
    const revDl = now + 7200n;
    const vals = [v1.account.address, v2.account.address, v3.account.address] as const;
    const status = async () => Number(await ob.read.getStatus([0n]));

    await ob.write.createBounty(["cid", vals, subDl, revDl], {
      account: creator.account,
      value: parseEther("1"),
    });
    await ob.write.fundBounty([0n], { account: sponsorA.account, value: parseEther("0.5") });
    await ob.write.fundBounty([0n], { account: sponsorB.account, value: parseEther("0.6") });
    await ob.write.submitSolution([0n, "pr1", "c1"], { account: devAlice.account });
    await ob.write.submitSolution([0n, "pr2", "c2"], { account: devBob.account });
    assert.equal(await status(), Status.OPEN);

    await networkHelpers.time.increaseTo(subDl);
    assert.equal(await status(), Status.REVIEW);
    await ob.write.approveSolution([0n, 0n], { account: v1.account });
    await ob.write.approveSolution([0n, 1n], { account: v2.account });

    await networkHelpers.time.increaseTo(revDl);
    assert.equal(await status(), Status.DISPUTED);

    await ob.write.voteDispute([0n, 0n], { account: sponsorA.account });
    await ob.write.voteDispute([0n, 0n], { account: sponsorB.account });
    assert.equal(await status(), Status.AWARDED);
  });
});
