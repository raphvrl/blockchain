import { createConfig, http } from "wagmi";
import { injected, mock } from "wagmi/connectors";
import { chain, RPC_URL } from "./deployment";

/**
 * Comptes de test publics de Hardhat (leurs clés sont connues de tous :
 * à n'utiliser JAMAIS sur un vrai réseau). Seulement en mode local.
 */
const HARDHAT_ACCOUNTS = [
  "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266", // 0 créateur
  "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", // 1 validateur 1
  "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC", // 2 validateur 2
  "0x90F79bf6EB2c4f870365E785982E1f101E93b906", // 3 validateur 3
  "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65", // 4 sponsor A
  "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc", // 5 sponsor B
  "0x976EA74026E726554dB657fA54763abd0C3a0aa9", // 6 développeur Alice
  "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955", // 7 développeur Bob
] as const;

const isLocal = import.meta.env.VITE_NETWORK === "local";

/**
 * Mode local avec MetaMask (`VITE_WALLET=metamask`) : démo avec un vrai
 * portefeuille branché sur le nœud local. Sans cette variable, le mode local
 * utilise des comptes simulés (tests automatiques, e2e).
 */
const localWithMetaMask = isLocal && import.meta.env.VITE_WALLET === "metamask";

/**
 * Mode local simulé : `?account=N` dans l'URL choisit le compte de test Hardhat
 * (ex. http://localhost:5173/?account=6). Les transactions sont de vraies
 * transactions envoyées au nœud local.
 */
function localConnector() {
  const index = Number(new URLSearchParams(window.location.search).get("account") ?? 0);
  const account = HARDHAT_ACCOUNTS[index] ?? HARDHAT_ACCOUNTS[0];
  return mock({ accounts: [account] });
}

/**
 * Configuration wagmi : un seul réseau (Base Sepolia, ou le nœud local) et les
 * portefeuilles du navigateur (MetaMask, via EIP-1193 / EIP-6963).
 */
export const config = createConfig({
  chains: [chain],
  connectors: isLocal && !localWithMetaMask ? [localConnector()] : [injected()],
  transports: { [chain.id]: http(RPC_URL) },
});

declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}
