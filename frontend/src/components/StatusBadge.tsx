import { Status } from "../contract/types";
import { STATUS_LABEL } from "../lib/format";

const CLASS: Record<number, string> = {
  [Status.OPEN]: "open",
  [Status.REVIEW]: "review",
  [Status.AWARDED]: "awarded",
  [Status.EXPIRED]: "expired",
  [Status.DISPUTED]: "disputed",
};

export function StatusBadge({ status }: { status: number }) {
  return <span className={`badge ${CLASS[status]}`}>{STATUS_LABEL[status]}</span>;
}
