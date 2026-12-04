// Copie l'ABI du contrat compilé vers le frontend.
// À relancer après toute modification de contracts/OpenBounty.sol :
//   npx hardhat build && npm --prefix frontend run export-abi
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const artifactPath = fileURLToPath(
  new URL("../../artifacts/contracts/OpenBounty.sol/OpenBounty.json", import.meta.url),
);
const outPath = fileURLToPath(
  new URL("../src/contract/openBountyAbi.ts", import.meta.url),
);

const { abi } = JSON.parse(readFileSync(artifactPath, "utf8"));

writeFileSync(
  outPath,
  `// FICHIER GÉNÉRÉ par scripts/export-abi.mjs : ne pas modifier à la main.\n` +
    `export const openBountyAbi = ${JSON.stringify(abi, null, 2)} as const;\n`,
);
console.log(`ABI exportée (${abi.length} entrées) -> src/contract/openBountyAbi.ts`);
