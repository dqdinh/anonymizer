/**
 * Cross-environment crypto abstraction.
 * Uses js-md5 and js-sha256 which work in both browser and Node/Bun.
 */

import md5 from "js-md5";
import { sha256 } from "js-sha256";

export function md5Hex(input: string): string {
  return md5(input);
}

export function sha256Hex(input: Uint8Array): string {
  return sha256(input);
}
