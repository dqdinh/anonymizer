import { describe, expect, test } from "bun:test";
import { anonymizeElements } from "../../src/core/element-handler.ts";
import { PhiStore } from "../../src/store/phi-store.ts";
import type { AnonymizationRuleSet, DcmDict } from "../../src/types.ts";

function makeStore(): PhiStore {
  return new PhiStore("99", "1.2.826.0.1.3680043.10.474.99");
}

function makeContext(store: PhiStore) {
  return {
    phiPatientId: "PAT001",
    anonPatientId: "99-000001",
    anonAccessionNumber: "abcd1234-5678-9abc",
    store,
  };
}

describe("anonymizeElements", () => {
  test("removes tags not in tagKeep", () => {
    const dict: DcmDict = {
      "00100020": { vr: "LO", Value: ["PAT001"] },
      "00100010": { vr: "PN", Value: ["Doe^John"] },
      "FFFFFFFF": { vr: "UN", Value: ["unknown"] },
    };

    const tagKeep: AnonymizationRuleSet = new Map([
      ["00100020", "ptid"],
    ]);

    anonymizeElements(dict, tagKeep, makeContext(makeStore()));

    expect(dict["00100020"]).toBeDefined();
    expect(dict["00100010"]).toBeUndefined();
    expect(dict["FFFFFFFF"]).toBeUndefined();
  });

  test("keep operation preserves value", () => {
    const dict: DcmDict = {
      "00080005": { vr: "CS", Value: ["ISO_IR 100"] },
    };

    const tagKeep: AnonymizationRuleSet = new Map([["00080005", "keep"]]);
    anonymizeElements(dict, tagKeep, makeContext(makeStore()));

    expect(dict["00080005"].Value![0]).toBe("ISO_IR 100");
  });

  test("empty operation clears value", () => {
    const dict: DcmDict = {
      "00102160": { vr: "SH", Value: ["Caucasian"] },
    };

    const tagKeep: AnonymizationRuleSet = new Map([["00102160", "empty"]]);
    anonymizeElements(dict, tagKeep, makeContext(makeStore()));

    expect(dict["00102160"].Value![0]).toBe("");
  });

  test("ptid operation sets anon patient ID", () => {
    const dict: DcmDict = {
      "00100020": { vr: "LO", Value: ["PAT001"] },
      "00100010": { vr: "PN", Value: ["Doe^John"] },
    };

    const tagKeep: AnonymizationRuleSet = new Map([
      ["00100020", "ptid"],
      ["00100010", "ptid"],
    ]);

    anonymizeElements(dict, tagKeep, makeContext(makeStore()));

    expect(dict["00100020"].Value![0]).toBe("99-000001");
    expect(dict["00100010"].Value![0]).toBe("99-000001");
  });

  test("uid operation generates deterministic anon UID", () => {
    const store = makeStore();
    const dict: DcmDict = {
      "00080018": { vr: "UI", Value: ["1.2.3.4.5.6"] },
    };

    const tagKeep: AnonymizationRuleSet = new Map([["00080018", "uid"]]);
    anonymizeElements(dict, tagKeep, makeContext(store));

    const anonUid = dict["00080018"].Value![0];
    expect(anonUid).toContain("1.2.826.0.1.3680043.10.474.99.99.2.");
    expect(anonUid).not.toBe("1.2.3.4.5.6");
  });

  test("acc operation sets anon accession number", () => {
    const dict: DcmDict = {
      "00080050": { vr: "SH", Value: ["ACC001"] },
    };

    const tagKeep: AnonymizationRuleSet = new Map([["00080050", "acc"]]);
    anonymizeElements(dict, tagKeep, makeContext(makeStore()));

    expect(dict["00080050"].Value![0]).toBe("abcd1234-5678-9abc");
  });

  test("acc operation preserves empty value", () => {
    const dict: DcmDict = {
      "00080050": { vr: "SH", Value: [""] },
    };

    const tagKeep: AnonymizationRuleSet = new Map([["00080050", "acc"]]);
    anonymizeElements(dict, tagKeep, makeContext(makeStore()));

    expect(dict["00080050"].Value![0]).toBe("");
  });

  test("hashdate operation shifts date", () => {
    const dict: DcmDict = {
      "00080020": { vr: "DA", Value: ["20220101"] },
    };

    const tagKeep: AnonymizationRuleSet = new Map([["00080020", "hashdate"]]);
    anonymizeElements(dict, tagKeep, makeContext(makeStore()));

    const result = dict["00080020"].Value![0];
    expect(result).toMatch(/^\d{8}$/);
    expect(result).not.toBe("20220101"); // should be shifted
  });

  test("round operation rounds age", () => {
    const dict: DcmDict = {
      "00101010": { vr: "AS", Value: ["045Y"] },
    };

    const tagKeep: AnonymizationRuleSet = new Map([["00101010", { round: 5 }]]);
    anonymizeElements(dict, tagKeep, makeContext(makeStore()));

    expect(dict["00101010"].Value![0]).toBe("045Y"); // odd length gets "0" prefix
  });

  test("recurses into sequences", () => {
    const nestedDict: DcmDict = {
      "00080018": { vr: "UI", Value: ["1.2.3.nested"] },
      "DEADBEEF": { vr: "LO", Value: ["should be removed"] },
    };

    const dict: DcmDict = {
      "00081115": { vr: "SQ", Value: [nestedDict] },
    };

    const tagKeep: AnonymizationRuleSet = new Map([
      ["00081115", "keep"],
      ["00080018", "uid"],
    ]);

    anonymizeElements(dict, tagKeep, makeContext(makeStore()));

    // Sequence itself is kept
    expect(dict["00081115"]).toBeDefined();
    // Nested element processed
    const nested = (dict["00081115"].Value as any[])[0] as DcmDict;
    expect(nested["00080018"]).toBeDefined();
    expect(nested["00080018"].Value![0]).not.toBe("1.2.3.nested");
    // Unknown tag removed from nested
    expect(nested["DEADBEEF"]).toBeUndefined();
  });
});
