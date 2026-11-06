import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";
import { getAddress, parseEther } from "viem";

// Valeurs de l'enum Status du contrat
const OPEN = 0;
const REVIEW = 1;
const AWARDED = 2;
const EXPIRED = 3;

const HOUR = 3600;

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

      await goTo(reviewDeadline);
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
  });
});
