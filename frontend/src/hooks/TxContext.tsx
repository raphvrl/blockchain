import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { Hash, TransactionReceipt } from "viem";
import { useConfig, useConnection } from "wagmi";
import { simulateContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { openBountyAbi } from "../contract/openBountyAbi";
import { chain, OPEN_BOUNTY_ADDRESS } from "../deployment";
import { describeError } from "../lib/errors";

export type TxState =
  | { phase: "idle" }
  | { phase: "signing"; label: string }
  | { phase: "pending"; label: string; hash: Hash }
  | { phase: "success"; label: string; hash: Hash }
  | { phase: "rejected"; label: string; message: string }
  | { phase: "error"; label: string; message: string; hash?: Hash };

type FunctionName =
  | "createBounty"
  | "fundBounty"
  | "submitSolution"
  | "approveSolution"
  | "voteDispute"
  | "finalizeExpired"
  | "claimRefund"
  | "withdraw";

export type SendParams = {
  label: string;
  functionName: FunctionName;
  args?: readonly unknown[];
  value?: bigint;
};

type TxContextValue = {
  state: TxState;
  dismiss: () => void;
  /** Envoie une vraie transaction. Retourne le reçu si elle a réussi. */
  send: (params: SendParams) => Promise<TransactionReceipt | undefined>;
  busy: boolean;
};

const TxContext = createContext<TxContextValue | null>(null);

export function TxProvider({ children }: { children: ReactNode }) {
  const config = useConfig();
  const queryClient = useQueryClient();
  const { address, chainId } = useConnection();
  const [state, setState] = useState<TxState>({ phase: "idle" });

  const dismiss = useCallback(() => setState({ phase: "idle" }), []);

  const send = useCallback(
    async ({ label, functionName, args, value }: SendParams) => {
      if (!address) {
        setState({
          phase: "error",
          label,
          message: "Connecte d'abord ton portefeuille MetaMask.",
        });
        return undefined;
      }
      if (chainId !== chain.id) {
        setState({
          phase: "error",
          label,
          message: `Mauvais réseau : passe sur ${chain.name} (bouton en haut à droite).`,
        });
        return undefined;
      }

      let hash: Hash | undefined;
      try {
        setState({ phase: "signing", label });

        // 1. Simulation : détecte l'erreur AVANT d'ouvrir MetaMask
        const request = {
          address: OPEN_BOUNTY_ADDRESS,
          abi: openBountyAbi,
          functionName,
          args,
          value,
          account: address,
          chainId: chain.id,
        };
        await simulateContract(config, request as never);

        // 2. Signature dans MetaMask + envoi : vraie transaction
        hash = await writeContract(config, request as never);
        setState({ phase: "pending", label, hash });

        // 3. Attente de la confirmation sur la blockchain
        const receipt = await waitForTransactionReceipt(config, { hash });
        if (receipt.status !== "success") {
          setState({
            phase: "error",
            label,
            hash,
            message: "La transaction a été exécutée mais a échoué (revert).",
          });
          return undefined;
        }

        await queryClient.invalidateQueries();
        setState({ phase: "success", label, hash });
        return receipt;
      } catch (error) {
        const described = describeError(error);
        setState(
          described.rejected
            ? { phase: "rejected", label, message: described.message }
            : { phase: "error", label, message: described.message, hash },
        );
        return undefined;
      }
    },
    [address, chainId, config, queryClient],
  );

  const value = useMemo(
    () => ({
      state,
      dismiss,
      send,
      busy: state.phase === "signing" || state.phase === "pending",
    }),
    [state, dismiss, send],
  );

  return <TxContext.Provider value={value}>{children}</TxContext.Provider>;
}

export function useTx() {
  const ctx = useContext(TxContext);
  if (!ctx) throw new Error("useTx doit être utilisé dans <TxProvider>");
  return ctx;
}
