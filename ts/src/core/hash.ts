/**
 * Deterministic hashing functions for DICOM anonymization.
 * These must produce identical outputs to the Python implementation.
 */

import { md5Hex, sha256Hex } from "./crypto.ts";

const DICOM_UID_MAX_LEN = 64;
const DEFAULT_ANON_DATE = "20000101";

/**
 * Validates a date string is YYYYMMDD format and >= 19000101.
 */
export function validDate(dateStr: string): boolean {
  if (!/^\d{8}$/.test(dateStr)) return false;
  const year = parseInt(dateStr.substring(0, 4), 10);
  const month = parseInt(dateStr.substring(4, 6), 10);
  const day = parseInt(dateStr.substring(6, 8), 10);
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return false;

  // Validate actual date
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

/**
 * Hashes a date based on patient ID.
 * Increment date by MD5(patientId) mod 3652 days (~10 years).
 *
 * Port of AnonymizerController._hash_date
 */
export function hashDate(
  date: string,
  patientId: string
): { daysIncrement: number; hashedDate: string } {
  if (!validDate(date) || patientId.length === 0) {
    return { daysIncrement: 0, hashedDate: DEFAULT_ANON_DATE };
  }

  const md5Hash = md5Hex(patientId);
  const hashInteger = BigInt("0x" + md5Hash);
  const daysToIncrement = Number(hashInteger % 3652n);

  const year = parseInt(date.substring(0, 4), 10);
  const month = parseInt(date.substring(4, 6), 10);
  const day = parseInt(date.substring(6, 8), 10);
  const inputDate = new Date(year, month - 1, day);
  inputDate.setDate(inputDate.getDate() + daysToIncrement);

  const y = inputDate.getFullYear().toString();
  const m = (inputDate.getMonth() + 1).toString().padStart(2, "0");
  const d = inputDate.getDate().toString().padStart(2, "0");

  return { daysIncrement: daysToIncrement, hashedDate: `${y}${m}${d}` };
}

/**
 * Generates a deterministic anonymized UID from an original UID.
 * prefix = "{uidRoot}.{siteId}.2."
 * anon_uid = prefix + (MD5(phiUid) as BigInt % 10^availableDigits)
 *
 * Port of AnonymizerModel._create_anon_uid
 */
export function createAnonUid(phiUid: string, uidPrefix: string): string {
  const prefix = `${uidPrefix}.2.`;
  const maxLen = DICOM_UID_MAX_LEN;

  if (maxLen <= prefix.length) {
    throw new Error(
      `UID prefix "${prefix}" (length ${prefix.length}) exceeds max UID length (${maxLen})`
    );
  }

  const availableDigits = maxLen - prefix.length;
  const hash = md5Hex(phiUid);
  const hashInt = BigInt("0x" + hash);
  const reducedHashInt = hashInt % 10n ** BigInt(availableDigits);

  return `${prefix}${reducedHashInt}`;
}

/**
 * Generates a formatted hash for an accession number.
 * SHA256(salt + accession_bytes) → first 16 hex chars → 8-4-4 format.
 *
 * Port of AnonymizerModel._hash_accession_number
 */
export function hashAccessionNumber(
  originalAccession: string,
  salt: Uint8Array
): string {
  const accessionBytes = new TextEncoder().encode(originalAccession || "");

  // Concatenate salt + accession bytes
  const combined = new Uint8Array(salt.length + accessionBytes.length);
  combined.set(salt);
  combined.set(accessionBytes, salt.length);

  const hexDigest = sha256Hex(combined);
  const hex16 = hexDigest.substring(0, 16);

  return `${hex16.substring(0, 8)}-${hex16.substring(8, 12)}-${hex16.substring(12)}`;
}

/**
 * Creates the accession salt string: "anonymizer::{siteId}::{uidPrefix}"
 */
export function createAccessionSalt(siteId: string, uidPrefix: string): Uint8Array {
  return new TextEncoder().encode(`anonymizer::${siteId}::${uidPrefix}`);
}
