# Rôles et permissions

OpenBounty n'a **aucun administrateur**. Un « rôle » n'est pas un statut stocké
dans le contrat : c'est ce qu'une adresse a le droit de faire selon ses actions
passées ou selon une prime donnée.

| Rôle | Comment on le devient | Ce qu'il peut faire | Ce qu'il ne peut PAS faire |
| --- | --- | --- | --- |
| **Créateur** | Appelle `createBounty()` | Définit la description, les dates, les 3 validateurs et le dépôt initial. Son dépôt compte comme celui d'un sponsor. | Modifier la prime après création, voter (sauf s'il s'est désigné validateur), toucher aux fonds. |
| **Sponsor** | Envoie des ETH avec `createBounty()` ou `fundBounty()` | Ajouter des ETH tant que les soumissions sont ouvertes. Récupérer **sa** contribution avec `claimRefund()` si la prime expire. | Récupérer l'argent d'un autre, se faire rembourser si la prime est attribuée. |
| **Développeur** | Appelle `submitSolution()` | Enregistrer une ou plusieurs solutions (lien PR + commit) pendant la phase OPEN. Retirer la récompense s'il gagne. | Voter. Être développeur ET validateur sur la même prime. |
| **Validateur** | Désigné à la création (3 adresses différentes) | Voter une seule fois par prime, pendant la phase REVIEW. | Voter deux fois, voter hors de la phase REVIEW, proposer une solution. |
| **Smart contract** | — | Garde les ETH, enregistre contributions, solutions et votes, désigne le gagnant, autorise remboursements et retraits. | — |

Les fonctions de lecture (`getBounty`, `getSubmissions`, `getSponsors`, …) et
`finalizeExpired()` sont **ouvertes à tous**.

## Qui peut appeler quoi

| Fonction | Qui | Quand (statut) |
| --- | --- | --- |
| `createBounty` | n'importe qui (dépôt > 0) | — |
| `fundBounty` | n'importe qui (dépôt > 0) | OPEN |
| `submitSolution` | tout sauf les validateurs de la prime | OPEN |
| `approveSolution` | les 3 validateurs de la prime, 1 fois chacun | REVIEW |
| `finalizeExpired` | n'importe qui | revue terminée, sans gagnant |
| `claimRefund` | un sponsor qui a financé la prime | EXPIRED |
| `withdraw` | quiconque a un crédit (gagnant ou sponsor remboursé) | à tout moment s'il y a un crédit |

## Risques et limites de confiance

| Risque | Protection dans le contrat | Limite restante |
| --- | --- | --- |
| Réentrance au retrait | Crédit remis à zéro avant l'envoi + `ReentrancyGuard` | — |
| Double vote | `hasVoted[prime][validateur]` | — |
| Deux gagnants | Statut AWARDED terminal ; plus aucun vote accepté | — |
| Double remboursement / retrait | `refundClaimed` + crédit remis à zéro | — |
| Paiement prématuré | Aucun crédit n'existe avant AWARDED ou le claim d'un remboursement EXPIRED | — |
| Boucle bloquante (DoS) | Aucune boucle sur les sponsors : chaque sponsor réclame lui-même | — |
| Fonds bloqués | Date limite puis remboursement possible | — |
| ETH envoyés par erreur | Pas de `receive()` : le contrat refuse l'ETH direct | ETH forcés par `selfdestruct` : ignorés par la comptabilité, non récupérables |
| **Collusion de 2 validateurs sur 3** | **Aucune** | La blockchain ne juge pas le code. À expliquer honnêtement au jury. |
| Contenu GitHub / IPFS indisponible | — | Seuls le lien et le hash du commit sont enregistrés on-chain. |
