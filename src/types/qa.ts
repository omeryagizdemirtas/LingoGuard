export type SegmentationMode = 'auto' | 'line';

export type Severity = 'critical' | 'warning' | 'suggestion';

export type IssueEngine = 'deterministic' | 'ai';

export type IssueCategory =
  | 'missing_translation'
  | 'number_date_mismatch'
  | 'length_anomaly'
  | 'glossary_violation'
  | 'tag_mismatch'
  | 'subtitle_limit'
  | 'source_to_target_inconsistency'
  | 'target_to_source_inconsistency'
  | 'mistranslation'
  | 'register_inconsistency'
  | 'unnatural_phrasing';

export type ImportedFileFormat = 'docx' | 'srt' | 'json' | 'xliff';

export interface SegmentMeta {
  // DOCX metadata
  paragraphIndex?: number;
  docxTags?: Record<string, string>; // tagId ("1") -> serialized <w:rPr> XML
  // SRT metadata
  srtIndex?: number;
  startTime?: string;
  endTime?: string;
  durationSec?: number;
  // JSON metadata
  keyPath?: string;
  // XLIFF metadata
  unitId?: string;
  xliffVersion?: '1.2' | '2.0';
}

export interface ImportedFileInfo {
  format: ImportedFileFormat;
  fileName: string;
  // Original file payload for lossless round-trip export:
  // - docx: base64 ZIP string (or in-memory asset key)
  // - json: original formatted JSON string
  // - xliff: original XML string
  // - srt: optional original raw text
  originalPayload?: string;
  docxAssetKey?: string;
}

export interface ConflictingSegmentPreview {
  segmentId: string;
  segmentIndex: number;
  source: string;
  target: string;
}

export interface Segment {
  id: string;
  index: number; // 1-based display index
  lineGroup: number; // Tracks original paragraph/line grouping for clean text reconstruction
  source: string;
  target: string;
  meta?: SegmentMeta;
}

export interface GlossaryTerm {
  id: string;
  source: string;
  target: string;
  lineNumber: number;
}

export interface GlossaryInvalidLine {
  lineNumber: number;
  text: string;
}

export interface GlossaryParseResult {
  terms: GlossaryTerm[];
  invalidLines: GlossaryInvalidLine[];
}

export interface QaIssue {
  id: string;
  segmentId: string;
  segmentIndex: number;
  engine: IssueEngine;
  category: IssueCategory;
  categoryLabel: string;
  severity: Severity;
  title: string;
  description: string;
  suggestedFix?: string;
  applyButtonLabel?: string;
  conflictingSegments?: ConflictingSegmentPreview[];
  applied?: boolean;
}

export interface GeminiSettings {
  apiKey: string;
  model: string;
}

export interface Project {
  id: string;
  name: string;
  sourceText: string;
  targetText: string;
  glossaryText: string;
  segmentationMode: SegmentationMode;
  confirmedSegmentIds: Record<string, boolean>;
  importedFile?: ImportedFileInfo;
  structuredSegments?: Segment[];
  updatedAt: number;
}

export interface TmEntry {
  id: number;
  source_text: string;
  target_text: string;
  project_name: string;
  created_at: number;
  updated_at: number;
}

export interface TmMatch extends TmEntry {
  score: number;
}

export interface TmUpsertInput {
  source_text: string;
  target_text: string;
  project_name: string;
}

export const CATEGORY_LABELS: Record<IssueCategory, string> = {
  missing_translation: 'Eksik Çeviri',
  number_date_mismatch: 'Sayı / Tarih Uyuşmazlığı',
  length_anomaly: 'Uzunluk Anomalisi',
  glossary_violation: 'Terimce İhlali',
  tag_mismatch: 'Etiket (Tag) Uyuşmazlığı',
  subtitle_limit: 'Altyazı Kısıtı (CPS / Satır)',
  source_to_target_inconsistency: 'Kaynak → Hedef Tutarsızlığı',
  target_to_source_inconsistency: 'Hedef → Kaynak Tutarsızlığı',
  mistranslation: 'Anlam Kayması',
  register_inconsistency: 'Üslup / Register Tutarsızlığı',
  unnatural_phrasing: 'Çeviri Kokusu',
};

export const SEVERITY_LABELS: Record<Severity, string> = {
  critical: 'Kritik',
  warning: 'Uyarı',
  suggestion: 'Öneri',
};
