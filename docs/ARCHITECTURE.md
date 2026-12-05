# Architecture d'OpenBounty

## Vue d'ensemble

```
 Frontend (React + wagmi + viem)  ──►  OpenBounty.sol (Base Sepolia)
        │  signe avec MetaMask             règles, fonds, votes, litiges
        ▼
 GitHub / IPFS (hors chaîne)  : descriptions, Pull Requests, commits
```

- **On-chain** : uniquement ce qui doit être incorruptible — fonds, contributions,
  votes, litiges, gagnant, remboursements.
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
frontend/
  src/pages/                Explorer, Détail, Créer, Mon espace
  src/hooks/                lecture des primes/événements, envoi des transactions
  src/contract/             ABI générée (npm --prefix frontend run export-abi)
exercises/
  simple-escrow-frontend/   ancienne interface (SimpleEscrow), gardée en référence
docs/                       cette documentation
```

## Le frontend

- **Lectures** : directement sur le contrat (`getBounty`, `getSubmissions`, …) via wagmi/viem.
- **Historique** : les événements du contrat, lus avec `eth_getLogs`. Les RPC publics
  limitent la plage de blocs (200 pour `sepolia.base.org`), donc le frontend essaie
  plusieurs RPC publics dans l'ordre (voir `LOG_ENDPOINTS` dans `src/deployment.ts`).
- **Écritures** : chaque action est d'abord **simulée** (`simulateContract`), ce qui
  détecte une erreur du contrat avant d'ouvrir MetaMask, puis envoyée et attendue.
  Les erreurs du contrat (`NotValidator`, `AlreadyVoted`…) sont traduites en français.
- **Horloge** : les dates du formulaire sont calculées avec l'heure de la **blockchain**
  (`block.timestamp`), car c'est celle que le contrat compare.
- **Litige** : la page détail d'une prime en `DISPUTED` affiche les candidats, le poids
  de chaque solution, le seuil de 50 % et la date limite. Les boutons « Voter » n'apparaissent
  que pour les sponsors qui ne sont pas validateurs et qui n'ont pas encore voté. La frise
  montre l'étape « Litige des sponsors » et l'historique affiche les `DisputeVoted`.
- **Statuts** : `src/contract/types.ts` reprend l'enum du contrat. Toute nouvelle valeur doit
  être ajoutée aux libellés (`lib/format.ts`), aux badges et aux filtres de l'explorateur.

## Le contrat

### Machine à états

```
              t >= submissionDeadline        2 votes sur la même solution
   OPEN ───────────────────────────► REVIEW ─────────────────────────────► AWARDED
                                        │   ▲                                  ▲
                                        │   │                                  │ majorité
                 t >= reviewDeadline,   │   │                                  │ des ETH
                 >= 2 solutions votées  ▼   │                                  │ (> 50 %)
                                     DISPUTED ────────────────────────────────┘
                                        │
                                        │ t >= reviewDeadline + DISPUTE_PERIOD
                                        │ (ou t >= reviewDeadline si < 2 solutions votées)
                                        ▼
                                     EXPIRED
```

`AWARDED` et `EXPIRED` sont terminaux. Seuls OPEN / AWARDED / EXPIRED sont
écrits en mémoire ; `REVIEW` et `DISPUTED` sont déduits de la date du bloc. Une
prime qui a dépassé la fin de son litige sans gagnant est lue comme `EXPIRED` ;
l'appel à `finalizeExpired()` (ou au premier `claimRefund()`) fige ce statut et
émet `BountyExpired`.

`DISPUTED` est la seule addition à l'enum `Status` : elle est en dernier pour
que les valeurs 0 à 3 gardent leur sens.

### Litige entre validateurs

Quand les validateurs ne s'accordent pas, les sponsors tranchent.

- **Candidats** : seules les solutions ayant reçu au moins 1 vote de validateur
  peuvent être choisies (`getCandidates()`).
- **Déclenchement** : un litige ne s'ouvre que s'il y a **au moins 2 candidats**
  à la fin de la revue. Avec 0 ou 1 candidat, la prime expire comme avant.
- **Durée** : `DISPUTE_PERIOD` = 3 jours après `reviewDeadline`. Connue via
  `disputeDeadline()`.
- **Qui vote** : les sponsors qui ne sont pas validateurs de la prime (un validateur a déjà voté).
- **Poids** : chaque sponsor vote une seule fois, avec le poids de sa contribution
  (`contributions[prime][sponsor]`). Ces montants ne changent plus après OPEN.
- **Règle** : une solution gagne dès que ses voix dépassent **strictement 50 %**
  de `totalReward`. Deux solutions ne peuvent pas le faire en même temps.
- **Sans majorité** à la fin de la période : la prime passe en EXPIRED et chaque
  sponsor est remboursé.

### Comptabilité des fonds

- `contributions[prime][sponsor]` : ce que chaque sponsor a versé (jamais modifié).
- `pendingWithdrawals[adresse]` : crédits que l'adresse peut retirer avec `withdraw()`.
- `totalLiabilities` : total des ETH dus (fonds de primes + crédits non retirés).
- `disputeWeight[prime][solution]` : poids cumulé des voix des sponsors.

Invariant : `address(this).balance >= totalLiabilities` (ils sont égaux tant que
personne n'envoie d'ETH par `selfdestruct`). Les tests le vérifient.

### Pourquoi un retrait en deux temps ?

`claimRefund()`, le vote gagnant et le vote de litige ne font que **créditer** un
solde. L'envoi d'ETH se fait seulement dans `withdraw()` (modèle *pull payment*),
avec `nonReentrant` et la remise à zéro du crédit avant l'envoi. Un destinataire
malveillant ne peut donc bloquer personne d'autre ni retirer deux fois.

### Événements

`BountyCreated`, `BountyFunded`, `SolutionSubmitted`, `SolutionApproved`,
`DisputeVoted`, `BountyAwarded`, `BountyExpired`, `RefundClaimed`, `Withdrawn`.
Le frontend les utilise pour afficher l'historique d'une prime sans base de données.

## Ce qui a été réutilisé des exercices

| Exercice | Réutilisé pour OpenBounty |
| --- | --- |
| Counter | Rien (démo de base Hardhat). Gardé comme référence de tests Solidity (`.t.sol`). |
| Guestbook | Idée de tableau d'enregistrements + `getEntry/getEntryCount` → `getSubmission/getSubmissions`. |
| SimpleEscrow | Concepts de dépôt, de remise à zéro avant envoi, de retrait par le bénéficiaire. Le contrat n'est pas repris : il n'a qu'un client et qu'un freelance. |
| ReentrancyAttacker | Principe de l'attaque → `contracts/attacks/OpenBountyAttacker.sol`. |
