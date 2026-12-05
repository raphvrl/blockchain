import { defineChain, type Address, type Chain } from "viem";
import { baseSepolia } from "viem/chains";

/**
 * Réseau et contrat utilisés par le frontend.
 *
 * Par défaut : Base Sepolia et le contrat OpenBounty déployé et vérifié.
 * Pour tester en local : `VITE_NETWORK=local` (voir .env.example).
 */

const isLocal = import.meta.env.VITE_NETWORK === "local";

export const localChain = defineChain({
  id: 31337,
  name: "Hardhat local",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["http://127.0.0.1:8545"] } },
});

export const chain: Chain = isLocal ? localChain : baseSepolia;

/** Adresse issue de ignition/deployments/chain-84532/deployed_addresses.json */
const DEPLOYED_BASE_SEPOLIA: Address =
  "0x43a27d357330c6d33F860FB5977a5E1454628360";
/** Adresse du premier déploiement sur un nœud Hardhat neuf. */
const DEPLOYED_LOCAL: Address = "0x5FbDB2315678afecb367f032d93F642f64180aa3";

export const OPEN_BOUNTY_ADDRESS = (import.meta.env.VITE_OPENBOUNTY_ADDRESS ??
  (isLocal ? DEPLOYED_LOCAL : DEPLOYED_BASE_SEPOLIA)) as Address;

/**
 * Durée du litige après la fin de la validation (secondes).
 * Doit correspondre à `DISPUTE_PERIOD` dans contracts/OpenBounty.sol.
 */
export const DISPUTE_PERIOD_SECONDS = 3n * 24n * 3600n;

/** Bloc du déploiement : aucun événement n'existe avant. */
export const DEPLOY_BLOCK = isLocal ? 0n : 55302172n;

export const EXPLORER_URL = "https://sepolia.basescan.org";

export const RPC_URL = isLocal
  ? "http://127.0.0.1:8545"
  : "https://sepolia.base.org";

/**
 * RPC utilisés pour lire l'historique des événements (eth_getLogs).
 * Les nœuds publics limitent la plage de blocs par requête : on essaie
 * chacun dans l'ordre, avec sa limite (mesurée en novembre 2026).
 * Les lectures et les transactions passent, elles, par RPC_URL / MetaMask.
 */
export const LOG_ENDPOINTS: { url: string; maxRange: bigint }[] = isLocal
  ? [{ url: RPC_URL, maxRange: 10_000_000n }]
  : [
      { url: "https://base-sepolia.gateway.tenderly.co", maxRange: 1_000_000n },
      { url: "https://base-sepolia-rpc.publicnode.com", maxRange: 45_000n },
      { url: "https://sepolia.base.org", maxRange: 190n },
    ];
