import { useTx } from "../hooks/TxContext";
import { TxLink } from "./Links";

/** Bandeau global : signature, attente, réussite, erreur, refus. */
export function TxBanner() {
  const { state, dismiss } = useTx();
  if (state.phase === "idle") return null;

  const closable = state.phase !== "signing" && state.phase !== "pending";

  return (
    <div className={`tx-banner ${state.phase}`} role="status">
      <div className="tx-text">
        {state.phase === "signing" && (
          <>
            <span className="spinner" /> <strong>{state.label}</strong> — confirme dans MetaMask…
          </>
        )}
        {state.phase === "pending" && (
          <>
            <span className="spinner" /> <strong>{state.label}</strong> — transaction envoyée, en
            attente de confirmation… <TxLink hash={state.hash} />
          </>
        )}
        {state.phase === "success" && (
          <>
            ✔ <strong>{state.label}</strong> — confirmée sur la blockchain.{" "}
            <TxLink hash={state.hash} label="Voir la transaction" />
          </>
        )}
        {state.phase === "rejected" && (
          <>
            ⚠ <strong>{state.label}</strong> — {state.message}
          </>
        )}
        {state.phase === "error" && (
          <>
            ✖ <strong>{state.label}</strong> — {state.message}{" "}
            {state.hash && <TxLink hash={state.hash} />}
          </>
        )}
      </div>
      {closable && (
        <button className="tx-close" onClick={dismiss} aria-label="Fermer">
          ×
        </button>
      )}
    </div>
  );
}
