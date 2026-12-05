/**
 * Prépare un nœud LOCAL avec 5 primes de démonstration pour tester
 * le frontend sans dépenser d'ETH de test.
 *
 *   Terminal 1 : npx hardhat node
 *   Terminal 2 : npm run seed:local
 *   Terminal 3 : VITE_NETWORK=local npm --prefix frontend run dev
 *
 * Rien n'est envoyé sur Base Sepolia : tout reste sur ton ordinateur.
 */
import { network } from "hardhat";
import { parseEther } from "viem";

// Par défaut le nœud local ; SEED_NETWORK permet de lancer les tests sur le réseau simulé.
const { viem, networkHelpers } = await network.create({
  network: process.env.SEED_NETWORK ?? "localhost",
});
const publicClient = await viem.getPublicClient();
const wallets = await viem.getWalletClients();
const [creator, validator1, validator2, validator3, sponsorA, sponsorB, devAlice, devBob] = wallets;

const validators = [
  validator1.account.address,
  validator2.account.address,
  validator3.account.address,
] as const;

const openBounty = await viem.deployContract("OpenBounty");
console.log("OpenBounty (local) :", openBounty.address);
export const contractAddress = openBounty.address;
export const statuses: number[] = [];

async function latest() {
  return BigInt(await networkHelpers.time.latest());
}

async function create(
  description: string,
  submitIn: number,
  reviewIn: number,
  deposit: string,
  by = creator,
) {
  const now = await latest();
  await openBounty.write.createBounty(
    [description, validators, now + BigInt(submitIn), now + BigInt(reviewIn)],
    { account: by.account, value: parseEther(deposit) },
  );
  return (await openBounty.read.bountyCount()) - 1n;
}

const DAY = 86400;

// #0 — OUVERTE : 2 sponsors, 1 solution (dates lointaines)
const b0 = await create(
  "Fix GPU memory leak\nFuite mémoire lors de la destruction des textures Vulkan (FastRender).",
  3 * DAY,
  6 * DAY,
  "0.3",
);
await openBounty.write.fundBounty([b0], { account: sponsorA.account, value: parseEther("0.2") });
await openBounty.write.fundBounty([b0], { account: sponsorB.account, value: parseEther("0.1") });
await openBounty.write.submitSolution(
  [b0, "https://github.com/acme/fastrender/pull/42", "a1b2c3d"],
  { account: devAlice.account },
);

// #1, #2, #3 : dates courtes, puis on avance l'horloge du nœud local
const b1 = await create("Crash au démarrage sous Windows\nL'application plante si le nom d'utilisateur contient un accent.", 60, 3 * DAY, "0.25");
const b2 = await create("Typo dans la documentation de l'API\nLa page /docs/auth mentionne le mauvais en-tête HTTP.", 60, 3 * DAY, "0.1", sponsorA);
const b3 = await create("Test flaky sur la CI\nLe test d'intégration réseau échoue une fois sur dix.", 60, 2 * DAY, "0.15", sponsorB);
for (const id of [b1, b2, b3]) {
  await openBounty.write.fundBounty([id], { account: sponsorA.account, value: parseEther("0.05") });
  await openBounty.write.submitSolution(
    [id, `https://github.com/acme/app/pull/${100 + Number(id)}`, `c0ffee${id}`],
    { account: devAlice.account },
  );
  await openBounty.write.submitSolution(
    [id, `https://github.com/acme/app/pull/${200 + Number(id)}`, `decaf${id}`],
    { account: devBob.account },
  );
}
// #4 : deux validateurs votent pour deux solutions différentes -> litige.
// Les sponsors (créateur + sponsorA + sponsorB, 0,6 ETH) doivent être 2 sur 3
// à voter pour la même solution (plus de 0,3 ETH).
const b4 = await create("Régression d'affichage sur mobile\nLe tableau de bord dépasse la largeur de l'écran sous 360 px.", 60, 2 * DAY, "0.2");
await openBounty.write.fundBounty([b4], { account: sponsorA.account, value: parseEther("0.2") });
await openBounty.write.fundBounty([b4], { account: sponsorB.account, value: parseEther("0.2") });
await openBounty.write.submitSolution([b4, "https://github.com/acme/app/pull/300", "f00ba4"], { account: devAlice.account });
await openBounty.write.submitSolution([b4, "https://github.com/acme/app/pull/301", "ba5eba"], { account: devBob.account });

await networkHelpers.time.increase(61); // les soumissions sont fermées -> REVIEW

// #1 — EN VALIDATION : 1 vote sur 2
await openBounty.write.approveSolution([b1, 0n], { account: validator1.account });

// #2 — ATTRIBUÉE : 2 votes pour la solution 1 (Bob), qui peut retirer
await openBounty.write.approveSolution([b2, 1n], { account: validator1.account });
await openBounty.write.approveSolution([b2, 1n], { account: validator2.account });

// #4 — EN LITIGE : validateur 1 et 2 ne sont pas d'accord
await openBounty.write.approveSolution([b4, 0n], { account: validator1.account });
await openBounty.write.approveSolution([b4, 1n], { account: validator2.account });

// #3 — EXPIRÉE : personne ne vote, la validation se termine
await networkHelpers.time.increase(2 * DAY + 10);

const count = await openBounty.read.bountyCount();
console.log(`${count} primes créées. Statuts :`);
for (let i = 0n; i < count; i++) {
  const b = await openBounty.read.getBounty([i]);
  statuses.push(Number(b.status));
  console.log(`  #${i} status=${b.status} reward=${b.totalReward}`);
}
console.log("Bloc :", await publicClient.getBlockNumber());
console.log("\nComptes de test Hardhat (clés PUBLIQUES, jamais pour un vrai réseau) :");
wallets.slice(0, 8).forEach((w, i) => console.log(`  ${i}: ${w.account.address}`));
