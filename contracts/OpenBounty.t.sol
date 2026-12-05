// SPDX-License-Identifier: MIT
pragma solidity ^0.8.34;

import {OpenBounty} from "./OpenBounty.sol";
import {Test} from "forge-std/Test.sol";

/// @title OpenBountyFuzzTest
/// @notice Test de propriétés : des montants et des votes aléatoires sont
///         joués sur le contrat, et le résultat est comparé à un modèle
///         écrit séparément (dans ce fichier) à partir des mêmes règles.
contract OpenBountyFuzzTest is Test {
    uint256 internal constant N_SPONSORS = 4; // sponsor 0 = créateur
    uint256 internal constant N_VALIDATORS = 3;
    uint256 internal constant N_SOLUTIONS = 3;

    uint8 internal constant STATUS_AWARDED = uint8(OpenBounty.Status.AWARDED);
    uint8 internal constant STATUS_DISPUTED = uint8(OpenBounty.Status.DISPUTED);
    uint8 internal constant STATUS_EXPIRED = uint8(OpenBounty.Status.EXPIRED);

    OpenBounty internal ob;
    address[N_SPONSORS] internal sponsors;
    address[N_VALIDATORS] internal validators;
    address[N_SOLUTIONS] internal devs;

    // Dates et total de la prime en cours (stockage plutôt que pile)
    uint64 internal subDl;
    uint64 internal revDl;
    uint256 internal total;

    function setUp() public {
        ob = new OpenBounty();
        for (uint256 i; i < N_SPONSORS; i++) {
            sponsors[i] = address(uint160(0x1000 + i));
        }
        for (uint256 i; i < N_VALIDATORS; i++) {
            validators[i] = address(uint160(0x2000 + i));
        }
        for (uint256 i; i < N_SOLUTIONS; i++) {
            devs[i] = address(uint160(0x3000 + i));
        }
    }

    /// Entrée fuzzée : 3 paramètres seulement, déballés ici.
    ///  - amountSeed : 4 montants de 64 bits (sponsor 0 = créateur)
    ///  - voteSeed   : 3 votes de validateurs puis 4 votes de sponsors (8 bits chacun)
    ///  - mask       : quels sponsors votent au litige
    function testFuzz_DisputeOutcomeMatchesModel(
        uint256 amountSeed,
        uint256 voteSeed,
        uint8 mask
    ) public {
        uint256[N_SPONSORS] memory amounts;
        for (uint256 i; i < N_SPONSORS; i++) {
            amounts[i] = bound(uint64(amountSeed >> (64 * i)), 1, 10 ether);
        }
        uint8[N_VALIDATORS] memory vote;
        for (uint256 v; v < N_VALIDATORS; v++) {
            vote[v] = uint8(voteSeed >> (8 * v));
        }
        uint8[N_SPONSORS] memory sVote;
        for (uint256 i; i < N_SPONSORS; i++) {
            sVote[i] = uint8(voteSeed >> (8 * (N_VALIDATORS + i)));
        }
        _play(amounts, vote, sVote, mask);
    }

    function _play(
        uint256[N_SPONSORS] memory amounts,
        uint8[N_VALIDATORS] memory vote,
        uint8[N_SPONSORS] memory sVote,
        uint8 mask
    ) internal {
        _createAndFund(amounts);
        _submitAll();

        (bool awarded, uint256 winner, uint256[N_SOLUTIONS] memory votes) = _validatorPhase(vote);
        if (awarded) {
            _checkAwarded(winner);
            return;
        }

        // Fin de la revue : litige ouvert seulement si >= 2 solutions votées
        uint256 candidates;
        for (uint256 s; s < N_SOLUTIONS; s++) {
            if (votes[s] > 0) candidates++;
        }
        bool disputeOpen = candidates >= 2;
        vm.warp(revDl);
        assertEq(
            uint8(ob.getStatus(0)),
            disputeOpen ? STATUS_DISPUTED : STATUS_EXPIRED,
            "statut apres revue"
        );
        assertEq(
            ob.disputeDeadline(0),
            disputeOpen ? uint256(revDl) + ob.DISPUTE_PERIOD() : uint256(revDl),
            "fin du litige"
        );

        if (disputeOpen) {
            (bool won, uint256 disputeWinner) = _sponsorPhase(amounts, sVote, mask, votes);
            if (won) {
                _checkAwarded(disputeWinner);
                return;
            }
            vm.warp(uint256(revDl) + ob.DISPUTE_PERIOD());
        }

        _checkExpiredAndRefund(amounts);
    }

    /// Crée la prime (sponsor 0) puis finance (sponsors 1..3).
    function _createAndFund(uint256[N_SPONSORS] memory amounts) internal {
        total = 0;
        for (uint256 i; i < N_SPONSORS; i++) total += amounts[i];

        subDl = uint64(block.timestamp) + 1 hours;
        revDl = subDl + 1 hours;
        address[3] memory vals = [validators[0], validators[1], validators[2]];

        for (uint256 i; i < N_SPONSORS; i++) {
            vm.deal(sponsors[i], amounts[i]);
            vm.startPrank(sponsors[i]);
            if (i == 0) {
                ob.createBounty{value: amounts[i]}("cid", vals, subDl, revDl);
            } else {
                ob.fundBounty{value: amounts[i]}(0);
            }
            vm.stopPrank();
        }
        assertEq(address(ob).balance, ob.totalLiabilities(), "fonds != dus");
        assertEq(ob.totalLiabilities(), total, "total des contributions");
    }

    function _submitAll() internal {
        for (uint256 j; j < N_SOLUTIONS; j++) {
            vm.prank(devs[j]);
            ob.submitSolution(0, "https://github.com/acme/x/pull/1", "c");
        }
    }

    /// Les validateurs votent dans l'ordre. Dès qu'une solution atteint
    /// 2 voix, elle gagne et la revue s'arrête.
    function _validatorPhase(uint8[N_VALIDATORS] memory vote)
        internal
        returns (bool awarded, uint256 winner, uint256[N_SOLUTIONS] memory votes)
    {
        vm.warp(subDl);
        for (uint256 v; v < N_VALIDATORS; v++) {
            uint256 sol = vote[v] % N_SOLUTIONS;
            votes[sol]++;
            vm.prank(validators[v]);
            ob.approveSolution(0, sol);
            if (votes[sol] == 2) {
                return (true, sol, votes);
            }
        }
        return (false, 0, votes);
    }

    /// Les sponsors choisis votent. Modèle : majorité stricte de `total`,
    /// et seules les solutions avec au moins une voix de validateur sont
    /// acceptées.
    function _sponsorPhase(
        uint256[N_SPONSORS] memory amounts,
        uint8[N_SPONSORS] memory sVote,
        uint8 mask,
        uint256[N_SOLUTIONS] memory votes
    ) internal returns (bool won, uint256 winner) {
        uint256[N_SOLUTIONS] memory weight;
        for (uint256 i; i < N_SPONSORS; i++) {
            if (((mask >> i) & 1) == 0) continue;
            uint256 sol = sVote[i] % N_SOLUTIONS;
            vm.prank(sponsors[i]);
            if (votes[sol] == 0) {
                vm.expectRevert(
                    abi.encodeWithSelector(OpenBounty.NotCandidate.selector, 0, sol)
                );
                ob.voteDispute(0, sol);
                continue;
            }
            ob.voteDispute(0, sol);
            weight[sol] += amounts[i];
            assertEq(ob.disputeWeight(0, sol), weight[sol], "poids du vote");
            if (weight[sol] * 2 > total) {
                return (true, sol);
            }
        }
        return (false, 0);
    }

    /// Vérifie la solution gagnante, puis le retrait du gagnant.
    function _checkAwarded(uint256 winner) internal {
        assertEq(uint8(ob.getStatus(0)), STATUS_AWARDED, "statut attribue");
        assertEq(ob.getBounty(0).winningSubmissionId, winner, "mauvais gagnant");
        assertEq(address(ob).balance, ob.totalLiabilities(), "fonds != dus");

        vm.prank(devs[winner]);
        ob.withdraw();
        assertEq(devs[winner].balance, total, "gain incorrect");
        assertEq(ob.totalLiabilities(), 0, "dus restants");
        assertEq(address(ob).balance, 0, "fonds restants");
    }

    /// Sans gagnant : expiration, puis chaque sponsor récupère sa mise.
    function _checkExpiredAndRefund(uint256[N_SPONSORS] memory amounts) internal {
        ob.finalizeExpired(0);
        assertEq(uint8(ob.getStatus(0)), STATUS_EXPIRED, "expire");
        assertEq(address(ob).balance, ob.totalLiabilities(), "fonds != dus");

        for (uint256 i; i < N_SPONSORS; i++) {
            vm.startPrank(sponsors[i]);
            ob.claimRefund(0);
            ob.withdraw();
            vm.stopPrank();
            assertEq(sponsors[i].balance, amounts[i], "remboursement incorrect");
        }
        assertEq(ob.totalLiabilities(), 0, "dus restants");
        assertEq(address(ob).balance, 0, "fonds restants");
    }
}
