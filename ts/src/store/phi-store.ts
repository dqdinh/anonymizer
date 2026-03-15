/**
 * In-memory PHI (Protected Health Information) store.
 * Replaces SQLAlchemy ORM with nested Maps.
 *
 * Port of AnonymizerModel from model/anonymizer.py
 */

import type { DcmDict, PhiPatient, PhiStudy, PhiSeries, PhiInstance } from "../types.ts";
import { createAnonUid, hashAccessionNumber, createAccessionSalt } from "../core/hash.ts";

const MAX_PATIENTS = 1_000_000;
const DEFAULT_PHI_PATIENT_ID = "";
const DEFAULT_PHI_STUDY_DATE = "19000101";

function getTagValue(dict: DcmDict, tag: string): string | undefined {
  return dict[tag]?.Value?.[0] as string | undefined;
}

export class PhiStore {
  private patients: Map<string, PhiPatient> = new Map();
  private uidMap: Map<string, string> = new Map();
  private _siteId: string;
  private _uidPrefix: string;
  private _accessionSalt: Uint8Array;
  private _nextPatientIndex: number = 1;

  readonly defaultAnonPatientId: string;

  constructor(siteId: string, uidRoot: string) {
    if (!siteId) throw new Error("siteId cannot be empty");
    if (!uidRoot) throw new Error("uidRoot cannot be empty");

    this._siteId = siteId;
    this._uidPrefix = `${uidRoot.trim()}.${siteId}`;
    this._accessionSalt = createAccessionSalt(siteId, this._uidPrefix);
    this.defaultAnonPatientId = this._formatAnonPatientId(0);

    // Create default PHI record (for datasets with no/empty PatientID)
    this.patients.set(DEFAULT_PHI_PATIENT_ID, {
      patientId: DEFAULT_PHI_PATIENT_ID,
      anonPatientId: this.defaultAnonPatientId,
      studies: new Map(),
    });
  }

  get siteId(): string {
    return this._siteId;
  }

  get uidPrefix(): string {
    return this._uidPrefix;
  }

  private _formatAnonPatientId(index: number): string {
    const padLength = String(MAX_PATIENTS).length - 1; // 6
    return `${this._siteId}-${String(index).padStart(padLength, "0")}`;
  }

  getOrCreateAnonUid(phiUid: string): string {
    const existing = this.uidMap.get(phiUid);
    if (existing) return existing;

    const anonUid = createAnonUid(phiUid, this._uidPrefix);
    this.uidMap.set(phiUid, anonUid);
    return anonUid;
  }

  removeUid(phiUid: string): void {
    this.uidMap.delete(phiUid);
  }

  hasInstance(sopInstanceUid: string): boolean {
    for (const patient of this.patients.values()) {
      for (const study of patient.studies.values()) {
        for (const series of study.series.values()) {
          if (series.instances.has(sopInstanceUid)) return true;
        }
      }
    }
    return false;
  }

  /**
   * Capture PHI from a DICOM dataset dict.
   * Returns { phiPatientId, anonPatientId, anonAccessionNumber }.
   *
   * Port of AnonymizerModel.capture_phi
   */
  capturePhi(
    source: string,
    dict: DcmDict,
    dateDelta: number
  ): { phiPatientId: string; anonPatientId: string; anonAccessionNumber: string | undefined } {
    // Get or create PHI patient
    const phi = this._getOrCreatePhi(dict);

    // Get or create study
    const study = this._getOrCreateStudy(dict, phi, dateDelta, source);

    // Get or create series
    const series = this._getOrCreateSeries(dict, study);

    // Get or create instance
    this._getOrCreateInstance(dict, series);

    return {
      phiPatientId: phi.patientId,
      anonPatientId: phi.anonPatientId,
      anonAccessionNumber: study.anonAccessionNumber,
    };
  }

  private _getOrCreatePhi(dict: DcmDict): PhiPatient {
    const patientId = (getTagValue(dict, "00100020") || "").trim();

    const existing = this.patients.get(patientId);
    if (existing) return existing;

    const anonPatientId = this._formatAnonPatientId(this._nextPatientIndex++);

    const newPhi: PhiPatient = {
      patientId,
      anonPatientId,
      patientName: getTagValue(dict, "00100010"),
      sex: getTagValue(dict, "00100040"),
      dob: getTagValue(dict, "00100030"),
      ethnicGroup: getTagValue(dict, "00102160"),
      studies: new Map(),
    };

    this.patients.set(patientId, newPhi);
    return newPhi;
  }

  private _getOrCreateStudy(
    dict: DcmDict,
    phi: PhiPatient,
    dateDelta: number,
    source: string
  ): PhiStudy {
    const studyUid = getTagValue(dict, "0020000D")!;

    const existing = phi.studies.get(studyUid);
    if (existing) return existing;

    const phiAccNo = getTagValue(dict, "00080050")?.trim();
    const anonAccNo =
      phiAccNo && phiAccNo !== ""
        ? hashAccessionNumber(phiAccNo, this._accessionSalt)
        : undefined;

    const newStudy: PhiStudy = {
      studyUid,
      anonStudyUid: this.getOrCreateAnonUid(studyUid),
      source,
      studyDate: getTagValue(dict, "00080020") || DEFAULT_PHI_STUDY_DATE,
      anonDateDelta: dateDelta,
      accessionNumber: phiAccNo,
      anonAccessionNumber: anonAccNo,
      description: getTagValue(dict, "00081030"),
      series: new Map(),
    };

    phi.studies.set(studyUid, newStudy);
    return newStudy;
  }

  private _getOrCreateSeries(dict: DcmDict, study: PhiStudy): PhiSeries {
    const seriesUid = getTagValue(dict, "0020000E")!;

    const existing = study.series.get(seriesUid);
    if (existing) return existing;

    const newSeries: PhiSeries = {
      seriesUid,
      anonSeriesUid: this.getOrCreateAnonUid(seriesUid),
      modality: getTagValue(dict, "00080060"),
      description: getTagValue(dict, "0008103E"),
      instances: new Map(),
    };

    study.series.set(seriesUid, newSeries);
    return newSeries;
  }

  private _getOrCreateInstance(dict: DcmDict, series: PhiSeries): PhiInstance {
    const sopInstanceUid = getTagValue(dict, "00080018")!;

    const existing = series.instances.get(sopInstanceUid);
    if (existing) return existing;

    const newInstance: PhiInstance = {
      sopInstanceUid,
      anonSopInstanceUid: this.getOrCreateAnonUid(sopInstanceUid),
    };

    series.instances.set(sopInstanceUid, newInstance);
    return newInstance;
  }

  // --- Serialization ---

  serialize(): string {
    const data = {
      siteId: this._siteId,
      uidPrefix: this._uidPrefix,
      nextPatientIndex: this._nextPatientIndex,
      patients: Array.from(this.patients.entries()).map(([key, p]) => ({
        key,
        ...p,
        studies: Array.from(p.studies.entries()).map(([sk, s]) => ({
          key: sk,
          ...s,
          series: Array.from(s.series.entries()).map(([srk, sr]) => ({
            key: srk,
            ...sr,
            instances: Array.from(sr.instances.entries()).map(([ik, inst]) => ({
              key: ik,
              ...inst,
            })),
          })),
        })),
      })),
      uidMap: Array.from(this.uidMap.entries()),
    };
    return JSON.stringify(data);
  }

  static deserialize(json: string): PhiStore {
    const data = JSON.parse(json);
    // Extract uidRoot from uidPrefix by removing ".{siteId}" suffix
    const uidRoot = data.uidPrefix.substring(
      0,
      data.uidPrefix.length - data.siteId.length - 1
    );
    const store = new PhiStore(data.siteId, uidRoot);

    // Override internal state
    store._uidPrefix = data.uidPrefix;
    store._accessionSalt = createAccessionSalt(data.siteId, data.uidPrefix);
    store._nextPatientIndex = data.nextPatientIndex;
    store.patients.clear();
    store.uidMap.clear();

    for (const p of data.patients) {
      const patient: PhiPatient = {
        patientId: p.patientId,
        anonPatientId: p.anonPatientId,
        patientName: p.patientName,
        sex: p.sex,
        dob: p.dob,
        ethnicGroup: p.ethnicGroup,
        studies: new Map(),
      };

      for (const s of p.studies) {
        const study: PhiStudy = {
          studyUid: s.studyUid,
          anonStudyUid: s.anonStudyUid,
          source: s.source,
          studyDate: s.studyDate,
          anonDateDelta: s.anonDateDelta,
          accessionNumber: s.accessionNumber,
          anonAccessionNumber: s.anonAccessionNumber,
          description: s.description,
          series: new Map(),
        };

        for (const sr of s.series) {
          const series: PhiSeries = {
            seriesUid: sr.seriesUid,
            anonSeriesUid: sr.anonSeriesUid,
            modality: sr.modality,
            description: sr.description,
            instances: new Map(),
          };

          for (const inst of sr.instances) {
            series.instances.set(inst.key, {
              sopInstanceUid: inst.sopInstanceUid,
              anonSopInstanceUid: inst.anonSopInstanceUid,
            });
          }

          study.series.set(sr.key, series);
        }

        patient.studies.set(s.key, study);
      }

      store.patients.set(p.key, patient);
    }

    for (const [phiUid, anonUid] of data.uidMap) {
      store.uidMap.set(phiUid, anonUid);
    }

    return store;
  }

  // --- Query methods ---

  getPatientCount(): number {
    return this.patients.size - 1; // exclude default patient
  }

  getAnonPatientId(phiPatientId: string): string | undefined {
    return this.patients.get(phiPatientId)?.anonPatientId;
  }

  getAnonUid(phiUid: string): string | undefined {
    return this.uidMap.get(phiUid);
  }
}
