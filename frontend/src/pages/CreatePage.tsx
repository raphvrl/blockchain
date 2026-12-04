import { useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { parseEventLogs, parseEther } from "viem";
import { useConnection } from "wagmi";
import { openBountyAbi } from "../contract/openBountyAbi";
import { useChainClock } from "../hooks/useChainClock";
import { useTx } from "../hooks/TxContext";
import {
  byteLength,
  isValidAddress,
  localInputToSeconds,
  secondsToLocalInput,
  sameAddress,
} from "../lib/format";

const MAX = 256;

const PRESETS = [
  { label: "Démo rapide (5 min / 10 min)", submit: 5 * 60, review: 10 * 60 },
  { label: "1 jour / 3 jours", submit: 86400, review: 3 * 86400 },
  { label: "1 semaine / 2 semaines", submit: 7 * 86400, review: 14 * 86400 },
];

export function CreatePage() {
  const { address } = useConnection();
  const { send, busy } = useTx();
  const navigate = useNavigate();
  const chainNow = useChainClock();

  const [description, setDescription] = useState("");
  const [deposit, setDeposit] = useState("0.001");
  const [validators, setValidators] = useState(["", "", ""]);
  const [submitDeadline, setSubmitDeadline] = useState("");
  const [reviewDeadline, setReviewDeadline] = useState("");

  const bytes = byteLength(description);

  const problems = useMemo(() => {
    const list: string[] = [];
    if (!description.trim()) list.push("La description est obligatoire.");
    if (bytes > MAX) list.push(`Description trop longue (${bytes}/${MAX} octets).`);
    let amount = 0n;
    try {
      amount = parseEther(deposit || "0");
    } catch {
      list.push("Montant invalide.");
    }
    if (amount <= 0n) list.push("Le dépôt initial doit être supérieur à 0.");
    if (validators.some((v) => !isValidAddress(v))) {
      list.push("Les 3 validateurs doivent être des adresses valides (0x…).");
    } else if (new Set(validators.map((v) => v.toLowerCase())).size !== 3) {
      list.push("Les 3 validateurs doivent être différents.");
    }
    if (!submitDeadline || !reviewDeadline) {
      list.push("Choisis les deux dates limites.");
    } else {
      const s = localInputToSeconds(submitDeadline);
      const r = localInputToSeconds(reviewDeadline);
      if (s <= BigInt(chainNow())) list.push("La fin des soumissions doit être dans le futur (heure de la blockchain).");
      if (r <= s) list.push("La fin de la validation doit être après la fin des soumissions.");
    }
    return list;
  }, [description, bytes, deposit, validators, submitDeadline, reviewDeadline, chainNow]);

  function applyPreset(submit: number, review: number) {
    const now = chainNow();
    setSubmitDeadline(secondsToLocalInput(now + submit));
    setReviewDeadline(secondsToLocalInput(now + review));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (problems.length > 0) return;

    const receipt = await send({
      label: "Création de la prime",
      functionName: "createBounty",
      args: [
        description.trim(),
        validators as [string, string, string],
        localInputToSeconds(submitDeadline),
        localInputToSeconds(reviewDeadline),
      ],
      value: parseEther(deposit),
    });
    if (!receipt) return;

    const created = parseEventLogs({
      abi: openBountyAbi,
      eventName: "BountyCreated",
      logs: receipt.logs,
    })[0];
    if (created) navigate(`/bounty/${created.args.bountyId.toString()}`);
  }

  const selfIsValidator = validators.some((v) => sameAddress(v, address));

  return (
    <form className="card form" onSubmit={onSubmit}>
      <h1>Créer une prime</h1>
      <p className="muted">
        Tu définis le problème, les dates et les 3 validateurs. Ton dépôt initial compte comme une
        contribution : il te sera remboursable si la prime expire sans gagnant.
      </p>

      <label>
        Description du bug <span className="muted">(1re ligne = titre — {bytes}/{MAX} octets)</span>
        <textarea
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={"Fix GPU memory leak\nFuite mémoire à la destruction des textures Vulkan…"}
        />
        <small className="muted">
          Texte court stocké dans le contrat, ou une adresse IPFS (ipfs://…) pour un texte plus long.
        </small>
      </label>

      <label>
        Dépôt initial (ETH de test)
        <input value={deposit} onChange={(e) => setDeposit(e.target.value)} inputMode="decimal" />
      </label>

      <fieldset>
        <legend>Les 3 validateurs (2 votes sur la même solution désignent le gagnant)</legend>
        {validators.map((v, i) => (
          <input
            key={i}
            className="mono"
            placeholder={`Adresse du validateur ${i + 1} (0x…)`}
            spellCheck={false}
            value={v}
            onChange={(e) =>
              setValidators((prev) => prev.map((p, j) => (j === i ? e.target.value.trim() : p)))
            }
          />
        ))}
        {selfIsValidator && (
          <small className="muted">
            Tu es l'un des validateurs : tu ne pourras pas proposer de solution sur cette prime.
          </small>
        )}
      </fieldset>

      <fieldset>
        <legend>Dates limites</legend>
        <div className="presets">
          {PRESETS.map((p) => (
            <button key={p.label} type="button" className="chip-btn" onClick={() => applyPreset(p.submit, p.review)}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="two-cols">
          <label>
            Fin des soumissions
            <input type="datetime-local" value={submitDeadline} onChange={(e) => setSubmitDeadline(e.target.value)} />
          </label>
          <label>
            Fin de la validation
            <input type="datetime-local" value={reviewDeadline} onChange={(e) => setReviewDeadline(e.target.value)} />
          </label>
        </div>
      </fieldset>

      {problems.length > 0 && (description || validators.some(Boolean) || submitDeadline) && (
        <ul className="notice warn">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}

      <button className="btn primary big" disabled={busy || problems.length > 0}>
        {busy ? "Transaction en cours…" : "Créer la prime et déposer les ETH"}
      </button>
    </form>
  );
}
