// SPDX-License-Identifier: MIT
pragma solidity ^0.8.34;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title OpenBounty
/// @notice Primes (bounties) collectives pour corriger des bugs open source.
///
/// Parcours : FINANCER -> PROPOSER -> VALIDER -> PAYER
///
///  - Des sponsors déposent des ETH dans une prime.
///  - Des développeurs proposent une correction (lien Pull Request + commit).
///  - 3 validateurs désignés à la création votent. 2 votes sur la MÊME
///    solution suffisent pour désigner le gagnant.
///  - Le gagnant retire la récompense. Sans gagnant, chaque sponsor récupère
///    sa propre contribution.
///
/// Il n'y a AUCUN administrateur : personne ne peut déplacer les fonds en
/// dehors de ces règles.
///
/// Calendrier d'une prime (t = block.timestamp) :
///
///   t < submissionDeadline                      -> OPEN   (financer + proposer)
///   submissionDeadline <= t < reviewDeadline    -> REVIEW (les validateurs votent)
///   t >= reviewDeadline et pas de gagnant       -> EXPIRED (remboursements)
///   2 votes sur la même solution                -> AWARDED (gagnant crédité)
contract OpenBounty is ReentrancyGuard {
    // ------------------------------------------------------------------
    // Types
    // ------------------------------------------------------------------

    enum Status {
        OPEN,
        REVIEW,
        AWARDED,
        EXPIRED
    }

    struct Submission {
        address developer;
        string prUrl; // lien vers la Pull Request GitHub
        string commitHash; // commit précis proposé
        uint8 approvals; // nombre de validateurs qui ont approuvé
    }

    /// @dev Données stockées pour une prime. `storedStatus` ne contient que
    ///      OPEN, AWARDED ou EXPIRED : REVIEW est déduit de la date (voir
    ///      `_currentStatus`).
    struct Bounty {
        address creator;
        string metadataCID; // description hors chaîne (IPFS ou autre)
        uint256 totalReward;
        uint64 submissionDeadline;
        uint64 reviewDeadline;
        Status storedStatus;
        uint256 winningSubmissionId; // valable seulement si AWARDED
        address[3] validators;
        address[] sponsors;
        Submission[] submissions;
    }

    /// @notice Vue publique d'une prime (retournée par `getBounty`).
    struct BountyView {
        uint256 id;
        address creator;
        string metadataCID;
        uint256 totalReward;
        uint256 sponsorCount;
        uint256 submissionCount;
        uint64 submissionDeadline;
        uint64 reviewDeadline;
        Status status;
        uint256 winningSubmissionId; // valable seulement si status == AWARDED
        address[3] validators;
    }

    // ------------------------------------------------------------------
    // Constantes
    // ------------------------------------------------------------------

    uint256 public constant VALIDATOR_COUNT = 3;
    uint8 public constant APPROVALS_REQUIRED = 2;
    uint256 public constant MAX_TEXT_LENGTH = 256; // limite des textes stockés

    // ------------------------------------------------------------------
    // Stockage
    // ------------------------------------------------------------------

    Bounty[] private bounties;

    /// bountyId => sponsor => ETH versés (ne change jamais après le dépôt)
    mapping(uint256 => mapping(address => uint256)) public contributions;

    /// bountyId => sponsor => remboursement déjà demandé ?
    mapping(uint256 => mapping(address => bool)) public refundClaimed;

    /// bountyId => validateur => a déjà voté ? (1 seul vote par prime)
    mapping(uint256 => mapping(address => bool)) public hasVoted;

    /// Crédits retirables : adresse => ETH que `withdraw()` peut envoyer.
    mapping(address => uint256) public pendingWithdrawals;

    /// Total des ETH que le contrat DOIT encore à quelqu'un : fonds de
    /// primes pas encore retirés + crédits en attente. Invariant :
    /// `address(this).balance >= totalLiabilities`.
    uint256 public totalLiabilities;

    // ------------------------------------------------------------------
    // Événements
    // ------------------------------------------------------------------

    event BountyCreated(
        uint256 indexed bountyId,
        address indexed creator,
        string metadataCID,
        uint64 submissionDeadline,
        uint64 reviewDeadline,
        address[3] validators
    );
    event BountyFunded(
        uint256 indexed bountyId,
        address indexed sponsor,
        uint256 amount,
        uint256 totalReward
    );
    event SolutionSubmitted(
        uint256 indexed bountyId,
        uint256 indexed submissionId,
        address indexed developer,
        string prUrl,
        string commitHash
    );
    event SolutionApproved(
        uint256 indexed bountyId,
        uint256 indexed submissionId,
        address indexed validator,
        uint8 approvals
    );
    event BountyAwarded(
        uint256 indexed bountyId,
        uint256 indexed submissionId,
        address indexed winner,
        uint256 reward
    );
    event BountyExpired(uint256 indexed bountyId);
    event RefundClaimed(
        uint256 indexed bountyId,
        address indexed sponsor,
        uint256 amount
    );
    event Withdrawn(address indexed account, uint256 amount);

    // ------------------------------------------------------------------
    // Erreurs (plus économiques et plus lisibles que des textes)
    // ------------------------------------------------------------------

    error BountyDoesNotExist(uint256 bountyId);
    error SolutionDoesNotExist(uint256 bountyId, uint256 submissionId);
    error EmptyDeposit();
    error InvalidText();
    error InvalidValidators();
    error InvalidDeadlines();
    error WrongStatus(Status current);
    error NotValidator();
    error ValidatorCannotSubmit();
    error AlreadyVoted();
    error NotExpiredYet();
    error NothingToRefund();
    error NothingToWithdraw();
    error TransferFailed();

    // ------------------------------------------------------------------
    // 1. Créer une prime
    // ------------------------------------------------------------------

    /// @notice Crée une prime avec un dépôt initial (payable).
    /// @param metadataCID Description du bug (CID IPFS ou texte court).
    /// @param validators Exactement 3 adresses différentes et non nulles.
    /// @param submissionDeadline Fin des soumissions (timestamp Unix, secondes).
    /// @param reviewDeadline Fin des votes (doit être après submissionDeadline).
    function createBounty(
        string calldata metadataCID,
        address[3] calldata validators,
        uint64 submissionDeadline,
        uint64 reviewDeadline
    ) external payable returns (uint256 bountyId) {
        if (msg.value == 0) revert EmptyDeposit();
        _checkText(metadataCID);

        if (
            validators[0] == address(0) ||
            validators[1] == address(0) ||
            validators[2] == address(0) ||
            validators[0] == validators[1] ||
            validators[0] == validators[2] ||
            validators[1] == validators[2]
        ) revert InvalidValidators();

        if (
            submissionDeadline <= block.timestamp ||
            reviewDeadline <= submissionDeadline
        ) revert InvalidDeadlines();

        bountyId = bounties.length;
        Bounty storage b = bounties.push();
        b.creator = msg.sender;
        b.metadataCID = metadataCID;
        b.submissionDeadline = submissionDeadline;
        b.reviewDeadline = reviewDeadline;
        b.validators = validators;
        // b.storedStatus vaut déjà OPEN (valeur 0)

        emit BountyCreated(
            bountyId,
            msg.sender,
            metadataCID,
            submissionDeadline,
            reviewDeadline,
            validators
        );

        // Le créateur est le premier sponsor : son dépôt est remboursable
        // comme les autres si la prime expire.
        _addContribution(bountyId, b, msg.sender, msg.value);
    }

    // ------------------------------------------------------------------
    // 2. Financer une prime
    // ------------------------------------------------------------------

    /// @notice Ajoute des ETH à une prime tant que les soumissions sont ouvertes.
    function fundBounty(uint256 bountyId) external payable {
        if (msg.value == 0) revert EmptyDeposit();
        Bounty storage b = _getBounty(bountyId);
        _requireStatus(b, Status.OPEN);

        _addContribution(bountyId, b, msg.sender, msg.value);
    }

    // ------------------------------------------------------------------
    // 3. Proposer une solution
    // ------------------------------------------------------------------

    /// @notice Enregistre une correction (lien de Pull Request + commit).
    /// @dev Les validateurs ne peuvent pas proposer de solution : ils
    ///      voteraient pour eux-mêmes.
    function submitSolution(
        uint256 bountyId,
        string calldata prUrl,
        string calldata commitHash
    ) external returns (uint256 submissionId) {
        Bounty storage b = _getBounty(bountyId);
        _requireStatus(b, Status.OPEN);
        _checkText(prUrl);
        _checkText(commitHash);
        if (_isValidator(b, msg.sender)) revert ValidatorCannotSubmit();

        submissionId = b.submissions.length;
        b.submissions.push(
            Submission({
                developer: msg.sender,
                prUrl: prUrl,
                commitHash: commitHash,
                approvals: 0
            })
        );

        emit SolutionSubmitted(
            bountyId,
            submissionId,
            msg.sender,
            prUrl,
            commitHash
        );
    }

    // ------------------------------------------------------------------
    // 4. Voter
    // ------------------------------------------------------------------

    /// @notice Un validateur approuve une solution. Un seul vote par prime.
    ///         Au 2e vote sur la même solution, elle gagne.
    function approveSolution(
        uint256 bountyId,
        uint256 submissionId
    ) external {
        Bounty storage b = _getBounty(bountyId);
        _requireStatus(b, Status.REVIEW);

        if (!_isValidator(b, msg.sender)) revert NotValidator();
        if (submissionId >= b.submissions.length) {
            revert SolutionDoesNotExist(bountyId, submissionId);
        }
        if (hasVoted[bountyId][msg.sender]) revert AlreadyVoted();

        hasVoted[bountyId][msg.sender] = true;

        Submission storage s = b.submissions[submissionId];
        s.approvals += 1;

        emit SolutionApproved(bountyId, submissionId, msg.sender, s.approvals);

        if (s.approvals >= APPROVALS_REQUIRED) {
            // Statut terminal : plus aucun vote ni gagnant possible ensuite.
            b.storedStatus = Status.AWARDED;
            b.winningSubmissionId = submissionId;

            // Le gagnant reçoit un CRÉDIT (il devra appeler withdraw()).
            // L'argent reste dans le contrat : même total, autre étiquette.
            pendingWithdrawals[s.developer] += b.totalReward;

            emit BountyAwarded(
                bountyId,
                submissionId,
                s.developer,
                b.totalReward
            );
        }
    }

    // ------------------------------------------------------------------
    // 5. Expirer
    // ------------------------------------------------------------------

    /// @notice Passe la prime en EXPIRED si la période de vote est terminée
    ///         sans gagnant. N'importe qui peut l'appeler.
    function finalizeExpired(uint256 bountyId) external {
        Bounty storage b = _getBounty(bountyId);
        _expire(bountyId, b);
    }

    // ------------------------------------------------------------------
    // 6. Demander un remboursement
    // ------------------------------------------------------------------

    /// @notice Un sponsor récupère SA contribution si la prime a expiré.
    ///         Le montant est crédité ; il se retire avec `withdraw()`.
    /// @dev Si la prime a dépassé sa date de fin sans avoir été finalisée,
    ///      l'appel la finalise automatiquement.
    function claimRefund(uint256 bountyId) external {
        Bounty storage b = _getBounty(bountyId);

        if (b.storedStatus == Status.OPEN) {
            _expire(bountyId, b);
        }
        if (b.storedStatus != Status.EXPIRED) {
            revert WrongStatus(_currentStatus(b));
        }

        uint256 amount = contributions[bountyId][msg.sender];
        if (amount == 0 || refundClaimed[bountyId][msg.sender]) {
            revert NothingToRefund();
        }

        // Effet AVANT tout : impossible de réclamer deux fois.
        refundClaimed[bountyId][msg.sender] = true;
        pendingWithdrawals[msg.sender] += amount;

        emit RefundClaimed(bountyId, msg.sender, amount);
    }

    // ------------------------------------------------------------------
    // 7. Retirer
    // ------------------------------------------------------------------

    /// @notice Envoie à l'appelant tous ses crédits (récompense gagnée et/ou
    ///         remboursements).
    /// @dev Schéma "checks-effects-interactions" + `nonReentrant` : le crédit
    ///      est remis à zéro AVANT l'envoi d'ETH.
    function withdraw() external nonReentrant {
        uint256 amount = pendingWithdrawals[msg.sender];
        if (amount == 0) revert NothingToWithdraw();

        pendingWithdrawals[msg.sender] = 0;
        totalLiabilities -= amount;

        (bool success, ) = payable(msg.sender).call{value: amount}("");
        if (!success) revert TransferFailed();

        emit Withdrawn(msg.sender, amount);
    }

    // ------------------------------------------------------------------
    // 8. Lecture
    // ------------------------------------------------------------------

    /// @notice Informations publiques d'une prime.
    function getBounty(
        uint256 bountyId
    ) external view returns (BountyView memory) {
        Bounty storage b = _getBounty(bountyId);
        return
            BountyView({
                id: bountyId,
                creator: b.creator,
                metadataCID: b.metadataCID,
                totalReward: b.totalReward,
                sponsorCount: b.sponsors.length,
                submissionCount: b.submissions.length,
                submissionDeadline: b.submissionDeadline,
                reviewDeadline: b.reviewDeadline,
                status: _currentStatus(b),
                winningSubmissionId: b.winningSubmissionId,
                validators: b.validators
            });
    }

    /// @notice Nombre de primes créées (les identifiants vont de 0 à count-1).
    function bountyCount() external view returns (uint256) {
        return bounties.length;
    }

    /// @notice Statut actuel (tient compte des dates, contrairement au
    ///         statut stocké qui peut être en retard tant que personne n'a
    ///         appelé `finalizeExpired`). Une prime dont la revue est finie
    ///         sans gagnant est affichée EXPIRED.
    function getStatus(uint256 bountyId) external view returns (Status) {
        return _currentStatus(_getBounty(bountyId));
    }

    function getSponsors(
        uint256 bountyId
    ) external view returns (address[] memory) {
        return _getBounty(bountyId).sponsors;
    }

    function getSubmissionCount(
        uint256 bountyId
    ) external view returns (uint256) {
        return _getBounty(bountyId).submissions.length;
    }

    function getSubmission(
        uint256 bountyId,
        uint256 submissionId
    ) external view returns (Submission memory) {
        Bounty storage b = _getBounty(bountyId);
        if (submissionId >= b.submissions.length) {
            revert SolutionDoesNotExist(bountyId, submissionId);
        }
        return b.submissions[submissionId];
    }

    function getSubmissions(
        uint256 bountyId
    ) external view returns (Submission[] memory) {
        return _getBounty(bountyId).submissions;
    }

    // ------------------------------------------------------------------
    // Fonctions internes
    // ------------------------------------------------------------------

    function _getBounty(
        uint256 bountyId
    ) private view returns (Bounty storage) {
        if (bountyId >= bounties.length) revert BountyDoesNotExist(bountyId);
        return bounties[bountyId];
    }

    /// @dev Statut réel à l'instant présent.
    function _currentStatus(Bounty storage b) private view returns (Status) {
        if (b.storedStatus != Status.OPEN) return b.storedStatus;
        if (block.timestamp < b.submissionDeadline) return Status.OPEN;
        if (block.timestamp < b.reviewDeadline) return Status.REVIEW;
        return Status.EXPIRED; // revue terminée sans gagnant
    }

    function _requireStatus(Bounty storage b, Status expected) private view {
        Status current = _currentStatus(b);
        if (current != expected) revert WrongStatus(current);
    }

    function _expire(uint256 bountyId, Bounty storage b) private {
        if (b.storedStatus != Status.OPEN) revert WrongStatus(b.storedStatus);
        if (block.timestamp < b.reviewDeadline) revert NotExpiredYet();

        b.storedStatus = Status.EXPIRED;
        emit BountyExpired(bountyId);
    }

    function _addContribution(
        uint256 bountyId,
        Bounty storage b,
        address sponsor,
        uint256 amount
    ) private {
        if (contributions[bountyId][sponsor] == 0) {
            b.sponsors.push(sponsor);
        }
        contributions[bountyId][sponsor] += amount;
        b.totalReward += amount;
        totalLiabilities += amount;

        emit BountyFunded(bountyId, sponsor, amount, b.totalReward);
    }

    function _isValidator(
        Bounty storage b,
        address account
    ) private view returns (bool) {
        return
            account == b.validators[0] ||
            account == b.validators[1] ||
            account == b.validators[2];
    }

    function _checkText(string calldata text) private pure {
        uint256 length = bytes(text).length;
        if (length == 0 || length > MAX_TEXT_LENGTH) revert InvalidText();
    }
}
