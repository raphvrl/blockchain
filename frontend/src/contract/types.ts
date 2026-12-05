import type { ContractFunctionReturnType } from "viem";
import { openBountyAbi } from "./openBountyAbi";

export type BountyView = ContractFunctionReturnType<
  typeof openBountyAbi,
  "view",
  "getBounty"
>;

export type Submission = ContractFunctionReturnType<
  typeof openBountyAbi,
  "view",
  "getSubmission"
>;

/** Valeurs de l'enum Status du contrat. */
export const Status = {
  OPEN: 0,
  REVIEW: 1,
  AWARDED: 2,
  EXPIRED: 3,
  DISPUTED: 4,
} as const;
