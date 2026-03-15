import { describe, expect, test } from "bun:test";
import { PhiStore } from "../../src/store/phi-store.ts";
import type { DcmDict } from "../../src/types.ts";

function makeDicomDict(overrides: Record<string, string> = {}): DcmDict {
  const defaults: Record<string, [string, string]> = {
    "00100020": ["LO", "PatientID" in overrides ? overrides["PatientID"] : "PAT001"],
    "00100010": ["PN", overrides["PatientName"] ?? "Doe^John"],
    "00100040": ["CS", overrides["PatientSex"] ?? "M"],
    "00080018": ["UI", overrides["SOPInstanceUID"] ?? "1.2.3.4.5"],
    "0020000D": ["UI", overrides["StudyInstanceUID"] ?? "1.2.3.4.1"],
    "0020000E": ["UI", overrides["SeriesInstanceUID"] ?? "1.2.3.4.2"],
    "00080020": ["DA", overrides["StudyDate"] ?? "20220101"],
    "00080050": ["SH", overrides["AccessionNumber"] ?? "ACC001"],
    "00080016": ["UI", overrides["SOPClassUID"] ?? "1.2.840.10008.5.1.4.1.1.2"],
  };

  const dict: DcmDict = {};
  for (const [tag, [vr, value]] of Object.entries(defaults)) {
    dict[tag] = { vr, Value: [value] };
  }
  return dict;
}

describe("PhiStore", () => {
  test("constructor creates default patient", () => {
    const store = new PhiStore("99", "1.2.826.0.1.3680043.10.474.99");
    expect(store.defaultAnonPatientId).toBe("99-000000");
    expect(store.getPatientCount()).toBe(0); // default not counted
  });

  test("capturePhi creates patient, study, series, instance", () => {
    const store = new PhiStore("99", "1.2.826.0.1.3680043.10.474.99");
    const dict = makeDicomDict();

    const result = store.capturePhi("source1", dict, 100);

    expect(result.phiPatientId).toBe("PAT001");
    expect(result.anonPatientId).toBe("99-000001");
    expect(result.anonAccessionNumber).toBeDefined();
    expect(store.getPatientCount()).toBe(1);
  });

  test("capturePhi reuses existing patient", () => {
    const store = new PhiStore("99", "1.2.826.0.1.3680043.10.474.99");

    const dict1 = makeDicomDict({ SOPInstanceUID: "1.1.1", SeriesInstanceUID: "2.1.1", StudyInstanceUID: "3.1.1" });
    const dict2 = makeDicomDict({ SOPInstanceUID: "1.1.2", SeriesInstanceUID: "2.1.2", StudyInstanceUID: "3.1.2" });

    store.capturePhi("s1", dict1, 100);
    store.capturePhi("s2", dict2, 100);

    expect(store.getPatientCount()).toBe(1); // same PatientID
  });

  test("different patients get different anon IDs", () => {
    const store = new PhiStore("99", "1.2.826.0.1.3680043.10.474.99");

    const dict1 = makeDicomDict({ PatientID: "PAT001", SOPInstanceUID: "1.1", StudyInstanceUID: "2.1", SeriesInstanceUID: "3.1" });
    const dict2 = makeDicomDict({ PatientID: "PAT002", SOPInstanceUID: "1.2", StudyInstanceUID: "2.2", SeriesInstanceUID: "3.2" });

    const r1 = store.capturePhi("s1", dict1, 100);
    const r2 = store.capturePhi("s2", dict2, 200);

    expect(r1.anonPatientId).toBe("99-000001");
    expect(r2.anonPatientId).toBe("99-000002");
    expect(store.getPatientCount()).toBe(2);
  });

  test("hasInstance detects duplicates", () => {
    const store = new PhiStore("99", "1.2.826.0.1.3680043.10.474.99");
    const dict = makeDicomDict({ SOPInstanceUID: "1.2.3.unique" });

    expect(store.hasInstance("1.2.3.unique")).toBe(false);
    store.capturePhi("s1", dict, 100);
    expect(store.hasInstance("1.2.3.unique")).toBe(true);
  });

  test("getOrCreateAnonUid is deterministic", () => {
    const store = new PhiStore("99", "1.2.826.0.1.3680043.10.474.99");
    const uid1 = store.getOrCreateAnonUid("1.2.3.4");
    const uid2 = store.getOrCreateAnonUid("1.2.3.4");
    expect(uid1).toBe(uid2);
  });

  test("serialize and deserialize round-trip", () => {
    const store = new PhiStore("99", "1.2.826.0.1.3680043.10.474.99");
    const dict = makeDicomDict();
    store.capturePhi("source1", dict, 100);

    const json = store.serialize();
    const restored = PhiStore.deserialize(json);

    expect(restored.getPatientCount()).toBe(1);
    expect(restored.hasInstance("1.2.3.4.5")).toBe(true);
    expect(restored.getAnonPatientId("PAT001")).toBe("99-000001");
  });

  test("empty PatientID uses default record", () => {
    const store = new PhiStore("99", "1.2.826.0.1.3680043.10.474.99");
    const dict = makeDicomDict({ PatientID: "" });

    const result = store.capturePhi("s1", dict, 0);
    expect(result.anonPatientId).toBe("99-000000"); // default
    expect(store.getPatientCount()).toBe(0); // still 0 since default doesn't count
  });
});
