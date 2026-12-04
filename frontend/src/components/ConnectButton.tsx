import {
  useBalance,
  useConnect,
  useConnection,
  useConnectors,
  useDisconnect,
  useSwitchChain,
} from "wagmi";
import { chain } from "../deployment";
import { eth, shorten } from "../lib/format";

/** Connexion MetaMask, choix du réseau et affichage du solde. */
export function ConnectButton() {
  const { address, chainId, isConnected } = useConnection();
  const connectors = useConnectors();
  const { mutate: connect, isPending, error } = useConnect();
  const { mutate: disconnect } = useDisconnect();
  const { mutate: switchChain, isPending: switching } = useSwitchChain();
  const balance = useBalance({ address, chainId: chain.id });

  if (!isConnected) {
    const connector =
      connectors.find((c) => /metamask/i.test(c.name)) ?? connectors[0];

    if (!connector) {
      return (
        <a className="btn" href="https://metamask.io/download/" target="_blank" rel="noreferrer">
          Installer MetaMask
        </a>
      );
    }
    return (
      <div className="wallet">
        <button className="btn primary" disabled={isPending} onClick={() => connect({ connector })}>
          {isPending ? "Connexion…" : "Connecter MetaMask"}
        </button>
        {error && <span className="wallet-error">Connexion refusée</span>}
      </div>
    );
  }

  const wrongNetwork = chainId !== chain.id;

  return (
    <div className="wallet">
      {wrongNetwork ? (
        <button
          className="btn warn"
          disabled={switching}
          onClick={() => switchChain({ chainId: chain.id })}
        >
          {switching ? "Changement…" : `Passer sur ${chain.name}`}
        </button>
      ) : (
        <span className="chip ok">{chain.name}</span>
      )}
      {balance.data && !wrongNetwork && (
        <span className="chip">{Number(eth(balance.data.value)).toFixed(4)} ETH</span>
      )}
      <button className="btn" title="Déconnecter" onClick={() => disconnect()}>
        {shorten(address!)} ✕
      </button>
    </div>
  );
}
