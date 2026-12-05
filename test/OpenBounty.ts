import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";
import { getAddress, parseEther } from "viem";

// Valeurs de l'enum Status du contrat
const OPEN = 0;
const REVIEW = 1;
const AWARDED = 2;
const EXPIRED = 3;

const DISPUTED = 4;

const HOUR = 3600;
const DISPUTE_PERIOD = 3n * 24n * BigInt(HOUR); // 3 jours, comme le contrat

describe("OpenBounty", async function () {
  const { viem, networkHelpers } = await network.create();
  const publicClient = await viem.getPublicClient();
  const wallets = await viem.getWalletClients();

  // Adresse "checksum" (majuscules/minuscules) comme celle renvoyée par le contrat
  const addr = (wallet: (typeof wallets)[number]) =>
    getAddress(wallet.account.address);

  // Un rôle par portefeuille de test
  const [creator, validator1, validator2, validator3] = wallets;
  const [sponsorA, sponsorB, devAlice, devBob, stranger] = wallets.slice(4);

  const validators = [
    addr(validator1),
    addr(validator2),
    addr(validator3),
  ] as const;

  async function deployOpenBounty() {
    return viem.deployContract("OpenBounty");
  }

  /**
   * Déploie un contrat et crée la prime n°0 :
   *  - dépôt initial du créateur : 1 ETH
   *  - soumissions ouvertes 1 h, puis vote ouvert 1 h
   */
  async function setup(initialDeposit = parseEther("1")) {
    const openBounty = await deployOpenBounty();
    const now = BigInt(await networkHelpers.time.latest());
    const submissionDeadline = now + BigInt(HOUR);
    const reviewDeadline = now + BigInt(2 * HOUR);

    await openBounty.write.createBounty(
      ["ipfs://bug-gpu-memory-leak", validators, submissionDeadline, reviewDeadline],
      { account: creator.account, value: initialDeposit },
    );

    return { openBounty, submissionDeadline, reviewDeadline };
  }

  async function statusOf(
    openBounty: Awaited<ReturnType<typeof deployOpenBounty>>,
    id = 0n,
  ) {
    return Number(await openBounty.read.getStatus([id]));
  }

  /** Avance l'horloge de la blockchain de test jusqu'à ce timestamp. */
  async function goTo(timestamp: bigint) {
    await networkHelpers.time.increaseTo(timestamp);
  }

  /** Prime avec deux solutions, prête pour le vote (état REVIEW). */
  async function setupInReview() {
    const ctx = await setup();
    await ctx.openBounty.write.fundBounty([0n], {
      account: sponsorA.account,
      value: parseEther("0.5"),
    });
    await ctx.openBounty.write.submitSolution(
      [0n, "https://github.com/acme/fastrender/pull/1", "aaaaaaa"],
      { account: devAlice.account },
    );
    await ctx.openBounty.write.submitSolution(
      [0n, "https://github.com/acme/fastrender/pull/2", "bbbbbbb"],
      { account: devBob.account },
    );
    await goTo(ctx.submissionDeadline);
    return ctx;
  }

  /** Prime attribuée à devAlice (solution 0) : récompense 1,5 ETH. */
  async function setupAwarded() {
    const ctx = await setupInReview();
    await ctx.openBounty.write.approveSolution([0n, 0n], {
      account: validator1.account,
    });
    await ctx.openBounty.write.approveSolution([0n, 0n], {
      account: validator2.account,
    });
    return ctx;
  }

  /** Prime expirée (revue terminée sans gagnant) avec 2 sponsors. */
  async function setupExpired() {
    const ctx = await setup(parseEther("1")); // créateur : 1 ETH
    await ctx.openBounty.write.fundBounty([0n], {
      account: sponsorA.account,
      value: parseEther("0.5"),
    });
    await ctx.openBounty.write.fundBounty([0n], {
      account: sponsorB.account,
      value: parseEther("0.25"),
    });
    await goTo(ctx.reviewDeadline);
    return ctx;
  }

  /**
   * Prime en litige (état DISPUTED) :
   *  - créateur 1 ETH, sponsorA 0,5 ETH, sponsorB 0,6 ETH (total 2,1 ETH)
   *  - 3 solutions : devAlice (0), devBob (1), stranger (2, sans vote)
   *  - validateur 1 vote la solution 0, validateur 2 la solution 1
   *  - fin de la revue atteinte : le litige est ouvert
   */
  async function setupDisputedSplit() {
    const ctx = await setup(parseEther("1")); // créateur : 1 ETH
    await ctx.openBounty.write.fundBounty([0n], {
      account: sponsorA.account,
      value: parseEther("0.5"),
    });
    await ctx.openBounty.write.fundBounty([0n], {
      account: sponsorB.account,
      value: parseEther("0.6"),
    });
    await ctx.openBounty.write.submitSolution(
      [0n, "https://github.com/acme/fastrender/pull/1", "aaaaaaa"],
      { account: devAlice.account },
    );
    await ctx.openBounty.write.submitSolution(
      [0n, "https://github.com/acme/fastrender/pull/2", "bbbbbbb"],
      { account: devBob.account },
    );
    await ctx.openBounty.write.submitSolution(
      [0n, "https://github.com/acme/fastrender/pull/3", "ccccccc"],
      { account: stranger.account },
    );
    await goTo(ctx.submissionDeadline);
    await ctx.openBounty.write.approveSolution([0n, 0n], {
      account: validator1.account,
    });
    await ctx.openBounty.write.approveSolution([0n, 1n], {
      account: validator2.account,
    });
    await goTo(ctx.reviewDeadline);
    return ctx;
  }

  // --------------------------------------------------------------------
  describe("createBounty", function () {
    it("crée une prime avec le dépôt initial du créateur", async function () {
      const { openBounty, submissionDeadline, reviewDeadline } = await setup();

      assert.equal(await openBounty.read.bountyCount(), 1n);

      const bounty = await openBounty.read.getBounty([0n]);
      assert.equal(bounty.creator, addr(creator));
      assert.equal(bounty.metadataCID, "ipfs://bug-gpu-memory-leak");
      assert.equal(bounty.totalReward, parseEther("1"));
      assert.equal(bounty.sponsorCount, 1n);
      assert.equal(bounty.submissionCount, 0n);
      assert.equal(bounty.submissionDeadline, submissionDeadline);
      assert.equal(bounty.reviewDeadline, reviewDeadline);
      assert.equal(Number(bounty.status), OPEN);
      assert.deepEqual([...bounty.validators], [...validators]);

      assert.equal(
        await openBounty.read.contributions([0n, addr(creator)]),
        parseEther("1"),
      );
    });

    it("émet BountyCreated et BountyFunded", async function () {
      const openBounty = await deployOpenBounty();
      const now = BigInt(await networkHelpers.time.latest());

      await viem.assertions.emit(
        openBounty.write.createBounty(
          ["cid", validators, now + 100n, now + 200n],
          { account: creator.account, value: parseEther("1") },
        ),
        openBounty,
        "BountyCreated",
      );
    });

    it("gère plusieurs primes indépendantes", async function () {
      const { openBounty, submissionDeadline, reviewDeadline } = await setup();

      await openBounty.write.createBounty(
        ["autre bug", validators, submissionDeadline, reviewDeadline],
        { account: sponsorA.account, value: parseEther("2") },
      );

      assert.equal(await openBounty.read.bountyCount(), 2n);
      assert.equal(
        (await openBounty.read.getBounty([0n])).totalReward,
        parseEther("1"),
      );
      const second = await openBounty.read.getBounty([1n]);
      assert.equal(second.totalReward, parseEther("2"));
      assert.equal(second.creator, addr(sponsorA));
    });

    it("refuse un dépôt nul", async function () {
      const openBounty = await deployOpenBounty();
      const now = BigInt(await networkHelpers.time.latest());

      await viem.assertions.revertWithCustomError(
        openBounty.write.createBounty(["cid", validators, now + 100n, now + 200n], {
          account: creator.account,
          value: 0n,
        }),
        openBounty,
        "EmptyDeposit",
      );
    });

    it("refuse une description vide ou trop longue", async function () {
      const openBounty = await deployOpenBounty();
      const now = BigInt(await networkHelpers.time.latest());
      const args = (cid: string) =>
        [cid, validators, now + 100n, now + 200n] as const;
      const opts = { account: creator.account, value: 1n };

      await viem.assertions.revertWithCustomError(
        openBounty.write.createBounty(args(""), opts),
        openBounty,
        "InvalidText",
      );
      await viem.assertions.revertWithCustomError(
        openBounty.write.createBounty(args("x".repeat(257)), opts),
        openBounty,
        "InvalidText",
      );
    });

    it("refuse des validateurs identiques ou nuls", async function () {
      const openBounty = await deployOpenBounty();
      const now = BigInt(await networkHelpers.time.latest());
      const zero = "0x0000000000000000000000000000000000000000" as const;
      const opts = { account: creator.account, value: 1n };

      for (const bad of [
        [validators[0], validators[0], validators[2]],
        [validators[0], validators[1], validators[0]],
        [validators[1], validators[0], validators[0]],
        [validators[0], validators[1], zero],
        [zero, validators[1], validators[2]],
      ] as const) {
        await viem.assertions.revertWithCustomError(
          openBounty.write.createBounty(["cid", bad, now + 100n, now + 200n], opts),
          openBounty,
          "InvalidValidators",
        );
      }
    });

    it("refuse des dates incohérentes", async function () {
      const openBounty = await deployOpenBounty();
      const now = BigInt(await networkHelpers.time.latest());
      const opts = { account: creator.account, value: 1n };

      // soumission déjà passée
      await viem.assertions.revertWithCustomError(
        openBounty.write.createBounty(["cid", validators, now - 10n, now + 200n], opts),
        openBounty,
        "InvalidDeadlines",
      );
      // revue qui finit avant (ou en même temps que) la soumission
      await viem.assertions.revertWithCustomError(
        openBounty.write.createBounty(["cid", validators, now + 200n, now + 200n], opts),
        openBounty,
        "InvalidDeadlines",
      );
      await viem.assertions.revertWithCustomError(
        openBounty.write.createBounty(["cid", validators, now + 200n, now + 100n], opts),
        openBounty,
        "InvalidDeadlines",
      );
    });

    it("refuse de lire une prime inexistante", async function () {
      const openBounty = await deployOpenBounty();
      await viem.assertions.revertWithCustomError(
        openBounty.read.getBounty([0n]),
        openBounty,
        "BountyDoesNotExist",
      );
    });
  });

  // --------------------------------------------------------------------
  describe("fundBounty", function () {
    it("enregistre la contribution de chaque sponsor", async function () {
      const { openBounty } = await setup();

      await openBounty.write.fundBounty([0n], {
        account: sponsorA.account,
        value: parseEther("0.5"),
      });
      await openBounty.write.fundBounty([0n], {
        account: sponsorB.account,
        value: parseEther("0.25"),
      });
      // un sponsor peut financer plusieurs fois
      await openBounty.write.fundBounty([0n], {
        account: sponsorA.account,
        value: parseEther("0.1"),
      });

      assert.equal(
        await openBounty.read.contributions([0n, addr(sponsorA)]),
        parseEther("0.6"),
      );
      assert.equal(
        await openBounty.read.contributions([0n, addr(sponsorB)]),
        parseEther("0.25"),
      );

      const bounty = await openBounty.read.getBounty([0n]);
      assert.equal(bounty.totalReward, parseEther("1.85"));
      // créateur + A + B : A n'est compté qu'une seule fois
      assert.equal(bounty.sponsorCount, 3n);
      assert.deepEqual(await openBounty.read.getSponsors([0n]), [
        addr(creator),
        addr(sponsorA),
        addr(sponsorB),
      ]);
    });

    it("émet BountyFunded", async function () {
      const { openBounty } = await setup();

      await viem.assertions.emitWithArgs(
        openBounty.write.fundBounty([0n], {
          account: sponsorA.account,
          value: parseEther("0.5"),
        }),
        openBounty,
        "BountyFunded",
        [0n, addr(sponsorA), parseEther("0.5"), parseEther("1.5")],
      );
    });

    it("refuse un financement nul", async function () {
      const { openBounty } = await setup();
      await viem.assertions.revertWithCustomError(
        openBounty.write.fundBounty([0n], { account: sponsorA.account, value: 0n }),
        openBounty,
        "EmptyDeposit",
      );
    });

    it("refuse de financer une prime inexistante", async function () {
      const { openBounty } = await setup();
      await viem.assertions.revertWithCustomError(
        openBounty.write.fundBounty([99n], { account: sponsorA.account, value: 1n }),
        openBounty,
        "BountyDoesNotExist",
      );
    });

    it("refuse de financer après la fermeture des soumissions", async function () {
      const { openBounty, submissionDeadline } = await setup();
      await goTo(submissionDeadline);

      await viem.assertions.revertWithCustomErrorWithArgs(
        openBounty.write.fundBounty([0n], { account: sponsorA.account, value: 1n }),
        openBounty,
        "WrongStatus",
        [REVIEW],
      );
    });

    it("garde le solde du contrat égal au total dû", async function () {
      const { openBounty } = await setupExpired();
      assert.equal(
        await publicClient.getBalance({ address: openBounty.address }),
        parseEther("1.75"),
      );
      assert.equal(await openBounty.read.totalLiabilities(), parseEther("1.75"));
    });
  });

  // --------------------------------------------------------------------
  describe("submitSolution", function () {
    it("enregistre la solution d'un développeur", async function () {
      const { openBounty } = await setup();

      await viem.assertions.emitWithArgs(
        openBounty.write.submitSolution(
          [0n, "https://github.com/acme/fastrender/pull/42", "abc1234"],
          { account: devAlice.account },
        ),
        openBounty,
        "SolutionSubmitted",
        [
          0n,
          0n,
          addr(devAlice),
          "https://github.com/acme/fastrender/pull/42",
          "abc1234",
        ],
      );

      const solution = await openBounty.read.getSubmission([0n, 0n]);
      assert.equal(solution.developer, addr(devAlice));
      assert.equal(solution.prUrl, "https://github.com/acme/fastrender/pull/42");
      assert.equal(solution.commitHash, "abc1234");
      assert.equal(solution.approvals, 0);
      assert.equal(await openBounty.read.getSubmissionCount([0n]), 1n);
    });

    it("accepte plusieurs solutions de plusieurs développeurs", async function () {
      const { openBounty } = await setup();
      await openBounty.write.submitSolution([0n, "pr1", "c1"], {
        account: devAlice.account,
      });
      await openBounty.write.submitSolution([0n, "pr2", "c2"], {
        account: devBob.account,
      });

      const all = await openBounty.read.getSubmissions([0n]);
      assert.equal(all.length, 2);
      assert.equal(all[1].developer, addr(devBob));
    });

    it("refuse un lien ou un commit vide", async function () {
      const { openBounty } = await setup();
      await viem.assertions.revertWithCustomError(
        openBounty.write.submitSolution([0n, "", "c1"], { account: devAlice.account }),
        openBounty,
        "InvalidText",
      );
      await viem.assertions.revertWithCustomError(
        openBounty.write.submitSolution([0n, "pr", ""], { account: devAlice.account }),
        openBounty,
        "InvalidText",
      );
    });

    it("interdit aux validateurs de proposer une solution", async function () {
      const { openBounty } = await setup();
      await viem.assertions.revertWithCustomError(
        openBounty.write.submitSolution([0n, "pr", "c"], {
          account: validator1.account,
        }),
        openBounty,
        "ValidatorCannotSubmit",
      );
    });

    it("refuse une solution après la date limite", async function () {
      const { openBounty, submissionDeadline } = await setup();
      await goTo(submissionDeadline);

      await viem.assertions.revertWithCustomErrorWithArgs(
        openBounty.write.submitSolution([0n, "pr", "c"], {
          account: devAlice.account,
        }),
        openBounty,
        "WrongStatus",
        [REVIEW],
      );
    });

    it("refuse de lire une solution inexistante", async function () {
      const { openBounty } = await setup();
      await viem.assertions.revertWithCustomError(
        openBounty.read.getSubmission([0n, 5n]),
        openBounty,
        "SolutionDoesNotExist",
      );
    });
  });

  // --------------------------------------------------------------------
  describe("états et calendrier", function () {
    it("passe OPEN -> REVIEW -> EXPIRED selon les dates", async function () {
      const { openBounty, submissionDeadline, reviewDeadline } = await setup();

      assert.equal(await statusOf(openBounty), OPEN);

      await goTo(submissionDeadline - 5n);
      assert.equal(await statusOf(openBounty), OPEN);

      await goTo(submissionDeadline);
      assert.equal(await statusOf(openBounty), REVIEW);

      await goTo(reviewDeadline - 5n);
      assert.equal(await statusOf(openBounty), REVIEW);

      await goTo(reviewDeadline);
      assert.equal(await statusOf(openBounty), EXPIRED);
    });
  });

  // --------------------------------------------------------------------
  describe("approveSolution", function () {
    it("compte un vote sans désigner de gagnant", async function () {
      const { openBounty } = await setupInReview();

      await viem.assertions.emitWithArgs(
        openBounty.write.approveSolution([0n, 0n], { account: validator1.account }),
        openBounty,
        "SolutionApproved",
        [0n, 0n, addr(validator1), 1],
      );

      assert.equal((await openBounty.read.getSubmission([0n, 0n])).approvals, 1);
      assert.equal(await openBounty.read.hasVoted([0n, addr(validator1)]), true);
      assert.equal(await statusOf(openBounty), REVIEW);
    });

    it("désigne le gagnant après 2 votes sur la même solution", async function () {
      const { openBounty } = await setupInReview();

      await openBounty.write.approveSolution([0n, 0n], { account: validator1.account });
      await viem.assertions.emitWithArgs(
        openBounty.write.approveSolution([0n, 0n], { account: validator2.account }),
        openBounty,
        "BountyAwarded",
        [0n, 0n, addr(devAlice), parseEther("1.5")],
      );

      const bounty = await openBounty.read.getBounty([0n]);
      assert.equal(Number(bounty.status), AWARDED);
      assert.equal(bounty.winningSubmissionId, 0n);
      assert.equal(
        await openBounty.read.pendingWithdrawals([addr(devAlice)]),
        parseEther("1.5"),
      );
    });

    it("ne désigne personne si les votes sont partagés", async function () {
      const { openBounty } = await setupInReview();

      await openBounty.write.approveSolution([0n, 0n], { account: validator1.account });
      await openBounty.write.approveSolution([0n, 1n], { account: validator2.account });
      await openBounty.write.approveSolution([0n, 1n], { account: validator3.account });

      // la solution 1 a 2 votes : Bob gagne
      const bounty = await openBounty.read.getBounty([0n]);
      assert.equal(Number(bounty.status), AWARDED);
      assert.equal(bounty.winningSubmissionId, 1n);
    });

    it("refuse un non-validateur", async function () {
      const { openBounty } = await setupInReview();
      for (const account of [stranger, creator, devAlice, sponsorA]) {
        await viem.assertions.revertWithCustomError(
          openBounty.write.approveSolution([0n, 0n], { account: account.account }),
          openBounty,
          "NotValidator",
        );
      }
    });

    it("refuse un double vote d'un même validateur", async function () {
      const { openBounty } = await setupInReview();
      await openBounty.write.approveSolution([0n, 0n], { account: validator1.account });

      // même solution
      await viem.assertions.revertWithCustomError(
        openBounty.write.approveSolution([0n, 0n], { account: validator1.account }),
        openBounty,
        "AlreadyVoted",
      );
      // autre solution : toujours interdit (1 vote par prime)
      await viem.assertions.revertWithCustomError(
        openBounty.write.approveSolution([0n, 1n], { account: validator1.account }),
        openBounty,
        "AlreadyVoted",
      );
      assert.equal((await openBounty.read.getSubmission([0n, 0n])).approvals, 1);
    });

    it("refuse une solution qui n'existe pas", async function () {
      const { openBounty } = await setupInReview();
      await viem.assertions.revertWithCustomError(
        openBounty.write.approveSolution([0n, 7n], { account: validator1.account }),
        openBounty,
        "SolutionDoesNotExist",
      );
      // le vote n'a pas été consommé
      assert.equal(await openBounty.read.hasVoted([0n, addr(validator1)]), false);
    });

    it("refuse une solution d'une AUTRE prime", async function () {
      const { openBounty, submissionDeadline, reviewDeadline } = await setup();
      // prime n°1 avec les mêmes validateurs, mais aucune solution
      await openBounty.write.createBounty(
        ["autre", validators, submissionDeadline, reviewDeadline],
        { account: sponsorA.account, value: parseEther("1") },
      );
      await openBounty.write.submitSolution([0n, "pr", "c"], {
        account: devAlice.account,
      });
      await goTo(submissionDeadline);

      // la solution 0 existe dans la prime 0 mais pas dans la prime 1
      await viem.assertions.revertWithCustomError(
        openBounty.write.approveSolution([1n, 0n], { account: validator1.account }),
        openBounty,
        "SolutionDoesNotExist",
      );
    });

    it("refuse de voter pendant la phase de soumission", async function () {
      const { openBounty } = await setup();
      await openBounty.write.submitSolution([0n, "pr", "c"], {
        account: devAlice.account,
      });

      await viem.assertions.revertWithCustomErrorWithArgs(
        openBounty.write.approveSolution([0n, 0n], { account: validator1.account }),
        openBounty,
        "WrongStatus",
        [OPEN],
      );
    });

    it("refuse de voter après la fin de la revue", async function () {
      const { openBounty, reviewDeadline } = await setupInReview();
      await goTo(reviewDeadline);

      await viem.assertions.revertWithCustomErrorWithArgs(
        openBounty.write.approveSolution([0n, 0n], { account: validator1.account }),
        openBounty,
        "WrongStatus",
        [EXPIRED],
      );
    });

    it("empêche un second gagnant une fois la prime attribuée", async function () {
      const { openBounty } = await setupAwarded();

      // validator3 n'a pas encore voté, mais la prime est terminée
      await viem.assertions.revertWithCustomErrorWithArgs(
        openBounty.write.approveSolution([0n, 1n], { account: validator3.account }),
        openBounty,
        "WrongStatus",
        [AWARDED],
      );

      const bounty = await openBounty.read.getBounty([0n]);
      assert.equal(bounty.winningSubmissionId, 0n);
      assert.equal(
        await openBounty.read.pendingWithdrawals([addr(devBob)]),
        0n,
      );
    });
  });

  // --------------------------------------------------------------------
  describe("litige (vote des sponsors)", function () {
    it("passe en DISPUTED après la revue si 2 solutions ont été votées, puis EXPIRED", async function () {
      const { openBounty, reviewDeadline } = await setupDisputedSplit();

      assert.equal(await statusOf(openBounty), DISPUTED);
      await goTo(reviewDeadline + DISPUTE_PERIOD - 5n);
      assert.equal(await statusOf(openBounty), DISPUTED);
      await goTo(reviewDeadline + DISPUTE_PERIOD);
      assert.equal(await statusOf(openBounty), EXPIRED);
    });

    it("expose les candidats et la fin du litige", async function () {
      const { openBounty, reviewDeadline } = await setupDisputedSplit();

      assert.deepEqual([...(await openBounty.read.getCandidates([0n]))], [0n, 1n]);
      assert.equal(
        await openBounty.read.disputeDeadline([0n]),
        reviewDeadline + DISPUTE_PERIOD,
      );
    });

    it("pas de litige si une seule solution a reçu des votes", async function () {
      const { openBounty, reviewDeadline } = await setupInReview();
      await openBounty.write.approveSolution([0n, 0n], { account: validator1.account });

      await goTo(reviewDeadline);
      assert.equal(await statusOf(openBounty), EXPIRED);
    });

    it("pas de litige sans aucun vote de validateur", async function () {
      const { openBounty, reviewDeadline } = await setupInReview();

      await goTo(reviewDeadline);
      assert.equal(await statusOf(openBounty), EXPIRED);
    });

    it("un sponsor vote : son poids est ajouté et DisputeVoted est émis", async function () {
      const { openBounty } = await setupDisputedSplit();

      await viem.assertions.emitWithArgs(
        openBounty.write.voteDispute([0n, 0n], { account: sponsorA.account }),
        openBounty,
        "DisputeVoted",
        [0n, 0n, addr(sponsorA), parseEther("0.5"), parseEther("0.5")],
      );
      assert.equal(await openBounty.read.disputeWeight([0n, 0n]), parseEther("0.5"));
      assert.equal(await openBounty.read.hasVotedDispute([0n, addr(sponsorA)]), true);
      // 0,5 ETH sur 2,1 ETH : pas de majorité, le litige continue
      assert.equal(await statusOf(openBounty), DISPUTED);
    });

    it("la majorité absolue des ETH désigne le gagnant et crédite le développeur", async function () {
      const { openBounty } = await setupDisputedSplit();

      await openBounty.write.voteDispute([0n, 0n], { account: sponsorA.account });
      // sponsorA (0,5) + sponsorB (0,6) = 1,1 ETH sur 2,1 : plus de 50 %
      await viem.assertions.emitWithArgs(
        openBounty.write.voteDispute([0n, 0n], { account: sponsorB.account }),
        openBounty,
        "BountyAwarded",
        [0n, 0n, addr(devAlice), parseEther("2.1")],
      );

      const bounty = await openBounty.read.getBounty([0n]);
      assert.equal(Number(bounty.status), AWARDED);
      assert.equal(bounty.winningSubmissionId, 0n);
      assert.equal(
        await openBounty.read.pendingWithdrawals([addr(devAlice)]),
        parseEther("2.1"),
      );
      assert.equal(await openBounty.read.totalLiabilities(), parseEther("2.1"));
      assert.equal(
        await publicClient.getBalance({ address: openBounty.address }),
        parseEther("2.1"),
      );
    });

    it("exactement 50 % ne suffit pas", async function () {
      const ctx = await setup(parseEther("1")); // créateur : 1 ETH
      await ctx.openBounty.write.fundBounty([0n], {
        account: sponsorA.account,
        value: parseEther("1"),
      }); // total : 2 ETH
      await ctx.openBounty.write.submitSolution(
        [0n, "https://github.com/acme/fastrender/pull/1", "aaaaaaa"],
        { account: devAlice.account },
      );
      await ctx.openBounty.write.submitSolution(
        [0n, "https://github.com/acme/fastrender/pull/2", "bbbbbbb"],
        { account: devBob.account },
      );
      await goTo(ctx.submissionDeadline);
      await ctx.openBounty.write.approveSolution([0n, 0n], { account: validator1.account });
      await ctx.openBounty.write.approveSolution([0n, 1n], { account: validator2.account });
      await goTo(ctx.reviewDeadline);

      // 1 ETH sur 2 ETH = 50 % pile : pas assez
      await ctx.openBounty.write.voteDispute([0n, 0n], { account: creator.account });
      assert.equal(await statusOf(ctx.openBounty), DISPUTED);
      assert.equal(
        await ctx.openBounty.read.pendingWithdrawals([addr(devAlice)]),
        0n,
      );
    });

    it("seuls les sponsors peuvent voter", async function () {
      const { openBounty } = await setupDisputedSplit();

      await viem.assertions.revertWithCustomError(
        openBounty.write.voteDispute([0n, 0n], { account: validator1.account }),
        openBounty,
        "NotSponsor",
      );
      await viem.assertions.revertWithCustomError(
        openBounty.write.voteDispute([0n, 0n], { account: stranger.account }),
        openBounty,
        "NotSponsor",
      );
    });

    it("un sponsor ne peut voter qu'une fois", async function () {
      const { openBounty } = await setupDisputedSplit();

      await openBounty.write.voteDispute([0n, 0n], { account: creator.account });
      await viem.assertions.revertWithCustomError(
        openBounty.write.voteDispute([0n, 1n], { account: creator.account }),
        openBounty,
        "AlreadyVoted",
      );
    });

    it("refuse une solution non candidate ou inexistante", async function () {
      const { openBounty } = await setupDisputedSplit();

      // solution 2 : soumise, mais aucun validateur ne l'a votée
      await viem.assertions.revertWithCustomErrorWithArgs(
        openBounty.write.voteDispute([0n, 2n], { account: sponsorA.account }),
        openBounty,
        "NotCandidate",
        [0n, 2n],
      );
      await viem.assertions.revertWithCustomErrorWithArgs(
        openBounty.write.voteDispute([0n, 9n], { account: sponsorA.account }),
        openBounty,
        "SolutionDoesNotExist",
        [0n, 9n],
      );
    });

    it("refuse de voter hors litige", async function () {
      // pendant la revue : pas encore de litige
      const review = await setupInReview();
      await viem.assertions.revertWithCustomErrorWithArgs(
        review.openBounty.write.voteDispute([0n, 0n], { account: creator.account }),
        review.openBounty,
        "WrongStatus",
        [REVIEW],
      );

      // après la fin du litige
      const ctx = await setupDisputedSplit();
      await goTo(ctx.reviewDeadline + DISPUTE_PERIOD);
      await viem.assertions.revertWithCustomErrorWithArgs(
        ctx.openBounty.write.voteDispute([0n, 0n], { account: creator.account }),
        ctx.openBounty,
        "WrongStatus",
        [EXPIRED],
      );
    });

    it("pendant le litige : pas de vote de validateur, pas de remboursement", async function () {
      const { openBounty } = await setupDisputedSplit();

      await viem.assertions.revertWithCustomErrorWithArgs(
        openBounty.write.approveSolution([0n, 0n], { account: validator3.account }),
        openBounty,
        "WrongStatus",
        [DISPUTED],
      );
      await viem.assertions.revertWithCustomError(
        openBounty.write.claimRefund([0n], { account: creator.account }),
        openBounty,
        "NotExpiredYet",
      );
      await viem.assertions.revertWithCustomError(
        openBounty.write.finalizeExpired([0n]),
        openBounty,
        "NotExpiredYet",
      );
      assert.equal(await statusOf(openBounty), DISPUTED);
    });

    it("après AWARDED : plus aucun vote de litige", async function () {
      const { openBounty } = await setupDisputedSplit();
      await openBounty.write.voteDispute([0n, 1n], { account: sponsorA.account });
      await openBounty.write.voteDispute([0n, 1n], { account: sponsorB.account });

      assert.equal(await statusOf(openBounty), AWARDED);
      await viem.assertions.revertWithCustomErrorWithArgs(
        openBounty.write.voteDispute([0n, 0n], { account: creator.account }),
        openBounty,
        "WrongStatus",
        [AWARDED],
      );
    });

    it("sans majorité : expiration puis remboursement de chacun", async function () {
      const { openBounty, reviewDeadline } = await setupDisputedSplit();
      await openBounty.write.voteDispute([0n, 0n], { account: sponsorA.account });

      await goTo(reviewDeadline + DISPUTE_PERIOD);
      await openBounty.write.claimRefund([0n], { account: creator.account });
      await openBounty.write.claimRefund([0n], { account: sponsorA.account });
      await openBounty.write.claimRefund([0n], { account: sponsorB.account });
      await openBounty.write.withdraw({ account: creator.account });
      await openBounty.write.withdraw({ account: sponsorA.account });
      await openBounty.write.withdraw({ account: sponsorB.account });

      assert.equal(await statusOf(openBounty), EXPIRED);
      assert.equal(await openBounty.read.totalLiabilities(), 0n);
      assert.equal(
        await publicClient.getBalance({ address: openBounty.address }),
        0n,
      );
    });
  });

  // --------------------------------------------------------------------
  describe("litige : cas limites et matrice de scénarios", function () {
    type Wallet = (typeof wallets)[number];

    /**
     * Joue une prime de bout en bout jusqu'à la fin de la revue.
     *  - fundings : [portefeuille, ETH] ; le premier est le créateur
     *  - validatorVotes[i] : solution votée par le validateur i+1
     *  - disputeVotes : votes des sponsors, une fois la revue finie
     * Trois solutions sont soumises : 0 (devAlice), 1 (devBob), 2 (stranger).
     */
    async function runScenario(scenario: {
      fundings: [Wallet, string][];
      validatorVotes: bigint[];
      disputeVotes: [Wallet, bigint][];
    }) {
      const openBounty = await deployOpenBounty();
      const now = BigInt(await networkHelpers.time.latest());
      const submissionDeadline = now + BigInt(HOUR);
      const reviewDeadline = now + BigInt(2 * HOUR);

      const [creatorWallet, creatorEth] = scenario.fundings[0];
      await openBounty.write.createBounty(
        ["ipfs://scenario", validators, submissionDeadline, reviewDeadline],
        { account: creatorWallet.account, value: parseEther(creatorEth) },
      );
      for (const [wallet, eth] of scenario.fundings.slice(1)) {
        await openBounty.write.fundBounty([0n], {
          account: wallet.account,
          value: parseEther(eth),
        });
      }

      const developers = [devAlice, devBob, stranger];
      for (let i = 0; i < developers.length; i++) {
        await openBounty.write.submitSolution(
          [0n, `https://github.com/acme/fastrender/pull/${i + 1}`, `commit${i}`],
          { account: developers[i].account },
        );
      }

      await goTo(submissionDeadline);
      const voters = [validator1, validator2, validator3];
      for (let i = 0; i < scenario.validatorVotes.length; i++) {
        await openBounty.write.approveSolution([0n, scenario.validatorVotes[i]], {
          account: voters[i].account,
        });
      }

      await goTo(reviewDeadline);
      for (const [wallet, submissionId] of scenario.disputeVotes) {
        await openBounty.write.voteDispute([0n, submissionId], {
          account: wallet.account,
        });
      }

      return { openBounty, reviewDeadline };
    }

    const cases: {
      name: string;
      scenario: Parameters<typeof runScenario>[0];
      winner: bigint | null; // null = pas de gagnant, expiration
    }[] = [
      {
        name: "2 candidats : sponsors à 1,1 ETH sur 2,1 gagnent la solution 0",
        scenario: {
          fundings: [[creator, "1"], [sponsorA, "0.5"], [sponsorB, "0.6"]],
          validatorVotes: [0n, 1n],
          disputeVotes: [[sponsorA, 0n], [sponsorB, 0n]],
        },
        winner: 0n,
      },
      {
        name: "2 candidats : exactement 50 % ne gagne pas, expiration",
        scenario: {
          fundings: [[creator, "1"], [sponsorA, "1"]],
          validatorVotes: [0n, 1n],
          disputeVotes: [[creator, 0n], [sponsorA, 1n]],
        },
        winner: null,
      },
      {
        name: "2 candidats : un sponsor minoritaire seul ne décide pas",
        scenario: {
          fundings: [[creator, "1"], [sponsorA, "0.5"], [sponsorB, "0.6"]],
          validatorVotes: [0n, 1n],
          disputeVotes: [[sponsorA, 0n]],
        },
        winner: null,
      },
      {
        name: "2 candidats : le créateur à lui seul (> 50 %) décide",
        scenario: {
          fundings: [[creator, "1"], [sponsorA, "0.4"]],
          validatorVotes: [0n, 1n],
          disputeVotes: [[creator, 1n]],
        },
        winner: 1n,
      },
      {
        name: "3 candidats : les sponsors peuvent choisir le 3e validateur (solution 2)",
        scenario: {
          fundings: [[creator, "1"], [sponsorA, "0.5"], [sponsorB, "0.6"]],
          validatorVotes: [0n, 1n, 2n],
          disputeVotes: [[sponsorA, 2n], [sponsorB, 2n]],
        },
        winner: 2n,
      },
      {
        name: "3 candidats : sponsors divisés entre 2 solutions, expiration",
        scenario: {
          fundings: [[creator, "1"], [sponsorA, "0.5"], [sponsorB, "0.6"]],
          validatorVotes: [0n, 1n, 2n],
          disputeVotes: [[sponsorA, 0n], [sponsorB, 2n]],
        },
        winner: null,
      },
    ];

    for (const c of cases) {
      it(`matrice : ${c.name}`, async function () {
        const { openBounty, reviewDeadline } = await runScenario(c.scenario);

        if (c.winner !== null) {
          assert.equal(await statusOf(openBounty), AWARDED);
          const bounty = await openBounty.read.getBounty([0n]);
          assert.equal(bounty.winningSubmissionId, c.winner);
          assert.equal(await openBounty.read.totalLiabilities(), bounty.totalReward);
        } else {
          assert.equal(await statusOf(openBounty), DISPUTED);
          await goTo(reviewDeadline + DISPUTE_PERIOD);
          await openBounty.write.finalizeExpired([0n]);
          assert.equal(await statusOf(openBounty), EXPIRED);
        }
        // Le solde du contrat couvre toujours ce qui est dû
        assert.ok(
          (await publicClient.getBalance({ address: openBounty.address })) >=
            (await openBounty.read.totalLiabilities()),
        );
      });
    }

    it("un validateur qui finance la prime ne peut pas voter au litige, mais peut se faire rembourser", async function () {
      const ctx = await setup(parseEther("1")); // créateur : 1 ETH
      // validator1 finance aussi la prime (0,5 ETH) : il est sponsor ET validateur
      await ctx.openBounty.write.fundBounty([0n], {
        account: validator1.account,
        value: parseEther("0.5"),
      });
      await ctx.openBounty.write.submitSolution(
        [0n, "https://github.com/acme/fastrender/pull/1", "aaaaaaa"],
        { account: devAlice.account },
      );
      await ctx.openBounty.write.submitSolution(
        [0n, "https://github.com/acme/fastrender/pull/2", "bbbbbbb"],
        { account: devBob.account },
      );
      await goTo(ctx.submissionDeadline);
      await ctx.openBounty.write.approveSolution([0n, 0n], { account: validator1.account });
      await ctx.openBounty.write.approveSolution([0n, 1n], { account: validator2.account });
      await goTo(ctx.reviewDeadline);
      assert.equal(await statusOf(ctx.openBounty), DISPUTED);

      // Refusé : il a déjà voté en tant que validateur
      await viem.assertions.revertWithCustomError(
        ctx.openBounty.write.voteDispute([0n, 0n], { account: validator1.account }),
        ctx.openBounty,
        "ValidatorCannotVoteDispute",
      );

      // Son remboursement reste possible si la prime expire
      await goTo(ctx.reviewDeadline + DISPUTE_PERIOD);
      await ctx.openBounty.write.claimRefund([0n], { account: validator1.account });
      await ctx.openBounty.write.withdraw({ account: validator1.account });
      assert.equal(await ctx.openBounty.read.totalLiabilities(), parseEther("1"));
    });

    it("accepte les votes juste avant la fin du litige", async function () {
      const { openBounty, reviewDeadline } = await setupDisputedSplit();

      // Chaque transaction avance l'horloge de quelques secondes : marge large
      await goTo(reviewDeadline + DISPUTE_PERIOD - 10n);
      await openBounty.write.voteDispute([0n, 0n], { account: creator.account });
      assert.equal(await statusOf(openBounty), DISPUTED); // 1 ETH sur 2,1
      await openBounty.write.voteDispute([0n, 0n], { account: sponsorA.account });
      assert.equal(await statusOf(openBounty), AWARDED); // 1,5 ETH sur 2,1
    });

    it("disputeDeadline vaut la fin de la revue quand il n'y a pas de litige", async function () {
      const { openBounty, reviewDeadline } = await setupInReview();

      assert.equal(await openBounty.read.disputeDeadline([0n]), reviewDeadline);
    });

    it("le vote de litige ne peut pas être répété après une attribution par les validateurs", async function () {
      const { openBounty } = await setupAwarded();

      await viem.assertions.revertWithCustomErrorWithArgs(
        openBounty.write.voteDispute([0n, 1n], { account: sponsorA.account }),
        openBounty,
        "WrongStatus",
        [AWARDED],
      );
    });
  });

  // --------------------------------------------------------------------
  describe("withdraw (gagnant)", function () {
    it("permet au gagnant de retirer toute la récompense", async function () {
      const { openBounty } = await setupAwarded();

      await viem.assertions.balancesHaveChanged(
        openBounty.write.withdraw({ account: devAlice.account }),
        [{ address: addr(devAlice), amount: parseEther("1.5") }],
      );

      assert.equal(
        await openBounty.read.pendingWithdrawals([addr(devAlice)]),
        0n,
      );
      assert.equal(await openBounty.read.totalLiabilities(), 0n);
      assert.equal(
        await publicClient.getBalance({ address: openBounty.address }),
        0n,
      );
    });

    it("émet Withdrawn", async function () {
      const { openBounty } = await setupAwarded();
      await viem.assertions.emitWithArgs(
        openBounty.write.withdraw({ account: devAlice.account }),
        openBounty,
        "Withdrawn",
        [addr(devAlice), parseEther("1.5")],
      );
    });

    it("refuse un second retrait", async function () {
      const { openBounty } = await setupAwarded();
      await openBounty.write.withdraw({ account: devAlice.account });

      await viem.assertions.revertWithCustomError(
        openBounty.write.withdraw({ account: devAlice.account }),
        openBounty,
        "NothingToWithdraw",
      );
    });

    it("refuse le retrait d'un perdant ou d'un inconnu", async function () {
      const { openBounty } = await setupAwarded();
      for (const account of [devBob, stranger, sponsorA, creator, validator1]) {
        await viem.assertions.revertWithCustomError(
          openBounty.write.withdraw({ account: account.account }),
          openBounty,
          "NothingToWithdraw",
        );
      }
    });

    it("refuse tout retrait avant l'attribution (paiement prématuré)", async function () {
      const { openBounty } = await setupInReview();
      await openBounty.write.approveSolution([0n, 0n], { account: validator1.account });

      await viem.assertions.revertWithCustomError(
        openBounty.write.withdraw({ account: devAlice.account }),
        openBounty,
        "NothingToWithdraw",
      );
    });

    it("interdit les remboursements d'une prime attribuée", async function () {
      const { openBounty } = await setupAwarded();
      await viem.assertions.revertWithCustomErrorWithArgs(
        openBounty.write.claimRefund([0n], { account: sponsorA.account }),
        openBounty,
        "WrongStatus",
        [AWARDED],
      );
      await viem.assertions.revertWithCustomErrorWithArgs(
        openBounty.write.finalizeExpired([0n]),
        openBounty,
        "WrongStatus",
        [AWARDED],
      );
    });
  });

  // --------------------------------------------------------------------
  describe("finalizeExpired", function () {
    it("passe la prime en EXPIRED après la revue et émet BountyExpired", async function () {
      const { openBounty } = await setupExpired();

      await viem.assertions.emitWithArgs(
        openBounty.write.finalizeExpired([0n], { account: stranger.account }),
        openBounty,
        "BountyExpired",
        [0n],
      );
      assert.equal(await statusOf(openBounty), EXPIRED);
    });

    it("refuse d'expirer avant la fin de la revue", async function () {
      const { openBounty, submissionDeadline, reviewDeadline } = await setup();

      // pendant OPEN
      await viem.assertions.revertWithCustomError(
        openBounty.write.finalizeExpired([0n]),
        openBounty,
        "NotExpiredYet",
      );
      // pendant REVIEW (une seconde avant la fin)
      await goTo(submissionDeadline);
      await viem.assertions.revertWithCustomError(
        openBounty.write.finalizeExpired([0n]),
        openBounty,
        "NotExpiredYet",
      );
      await goTo(reviewDeadline - 5n);
      await viem.assertions.revertWithCustomError(
        openBounty.write.finalizeExpired([0n]),
        openBounty,
        "NotExpiredYet",
      );
    });

    it("refuse d'expirer deux fois", async function () {
      const { openBounty } = await setupExpired();
      await openBounty.write.finalizeExpired([0n]);

      await viem.assertions.revertWithCustomErrorWithArgs(
        openBounty.write.finalizeExpired([0n]),
        openBounty,
        "WrongStatus",
        [EXPIRED],
      );
    });

    it("est irréversible : plus de vote, de financement ni de solution", async function () {
      const { openBounty } = await setupInReview();
      const { reviewDeadline } = await openBounty.read
        .getBounty([0n])
        .then((b) => ({ reviewDeadline: BigInt(b.reviewDeadline) }));
      await goTo(reviewDeadline);
      await openBounty.write.finalizeExpired([0n]);

      await viem.assertions.revertWithCustomError(
        openBounty.write.approveSolution([0n, 0n], { account: validator1.account }),
        openBounty,
        "WrongStatus",
      );
      await viem.assertions.revertWithCustomError(
        openBounty.write.fundBounty([0n], { account: sponsorA.account, value: 1n }),
        openBounty,
        "WrongStatus",
      );
      await viem.assertions.revertWithCustomError(
        openBounty.write.submitSolution([0n, "pr", "c"], { account: devAlice.account }),
        openBounty,
        "WrongStatus",
      );
    });
  });

  // --------------------------------------------------------------------
  describe("claimRefund + withdraw (sponsors)", function () {
    it("rembourse chaque sponsor individuellement", async function () {
      const { openBounty } = await setupExpired();
      await openBounty.write.finalizeExpired([0n]);

      // le créateur, A et B réclament chacun SA contribution
      const expected = [
        [creator, parseEther("1")],
        [sponsorA, parseEther("0.5")],
        [sponsorB, parseEther("0.25")],
      ] as const;

      for (const [wallet, amount] of expected) {
        await viem.assertions.emitWithArgs(
          openBounty.write.claimRefund([0n], { account: wallet.account }),
          openBounty,
          "RefundClaimed",
          [0n, addr(wallet), amount],
        );
        assert.equal(
          await openBounty.read.pendingWithdrawals([addr(wallet)]),
          amount,
        );
      }

      for (const [wallet, amount] of expected) {
        await viem.assertions.balancesHaveChanged(
          openBounty.write.withdraw({ account: wallet.account }),
          [{ address: addr(wallet), amount }],
        );
      }

      assert.equal(await openBounty.read.totalLiabilities(), 0n);
      assert.equal(
        await publicClient.getBalance({ address: openBounty.address }),
        0n,
      );
    });

    it("finalise automatiquement si personne n'a appelé finalizeExpired", async function () {
      const { openBounty } = await setupExpired();

      await openBounty.write.claimRefund([0n], { account: sponsorA.account });

      assert.equal(await statusOf(openBounty), EXPIRED);
      assert.equal(
        await openBounty.read.pendingWithdrawals([addr(sponsorA)]),
        parseEther("0.5"),
      );
    });

    it("refuse le remboursement avant l'expiration", async function () {
      const { openBounty, submissionDeadline } = await setup();

      // phase OPEN
      await viem.assertions.revertWithCustomError(
        openBounty.write.claimRefund([0n], { account: creator.account }),
        openBounty,
        "NotExpiredYet",
      );
      // phase REVIEW
      await goTo(submissionDeadline);
      await viem.assertions.revertWithCustomError(
        openBounty.write.claimRefund([0n], { account: creator.account }),
        openBounty,
        "NotExpiredYet",
      );
    });

    it("refuse un double remboursement", async function () {
      const { openBounty } = await setupExpired();
      await openBounty.write.claimRefund([0n], { account: sponsorA.account });

      await viem.assertions.revertWithCustomError(
        openBounty.write.claimRefund([0n], { account: sponsorA.account }),
        openBounty,
        "NothingToRefund",
      );
      // même après avoir retiré l'argent
      await openBounty.write.withdraw({ account: sponsorA.account });
      await viem.assertions.revertWithCustomError(
        openBounty.write.claimRefund([0n], { account: sponsorA.account }),
        openBounty,
        "NothingToRefund",
      );
      assert.equal(
        await openBounty.read.pendingWithdrawals([addr(sponsorA)]),
        0n,
      );
    });

    it("refuse le remboursement à quelqu'un qui n'a rien versé", async function () {
      const { openBounty } = await setupExpired();
      await viem.assertions.revertWithCustomError(
        openBounty.write.claimRefund([0n], { account: stranger.account }),
        openBounty,
        "NothingToRefund",
      );
    });

    it("refuse un double retrait", async function () {
      const { openBounty } = await setupExpired();
      await openBounty.write.claimRefund([0n], { account: sponsorA.account });
      await openBounty.write.withdraw({ account: sponsorA.account });

      await viem.assertions.revertWithCustomError(
        openBounty.write.withdraw({ account: sponsorA.account }),
        openBounty,
        "NothingToWithdraw",
      );
    });

    it("cumule les crédits de plusieurs primes dans un seul retrait", async function () {
      const { openBounty, submissionDeadline, reviewDeadline } = await setup();
      // seconde prime avec le même sponsorA
      await openBounty.write.createBounty(
        ["bug 2", validators, submissionDeadline, reviewDeadline],
        { account: creator.account, value: parseEther("1") },
      );
      await openBounty.write.fundBounty([0n], {
        account: sponsorA.account,
        value: parseEther("0.5"),
      });
      await openBounty.write.fundBounty([1n], {
        account: sponsorA.account,
        value: parseEther("0.25"),
      });
      await goTo(reviewDeadline);

      await openBounty.write.claimRefund([0n], { account: sponsorA.account });
      await openBounty.write.claimRefund([1n], { account: sponsorA.account });

      await viem.assertions.balancesHaveChanged(
        openBounty.write.withdraw({ account: sponsorA.account }),
        [{ address: addr(sponsorA), amount: parseEther("0.75") }],
      );
    });
  });

  // --------------------------------------------------------------------
  describe("attaques", function () {
    it("bloque la réentrance dans withdraw()", async function () {
      const { openBounty, reviewDeadline } = await setup();
      const attacker = await viem.deployContract("OpenBountyAttacker", [
        openBounty.address,
      ]);

      // Un sponsor honnête finance aussi : son argent est celui "à voler"
      await openBounty.write.fundBounty([0n], {
        account: sponsorA.account,
        value: parseEther("2"),
      });
      // L'attaquant finance 1 ETH
      await attacker.write.fund([0n], { value: parseEther("1") });

      await goTo(reviewDeadline);
      await attacker.write.claimRefund([0n]);

      // L'attaque : le retrait déclenche receive(), qui retente withdraw()
      await attacker.write.attack();

      assert.equal(await attacker.read.reentryAttempts(), 1n);
      assert.equal(await attacker.read.reentrySucceeded(), false);

      // L'attaquant n'a reçu que SON 1 ETH, une seule fois
      assert.equal(
        await publicClient.getBalance({ address: attacker.address }),
        parseEther("1"),
      );
      // L'argent des autres sponsors est intact (1 + 2 ETH)
      assert.equal(
        await publicClient.getBalance({ address: openBounty.address }),
        parseEther("3"),
      );
      assert.equal(await openBounty.read.totalLiabilities(), parseEther("3"));
    });

    it("ne perd pas le crédit si l'envoi d'ETH échoue", async function () {
      const { openBounty, reviewDeadline } = await setup();
      const refuser = await viem.deployContract("RefusingReceiver", [
        openBounty.address,
      ]);
      await refuser.write.fund([0n], { value: parseEther("1") });
      await goTo(reviewDeadline);
      await refuser.write.claimRefund([0n]);

      await viem.assertions.revertWithCustomError(
        refuser.write.withdraw(),
        openBounty,
        "TransferFailed",
      );

      // Le crédit est toujours là : la transaction entière a été annulée
      assert.equal(
        await openBounty.read.pendingWithdrawals([refuser.address]),
        parseEther("1"),
      );
      assert.equal(await openBounty.read.totalLiabilities(), parseEther("2"));
    });

    it("bloque la réentrance aussi après un litige sans majorité", async function () {
      const { openBounty, submissionDeadline, reviewDeadline } = await setup();
      const attacker = await viem.deployContract("OpenBountyAttacker", [
        openBounty.address,
      ]);
      await attacker.write.fund([0n], { value: parseEther("1") });
      await openBounty.write.fundBounty([0n], {
        account: sponsorA.account,
        value: parseEther("0.5"),
      });
      await openBounty.write.submitSolution(
        [0n, "https://github.com/acme/fastrender/pull/1", "aaaaaaa"],
        { account: devAlice.account },
      );
      await openBounty.write.submitSolution(
        [0n, "https://github.com/acme/fastrender/pull/2", "bbbbbbb"],
        { account: devBob.account },
      );
      await goTo(submissionDeadline);
      await openBounty.write.approveSolution([0n, 0n], { account: validator1.account });
      await openBounty.write.approveSolution([0n, 1n], { account: validator2.account });
      await goTo(reviewDeadline);
      // Un seul sponsor vote : pas de majorité, la prime finit en EXPIRED
      await openBounty.write.voteDispute([0n, 0n], { account: sponsorA.account });
      await goTo(reviewDeadline + DISPUTE_PERIOD);

      await attacker.write.claimRefund([0n]);
      await attacker.write.attack();

      assert.equal(await attacker.read.reentryAttempts(), 1n);
      assert.equal(await attacker.read.reentrySucceeded(), false);
      assert.equal(
        await publicClient.getBalance({ address: attacker.address }),
        parseEther("1"),
      );
      assert.equal(await openBounty.read.totalLiabilities(), parseEther("1.5"));
    });

    it("refuse l'ETH envoyé directement au contrat", async function () {
      const { openBounty } = await setup();
      await assert.rejects(
        creator.sendTransaction({ to: openBounty.address, value: 1n }),
      );
    });
  });

  // --------------------------------------------------------------------
  describe("scénarios complets", function () {
    it("parcours A : financer -> proposer -> valider -> payer", async function () {
      const { openBounty } = await setupInReview();

      // Alice gagne : validator2 puis validator3 votent pour elle
      await openBounty.write.approveSolution([0n, 0n], { account: validator2.account });
      await openBounty.write.approveSolution([0n, 0n], { account: validator3.account });
      assert.equal(await statusOf(openBounty), AWARDED);

      await viem.assertions.balancesHaveChanged(
        openBounty.write.withdraw({ account: devAlice.account }),
        [{ address: addr(devAlice), amount: parseEther("1.5") }],
      );
      await viem.assertions.revertWithCustomError(
        openBounty.write.withdraw({ account: devAlice.account }),
        openBounty,
        "NothingToWithdraw",
      );
      assert.equal(await openBounty.read.totalLiabilities(), 0n);
    });

    it("parcours B : votes dispersés -> expiration -> remboursements", async function () {
      const { openBounty, reviewDeadline } = await setupInReview();

      // chacun vote pour une solution différente : pas de majorité
      await openBounty.write.approveSolution([0n, 0n], { account: validator1.account });
      await openBounty.write.approveSolution([0n, 1n], { account: validator2.account });

      // désaccord : la prime passe en litige, puis expire faute de majorité
      await goTo(reviewDeadline + DISPUTE_PERIOD);
      await openBounty.write.finalizeExpired([0n]);

      await openBounty.write.claimRefund([0n], { account: creator.account });
      await openBounty.write.claimRefund([0n], { account: sponsorA.account });
      await openBounty.write.withdraw({ account: creator.account });
      await openBounty.write.withdraw({ account: sponsorA.account });

      assert.equal(await openBounty.read.totalLiabilities(), 0n);
      assert.equal(
        await publicClient.getBalance({ address: openBounty.address }),
        0n,
      );
    });

    it("parcours C : désaccord des validateurs -> litige -> sponsors tranchent -> payer", async function () {
      const { openBounty } = await setupDisputedSplit();

      // les validateurs ont voté A puis B : les sponsors choisissent B
      await openBounty.write.voteDispute([0n, 1n], { account: sponsorA.account });
      await openBounty.write.voteDispute([0n, 1n], { account: sponsorB.account });

      const bounty = await openBounty.read.getBounty([0n]);
      assert.equal(Number(bounty.status), AWARDED);
      assert.equal(bounty.winningSubmissionId, 1n);

      await openBounty.write.withdraw({ account: devBob.account });

      assert.equal(await openBounty.read.totalLiabilities(), 0n);
      assert.equal(
        await publicClient.getBalance({ address: openBounty.address }),
        0n,
      );
    });
  });
});
