import { Link } from "react-router-dom";
import { useConnection, useReadContract, useReadContracts } from "wagmi";
import { TxLink } from "../components/Links";
import { StatusBadge } from "../components/StatusBadge";
import { Status } from "../contract/types";
import { useTx } from "../hooks/TxContext";
import { contractBase, useBounties } from "../hooks/useBounties";
import { useBlockTimes } from "../hooks/useBlockTimes";
import { eventInvolves, useEvents } from "../hooks/useEvents";
import { eth, formatDate, parseMetadata, sameAddress } from "../lib/format";

export function MySpacePage() {
  const { address } = useConnection();
  const { send, busy } = useTx();
  const { bounties, isLoading } = useBounties();
  const events = useEvents();

  const pendingQ = useReadContract({
    ...contractBase,
    functionName: "pendingWithdrawals",
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 10_000 },
  });

  const mineQ = useReadContracts({
    contracts: bounties.flatMap((b) => [
      { ...contractBase, functionName: "contributions" as const, args: [b.id, address!] as const },
      { ...contractBase, functionName: "refundClaimed" as const, args: [b.id, address!] as const },
    ]),
    query: { enabled: !!address && bounties.length > 0, refetchInterval: 10_000 },
  });

  const myEvents = (events.data ?? []).filter((e) => eventInvolves(e, address));
  const times = useBlockTimes(myEvents.map((e) => e.blockNumber));

  if (!address) {
    return (
      <div className="card empty">
        <h2>Mon espace</h2>
        <p className="muted">Connecte MetaMask (bouton en haut à droite) pour voir tes primes, contributions et récompenses.</p>
      </div>
    );
  }

  const pending = pendingQ.data ?? 0n;
  const title = (id: bigint) => parseMetadata(bounties[Number(id)]?.metadataCID ?? "").title;

  const created = bounties.filter((b) => sameAddress(b.creator, address));
  const contributions = bounties
    .map((b, i) => ({
      bounty: b,
      amount: (mineQ.data?.[2 * i]?.result as bigint | undefined) ?? 0n,
      refunded: (mineQ.data?.[2 * i + 1]?.result as boolean | undefined) ?? false,
    }))
    .filter((c) => c.amount > 0n);

  const mySolutions = (events.data ?? []).flatMap((e) =>
    e.eventName === "SolutionSubmitted" && sameAddress(e.args.developer, address) ? [e.args] : [],
  );
  const rewards = (events.data ?? []).flatMap((e) =>
    e.eventName === "BountyAwarded" && sameAddress(e.args.winner, address) ? [e.args] : [],
  );
  const refunds = (events.data ?? []).flatMap((e) =>
    e.eventName === "RefundClaimed" && sameAddress(e.args.sponsor, address) ? [e.args] : [],
  );
  const refundable = contributions.filter(
    (c) => Number(c.bounty.status) === Status.EXPIRED && !c.refunded,
  );

  return (
    <>
      <h1>Mon espace</h1>

      <section className="card balance-card">
        <div>
          <div className="muted">Solde retirable (récompenses + remboursements)</div>
          <div className="reward">
            {eth(pending)} <small>ETH</small>
          </div>
        </div>
        <button
          className="btn primary big"
          disabled={busy || pending === 0n}
          onClick={() => send({ label: "Retrait", functionName: "withdraw" })}
        >
          Retirer
        </button>
      </section>

      {isLoading && <p className="muted">Chargement…</p>}

      <section className="card">
        <h2>Mes primes créées ({created.length})</h2>
        {created.length === 0 && <p className="muted">Tu n'as créé aucune prime.</p>}
        <ul className="list">
          {created.map((b) => (
            <li key={b.id.toString()}>
              <div className="list-main">
                <Link className="link" to={`/bounty/${b.id}`}>
                  #{b.id.toString()} · {parseMetadata(b.metadataCID).title}
                </Link>
                <span className="muted small">
                  {b.sponsorCount.toString()} sponsor(s) · {b.submissionCount.toString()} solution(s)
                </span>
              </div>
              <div className="list-side">
                <strong>{eth(b.totalReward)} ETH</strong>
                <StatusBadge status={Number(b.status)} />
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Mes contributions ({contributions.length})</h2>
        {contributions.length === 0 && <p className="muted">Tu n'as financé aucune prime.</p>}
        <ul className="list">
          {contributions.map((c) => {
            const canRefund = Number(c.bounty.status) === Status.EXPIRED && !c.refunded;
            return (
              <li key={c.bounty.id.toString()}>
                <div className="list-main">
                  <Link className="link" to={`/bounty/${c.bounty.id}`}>
                    #{c.bounty.id.toString()} · {parseMetadata(c.bounty.metadataCID).title}
                  </Link>
                </div>
                <div className="list-side">
                  <strong>{eth(c.amount)} ETH</strong>
                  <StatusBadge status={Number(c.bounty.status)} />
                  {c.refunded && <span className="chip ok">remboursé</span>}
                  {canRefund && (
                    <button
                      className="btn primary"
                      disabled={busy}
                      onClick={() =>
                        send({
                          label: `Remboursement de la prime #${c.bounty.id}`,
                          functionName: "claimRefund",
                          args: [c.bounty.id],
                        })
                      }
                    >
                      Réclamer
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {refundable.length > 1 && (
          <p className="muted small">
            {refundable.length} remboursements disponibles : chaque prime se réclame séparément, puis
            un seul « Retirer » récupère le total.
          </p>
        )}
      </section>

      <section className="card">
        <h2>Mes solutions proposées ({mySolutions.length})</h2>
        {mySolutions.length === 0 && <p className="muted">Tu n'as proposé aucune solution.</p>}
        <ul className="list">
          {mySolutions.map((s) => {
            const b = bounties[Number(s.bountyId)];
            const won =
              b && Number(b.status) === Status.AWARDED && b.winningSubmissionId === s.submissionId;
            return (
              <li key={`${s.bountyId}-${s.submissionId}`}>
                <div className="list-main">
                  <Link className="link" to={`/bounty/${s.bountyId}`}>
                    #{s.bountyId.toString()} · {title(s.bountyId)}
                  </Link>
                  <a className="link small" href={s.prUrl} target="_blank" rel="noreferrer">
                    {s.prUrl} ↗
                  </a>
                </div>
                <div className="list-side">
                  {b && <StatusBadge status={Number(b.status)} />}
                  {won && <span className="chip ok">🏆 gagnée</span>}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card">
        <h2>Mes récompenses ({rewards.length})</h2>
        {rewards.length === 0 && <p className="muted">Aucune récompense gagnée pour l'instant.</p>}
        <ul className="list">
          {rewards.map((r) => (
            <li key={`${r.bountyId}`}>
              <div className="list-main">
                <Link className="link" to={`/bounty/${r.bountyId}`}>
                  #{r.bountyId.toString()} · {title(r.bountyId)}
                </Link>
              </div>
              <div className="list-side">
                <strong>{eth(r.reward)} ETH</strong>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Mes remboursements ({refunds.length})</h2>
        {refunds.length === 0 && <p className="muted">Aucun remboursement réclamé.</p>}
        <ul className="list">
          {refunds.map((r) => (
            <li key={`${r.bountyId}`}>
              <div className="list-main">
                <Link className="link" to={`/bounty/${r.bountyId}`}>
                  #{r.bountyId.toString()} · {title(r.bountyId)}
                </Link>
              </div>
              <div className="list-side">
                <strong>{eth(r.amount)} ETH</strong>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Mes transactions ({myEvents.length})</h2>
        {myEvents.length === 0 && <p className="muted">Aucune transaction avec le contrat.</p>}
        <ul className="list">
          {[...myEvents].reverse().map((e) => (
            <li key={`${e.transactionHash}-${e.logIndex}`}>
              <div className="list-main">
                <strong>{e.eventName}</strong>
                {"bountyId" in e.args && (
                  <Link className="link small" to={`/bounty/${e.args.bountyId}`}>
                    prime #{e.args.bountyId.toString()}
                  </Link>
                )}
              </div>
              <div className="list-side">
                <span className="muted small">
                  {times.data?.[e.blockNumber.toString()]
                    ? formatDate(times.data[e.blockNumber.toString()])
                    : `bloc ${e.blockNumber}`}
                </span>
                <TxLink hash={e.transactionHash} />
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
