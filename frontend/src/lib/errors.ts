import {
  BaseError,
  ContractFunctionRevertedError,
  UserRejectedRequestError,
} from "viem";
import { STATUS_LABEL } from "./format";

const MESSAGES: Record<string, (args: readonly unknown[]) => string> = {
  BountyDoesNotExist: () => "Cette prime n'existe pas.",
  SolutionDoesNotExist: () => "Cette solution n'existe pas dans cette prime.",
  EmptyDeposit: () => "Le montant doit être supérieur à 0.",
  InvalidText: () => "Texte vide ou trop long (256 octets maximum).",
  InvalidValidators: () =>
    "Les 3 validateurs doivent être des adresses valides et différentes.",
  InvalidDeadlines: () =>
    "Dates incohérentes : la fin des soumissions doit être dans le futur et la fin de la validation après elle.",
  WrongStatus: (args) =>
    `Action impossible : la prime est « ${
      STATUS_LABEL[Number(args[0])] ?? "inconnu"
    } ».`,
  NotValidator: () => "Seuls les 3 validateurs de cette prime peuvent voter.",
  ValidatorCannotSubmit: () =>
    "Un validateur ne peut pas proposer de solution sur sa propre prime.",
  AlreadyVoted: () => "Tu as déjà voté pour cette prime (un seul vote).",
  NotSponsor: () =>
    "Seuls les sponsors qui ont financé cette prime peuvent trancher le litige.",
  NotCandidate: () =>
    "Cette solution n'a pas reçu de vote de validateur : elle ne peut pas être choisie.",
  ValidatorCannotVoteDispute: () =>
    "Un validateur ne vote pas dans le litige : il a déjà voté en validation.",
  NotExpiredYet: () => "La période de validation n'est pas encore terminée.",
  NothingToRefund: () =>
    "Aucun remboursement disponible (rien versé, ou déjà réclamé).",
  NothingToWithdraw: () => "Aucun solde à retirer.",
  TransferFailed: () => "L'envoi d'ETH a échoué.",
  ReentrancyGuardReentrantCall: () => "Appel bloqué par la protection anti-réentrance.",
};

export type DescribedError = { rejected: boolean; message: string };

/** Transforme une erreur viem/wagmi en message lisible. */
export function describeError(error: unknown): DescribedError {
  if (error instanceof BaseError) {
    if (error.walk((e) => e instanceof UserRejectedRequestError)) {
      return {
        rejected: true,
        message: "Transaction refusée dans le portefeuille. Rien n'a été envoyé.",
      };
    }
    const reverted = error.walk(
      (e) => e instanceof ContractFunctionRevertedError,
    ) as ContractFunctionRevertedError | null;
    const name = reverted?.data?.errorName;
    if (name && MESSAGES[name]) {
      return { rejected: false, message: MESSAGES[name](reverted?.data?.args ?? []) };
    }
    if (/user (rejected|denied)/i.test(error.message)) {
      return {
        rejected: true,
        message: "Transaction refusée dans le portefeuille. Rien n'a été envoyé.",
      };
    }
    return { rejected: false, message: error.shortMessage };
  }
  if (error instanceof Error) return { rejected: false, message: error.message };
  return { rejected: false, message: "Erreur inconnue." };
}
