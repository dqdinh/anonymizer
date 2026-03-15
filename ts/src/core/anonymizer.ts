/**
 * Core DICOM anonymization engine.
 * Port of AnonymizerController.anonymize from controller/anonymizer.py
 */

import dcmjs from "dcmjs";
import type {
  AnonymizerConfig,
  AnonymizeResult,
  AnonymizationRuleSet,
  DcmDict,
  DicomDict,
  PhiSummary,
} from "../types.ts";
import { PhiStore } from "../store/phi-store.ts";
import { hashDate } from "./hash.ts";
import { anonymizeElements } from "./element-handler.ts";
import { loadDefaultConfig } from "../config/schema.ts";

const DEIDENTIFICATION_METHOD = "RSNA DICOM ANONYMIZER";
const PRIVATE_BLOCK_NAME = "RSNA";

const DEIDENTIFICATION_METHODS: Array<[string, string]> = [
  ["113100", "Basic Application Confidentiality Profile"],
  ["113107", "Retain Longitudinal Temporal Information Modified Dates Option"],
  ["113108", "Retain Patient Characteristics Option"],
];

const REQUIRED_TAGS: Record<string, string> = {
  "00080016": "SOPClassUID",
  "00080018": "SOPInstanceUID",
  "0020000D": "StudyInstanceUID",
  "0020000E": "SeriesInstanceUID",
};

function getTagValue(dict: DcmDict, tag: string): string | undefined {
  return dict[tag]?.Value?.[0] as string | undefined;
}

function setTagValue(
  dict: DcmDict,
  tag: string,
  vr: string,
  value: any
): void {
  dict[tag] = { vr, Value: Array.isArray(value) ? value : [value] };
}

export class Anonymizer {
  private config: AnonymizerConfig;
  private store: PhiStore;
  private tagKeep: AnonymizationRuleSet;

  constructor(config: AnonymizerConfig, store?: PhiStore) {
    this.config = config;
    this.tagKeep = config.rules ?? loadDefaultConfig();
    this.store =
      store ??
      new PhiStore(config.siteId, config.uidRoot);
  }

  getStore(): PhiStore {
    return this.store;
  }

  /**
   * Anonymize a DICOM instance from raw bytes.
   * This is the primary API, compatible with both browser and Node.
   */
  anonymize(
    dicomBytes: ArrayBuffer | Uint8Array,
    source?: string
  ): AnonymizeResult {
    let arrayBuffer: ArrayBuffer;
    if (dicomBytes instanceof Uint8Array) {
      arrayBuffer = dicomBytes.buffer.slice(
        dicomBytes.byteOffset,
        dicomBytes.byteOffset + dicomBytes.byteLength
      );
    } else {
      arrayBuffer = dicomBytes;
    }

    // Parse DICOM
    let dicomDict: DicomDict;
    try {
      dicomDict = dcmjs.data.DicomMessage.readFile(arrayBuffer) as unknown as DicomDict;
    } catch (e: any) {
      return { success: false, error: `Failed to parse DICOM: ${e.message}` };
    }

    const dict = dicomDict.dict;

    // Validate required attributes
    for (const [tag, name] of Object.entries(REQUIRED_TAGS)) {
      const val = getTagValue(dict, tag);
      if (!val || val === "") {
        return {
          success: false,
          error: `Missing required attribute: ${name} (${tag})`,
        };
      }
    }

    const sopInstanceUid = getTagValue(dict, "00080018")!;

    // Check for duplicate instance
    if (this.store.hasInstance(sopInstanceUid)) {
      return {
        success: false,
        error: `Instance already received: ${sopInstanceUid}`,
      };
    }

    // Calculate date delta
    const studyDate = getTagValue(dict, "00080020") || "";
    const patientId = getTagValue(dict, "00100020") || "";
    const { daysIncrement: dateDelta } = hashDate(studyDate, patientId);

    // Capture PHI into store
    let phiPatientId: string;
    let anonPatientId: string;
    let anonAccessionNumber: string | undefined;
    try {
      const result = this.store.capturePhi(source || "", dict, dateDelta);
      phiPatientId = result.phiPatientId;
      anonPatientId = result.anonPatientId;
      anonAccessionNumber = result.anonAccessionNumber;
    } catch (e: any) {
      return { success: false, error: `Failed to capture PHI: ${e.message}` };
    }

    try {
      // Remove private tags (odd group numbers)
      this._removePrivateTags(dict);

      // Ensure PatientID exists for anonymization processing
      if (!dict["00100020"]) {
        setTagValue(dict, "00100020", "LO", "");
      }

      // Anonymize all elements
      anonymizeElements(dict, this.tagKeep, {
        phiPatientId,
        anonPatientId,
        anonAccessionNumber,
        store: this.store,
      });

      // Add de-identification metadata
      this._addDeidentificationMetadata(dict);

      // Add private RSNA block
      this._addPrivateBlock(dict);

      // Write back to bytes
      const outputBuffer = dcmjs.data.DicomMessage.write(
        dicomDict as any
      ) as ArrayBuffer;

      const phiCaptured: PhiSummary = {
        phiPatientId,
        anonPatientId,
        anonStudyUid: this.store.getAnonUid(getTagValue(dict, "0020000D") || "") || "",
        anonSeriesUid: this.store.getAnonUid(getTagValue(dict, "0020000E") || "") || "",
        anonSopInstanceUid: this.store.getAnonUid(sopInstanceUid) || "",
        anonAccessionNumber,
      };

      return {
        success: true,
        anonDataset: outputBuffer,
        phiCaptured,
      };
    } catch (e: any) {
      // Rollback: remove the instance UID from lookup
      this.store.removeUid(sopInstanceUid);
      return {
        success: false,
        error: `Anonymization failed: ${e.message}`,
      };
    }
  }

  /**
   * Anonymize a DICOM file. Node/Bun only.
   */
  async anonymizeFile(
    inputPath: string,
    outputPath: string
  ): Promise<AnonymizeResult> {
    const fs = await import("fs");
    const path = await import("path");

    const inputBytes = fs.readFileSync(inputPath);
    const result = this.anonymize(inputBytes, inputPath);

    if (result.success && result.anonDataset) {
      const dir = path.dirname(outputPath);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(outputPath, Buffer.from(result.anonDataset));
    }

    return result;
  }

  /**
   * Remove all private tags (odd group numbers) from the dataset.
   */
  private _removePrivateTags(dict: DcmDict): void {
    for (const tag of Object.keys(dict)) {
      if (tag.length >= 4) {
        const group = parseInt(tag.substring(0, 4), 16);
        if (group % 2 !== 0) {
          delete dict[tag];
        }
      }
    }
  }

  /**
   * Add de-identification metadata tags.
   */
  private _addDeidentificationMetadata(dict: DcmDict): void {
    // PatientIdentityRemoved (0012,0062)
    setTagValue(dict, "00120062", "CS", "YES");

    // DeidentificationMethod (0012,0063)
    setTagValue(dict, "00120063", "LO", DEIDENTIFICATION_METHOD);

    // DeidentificationMethodCodeSequence (0012,0064)
    const seqItems = DEIDENTIFICATION_METHODS.map(([code, meaning]) => ({
      "00080100": { vr: "SH", Value: [code] },
      "00080102": { vr: "SH", Value: ["DCM"] },
      "00080104": { vr: "LO", Value: [meaning] },
    }));

    dict["00120064"] = { vr: "SQ", Value: seqItems };
  }

  /**
   * Add private RSNA block with siteId and projectName.
   */
  private _addPrivateBlock(dict: DcmDict): void {
    // Private creator block at (0013,0010)
    setTagValue(dict, "00130010", "LO", PRIVATE_BLOCK_NAME);
    // Site ID at (0013,1001)
    setTagValue(dict, "00131001", "SH", this.config.siteId);
    // Project name at (0013,1003)
    setTagValue(dict, "00131003", "SH", this.config.projectName || "");
  }
}
