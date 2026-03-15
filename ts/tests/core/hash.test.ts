import { describe, expect, test } from "bun:test";
import { hashDate, createAnonUid, hashAccessionNumber, createAccessionSalt, validDate } from "../../src/core/hash.ts";

describe("validDate", () => {
  test("accepts valid dates", () => {
    expect(validDate("20220101")).toBe(true);
    expect(validDate("19000101")).toBe(true);
    expect(validDate("20231231")).toBe(true);
  });

  test("rejects invalid dates", () => {
    expect(validDate("18991231")).toBe(false);
    expect(validDate("20221301")).toBe(false);
    expect(validDate("20220132")).toBe(false);
    expect(validDate("")).toBe(false);
    expect(validDate("abcdefgh")).toBe(false);
    expect(validDate("2022010")).toBe(false);
  });
});

describe("hashDate", () => {
  test("returns default for invalid date", () => {
    const result = hashDate("invalid", "12345");
    expect(result).toEqual({ daysIncrement: 0, hashedDate: "20000101" });
  });

  test("returns default for empty patient ID", () => {
    const result = hashDate("20220101", "");
    expect(result).toEqual({ daysIncrement: 0, hashedDate: "20000101" });
  });

  test("produces deterministic output", () => {
    const r1 = hashDate("20220101", "12345");
    const r2 = hashDate("20220101", "12345");
    expect(r1).toEqual(r2);
  });

  test("different patient IDs produce different offsets", () => {
    const r1 = hashDate("20220101", "12345");
    const r2 = hashDate("20220101", "67890");
    expect(r1.daysIncrement).not.toBe(r2.daysIncrement);
  });

  test("days increment is within expected range (0-3651)", () => {
    const r1 = hashDate("20220101", "12345");
    expect(r1.daysIncrement).toBeGreaterThanOrEqual(0);
    expect(r1.daysIncrement).toBeLessThan(3652);
  });
});

describe("createAnonUid", () => {
  const uidPrefix = "1.2.826.0.1.3680043.10.474.99.99";

  // Test vectors from Python: tests/controller/dicom_test_files.py
  // These use site_id=99 and uid_root=1.2.826.0.1.3680043.10.474.99
  // So uidPrefix = "1.2.826.0.1.3680043.10.474.99.99"

  test("cr1_SOPInstanceUID hash matches Python", () => {
    const phiUid = "1.3.6.1.4.1.5962.1.1.0.0.0.1196527414.5534.0.11";
    const expected = "1.2.826.0.1.3680043.10.474.99.99.2.59126730574505290677259995400";
    expect(createAnonUid(phiUid, uidPrefix)).toBe(expected);
  });

  test("cr1_StudyInstanceUID hash matches Python", () => {
    const phiUid = "1.3.6.1.4.1.5962.1.1.0.0.0.1196527414.5534.0.1";
    const expected = "1.2.826.0.1.3680043.10.474.99.99.2.9731451180799172874182059247";
    expect(createAnonUid(phiUid, uidPrefix)).toBe(expected);
  });

  test("cr1_SeriesInstanceUID hash matches Python", () => {
    const phiUid = "1.3.6.1.4.1.5962.1.1.0.0.0.1196527414.5534.0.10";
    const expected = "1.2.826.0.1.3680043.10.474.99.99.2.1846002009586697489540184747";
    expect(createAnonUid(phiUid, uidPrefix)).toBe(expected);
  });

  test("ct_small_StudyInstanceUID hash matches Python", () => {
    const phiUid = "1.3.6.1.4.1.5962.1.2.1.20040119072730.12322";
    const expected = "1.2.826.0.1.3680043.10.474.99.99.2.6717804446222440140472768993";
    expect(createAnonUid(phiUid, uidPrefix)).toBe(expected);
  });

  test("ct_small_SeriesInstanceUID hash matches Python", () => {
    const phiUid = "1.3.6.1.4.1.5962.1.3.1.1.20040119072730.12322";
    const expected = "1.2.826.0.1.3680043.10.474.99.99.2.16606532314764800133004562388";
    expect(createAnonUid(phiUid, uidPrefix)).toBe(expected);
  });

  test("ct_small_SOPInstanceUID hash matches Python", () => {
    const phiUid = "1.3.6.1.4.1.5962.1.1.1.1.1.20040119072730.12322";
    const expected = "1.2.826.0.1.3680043.10.474.99.99.2.62260353221523252971326212871";
    expect(createAnonUid(phiUid, uidPrefix)).toBe(expected);
  });

  test("mr_small_StudyInstanceUID hash matches Python", () => {
    const phiUid = "1.3.6.1.4.1.5962.1.2.4.20040826185059.5457";
    const expected = "1.2.826.0.1.3680043.10.474.99.99.2.85147041362592413610973152908";
    expect(createAnonUid(phiUid, uidPrefix)).toBe(expected);
  });

  test("mr_small_SeriesInstanceUID hash matches Python", () => {
    const phiUid = "1.3.6.1.4.1.5962.1.3.4.1.20040826185059.5457";
    const expected = "1.2.826.0.1.3680043.10.474.99.99.2.14054801912608031741135888775";
    expect(createAnonUid(phiUid, uidPrefix)).toBe(expected);
  });

  test("result is at most 64 characters", () => {
    const result = createAnonUid("1.2.3.4.5.6.7.8.9", uidPrefix);
    expect(result.length).toBeLessThanOrEqual(64);
  });

  test("is deterministic", () => {
    const r1 = createAnonUid("1.2.3.4", uidPrefix);
    const r2 = createAnonUid("1.2.3.4", uidPrefix);
    expect(r1).toBe(r2);
  });
});

describe("hashAccessionNumber", () => {
  test("produces formatted hash", () => {
    const salt = createAccessionSalt("99", "1.2.826.0.1.3680043.10.474.99.99");
    const result = hashAccessionNumber("ACC001", salt);
    // Format: XXXXXXXX-XXXX-XXXX
    expect(result).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}$/);
  });

  test("is deterministic", () => {
    const salt = createAccessionSalt("99", "1.2.826.0.1.3680043.10.474.99.99");
    const r1 = hashAccessionNumber("ACC001", salt);
    const r2 = hashAccessionNumber("ACC001", salt);
    expect(r1).toBe(r2);
  });

  test("different inputs produce different outputs", () => {
    const salt = createAccessionSalt("99", "1.2.826.0.1.3680043.10.474.99.99");
    const r1 = hashAccessionNumber("ACC001", salt);
    const r2 = hashAccessionNumber("ACC002", salt);
    expect(r1).not.toBe(r2);
  });

  test("different salts produce different outputs", () => {
    const salt1 = createAccessionSalt("99", "1.2.826.0.1.3680043.10.474.99.99");
    const salt2 = createAccessionSalt("88", "1.2.826.0.1.3680043.10.474.88.88");
    const r1 = hashAccessionNumber("ACC001", salt1);
    const r2 = hashAccessionNumber("ACC001", salt2);
    expect(r1).not.toBe(r2);
  });
});
