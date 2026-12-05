import { describe, expect, it } from "vitest";
import { disputeEligibility, disputeShare, isMajority } from "./dispute";

const base = { connected: true, isValidator: false, sponsorAmount: 1n, alreadyVoted: false };

describe("disputeEligibility", () => {
  it("autorise un sponsor connecté qui n'a pas encore voté", () => {
    expect(disputeEligibility(base)).toEqual({ canVote: true, reason: "" });
  });

  it("demande de se connecter sans portefeuille", () => {
    const r = disputeEligibility({ ...base, connected: false });
    expect(r.canVote).toBe(false);
    expect(r.reason).toContain("Connecte-toi");
  });

  it("refuse un validateur, même s'il a financé la prime", () => {
    const r = disputeEligibility({ ...base, isValidator: true, sponsorAmount: 5n });
    expect(r.canVote).toBe(false);
    expect(r.reason).toContain("validateurs");
  });

  it("refuse quelqu'un qui a déjà voté", () => {
    const r = disputeEligibility({ ...base, alreadyVoted: true });
    expect(r.canVote).toBe(false);
    expect(r.reason).toContain("déjà voté");
  });

  it("refuse quelqu'un qui n'a rien financé", () => {
    const r = disputeEligibility({ ...base, sponsorAmount: 0n });
    expect(r.canVote).toBe(false);
    expect(r.reason).toContain("sponsors");
  });

  it("applique les priorités : connexion, puis validateur, puis vote, puis sponsor", () => {
    const all = { connected: false, isValidator: true, sponsorAmount: 0n, alreadyVoted: true };
    expect(disputeEligibility(all).reason).toContain("Connecte-toi");
    expect(disputeEligibility({ ...all, connected: true }).reason).toContain("validateurs");
    expect(
      disputeEligibility({ ...all, connected: true, isValidator: false }).reason,
    ).toContain("déjà voté");
  });
});

describe("isMajority", () => {
  const total = 2_100n; // 2,1 ETH en unités de 1e-3

  it("vrai quand la voix dépasse strictement la moitié", () => {
    expect(isMajority(1_100n, total)).toBe(true);
  });

  it("faux à exactement 50 %", () => {
    expect(isMajority(1_050n, 2_100n)).toBe(false);
  });

  it("faux en dessous de 50 %", () => {
    expect(isMajority(1_000n, total)).toBe(false);
  });

  it("faux quand le total est nul", () => {
    expect(isMajority(0n, 0n)).toBe(false);
  });
});

describe("disputeShare", () => {
  it("donne un pourcentage avec une décimale", () => {
    expect(disputeShare(1n, 3n)).toBe(33.3);
    expect(disputeShare(3n, 3n)).toBe(100);
  });

  it("vaut 0 quand le total est nul", () => {
    expect(disputeShare(5n, 0n)).toBe(0);
  });
});
