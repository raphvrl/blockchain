# OpenBounty

Plateforme décentralisée qui finance la correction de bugs dans des projets
open source. Projet EPITECH Blockchain / Web3 — réseau **Base Sepolia**
(testnet, aucun argent réel).

```
FINANCER  →  PROPOSER  →  VALIDER  →  PAYER
```

1. Des **sponsors** déposent des ETH de test dans une prime.
2. Des **développeurs** proposent une correction (lien Pull Request + commit).
3. Trois **validateurs** désignés à la création votent : 2 votes sur la même
   solution désignent le gagnant.
4. Le gagnant retire la récompense. Si la prime expire sans gagnant, chaque
   sponsor récupère sa contribution.

Le contrat garde les fonds et applique ces règles. Il n'y a **aucun
administrateur** : personne ne peut déplacer les fonds en dehors des règles.

> **État d'avancement** : contrat `OpenBounty.sol` écrit, testé, déployé et
> vérifié sur Base Sepolia (BaseScan). Frontend React (4 pages) fonctionnel.

## Documentation

- [Architecture](docs/ARCHITECTURE.md) — états, comptabilité des fonds, organisation du dépôt
- [Rôles, permissions et risques](docs/ROLES.md)

## Installation

Prérequis : Node.js 22+.

```shell
npm install
```

## Tests

```shell
npm test                 # tout (OpenBounty + exercices)
npm run test:openbounty  # uniquement OpenBounty
npm run typecheck        # compile puis vérifie les types TypeScript
```

## Frontend

React + TypeScript + wagmi + viem, dans `frontend/`. Il se connecte à MetaMask et
envoie de vraies transactions sur Base Sepolia (aucune donnée simulée, aucune
base de données : tout est lu sur le contrat et ses événements).

| Page | Rôle |
| --- | --- |
| `/` Explorer | Liste des primes, filtres par statut |
| `/bounty/:id` Détail | Description, sponsors, solutions, validateurs, votes, historique, actions (financer, proposer, voter, rembourser, retirer) |
| `/create` Créer | Description, dépôt, 3 validateurs, deux dates limites |
| `/me` Mon espace | Mes primes, contributions, solutions, récompenses, remboursements, transactions |

```shell
npm --prefix frontend install  # une seule fois, depuis la racine
npm run frontend                # http://localhost:5173
```

Par défaut, le frontend utilise le contrat Base Sepolia indiqué ci-dessous.
Connecte MetaMask au réseau Base Sepolia et utilise des ETH de test pour les
transactions. Les options de configuration sont décrites dans
[`frontend/.env.example`](frontend/.env.example).

Pour vérifier la compilation du frontend : `npm --prefix frontend run build`.

Le bandeau en haut de page affiche chaque étape d'une transaction : signature
dans MetaMask, attente de confirmation, réussite, erreur ou refus.

Après toute modification de `contracts/OpenBounty.sol` :

```shell
npx hardhat build && npm --prefix frontend run export-abi
```

### Tester sans dépenser d'ETH (nœud local)

```shell
npx hardhat node                    # terminal 1
npm run seed:local                  # terminal 2 : 4 primes de démonstration
VITE_NETWORK=local npm run frontend # terminal 3
```

Lance le script de démonstration sur un nœud local fraîchement démarré :
le frontend utilise par défaut l'adresse du premier contrat déployé. Si tu
utilises une autre adresse, configure `VITE_OPENBOUNTY_ADDRESS`.

En mode local, le frontend utilise un portefeuille de test branché sur les comptes
publics de Hardhat. Choisis le compte avec `?account=N` dans l'URL
(0 créateur, 1-3 validateurs, 4-5 sponsors, 6-7 développeurs), par exemple
`http://localhost:5173/bounty/1?account=2`. Les clés de ces comptes sont publiques :
ne les utilise jamais sur un vrai réseau.

## Déploiement

Les secrets sont stockés dans le keystore Hardhat (jamais dans Git) :

```shell
npx hardhat keystore set BASE_SEPOLIA_RPC_URL
npx hardhat keystore set BASE_SEPOLIA_PRIVATE_KEY
npx hardhat keystore set BASESCAN_API_KEY      # nécessaire pour la vérification
```

```shell
npm run deploy:local            # réseau simulé, pour essayer
npm run deploy:base-sepolia     # Base Sepolia
```

### Adresses des contrats (Base Sepolia, chain id 84532)

| Contrat | Adresse | Statut |
| --- | --- | --- |
| **OpenBounty** | [`0x43a27d357330c6d33F860FB5977a5E1454628360`](https://sepolia.basescan.org/address/0x43a27d357330c6d33F860FB5977a5E1454628360) | déployé et vérifié sur [BaseScan](https://sepolia.basescan.org/address/0x43a27d357330c6d33F860FB5977a5E1454628360#code) et [Blockscout](https://base-sepolia.blockscout.com/address/0x43a27d357330c6d33F860FB5977a5E1454628360#code) |
| SimpleEscrow (exercice) | `0x80fB57D424c63FF934a74e0E0B4501973E42989a` | exercice du cours, non vérifié |

## Organisation du dépôt

```
contracts/OpenBounty.sol    contrat final
contracts/attacks/          contrats malveillants pour les tests de sécurité
contracts/exercises/        exercices : Counter, Guestbook, SimpleEscrow
test/OpenBounty.ts          tests du contrat final
test/exercises/             tests des exercices
ignition/modules/           modules de déploiement
frontend/                   interface React (wagmi + viem)
exercises/                  ancienne interface SimpleEscrow (référence)
docs/                       documentation
```
