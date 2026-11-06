# Architecture d'OpenBounty

## Vue d'ensemble

```
 Frontend (React + wagmi + viem)  ──►  OpenBounty.sol (Base Sepolia)
        │  signe avec MetaMask             règles, fonds, votes
        ▼
 GitHub / IPFS (hors chaîne)  : descriptions, Pull Requests, commits
```

- **On-chain** : uniquement ce qui doit être incorruptible — fonds, contributions,
  votes, gagnant, remboursements.
- **Hors chaîne** : tout ce qui est volumineux (description du bug, code). Le
  contrat ne garde qu'un identifiant (CID/texte court, lien de PR, hash de commit).

## Organisation du dépôt

```
contracts/
  OpenBounty.sol            contrat final
  attacks/                  contrats malveillants, utilisés SEULEMENT par les tests
  exercises/                exercices du cours (Counter, Guestbook, SimpleEscrow)
test/
  OpenBounty.ts             tests du contrat final
  exercises/                tests des exercices
ignition/modules/
  OpenBounty.ts             déploiement du contrat final
  exercises/                déploiements des exercices
ignition/deployments/       adresses et historique des déploiements (versionnés)
scripts/                    scripts utilitaires (check-base-sepolia.ts, …)
exercises/
  simple-escrow-frontend/   ancienne interface (SimpleEscrow), gardée en référence
docs/                       cette documentation
```

## Le contrat

### Machine à états

```
              t >= submissionDeadline        2 votes sur la même solution
   OPEN ───────────────────────────► REVIEW ─────────────────────────────► AWARDED
                                        │
                                        │ t >= reviewDeadline, sans gagnant
                                        ▼
                                     EXPIRED
```

`AWARDED` et `EXPIRED` sont terminaux. Seuls OPEN / AWARDED / EXPIRED sont
écrits en mémoire ; `REVIEW` est déduit de la date du bloc. Une prime qui a
dépassé `reviewDeadline` sans gagnant est lue comme `EXPIRED` ; l'appel à
`finalizeExpired()` (ou au premier `claimRefund()`) fige ce statut et émet
`BountyExpired`.

### Comptabilité des fonds

- `contributions[prime][sponsor]` : ce que chaque sponsor a versé (jamais modifié).
- `pendingWithdrawals[adresse]` : crédits que l'adresse peut retirer avec `withdraw()`.
- `totalLiabilities` : total des ETH dus (fonds de primes + crédits non retirés).

Invariant : `address(this).balance >= totalLiabilities` (ils sont égaux tant que
personne n'envoie d'ETH par `selfdestruct`). Les tests le vérifient.

### Pourquoi un retrait en deux temps ?

`claimRefund()` et le vote gagnant ne font que **créditer** un solde.
L'envoi d'ETH se fait seulement dans `withdraw()` (modèle *pull payment*), avec
`nonReentrant` et la remise à zéro du crédit avant l'envoi. Un destinataire
malveillant ne peut donc bloquer personne d'autre ni retirer deux fois.

### Événements

`BountyCreated`, `BountyFunded`, `SolutionSubmitted`, `SolutionApproved`,
`BountyAwarded`, `BountyExpired`, `RefundClaimed`, `Withdrawn`. Le frontend les
utilise pour afficher l'historique d'une prime sans base de données.

## Ce qui a été réutilisé des exercices

| Exercice | Réutilisé pour OpenBounty |
| --- | --- |
| Counter | Rien (démo de base Hardhat). Gardé comme référence de tests Solidity (`.t.sol`). |
| Guestbook | Idée de tableau d'enregistrements + `getEntry/getEntryCount` → `getSubmission/getSubmissions`. |
| SimpleEscrow | Concepts de dépôt, de remise à zéro avant envoi, de retrait par le bénéficiaire. Le contrat n'est pas repris : il n'a qu'un client et qu'un freelance. |
| ReentrancyAttacker | Principe de l'attaque → `contracts/attacks/OpenBountyAttacker.sol`. |
