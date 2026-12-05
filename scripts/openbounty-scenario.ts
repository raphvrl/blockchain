import assert from "node:assert/strict";
import { network } from "hardhat";
import { formatEther, parseEther } from "viem";

/**
 * Scénario de bout en bout sur le réseau simulé (aucun ETH réel).
 *
 *   1. Parcours A : désaccord des validateurs -> litige -> majorité des
 *      sponsors -> retrait du gagnant.
 *   2. Parcours B : désaccord sans majorité -> expiration -> remboursements.
 *
 * Usage : npx hardhat run scripts/openbounty-scenario.ts
 */
const STATUS = ["OPEN", "REVIEW", "AWARDED", "EXPIRED", "DISPUTED"];

const { viem, networkHelpers } = await network.create();
const publicClient = await viem.getPublicClient();
const [creator, v1, v2, v3, sponsorA, sponsorB, devAlice, devBob, devCarol] =
  await viem.getWalletClients();

const validators = [
  v1.account.address,
  v2.account.address,
  v3.account.address,
] as const;

async function deployBounty(label: string) {
  console.log(`\n=== ${label} ===`);
  const ob = await viem.deployContract("OpenBounty");
  const now = BigInt(await networkHelpers.time.latest());
  const subDl = now + 3600n;
  const revDl = now + 7200n;

  await ob.write.createBounty(["ipfs://bug", validators, subDl, revDl], {
    account: creator.account,
    value: parseEther("1"),
  });
  await ob.write.fundBounty([0n], {
    account: sponsorA.account,
    value: parseEther("0.5"),
  });
  await ob.write.fundBounty([0n], {
    account: sponsorB.account,
    value: parseEther("0.6"),
  });
  const total = (await ob.read.getBounty([0n])).totalReward;
  console.log(`Prime créée : ${formatEther(total)} ETH, statut ${STATUS[Number(await ob.read.getStatus([0n]))]}`);

  await ob.write.submitSolution([0n, "https://github.com/acme/x/pull/1", "aaaaaaa"], {
    account: devAlice.account,
  });
  await ob.write.submitSolution([0n, "https://github.com/acme/x/pull/2", "bbbbbbb"], {
    account: devBob.account,
  });
  await ob.write.submitSolution([0n, "https://github.com/acme/x/pull/3", "ccccccc"], {
    account: devCarol.account,
  });

  await networkHelpers.time.increaseTo(subDl);
  return { ob, revDl, total };
}

async function status(ob: Awaited<ReturnType<typeof deployBounty>>["ob"]) {
  return STATUS[Number(await ob.read.getStatus([0n]))];
}

// --- Parcours A : litige tranché par les sponsors --------------------------
{
  const { ob, revDl } = await deployBounty("Parcours A : litige tranché par les sponsors");

  // Les validateurs ne tombent pas d'accord : chacun vote une solution différente
  await ob.write.approveSolution([0n, 0n], { account: v1.account });
  await ob.write.approveSolution([0n, 1n], { account: v2.account });
  await ob.write.approveSolution([0n, 2n], { account: v3.account });
  console.log("Candidats au litige :", (await ob.read.getCandidates([0n])).map(String).join(", "));

  await networkHelpers.time.increaseTo(revDl);
  console.log("Fin de la revue, statut :", await status(ob));

  // sponsorA (0,5 ETH) ne suffit pas ; avec sponsorB (0,6 ETH) : 1,1 / 2,1 > 50 %
  await ob.write.voteDispute([0n, 2n], { account: sponsorA.account });
  console.log("Après le vote de sponsorA, statut :", await status(ob));
  await ob.write.voteDispute([0n, 2n], { account: sponsorB.account });
  console.log("Après le vote de sponsorB, statut :", await status(ob));

  assert.equal(await status(ob), "AWARDED");
  assert.equal((await ob.read.getBounty([0n])).winningSubmissionId, 2n);

  await ob.write.withdraw({ account: devCarol.account });
  assert.equal(await ob.read.totalLiabilities(), 0n);
  assert.equal(await publicClient.getBalance({ address: ob.address }), 0n);
  console.log("OK : Carol a retiré 2,1 ETH, le contrat est vide.");
}

// --- Parcours B : pas de majorité -> expiration -> remboursements ----------
{
  const { ob, revDl, total } = await deployBounty("Parcours B : pas de majorité, remboursements");

  await ob.write.approveSolution([0n, 0n], { account: v1.account });
  await ob.write.approveSolution([0n, 1n], { account: v2.account });
  await networkHelpers.time.increaseTo(revDl);
  console.log("Fin de la revue, statut :", await status(ob));

  // Un seul sponsor vote : 0,5 ETH sur 2,1, pas de majorité
  await ob.write.voteDispute([0n, 0n], { account: sponsorA.account });
  console.log("Un seul vote de sponsor, statut :", await status(ob));

  await networkHelpers.time.increase(3 * 24 * 3600 + 60);
  console.log("Litige terminé, statut :", await status(ob));

  for (const sponsor of [creator, sponsorA, sponsorB]) {
    await ob.write.claimRefund([0n], { account: sponsor.account });
    await ob.write.withdraw({ account: sponsor.account });
  }
  assert.equal(await ob.read.totalLiabilities(), 0n);
  assert.equal(await publicClient.getBalance({ address: ob.address }), 0n);
  console.log(`OK : ${formatEther(total)} ETH remboursés, le contrat est vide.`);
}
