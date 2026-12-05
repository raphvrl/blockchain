import { describe, expect, it } from "vitest";
import { parseEther } from "viem";
import { Status } from "../contract/types";
import {
  eth,
  localInputToSeconds,
  parseMetadata,
  sameAddress,
  secondsToLocalInput,
  shorten,
  STATUS_LABEL,
  timeLeft,
} from "./format";

describe("eth", () => {
  it("retire les zéros inutiles", () => {
    expect(eth(parseEther("1.5"))).toBe("1.5");
    expect(eth(parseEther("2"))).toBe("2");
    expect(eth(0n)).toBe("0");
    expect(eth(parseEther("0.001"))).toBe("0.001");
  });
});

describe("timeLeft", () => {
  const now = 1_000_000;

  it("affiche jours et heures", () => {
    expect(timeLeft(now + 86400 + 3600, now)).toBe("1 j 1 h");
  });

  it("affiche heures et minutes", () => {
    expect(timeLeft(now + 3660, now)).toBe("1 h 1 min");
  });

  it("affiche minutes et secondes", () => {
    expect(timeLeft(now + 125, now)).toBe("2 min 5 s");
  });

  it("indique terminé quand la date est passée", () => {
    expect(timeLeft(now - 1, now)).toBe("terminé");
    expect(timeLeft(now, now)).toBe("terminé");
  });
});

describe("parseMetadata", () => {
  it("sépare le titre de la description", () => {
    const m = parseMetadata("Titre du bug\nPremière ligne\nDeuxième ligne");
    expect(m.title).toBe("Titre du bug");
    expect(m.body).toBe("Première ligne\nDeuxième ligne");
    expect(m.isIpfs).toBe(false);
  });

  it("construit le lien IPFS", () => {
    const m = parseMetadata("ipfs://QmAbc");
    expect(m.isIpfs).toBe(true);
    expect(m.ipfsUrl).toBe("https://ipfs.io/ipfs/QmAbc");
  });

  it("tronque un titre trop long", () => {
    const m = parseMetadata("x".repeat(200));
    expect(m.title.length).toBe(91);
    expect(m.title.endsWith("…")).toBe(true);
  });
});

describe("adresses", () => {
  it("compare sans tenir compte de la casse", () => {
    expect(sameAddress("0xAbC", "0xabc")).toBe(true);
    expect(sameAddress("0xabc", "0xdef")).toBe(false);
  });

  it("refuse les valeurs absentes", () => {
    expect(sameAddress(undefined, "0xabc")).toBe(false);
    expect(sameAddress("0xabc", undefined)).toBe(false);
  });

  it("raccourcit une adresse", () => {
    expect(shorten("0x1234567890abcdef")).toBe("0x1234…cdef");
  });
});

describe("dates du formulaire", () => {
  it("fait l'aller-retour sans perte à la minute près", () => {
    const seconds = 1_800_000_000; // multiple de 60
    expect(Number(localInputToSeconds(secondsToLocalInput(seconds)))).toBe(seconds);
  });
});

describe("libellés des statuts", () => {
  it("couvre tous les statuts du contrat, litige compris", () => {
    for (const value of Object.values(Status)) {
      expect(STATUS_LABEL[value]).toBeTruthy();
    }
    expect(STATUS_LABEL[Status.DISPUTED]).toBe("En litige");
  });
});
