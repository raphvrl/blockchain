import { Link } from "react-router-dom";
import type { BountyView } from "../contract/types";
import { Status } from "../contract/types";
import { DISPUTE_PERIOD_SECONDS } from "../deployment";
import { eth, formatDate, parseMetadata, timeLeft } from "../lib/format";
import { StatusBadge } from "./StatusBadge";

export function BountyCard({ bounty, now }: { bounty: BountyView; now: number }) {
  const meta = parseMetadata(bounty.metadataCID);
  const status = Number(bounty.status);

  let deadline = "";
  if (status === Status.OPEN) {
    deadline = `Soumissions : ${timeLeft(bounty.submissionDeadline, now)}`;
  } else if (status === Status.REVIEW) {
    deadline = `Validation : ${timeLeft(bounty.reviewDeadline, now)}`;
  } else if (status === Status.DISPUTED) {
    deadline = `Litige des sponsors : ${timeLeft(
      Number(bounty.reviewDeadline) + Number(DISPUTE_PERIOD_SECONDS),
      now,
    )}`;
  }

  return (
    <Link to={`/bounty/${bounty.id}`} className="card bounty-card">
      <div className="card-head">
        <span className="muted">#{bounty.id.toString()}</span>
        <StatusBadge status={status} />
      </div>
      <h3>{meta.title}</h3>
      {meta.body && <p className="muted clamp">{meta.body}</p>}
      <div className="reward">
        {eth(bounty.totalReward)} <small>ETH</small>
      </div>
      <dl className="meta-grid">
        <div>
          <dt>Sponsors</dt>
          <dd>{bounty.sponsorCount.toString()}</dd>
        </div>
        <div>
          <dt>Solutions</dt>
          <dd>{bounty.submissionCount.toString()}</dd>
        </div>
        <div>
          <dt>Fin des soumissions</dt>
          <dd>{formatDate(bounty.submissionDeadline)}</dd>
        </div>
        <div>
          <dt>Fin de la validation</dt>
          <dd>{formatDate(bounty.reviewDeadline)}</dd>
        </div>
      </dl>
      {deadline && <div className="countdown">⏱ {deadline}</div>}
    </Link>
  );
}
