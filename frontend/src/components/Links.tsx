import { EXPLORER_URL } from "../deployment";
import { shorten } from "../lib/format";

export function AddressLink({ address, label }: { address: string; label?: string }) {
  return (
    <a
      className="mono link"
      href={`${EXPLORER_URL}/address/${address}`}
      target="_blank"
      rel="noreferrer"
      title={address}
    >
      {label ?? shorten(address)}
    </a>
  );
}

export function TxLink({ hash, label }: { hash: string; label?: string }) {
  return (
    <a
      className="mono link"
      href={`${EXPLORER_URL}/tx/${hash}`}
      target="_blank"
      rel="noreferrer"
      title={hash}
    >
      {label ?? shorten(hash)}
    </a>
  );
}
