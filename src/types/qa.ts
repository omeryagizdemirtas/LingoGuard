export type SegmentationMode = 'auto' | 'line';

export type SettingsTab = 'qa-editor' | 'ai-api';

export type Severity = 'critical' | 'warning' | 'suggestion';

export type IssueEngine = 'deterministic' | 'ai';

export type LanguageCode = 'EN' | 'TR' | 'JA' | 'DE' | 'FR' | 'ES';

export interface LanguageOption {
  code: LanguageCode;
  label: string;
  iso: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: 'EN', label: 'İngilizce (EN)', iso: 'en-US' },
  { code: 'TR', label: 'Türkçe (TR)', iso: 'tr-TR' },
  { code: 'JA', label: 'Japonca (JA)', iso: 'ja-JP' },
  { code: 'DE', label: 'Almanca (DE)', iso: 'de-DE' },
  { code: 'FR', label: 'Fransızca (FR)', iso: 'fr-FR' },
  { code: 'ES', label: 'İspanyolca (ES)', iso: 'es-ES' },
];

export type TermDomain =
  | 'Genel'
  | 'Hukuk'
  | 'Teknik'
  | 'Oyun'
  | 'Akademik'
  | 'Tıp';

export const TERM_DOMAINS: TermDomain[] = [
  'Genel',
  'Hukuk',
  'Teknik',
  'Oyun',
  'Akademik',
  'Tıp',
];

export type CurrencyCode = 'TRY' | 'USD' | 'EUR';

export type IssueCategory =
  | 'missing_translation'
  | 'number_date_mismatch'
  | 'length_anomaly'
  | 'glossary_violation'
  | 'forbidden_term'
  | 'tag_mismatch'
  | 'subtitle_limit'
  | 'source_to_target_inconsistency'
  | 'target_to_source_inconsistency'
  | 'mistranslation'
  | 'register_inconsistency'
  | 'unnatural_phrasing';

export type ImportedFileFormat = 'docx' | 'srt' | 'json' | 'xliff';

export interface SegmentMeta {
  // v1.1.0 Faz 3 — Structural round-trip grouping for split & merged segments
  exportGroupId?: string;
  joinWithPrev?: ' ' | '\n';
  // DOCX metadata
  paragraphIndex?: number;
  consumedParagraphIndices?: number[];
  docxTags?: Record<string, string>; // tagId ("1") -> serialized <w:rPr> XML
  // SRT metadata
  srtIndex?: number;
  startTime?: string;
  endTime?: string;
  durationSec?: number;
  // JSON metadata
  keyPath?: string;
  jsonPath?: Array<string | number>;
  // XLIFF metadata
  unitId?: string;
  xliffVersion?: '1.2' | '2.0';
  xliffOrderIndex?: number;
  // PO / key-based unit metadata (structural boundary protection)
  poMsgId?: string;
  poContext?: string;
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
  // v1.1.0 — optional for backward compatibility with older saved projects
  locked?: boolean;
  comment?: string;
}

export interface GlossaryTerm {
  id: string;
  source: string;
  target: string;
  domain: TermDomain;
  note?: string;
  forbidden?: boolean;
  lineNumber?: number;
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
  enabled: boolean;
}

export interface QaEditorSettings {
  minLengthRatioPct: number; // default 45 (%)
  maxLengthRatioPct: number; // default 185 (%)
  maxSubtitleCps: number; // default 20
  maxSubtitleLineLength: number; // default 42
  checkNumbersAndDates: boolean;
  checkLengthAnomaly: boolean;
  checkGlossary: boolean;
  checkTags: boolean;
  checkInconsistency: boolean;
  autoSaveToTmOnConfirm: boolean;
  // v1.1.0 — Auto-Propagation of confirmed translations to repeated source segments
  autoPropagation: boolean;
  autoPropagationOverwriteConfirmed: boolean;
  autoPropagationConfirm: boolean;
  // v1.1.0 Faz 2 — Inline AutoSuggest
  autoSuggestEnabled: boolean;
}

export const DEFAULT_QA_EDITOR_SETTINGS: QaEditorSettings = {
  minLengthRatioPct: 45,
  maxLengthRatioPct: 185,
  maxSubtitleCps: 20,
  maxSubtitleLineLength: 42,
  checkNumbersAndDates: true,
  checkLengthAnomaly: true,
  checkGlossary: true,
  checkTags: true,
  checkInconsistency: true,
  autoSaveToTmOnConfirm: true,
  autoPropagation: true,
  autoPropagationOverwriteConfirmed: false,
  autoPropagationConfirm: false,
  autoSuggestEnabled: true,
};

export interface Project {
  id: string;
  name: string;
  sourceLang?: LanguageCode;
  targetLang?: LanguageCode;
  sourceText: string;
  targetText: string;
  glossaryText: string;
  glossaryEntries?: GlossaryTerm[];
  segmentationMode: SegmentationMode;
  confirmedSegmentIds: Record<string, boolean>;
  aiTranslatedSegmentIds?: Record<string, boolean>;
  // v1.1.0 — lock / comment maps for plain-text (derived) segments.
  // Structured (imported) projects store these inline on `structuredSegments`.
  lockedSegmentIds?: Record<string, boolean>;
  segmentComments?: Record<string, string>;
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
  forbidden_term: 'Yasaklı Terim Kullanımı',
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
