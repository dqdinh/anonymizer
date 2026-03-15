/**
 * Core types for the RSNA DICOM Anonymizer TypeScript library.
 */

// --- Configuration Types ---

export interface AnonymizerConfig {
  siteId: string;
  uidRoot: string;
  projectName?: string;
  rules: AnonymizationRuleSet;
  removePixelPhi?: boolean;
}

export type TagOperation =
  | "keep"
  | "empty"
  | "uid"
  | "hashdate"
  | "ptid"
  | "acc"
  | { round: number };

/** Map from 8-char hex tag (e.g. "00080018") to operation. Tags not in this map are removed. */
export type AnonymizationRuleSet = Map<string, TagOperation>;

// --- Result Types ---

export interface AnonymizeResult {
  success: boolean;
  error?: string;
  anonDataset?: ArrayBuffer;
  phiCaptured?: PhiSummary;
}

export interface PhiSummary {
  phiPatientId: string;
  anonPatientId: string;
  anonStudyUid: string;
  anonSeriesUid: string;
  anonSopInstanceUid: string;
  anonAccessionNumber?: string;
}

// --- PHI Store Types ---

export interface PhiPatient {
  patientId: string;
  anonPatientId: string;
  patientName?: string;
  sex?: string;
  dob?: string;
  ethnicGroup?: string;
  studies: Map<string, PhiStudy>;
}

export interface PhiStudy {
  studyUid: string;
  anonStudyUid: string;
  source: string;
  studyDate: string;
  anonDateDelta: number;
  accessionNumber?: string;
  anonAccessionNumber?: string;
  description?: string;
  series: Map<string, PhiSeries>;
}

export interface PhiSeries {
  seriesUid: string;
  anonSeriesUid: string;
  modality?: string;
  description?: string;
  instances: Map<string, PhiInstance>;
}

export interface PhiInstance {
  sopInstanceUid: string;
  anonSopInstanceUid: string;
}

// --- Pixel PHI Types ---

export interface PixelPhiOptions {
  languages?: string[];
  confidenceThreshold?: number;
}

// --- JSON Config Schema ---

export interface AnonymizationConfigJson {
  version: number;
  description?: string;
  rules: Array<{
    tag: string;
    name: string;
    op: string;
  }>;
}

// --- dcmjs Dataset Types (minimal typing for the parts we use) ---

export interface DcmElement {
  vr: string;
  Value?: any[];
}

export type DcmDict = Record<string, DcmElement>;

export interface DicomDict {
  meta: DcmDict;
  dict: DcmDict;
}
