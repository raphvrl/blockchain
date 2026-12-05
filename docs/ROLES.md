# Rôles et permissions

OpenBounty n'a **aucun administrateur**. Un « rôle » n'est pas un statut stocké
dans le contrat : c'est ce qu'une adresse a le droit de faire selon ses actions
passées ou selon une prime donnée.

| Rôle | Comment on le devient | Ce qu'il peut faire | Ce qu'il ne peut PAS faire |
| --- | --- | --- | --- |
| **Créateur** | Appelle `createBounty()` | Définit la description, les dates, les 3 validateurs et le dépôt initial. Son dépôt compte comme celui d'un sponsor. Vote en litige comme tout sponsor. | Modifier la prime après création, voter comme validateur (sauf s'il s'est désigné validateur), toucher aux fonds. |
| **Sponsor** | Envoie des ETH avec `createBounty()` ou `fundBounty()` | Ajouter des ETH tant que les soumissions sont ouvertes. **Voter en cas de litige**, avec un poids égal à sa contribution (sauf s'il est aussi validateur de la prime). Récupérer **sa** contribution avec `claimRefund()` si la prime expire. | Récupérer l'argent d'un autre, se faire rembourser si la prime est attribuée, voter deux fois dans un même litige. |
| **Développeur** | Appelle `submitSolution()` | Enregistrer une ou plusieurs solutions (lien PR + commit) pendant la phase OPEN. Retirer la récompense s'il gagne. | Voter. Être développeur ET validateur sur la même prime. |
| **Validateur** | Désigné à la création (3 adresses différentes) | Voter une seule fois par prime, pendant la phase REVIEW. | Voter deux fois, voter hors de la phase REVIEW, voter au litige (même s'il finance la prime), proposer une solution. Son remboursement reste possible. |
| **Smart contract** | — | Garde les ETH, enregistre contributions, solutions, votes et litiges, désigne le gagnant, autorise remboursements et retraits. | — |

Les fonctions de lecture (`getBounty`, `getSubmissions`, `getSponsors`,
`getCandidates`, …) et `finalizeExpired()` sont **ouvertes à tous**.

## Qui peut appeler quoi

| Fonction | Qui | Quand (statut) |
| --- | --- | --- |
| `createBounty` | n'importe qui (dépôt > 0) | — |
| `fundBounty` | n'importe qui (dépôt > 0) | OPEN |
| `submitSolution` | tout sauf les validateurs de la prime | OPEN |
| `approveSolution` | les 3 validateurs de la prime, 1 fois chacun | REVIEW |
| `voteDispute` | un sponsor qui n'est pas validateur de la prime (poids = sa contribution), 1 fois | DISPUTED |
| `finalizeExpired` | n'importe qui | fin de la revue (ou du litige), sans gagnant |
| `claimRefund` | un sponsor qui a financé la prime | EXPIRED |
| `withdraw` | quiconque a un crédit (gagnant ou sponsor remboursé) | à tout moment s'il y a un crédit |

## Risques et limites de confiance

| Risque | Protection dans le contrat | Limite restante |
| --- | --- | --- |
| Réentrance au retrait | Crédit remis à zéro avant l'envoi + `ReentrancyGuard` | — |
| Double vote (validateur) | `hasVoted[prime][validateur]` | — |
| Double vote (litige) | `hasVotedDispute[prime][sponsor]` | — |
| Validateur qui pèse deux fois | `voteDispute` refuse les validateurs de la prime (`ValidatorCannotVoteDispute`) | Leur ETH reste compté dans le total de la prime, donc dans le seuil des 50 %. |
| Deux gagnants | Statut AWARDED terminal ; plus aucun vote accepté | — |
| Double remboursement / retrait | `refundClaimed` + crédit remis à zéro | — |
| Paiement prématuré | Aucun crédit n'existe avant AWARDED ou le claim d'un remboursement EXPIRED | — |
| Boucle bloquante (DoS) | Aucune boucle sur les sponsors ni sur les votes : chaque sponsor réclame ou vote lui-même | — |
| Fonds bloqués | Date limite puis remboursement possible, litige compris | — |
| ETH envoyés par erreur | Pas de `receive()` : le contrat refuse l'ETH direct | ETH forcés par `selfdestruct` : ignorés par la comptabilité, non récupérables |
| Solution imposée sans aucun vote de validateur | Seules les solutions votées par au moins un validateur sont candidates au litige | — |
| **Sponsor majoritaire** (souvent le créateur) | Il ne peut choisir qu'entre les candidats déjà votés par les validateurs | Il décide seul si son poids dépasse 50 %. C'est le compromis assumé de la règle « majorité absolue ». |
| **Sybil** : un sponsor répartit son ETH sur plusieurs adresses | Aucune : le poids suit l'ETH versé, et le plafond est refusé pour rester simple | Une même personne peut peser plus lourd en multipliant ses adresses. |
| **Collusion de 2 validateurs sur 3** | **Aucune** | La blockchain ne juge pas le code. Le litige sert de contre-pouvoir seulement si les sponsors sont indépendants des validateurs. À expliquer honnêtement au jury. |
| **Désaccord sans majorité** | Remboursement de tous les sponsors à la fin du litige | Un bon correctif peut être perdu si les sponsors se divisent. |
| Contenu GitHub / IPFS indisponible | — | Seuls le lien et le hash du commit sont enregistrés on-chain. |
