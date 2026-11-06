import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";

/**
 * Déploiement d'OpenBounty.
 *
 * Le contrat n'a ni paramètre de constructeur ni administrateur : rien à
 * configurer. Une fois déployé, ses règles ne peuvent plus être modifiées.
 *
 * Réseau local :
 *   npx hardhat ignition deploy ignition/modules/OpenBounty.ts
 *
 * Base Sepolia :
 *   npx hardhat ignition deploy ignition/modules/OpenBounty.ts --network baseSepolia
 */
export default buildModule("OpenBountyModule", (m) => {
  const openBounty = m.contract("OpenBounty");

  return { openBounty };
});
