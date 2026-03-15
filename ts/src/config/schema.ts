/**
 * JSON config parsing and validation for anonymization rules.
 * Replaces the Python XML script loader.
 */

import type { AnonymizationConfigJson, AnonymizationRuleSet, TagOperation } from "../types.ts";
import defaultRulesJson from "./default-rules.json";

const TAG_PATTERN = /^[0-9A-Fa-f]{8}$/;
const ROUND_PATTERN = /^round:(\d+)$/;

const VALID_OPS = new Set(["keep", "remove", "empty", "uid", "hashdate", "ptid", "acc"]);

function parseOp(op: string): TagOperation | "remove" {
  if (op === "" || op === "keep") return "keep";
  if (VALID_OPS.has(op)) return op as TagOperation | "remove";

  const roundMatch = op.match(ROUND_PATTERN);
  if (roundMatch) {
    return { round: parseInt(roundMatch[1], 10) };
  }

  throw new Error(`Unknown operation: "${op}"`);
}

export function parseConfig(input: string | AnonymizationConfigJson): AnonymizationRuleSet {
  const config: AnonymizationConfigJson =
    typeof input === "string" ? JSON.parse(input) : input;

  if (config.version !== 1) {
    throw new Error(`Unsupported config version: ${config.version}`);
  }

  const ruleSet: AnonymizationRuleSet = new Map();

  for (const rule of config.rules) {
    const tag = rule.tag.toUpperCase();
    if (!TAG_PATTERN.test(tag)) {
      throw new Error(`Invalid tag format: "${rule.tag}" (expected 8 hex chars)`);
    }

    const op = parseOp(rule.op);
    // Tags with "remove" are NOT added to the map — unspecified tags are removed
    if (op !== "remove") {
      ruleSet.set(tag, op);
    }
  }

  return ruleSet;
}

export function loadDefaultConfig(): AnonymizationRuleSet {
  return parseConfig(defaultRulesJson as AnonymizationConfigJson);
}
