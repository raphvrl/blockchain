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

> **État d'avancement** : contrat `OpenBounty.sol` écrit, testé en local et
> déployé et vérifié sur Base Sepolia (BaseScan). Frontend : à venir.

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
exercises/                  ancienne interface SimpleEscrow (référence)
docs/                       documentation
```
