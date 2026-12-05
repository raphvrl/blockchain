import { formatEther, isAddress, type Address } from "viem";
import { Status } from "../contract/types";

export function shorten(value: string) {
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

export function sameAddress(a?: string, b?: string) {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

export function isValidAddress(value: string): value is Address {
  return isAddress(value, { strict: false });
}

/** 1.500000000000000000 -> "1.5" */
export function eth(value: bigint) {
  const text = formatEther(value);
  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
}

export function formatDate(seconds: bigint | number) {
  return new Date(Number(seconds) * 1000).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "2 j 3 h", "4 min 10 s"… (délai restant jusqu'à `target`, en secondes). */
export function timeLeft(target: bigint | number, nowSeconds: number) {
  let delta = Number(target) - nowSeconds;
  if (delta <= 0) return "terminé";
  const d = Math.floor(delta / 86400);
  delta -= d * 86400;
  const h = Math.floor(delta / 3600);
  delta -= h * 3600;
  const m = Math.floor(delta / 60);
  const s = delta - m * 60;
  if (d > 0) return `${d} j ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min ${s} s`;
}

export function byteLength(text: string) {
  return new TextEncoder().encode(text).length;
}

export const STATUS_LABEL: Record<number, string> = {
  [Status.OPEN]: "Ouverte",
  [Status.REVIEW]: "En validation",
  [Status.AWARDED]: "Attribuée",
  [Status.EXPIRED]: "Expirée",
  [Status.DISPUTED]: "En litige",
};

/**
 * Description d'une prime : le contrat stocke un simple texte (≤ 256 octets).
 * Si c'est une adresse IPFS (ipfs://…), on propose un lien vers une passerelle.
 */
export function parseMetadata(metadata: string) {
  const isIpfs = metadata.startsWith("ipfs://");
  const [firstLine, ...rest] = metadata.split("\n");
  return {
    isIpfs,
    ipfsUrl: isIpfs
      ? `https://ipfs.io/ipfs/${metadata.slice("ipfs://".length)}`
      : undefined,
    title: firstLine.length > 90 ? `${firstLine.slice(0, 90)}…` : firstLine,
    body: rest.join("\n").trim(),
    full: metadata,
  };
}

/** `datetime-local` (heure locale) -> timestamp Unix en secondes. */
export function localInputToSeconds(value: string) {
  return BigInt(Math.floor(new Date(value).getTime() / 1000));
}

/** timestamp en secondes -> valeur pour `<input type="datetime-local">`. */
export function secondsToLocalInput(seconds: number) {
  const d = new Date(seconds * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}
