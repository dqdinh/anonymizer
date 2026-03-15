/**
 * One-time converter: XML anonymization script → JSON config.
 * Usage: bun run scripts/convert-xml-to-json.ts [input.xml] [output.json]
 */

import { XMLParser } from "fast-xml-parser";
import { readFileSync, writeFileSync } from "fs";
import { resolve } from "path";

const DEFAULT_INPUT = resolve(
  import.meta.dir,
  "../../src/anonymizer/assets/scripts/default-anonymizer.script"
);
const DEFAULT_OUTPUT = resolve(import.meta.dir, "../src/config/default-rules.json");

const inputPath = process.argv[2] || DEFAULT_INPUT;
const outputPath = process.argv[3] || DEFAULT_OUTPUT;

const xml = readFileSync(inputPath, "utf-8");

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  isArray: (_name: string) => _name === "e",
});

const parsed = parser.parse(xml);
const elements: any[] = parsed.script?.e || [];

function mapOperation(text: string | undefined): string {
  if (!text) return "keep";
  const op = String(text).trim();
  if (op === "") return "keep";
  if (op.includes("@remove")) return "remove";
  if (op === "@uid") return "uid";
  if (op === "@hashdate") return "hashdate";
  if (op === "@ptid") return "ptid";
  if (op === "@acc") return "acc";
  if (op.includes("@empty")) return "empty";
  if (op === "@keep") return "keep";

  // @round(this,N)
  const roundMatch = op.match(/@round\(this,\s*(\d+)\)/);
  if (roundMatch) return `round:${roundMatch[1]}`;

  // Unknown operation — keep as-is for manual review
  console.warn(`Unknown operation: "${op}" — mapping to "keep"`);
  return "keep";
}

interface Rule {
  tag: string;
  name: string;
  op: string;
}

const rules: Rule[] = elements.map((e: any) => ({
  tag: String(e["@_t"]).toUpperCase(),
  name: String(e["@_n"] || ""),
  op: mapOperation(e["#text"]),
}));

// Sort by tag
rules.sort((a, b) => a.tag.localeCompare(b.tag));

const output = {
  version: 1,
  description: "RSNA DICOM Anonymizer default rules — converted from XML script",
  rules,
};

writeFileSync(outputPath, JSON.stringify(output, null, 2) + "\n");

console.log(`Converted ${rules.length} rules from ${inputPath}`);
console.log(`Output written to ${outputPath}`);

const opCounts: Record<string, number> = {};
for (const r of rules) {
  opCounts[r.op] = (opCounts[r.op] || 0) + 1;
}
console.log("Operation counts:", opCounts);
