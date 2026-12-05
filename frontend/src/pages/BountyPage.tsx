import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { parseEther } from "viem";
import { useConnection, useReadContract, useReadContracts } from "wagmi";
import { AddressLink, TxLink } from "../components/Links";
import { StatusBadge } from "../components/StatusBadge";
import { Status, type BountyView } from "../contract/types";
import { chain, OPEN_BOUNTY_ADDRESS } from "../deployment";
import { useTx } from "../hooks/TxContext";
import { contractBase } from "../hooks/useBounties";
import { useBlockTimes } from "../hooks/useBlockTimes";
import { eventBountyId, useEvents, type BountyEvent } from "../hooks/useEvents";
import { useNow } from "../hooks/useNow";
import { disputeEligibility, disputeShare } from "../lib/dispute";
import {
  eth,
  formatDate,
  parseMetadata,
  sameAddress,
  timeLeft,
} from "../lib/format";

export function BountyPage() {
  const { id } = useParams();
  const parsed = /^\d+$/.test(id ?? "") ? BigInt(id!) : undefined;
  if (parsed === undefined) return <p className="notice error">Identifiant de prime invalide.</p>;
  return <BountyDetail bountyId={parsed} />;
}

function BountyDetail({ bountyId }: { bountyId: bigint }) {
  const { address } = useConnection();
  const now = useNow();
  const { send, busy } = useTx();

  const refresh = { refetchInterval: 10_000 };
  const bountyQ = useReadContract({
    ...contractBase,
    functionName: "getBounty",
    args: [bountyId],
    query: refresh,
  });
  const sponsorsQ = useReadContract({
    ...contractBase,
    functionName: "getSponsors",
    args: [bountyId],
    query: refresh,
  });
  const submissionsQ = useReadContract({
    ...contractBase,
    functionName: "getSubmissions",
    args: [bountyId],
    query: refresh,
  });

  const sponsors = sponsorsQ.data ?? [];
  const contribQ = useReadContracts({
    contracts: sponsors.flatMap((s) => [
      { ...contractBase, functionName: "contributions" as const, args: [bountyId, s] as const },
      { ...contractBase, functionName: "refundClaimed" as const, args: [bountyId, s] as const },
    ]),
    query: { enabled: sponsors.length > 0, ...refresh },
  });

  const mineQ = useReadContract({
    ...contractBase,
    functionName: "pendingWithdrawals",
    args: address ? [address] : undefined,
    query: { enabled: !!address, ...refresh },
  });

  // Litige : candidats, poids de chaque candidat, date limite, mon vote
  const candidatesQ = useReadContract({
    ...contractBase,
    functionName: "getCandidates",
    args: [bountyId],
    query: refresh,
  });
  const candidates = candidatesQ.data ?? [];
  const disputeEndQ = useReadContract({
    ...contractBase,
    functionName: "disputeDeadline",
    args: [bountyId],
    query: refresh,
  });
  const weightsQ = useReadContracts({
    contracts: candidates.map((c) => ({
      ...contractBase,
      functionName: "disputeWeight" as const,
      args: [bountyId, c] as const,
    })),
    query: { enabled: candidates.length > 0, ...refresh },
  });
  const myDisputeVoteQ = useReadContract({
    ...contractBase,
    functionName: "hasVotedDispute",
    args: address ? [bountyId, address] : undefined,
    query: { enabled: !!address, ...refresh },
  });

  const events = useEvents();
  const bountyEvents: BountyEvent[] = (events.data ?? []).filter(
    (e) => eventBountyId(e) === bountyId,
  );

  if (bountyQ.isLoading) return <p className="muted">Chargement depuis la blockchain…</p>;
  if (bountyQ.error || !bountyQ.data) {
    return (
      <div className="card empty">
        <h3>Prime introuvable</h3>
        <p className="muted">La prime #{bountyId.toString()} n'existe pas sur {chain.name}.</p>
        <Link className="btn" to="/">
          Retour aux primes
        </Link>
      </div>
    );
  }

  const bounty: BountyView = bountyQ.data;
  const status = Number(bounty.status);
  const meta = parseMetadata(bounty.metadataCID);
  const submissions = submissionsQ.data ?? [];
  const validators = bounty.validators;

  const isValidator = validators.some((v) => sameAddress(v, address));
  const isCreator = sameAddress(bounty.creator, address);

  // Votes déjà exprimés : validateur -> solution
  const votes = new Map<string, bigint>();
  for (const e of bountyEvents) {
    if (e.eventName === "SolutionApproved") {
      votes.set(e.args.validator.toLowerCase(), e.args.submissionId);
    }
  }
  const alreadyVoted = !!address && votes.has(address.toLowerCase());

  const finalized = bountyEvents.some((e) => e.eventName === "BountyExpired");

  // Contribution de chaque sponsor
  const contributions = sponsors.map((s, i) => ({
    sponsor: s,
    amount: (contribQ.data?.[2 * i]?.result as bigint | undefined) ?? 0n,
    refunded: (contribQ.data?.[2 * i + 1]?.result as boolean | undefined) ?? false,
  }));
  const mine = contributions.find((c) => sameAddress(c.sponsor, address));
  const pending = mineQ.data ?? 0n;

  const weights = new Map<bigint, bigint>(
    candidates.map((c, i) => [c, (weightsQ.data?.[i]?.result as bigint | undefined) ?? 0n]),
  );
  const disputeHappened = bountyEvents.some((e) => e.eventName === "DisputeVoted");
  const disputeDeadline = disputeEndQ.data ?? 0n;
  const votedInDispute = myDisputeVoteQ.data === true;
  const eligibility = disputeEligibility({
    connected: !!address,
    isValidator,
    sponsorAmount: mine?.amount ?? 0n,
    alreadyVoted: votedInDispute,
  });

  return (
    <>
      <Link to="/" className="back">
        ← Toutes les primes
      </Link>

      <section className="card detail-head">
        <div className="card-head">
          <span className="muted">Prime #{bounty.id.toString()}</span>
          <StatusBadge status={status} />
        </div>
        <h1>{meta.title}</h1>
        {meta.body && <p className="description">{meta.body}</p>}
        {meta.isIpfs && (
          <p>
            <a className="link" href={meta.ipfsUrl} target="_blank" rel="noreferrer">
              Voir la description complète sur IPFS ↗
            </a>
          </p>
        )}
        <div className="reward big">
          {eth(bounty.totalReward)} <small>ETH de récompense</small>
        </div>
        <dl className="meta-grid">
          <div>
            <dt>Créateur</dt>
            <dd>
              <AddressLink address={bounty.creator} /> {isCreator && <span className="chip">toi</span>}
            </dd>
          </div>
          <div>
            <dt>Fin des soumissions</dt>
            <dd>
              {formatDate(bounty.submissionDeadline)}
              {status === Status.OPEN && (
                <span className="muted"> · {timeLeft(bounty.submissionDeadline, now)}</span>
              )}
            </dd>
          </div>
          <div>
            <dt>Fin de la validation</dt>
            <dd>
              {formatDate(bounty.reviewDeadline)}
              {status === Status.REVIEW && (
                <span className="muted"> · {timeLeft(bounty.reviewDeadline, now)}</span>
              )}
            </dd>
          </div>
          <div>
            <dt>Contrat</dt>
            <dd>
              <AddressLink address={OPEN_BOUNTY_ADDRESS} />
            </dd>
          </div>
        </dl>
        <Timeline status={status} disputed={disputeHappened} />
      </section>

      {/* ---------------------------- Actions ---------------------------- */}
      <section className="card">
        <h2>Actions</h2>
        {!address && <p className="muted">Connecte MetaMask pour agir sur cette prime.</p>}

        {status === Status.OPEN && (
          <div className="actions-grid">
            <FundBox bountyId={bountyId} busy={busy} send={send} />
            {isValidator ? (
              <div className="action-box">
                <h3>Proposer une solution</h3>
                <p className="muted">
                  Tu es validateur de cette prime : tu ne peux pas proposer de solution.
                </p>
              </div>
            ) : (
              <SubmitBox bountyId={bountyId} busy={busy} send={send} />
            )}
          </div>
        )}

        {status === Status.REVIEW && (
          <p className="muted">
            Période de validation : les 3 validateurs votent pour une solution (un seul vote chacun).
            {isValidator
              ? alreadyVoted
                ? " Tu as déjà voté."
                : " Utilise les boutons « Approuver » dans la liste des solutions."
              : ""}
          </p>
        )}

        {status === Status.DISPUTED && (
          <DisputePanel
            bountyId={bountyId}
            total={bounty.totalReward}
            candidates={candidates}
            weights={weights}
            deadline={disputeDeadline}
            now={now}
            canVote={eligibility.canVote}
            reason={eligibility.reason}
            busy={busy}
            send={send}
          />
        )}

        {status === Status.AWARDED && (
          <p>
            🏆 Gagnant : solution #{bounty.winningSubmissionId.toString()} —{" "}
            {submissions[Number(bounty.winningSubmissionId)] && (
              <AddressLink address={submissions[Number(bounty.winningSubmissionId)].developer} />
            )}
            . Le gagnant peut retirer la récompense.
          </p>
        )}

        {status === Status.EXPIRED && (
          <div className="action-row">
            <p className="muted">
              La prime a expiré sans gagnant : chaque sponsor peut récupérer sa propre contribution.
            </p>
            {!finalized && (
              <button
                className="btn"
                disabled={busy || !address}
                onClick={() =>
                  send({
                    label: "Finalisation de l'expiration",
                    functionName: "finalizeExpired",
                    args: [bountyId],
                  })
                }
              >
                Finaliser l'expiration
              </button>
            )}
            {mine && mine.amount > 0n && !mine.refunded && (
              <button
                className="btn primary"
                disabled={busy}
                onClick={() =>
                  send({
                    label: "Demande de remboursement",
                    functionName: "claimRefund",
                    args: [bountyId],
                  })
                }
              >
                Réclamer mes {eth(mine.amount)} ETH
              </button>
            )}
            {mine?.refunded && <span className="chip ok">Remboursement déjà réclamé</span>}
          </div>
        )}

        {pending > 0n && (
          <div className="action-row highlight">
            <span>
              Tu as <strong>{eth(pending)} ETH</strong> à retirer (récompense ou remboursement).
            </span>
            <button
              className="btn primary"
              disabled={busy}
              onClick={() => send({ label: "Retrait", functionName: "withdraw" })}
            >
              Retirer {eth(pending)} ETH
            </button>
          </div>
        )}
      </section>

      {/* ---------------------------- Solutions -------------------------- */}
      <section className="card">
        <h2>Solutions proposées ({submissions.length})</h2>
        {submissions.length === 0 && <p className="muted">Aucune solution pour l'instant.</p>}
        <ul className="list">
          {submissions.map((s, i) => {
            const isWinner = status === Status.AWARDED && Number(bounty.winningSubmissionId) === i;
            const voters = validators.filter((v) => votes.get(v.toLowerCase()) === BigInt(i));
            return (
              <li key={i} className={isWinner ? "winner" : ""}>
                <div className="list-main">
                  <strong>
                    Solution #{i} {isWinner && "🏆"}
                  </strong>
                  <span>
                    par <AddressLink address={s.developer} />
                  </span>
                  <a className="link" href={s.prUrl} target="_blank" rel="noreferrer">
                    {s.prUrl} ↗
                  </a>
                  <span className="muted">
                    commit <span className="mono">{s.commitHash}</span>
                  </span>
                </div>
                <div className="list-side">
                  <span className="votes">
                    {s.approvals}/2 approbation{s.approvals > 1 ? "s" : ""}
                  </span>
                  {status === Status.DISPUTED && weights.has(BigInt(i)) && (
                    <span className="chip">
                      litige : {eth(weights.get(BigInt(i))!)} ETH
                    </span>
                  )}
                  {voters.length > 0 && (
                    <span className="muted small">
                      {voters.map((v) => (sameAddress(v, address) ? "toi" : v.slice(0, 6))).join(", ")}
                    </span>
                  )}
                  {status === Status.REVIEW && isValidator && !alreadyVoted && (
                    <button
                      className="btn primary"
                      disabled={busy}
                      onClick={() =>
                        send({
                          label: `Vote pour la solution #${i}`,
                          functionName: "approveSolution",
                          args: [bountyId, BigInt(i)],
                        })
                      }
                    >
                      Approuver
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* ------------------------ Validateurs et votes ------------------- */}
      <section className="card">
        <h2>Validateurs</h2>
        <ul className="list">
          {validators.map((v) => {
            const voted = votes.get(v.toLowerCase());
            return (
              <li key={v}>
                <div className="list-main">
                  <AddressLink address={v} label={v} /> {sameAddress(v, address) && <span className="chip">toi</span>}
                </div>
                <div className="list-side">
                  {events.isLoading ? (
                    <span className="chip">…</span>
                  ) : voted !== undefined ? (
                    <span className="chip ok">a voté : solution #{voted.toString()}</span>
                  ) : (
                    <span className="chip">n'a pas encore voté</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* ------------------------------ Sponsors ------------------------- */}
      <section className="card">
        <h2>Sponsors ({sponsors.length})</h2>
        <ul className="list">
          {contributions.map((c) => (
            <li key={c.sponsor}>
              <div className="list-main">
                <AddressLink address={c.sponsor} label={c.sponsor} />{" "}
                {sameAddress(c.sponsor, bounty.creator) && <span className="chip">créateur</span>}{" "}
                {sameAddress(c.sponsor, address) && <span className="chip">toi</span>}
              </div>
              <div className="list-side">
                <strong>{contribQ.isLoading ? "…" : `${eth(c.amount)} ETH`}</strong>
                {c.refunded && <span className="chip ok">remboursé</span>}
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* ------------------------------ Historique ----------------------- */}
      <History events={bountyEvents} />
    </>
  );
}

/* -------------------------------------------------------------------------- */

type SendFn = ReturnType<typeof useTx>["send"];

function DisputePanel({
  bountyId,
  total,
  candidates,
  weights,
  deadline,
  now,
  canVote,
  reason,
  busy,
  send,
}: {
  bountyId: bigint;
  total: bigint;
  candidates: readonly bigint[];
  weights: Map<bigint, bigint>;
  deadline: bigint;
  now: number;
  canVote: boolean;
  reason: string;
  busy: boolean;
  send: SendFn;
}) {
  const threshold = total / 2n;
  return (
    <div className="action-box">
      <h3>Litige : les validateurs ne sont pas d'accord</h3>
      <p className="muted">
        Les sponsors tranchent jusqu'au {formatDate(deadline)} ({timeLeft(deadline, now)}). Chaque
        sponsor pèse selon sa contribution. Une solution gagne si elle dépasse{" "}
        <strong>{eth(threshold)} ETH</strong> (plus de 50 % de {eth(total)} ETH). Sans majorité,
        la prime expire et chacun est remboursé.
      </p>
      <ul className="list">
        {candidates.map((c) => {
          const w = weights.get(c) ?? 0n;
          const pct = disputeShare(w, total);
          return (
            <li key={c.toString()}>
              <div className="list-main">
                <strong>Solution #{c.toString()}</strong>
                <span className="muted">
                  {eth(w)} ETH sur {eth(total)} ({pct.toFixed(1)} %)
                </span>
              </div>
              <div className="list-side">
                {canVote && (
                  <button
                    className="btn primary"
                    disabled={busy}
                    onClick={() =>
                      send({
                        label: `Vote des sponsors pour la solution #${c.toString()}`,
                        functionName: "voteDispute",
                        args: [bountyId, c],
                      })
                    }
                  >
                    Voter pour la solution #{c.toString()}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {!canVote && reason && <p className="muted small">{reason}</p>}
    </div>
  );
}

function FundBox({ bountyId, busy, send }: { bountyId: bigint; busy: boolean; send: SendFn }) {
  const [amount, setAmount] = useState("0.001");
  let valid = true;
  try {
    valid = parseEther(amount || "0") > 0n;
  } catch {
    valid = false;
  }
  return (
    <div className="action-box">
      <h3>Financer la prime</h3>
      <p className="muted">Ajoute des ETH tant que les soumissions sont ouvertes.</p>
      <div className="inline">
        <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
        <button
          className="btn primary"
          disabled={busy || !valid}
          onClick={() =>
            send({
              label: `Financement de ${amount} ETH`,
              functionName: "fundBounty",
              args: [bountyId],
              value: parseEther(amount),
            })
          }
        >
          Financer
        </button>
      </div>
    </div>
  );
}

function SubmitBox({ bountyId, busy, send }: { bountyId: bigint; busy: boolean; send: SendFn }) {
  const [pr, setPr] = useState("");
  const [commit, setCommit] = useState("");
  const valid = /^https?:\/\//.test(pr) && commit.trim().length > 0 && pr.length <= 256 && commit.length <= 256;
  return (
    <div className="action-box">
      <h3>Proposer une solution</h3>
      <p className="muted">Lien de ta Pull Request GitHub et hash du commit.</p>
      <input
        placeholder="https://github.com/org/repo/pull/42"
        value={pr}
        onChange={(e) => setPr(e.target.value.trim())}
      />
      <div className="inline">
        <input
          className="mono"
          placeholder="hash du commit (abc1234…)"
          value={commit}
          onChange={(e) => setCommit(e.target.value.trim())}
        />
        <button
          className="btn primary"
          disabled={busy || !valid}
          onClick={async () => {
            const receipt = await send({
              label: "Envoi de la solution",
              functionName: "submitSolution",
              args: [bountyId, pr, commit],
            });
            if (receipt) {
              setPr("");
              setCommit("");
            }
          }}
        >
          Proposer
        </button>
      </div>
    </div>
  );
}

function Timeline({ status, disputed }: { status: number; disputed: boolean }) {
  const concluded = status === Status.AWARDED || status === Status.EXPIRED;
  const steps = [
    { label: "Financement & soumissions", active: status === Status.OPEN, done: status !== Status.OPEN },
    {
      label: "Validation (2 votes sur 3)",
      active: status === Status.REVIEW,
      done: status !== Status.OPEN && status !== Status.REVIEW,
    },
    {
      label: "Litige des sponsors (> 50 %)",
      active: status === Status.DISPUTED,
      done: disputed && concluded,
    },
    {
      label: status === Status.EXPIRED ? "Expirée — remboursements" : "Attribuée — paiement",
      active: concluded,
      done: false,
    },
  ];
  return (
    <ol className="timeline">
      {steps.map((s) => (
        <li key={s.label} className={s.active ? "active" : s.done ? "done" : ""}>
          {s.label}
        </li>
      ))}
    </ol>
  );
}

const EVENT_LABEL: Record<string, string> = {
  BountyCreated: "Prime créée",
  BountyFunded: "Financement",
  SolutionSubmitted: "Solution proposée",
  SolutionApproved: "Vote d'un validateur",
  BountyAwarded: "Gagnant désigné",
  BountyExpired: "Prime expirée",
  RefundClaimed: "Remboursement réclamé",
  DisputeVoted: "Vote d'un sponsor (litige)",
};

function describe(e: BountyEvent): string {
  switch (e.eventName) {
    case "BountyCreated":
      return `par ${e.args.creator.slice(0, 8)}…`;
    case "BountyFunded":
      return `${eth(e.args.amount)} ETH par ${e.args.sponsor.slice(0, 8)}…`;
    case "SolutionSubmitted":
      return `solution #${e.args.submissionId} par ${e.args.developer.slice(0, 8)}…`;
    case "SolutionApproved":
      return `${e.args.validator.slice(0, 8)}… → solution #${e.args.submissionId} (${e.args.approvals}/2)`;
    case "BountyAwarded":
      return `solution #${e.args.submissionId}, ${eth(e.args.reward)} ETH pour ${e.args.winner.slice(0, 8)}…`;
    case "DisputeVoted":
      return `${eth(e.args.weight)} ETH pour la solution #${e.args.submissionId} (${e.args.sponsor.slice(0, 8)}…)`;
    case "RefundClaimed":
      return `${eth(e.args.amount)} ETH pour ${e.args.sponsor.slice(0, 8)}…`;
    default:
      return "";
  }
}

function History({ events }: { events: BountyEvent[] }) {
  const times = useBlockTimes(events.map((e) => e.blockNumber));
  const sorted = [...events].reverse();
  return (
    <section className="card">
      <h2>Historique des transactions</h2>
      {sorted.length === 0 && <p className="muted">Aucun événement.</p>}
      <ul className="list">
        {sorted.map((e) => (
          <li key={`${e.transactionHash}-${e.logIndex}`}>
            <div className="list-main">
              <strong>{EVENT_LABEL[e.eventName] ?? e.eventName}</strong>
              <span className="muted">{describe(e)}</span>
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
  );
}
