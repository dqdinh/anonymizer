/**
 * Per-element anonymization operations.
 * Port of AnonymizerController._anonymize_element
 */

import type { AnonymizationRuleSet, DcmDict, DcmElement, TagOperation } from "../types.ts";
import { hashDate } from "./hash.ts";
import type { PhiStore } from "../store/phi-store.ts";

export interface AnonymizationContext {
  phiPatientId: string;
  anonPatientId: string;
  anonAccessionNumber: string | undefined;
  store: PhiStore;
}

/**
 * Round an age string to the nearest multiple of `width`.
 * E.g. "045Y" with width 5 → "45Y"
 * Port of AnonymizerController._round_age
 */
function roundAge(ageString: string | undefined, width: number): string {
  if (!ageString) return "";
  const trimmed = ageString.trim();
  if (trimmed.length === 0) return "";

  try {
    const digits = trimmed.replace(/\D/g, "");
    const letters = trimmed.replace(/[^a-zA-Z]/g, "");
    const ageFloat = parseFloat(digits) / width;
    const age = Math.round(ageFloat) * width;
    let result = String(age) + letters;
    if (result.length % 2 !== 0) {
      result = "0" + result;
    }
    return result;
  } catch {
    return ageString;
  }
}

/**
 * Anonymize all elements in a dcmjs dataset dict according to the tag rules.
 * Elements not in tagKeep are deleted. Elements in tagKeep are processed per their operation.
 */
export function anonymizeElements(
  dict: DcmDict,
  tagKeep: AnonymizationRuleSet,
  context: AnonymizationContext
): void {
  // Collect tags to process (must snapshot keys since we mutate the dict)
  const tags = Object.keys(dict);

  for (const tag of tags) {
    const element = dict[tag];
    if (!element) continue;

    // Recurse into sequences
    if (element.vr === "SQ" && Array.isArray(element.Value)) {
      for (const item of element.Value) {
        if (item && typeof item === "object") {
          anonymizeElements(item as DcmDict, tagKeep, context);
        }
      }
      continue;
    }

    // If tag not in tagKeep, delete it
    if (!tagKeep.has(tag)) {
      delete dict[tag];
      continue;
    }

    const operation = tagKeep.get(tag)!;
    applyOperation(dict, tag, element, operation, context);
  }
}

function applyOperation(
  dict: DcmDict,
  tag: string,
  element: DcmElement,
  operation: TagOperation,
  context: AnonymizationContext
): void {
  // "keep" — do nothing
  if (operation === "keep") return;

  const value = element.Value?.[0];

  if (operation === "empty") {
    element.Value = [""];
    return;
  }

  if (operation === "uid") {
    if (typeof value === "string" && value) {
      element.Value = [context.store.getOrCreateAnonUid(value)];
    }
    return;
  }

  if (operation === "ptid") {
    element.Value = [context.anonPatientId];
    return;
  }

  if (operation === "acc") {
    if (!value || value === "") {
      element.Value = [""];
    } else if (context.anonAccessionNumber) {
      element.Value = [context.anonAccessionNumber];
    }
    return;
  }

  if (operation === "hashdate") {
    if (typeof value === "string") {
      const { hashedDate } = hashDate(value, context.phiPatientId);
      element.Value = [hashedDate];
    }
    return;
  }

  // { round: N } — round age
  if (typeof operation === "object" && "round" in operation) {
    if (value != null) {
      element.Value = [roundAge(String(value), operation.round)];
    }
    return;
  }
}
