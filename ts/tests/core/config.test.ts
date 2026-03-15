import { describe, expect, test } from "bun:test";
import { parseConfig, loadDefaultConfig } from "../../src/config/schema.ts";

describe("parseConfig", () => {
  test("parses valid JSON config", () => {
    const config = {
      version: 1,
      rules: [
        { tag: "00080018", name: "SOPInstanceUID", op: "uid" },
        { tag: "00080020", name: "StudyDate", op: "hashdate" },
        { tag: "00100010", name: "PatientName", op: "ptid" },
        { tag: "00080001", name: "LengthToEnd", op: "remove" },
        { tag: "00080005", name: "SpecificCharacterSet", op: "keep" },
        { tag: "00102160", name: "EthnicGroup", op: "empty" },
        { tag: "00101010", name: "PatientAge", op: "round:5" },
      ],
    };

    const rules = parseConfig(config);

    expect(rules.get("00080018")).toBe("uid");
    expect(rules.get("00080020")).toBe("hashdate");
    expect(rules.get("00100010")).toBe("ptid");
    expect(rules.has("00080001")).toBe(false); // removed
    expect(rules.get("00080005")).toBe("keep");
    expect(rules.get("00102160")).toBe("empty");
    expect(rules.get("00101010")).toEqual({ round: 5 });
  });

  test("parses JSON string input", () => {
    const json = JSON.stringify({
      version: 1,
      rules: [{ tag: "00080018", name: "SOPInstanceUID", op: "uid" }],
    });

    const rules = parseConfig(json);
    expect(rules.get("00080018")).toBe("uid");
  });

  test("rejects unsupported version", () => {
    expect(() =>
      parseConfig({ version: 2, rules: [] })
    ).toThrow("Unsupported config version");
  });

  test("rejects invalid tag format", () => {
    expect(() =>
      parseConfig({ version: 1, rules: [{ tag: "ZZZZ", name: "bad", op: "keep" }] })
    ).toThrow("Invalid tag format");
  });

  test("rejects unknown operation", () => {
    expect(() =>
      parseConfig({ version: 1, rules: [{ tag: "00080018", name: "test", op: "invalid_op" }] })
    ).toThrow("Unknown operation");
  });
});

describe("loadDefaultConfig", () => {
  test("loads default rules from JSON", () => {
    const rules = loadDefaultConfig();
    expect(rules.size).toBeGreaterThan(1000);

    // Check some known tags
    expect(rules.get("00080018")).toBe("uid"); // SOPInstanceUID
    expect(rules.get("00080020")).toBe("hashdate"); // StudyDate
    expect(rules.get("00100010")).toBe("ptid"); // PatientName
    expect(rules.get("00080050")).toBe("acc"); // AccessionNumber
    expect(rules.has("00080001")).toBe(false); // removed tag
  });
});
