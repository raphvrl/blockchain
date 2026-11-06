// SPDX-License-Identifier: MIT
pragma solidity ^0.8.34;

import {OpenBounty} from "../OpenBounty.sol";

/// @title OpenBountyAttacker
/// @notice CONTRAT MALVEILLANT, utilisé uniquement dans les tests.
///
/// Il joue le rôle d'un sponsor piégé : une fois son remboursement crédité,
/// il appelle `withdraw()`. Quand OpenBounty lui envoie l'ETH, sa fonction
/// `receive()` s'exécute et tente de rappeler `withdraw()` AVANT que le
/// premier retrait soit terminé (attaque par réentrance).
///
/// Les tests vérifient que cette deuxième tentative échoue.
contract OpenBountyAttacker {
    OpenBounty public immutable target;

    uint256 public reentryAttempts;
    bool public reentrySucceeded;

    constructor(OpenBounty _target) {
        target = _target;
    }

    /// Le contrat finance une prime comme n'importe quel sponsor.
    function fund(uint256 bountyId) external payable {
        target.fundBounty{value: msg.value}(bountyId);
    }

    function claimRefund(uint256 bountyId) external {
        target.claimRefund(bountyId);
    }

    /// Lance le retrait ; la réentrance se produit dans `receive()`.
    function attack() external {
        target.withdraw();
    }

    receive() external payable {
        reentryAttempts++;

        // Deuxième retrait pendant le premier : doit échouer.
        (bool success, ) = address(target).call(
            abi.encodeWithSignature("withdraw()")
        );
        if (success) {
            reentrySucceeded = true;
        }
    }
}

/// @title RefusingReceiver
/// @notice Sponsor dont `receive()` refuse toujours l'ETH. Sert à vérifier
///         qu'un retrait qui échoue ne fait perdre aucun crédit.
contract RefusingReceiver {
    OpenBounty public immutable target;

    constructor(OpenBounty _target) {
        target = _target;
    }

    function fund(uint256 bountyId) external payable {
        target.fundBounty{value: msg.value}(bountyId);
    }

    function claimRefund(uint256 bountyId) external {
        target.claimRefund(bountyId);
    }

    function withdraw() external {
        target.withdraw();
    }

    receive() external payable {
        revert("I refuse your ETH");
    }
}
