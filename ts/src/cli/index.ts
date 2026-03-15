#!/usr/bin/env bun
/**
 * CLI entry point for the RSNA DICOM Anonymizer.
 *
 * Usage:
 *   anonymize <input.dcm> -o <output.dcm> --site-id <id> [options]
 *   anonymize <input-dir> -o <output-dir> --site-id <id> [options]
 *   anonymize convert-config <input.xml> -o <output.json>
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "fs";
import { basename, join, resolve } from "path";
import { Anonymizer } from "../core/anonymizer.ts";
import { PhiStore } from "../store/phi-store.ts";
import { loadDefaultConfig, parseConfig } from "../config/schema.ts";
import type { AnonymizerConfig, AnonymizationConfigJson } from "../types.ts";

const RSNA_UID_ROOT = "1.2.826.0.1.3680043.10.474";

interface CliArgs {
  command: "anonymize" | "convert-config" | "help" | "version";
  input?: string;
  output?: string;
  siteId?: string;
  uidRoot?: string;
  projectName?: string;
  configPath?: string;
  storePath?: string;
  pixelPhi?: boolean;
  verbose?: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args = argv.slice(2); // skip bun and script path

  if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
    return { command: "help" };
  }
  if (args.includes("--version")) {
    return { command: "version" };
  }

  if (args[0] === "convert-config") {
    const output = getArgValue(args, "-o") || getArgValue(args, "--output");
    return { command: "convert-config", input: args[1], output: output || undefined };
  }

  const result: CliArgs = { command: "anonymize" };
  result.input = args.find((a) => !a.startsWith("-"));
  result.output = getArgValue(args, "-o") || getArgValue(args, "--output");
  result.siteId = getArgValue(args, "--site-id");
  result.uidRoot = getArgValue(args, "--uid-root");
  result.projectName = getArgValue(args, "--project-name");
  result.configPath = getArgValue(args, "--config");
  result.storePath = getArgValue(args, "--store");
  result.pixelPhi = args.includes("--pixel-phi");
  result.verbose = args.includes("-v") || args.includes("--verbose");

  return result;
}

function getArgValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

function printUsage(): void {
  console.log(`RSNA DICOM Anonymizer

Usage:
  anonymize <input> -o <output> --site-id <id> [options]
  anonymize convert-config <input.xml> -o <output.json>

Options:
  --config <path>        Path to JSON config file (default: built-in rules)
  --site-id <id>         Site ID (required)
  --uid-root <root>      UID root (default: RSNA root)
  --project-name <name>  Project name
  --store <path>         Path to PHI store JSON (load/save)
  --pixel-phi            Enable pixel PHI removal
  -o, --output <path>    Output file or directory
  -v, --verbose          Verbose output
  --version              Show version
  --help                 Show help`);
}

function findDicomFiles(dir: string): string[] {
  const files: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...findDicomFiles(fullPath));
    } else if (entry.isFile() && (entry.name.endsWith(".dcm") || !entry.name.includes("."))) {
      files.push(fullPath);
    }
  }
  return files;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv);

  if (args.command === "help") {
    printUsage();
    return;
  }

  if (args.command === "version") {
    console.log("rsna-dicom-anonymizer v0.1.0");
    return;
  }

  if (args.command === "convert-config") {
    if (!args.input || !args.output) {
      console.error("Usage: anonymize convert-config <input.xml> -o <output.json>");
      process.exit(1);
    }
    // Dynamic import of converter
    const { execSync } = await import("child_process");
    execSync(`bun run ${resolve(import.meta.dir, "../../scripts/convert-xml-to-json.ts")} ${args.input} ${args.output}`, {
      stdio: "inherit",
    });
    return;
  }

  // Anonymize command
  if (!args.input) {
    console.error("Error: input file or directory required");
    process.exit(1);
  }
  if (!args.output) {
    console.error("Error: output path required (-o)");
    process.exit(1);
  }
  if (!args.siteId) {
    console.error("Error: --site-id is required");
    process.exit(1);
  }

  // Load config
  let rules;
  if (args.configPath) {
    const configJson = readFileSync(args.configPath, "utf-8");
    rules = parseConfig(configJson);
  } else {
    rules = loadDefaultConfig();
  }

  const config: AnonymizerConfig = {
    siteId: args.siteId,
    uidRoot: args.uidRoot || RSNA_UID_ROOT,
    projectName: args.projectName,
    rules,
    removePixelPhi: args.pixelPhi,
  };

  // Load or create PHI store
  let store: PhiStore;
  if (args.storePath && existsSync(args.storePath)) {
    const storeJson = readFileSync(args.storePath, "utf-8");
    store = PhiStore.deserialize(storeJson);
  } else {
    store = new PhiStore(config.siteId, config.uidRoot);
  }

  const anonymizer = new Anonymizer(config, store);

  const inputStat = statSync(args.input);
  let files: string[];
  let isDir: boolean;

  if (inputStat.isDirectory()) {
    files = findDicomFiles(args.input);
    isDir = true;
    if (files.length === 0) {
      console.error("No DICOM files found in directory");
      process.exit(1);
    }
    console.log(`Found ${files.length} DICOM files`);
  } else {
    files = [args.input];
    isDir = false;
  }

  let successCount = 0;
  let errorCount = 0;

  for (const file of files) {
    const outputPath = isDir
      ? join(args.output, basename(file) + ".dcm")
      : args.output;

    if (args.verbose) {
      console.log(`Processing: ${file}`);
    }

    const result = await anonymizer.anonymizeFile(file, outputPath);

    if (result.success) {
      successCount++;
      if (args.verbose) {
        console.log(`  → ${outputPath}`);
      }
    } else {
      errorCount++;
      console.error(`  Error: ${result.error}`);
    }
  }

  console.log(`Done: ${successCount} succeeded, ${errorCount} failed`);

  // Save PHI store if path specified
  if (args.storePath) {
    writeFileSync(args.storePath, store.serialize());
    console.log(`PHI store saved to: ${args.storePath}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
