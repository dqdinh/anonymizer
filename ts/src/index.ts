/**
 * RSNA DICOM Anonymizer — TypeScript library for de-identifying DICOM files.
 *
 * @example
 * ```typescript
 * import { Anonymizer, PhiStore, loadDefaultConfig } from 'rsna-dicom-anonymizer';
 *
 * const config = {
 *   siteId: '12345',
 *   uidRoot: '1.2.826.0.1.3680043.10.474',
 *   rules: loadDefaultConfig(),
 * };
 *
 * const anonymizer = new Anonymizer(config);
 * const result = anonymizer.anonymize(dicomArrayBuffer);
 * ```
 */

// Core
export { Anonymizer } from "./core/anonymizer.ts";

// Configuration
export { parseConfig, loadDefaultConfig } from "./config/schema.ts";

// PHI Store
export { PhiStore } from "./store/phi-store.ts";

// Pixel PHI
export { removePixelPhi } from "./core/pixel-phi.ts";

// Hash utilities (exported for advanced use / testing)
export { hashDate, createAnonUid, hashAccessionNumber, createAccessionSalt, validDate } from "./core/hash.ts";

// Types
export type {
  AnonymizerConfig,
  AnonymizeResult,
  TagOperation,
  AnonymizationRuleSet,
  PhiSummary,
  PhiPatient,
  PhiStudy,
  PhiSeries,
  PhiInstance,
  PixelPhiOptions,
  AnonymizationConfigJson,
  DcmElement,
  DcmDict,
  DicomDict,
} from "./types.ts";
