import { useState } from "react";
import { Link } from "react-router-dom";
import { BountyCard } from "../components/BountyCard";
import { Status } from "../contract/types";
import { useBounties } from "../hooks/useBounties";
import { useNow } from "../hooks/useNow";
import { eth, STATUS_LABEL } from "../lib/format";

const FILTERS: { key: number | "all"; label: string }[] = [
  { key: "all", label: "Toutes" },
  { key: Status.OPEN, label: STATUS_LABEL[Status.OPEN] },
  { key: Status.REVIEW, label: STATUS_LABEL[Status.REVIEW] },
  { key: Status.DISPUTED, label: STATUS_LABEL[Status.DISPUTED] },
  { key: Status.AWARDED, label: STATUS_LABEL[Status.AWARDED] },
  { key: Status.EXPIRED, label: STATUS_LABEL[Status.EXPIRED] },
];

const ACTIVE_STATUSES: number[] = [Status.OPEN, Status.REVIEW, Status.DISPUTED];

export function ExplorePage() {
  const { bounties, isLoading, error } = useBounties();
  const now = useNow();
  const [filter, setFilter] = useState<number | "all">("all");

  const visible = [...bounties]
    .reverse() // les plus récentes d'abord
    .filter((b) => filter === "all" || Number(b.status) === filter);

  const totalOpen = bounties
    .filter((b) => ACTIVE_STATUSES.includes(Number(b.status)))
    .reduce((sum, b) => sum + b.totalReward, 0n);

  return (
    <>
      <section className="hero">
        <h1>Finance la correction des bugs open source</h1>
        <p className="muted">
          Des sponsors déposent des ETH de test, des développeurs proposent un correctif, 3
          validateurs votent : 2 sur 3 désignent le gagnant. Les fonds sont gardés par un smart
          contract, sans administrateur.
        </p>
        <div className="steps">
          <span>1 · Financer</span>
          <span>2 · Proposer</span>
          <span>3 · Valider</span>
          <span>4 · Payer</span>
        </div>
        <div className="hero-actions">
          <Link to="/create" className="btn primary">
            Créer une prime
          </Link>
          <span className="muted">
            {bounties.length} prime{bounties.length > 1 ? "s" : ""} · {eth(totalOpen)} ETH en jeu
          </span>
        </div>
      </section>

      <div className="toolbar">
        <h2>Explorer les primes</h2>
        <div className="chips">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              className={`chip-btn ${filter === f.key ? "active" : ""}`}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading && <p className="muted">Chargement depuis la blockchain…</p>}
      {error && <p className="notice error">Lecture impossible : {error.message}</p>}

      {!isLoading && !error && visible.length === 0 && (
        <div className="card empty">
          <h3>{bounties.length === 0 ? "Aucune prime pour l'instant" : "Aucune prime dans ce filtre"}</h3>
          <p className="muted">
            {bounties.length === 0
              ? "Sois le premier à financer la correction d'un bug."
              : "Essaie un autre statut."}
          </p>
          {bounties.length === 0 && (
            <Link to="/create" className="btn primary">
              Créer la première prime
            </Link>
          )}
        </div>
      )}

      <div className="grid">
        {visible.map((b) => (
          <BountyCard key={b.id.toString()} bounty={b} now={now} />
        ))}
      </div>
    </>
  );
}
