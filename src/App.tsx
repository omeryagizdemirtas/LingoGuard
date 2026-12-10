import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Info,
  ShieldAlert,
  Undo2,
  Upload,
} from 'lucide-react';
import { AnalysisView } from './components/AnalysisView';
import { GlossaryPanel } from './components/GlossaryPanel';
import { Header } from './components/Header';
import { ImportExportView } from './components/ImportExportView';
import { ProgressBar } from './components/ProgressBar';
import { ProjectTabs } from './components/ProjectTabs';
import { QaReportPanel } from './components/QaReportPanel';
import { SettingsView } from './components/SettingsView';
import { Sidebar, type NavSection } from './components/Sidebar';
import { SideBySideEditor } from './components/SideBySideEditor';
import { TmManagerView } from './components/TmManagerView';
import { TmPanel } from './components/TmPanel';
import { useEventCallback } from './hooks/useEventCallback';
import {
  SAMPLE_GLOSSARY,
  SAMPLE_GLOSSARY_ENTRIES,
  SAMPLE_SOURCE_TEXT,
  SAMPLE_TARGET_TEXT,
} from './data/sampleData';
import { runDeterministicQa } from './engine/deterministicQa';
import { preTranslateSegmentWithContext } from './engine/geminiPreTranslate';
import { runGeminiQa } from './engine/geminiQa';
import {
  bulkUpsertTmEntries,
  deleteTmEntry,
  getTmCount,
  isTauriRuntime,
  listAllTmEntries,
  searchTmConcordance,
  searchTmFuzzy,
  upsertTmEntry,
} from './services/tmService';
import {
  DEFAULT_QA_EDITOR_SETTINGS,
  LANGUAGE_OPTIONS,
  type GeminiSettings,
  type GlossaryTerm,
  type LanguageCode,
  type Project,
  type QaEditorSettings,
  type QaIssue,
  type Segment,
  type SegmentationMode,
  type SettingsTab,
  type TmEntry,
  type TmMatch,
} from './types/qa';
import {
  copyTargetToClipboard,
  downloadQaReportAsCsv,
  downloadQaReportAsMarkdown,
  downloadTargetAsTxt,
} from './utils/exportUtils';
import {
  exportOriginalFormat,
  importTranslationFile,
} from './utils/fileFormats';
import {
  resolveProjectGlossary,
  serializeGlossaryToText,
} from './utils/glossary';
import { downloadMqmHtmlReport } from './utils/mqmUtils';
import {
  deleteDocxBinaryBuffer,
  deleteProjectFromStorage,
  loadAllProjectsFromStorage,
  loadProjectsSyncFallback,
  saveProjectsOrderToStorage,
  saveProjectsToLocalStorage,
  saveProjectToStorage,
} from './utils/projectStorage';
import {
  buildSegments,
  reconstructSourceText,
  reconstructTargetText,
} from './utils/segmenter';
import {
  commitSplitOrMergeToProject,
  mergeSegments,
  splitSegmentAt,
} from './utils/segmentSplitMerge';
import {
  exportGlossaryAsCsv,
  exportGlossaryAsTbx,
  parseGlossaryCsv,
  parseGlossaryTbx,
} from './utils/tbxUtils';
import { downloadTmxFile, parseTmxXml } from './utils/tmxUtils';

const STORAGE_KEYS = {
  apiKey: 'lingoguard_gemini_api_key',
  model: 'lingoguard_gemini_model',
  aiEnabled: 'lingoguard_gemini_enabled',
  qaEditorSettings: 'lingoguard_qa_editor_settings',
};

type RightPanelTab = 'qa' | 'tm';

interface ProjectQaState {
  issues: QaIssue[];
  hasRunQa: boolean;
  aiError: string | null;
}

const EMPTY_QA_STATE: ProjectQaState = {
  issues: [],
  hasRunQa: false,
  aiError: null,
};

/**
 * Writes an updated segment list back into the project, keeping
 * structured (imported) and plain-text projects in sync.
 */
function applySegmentsToProject(p: Project, updated: Segment[]): Project {
  if (p.importedFile) {
    return {
      ...p,
      structuredSegments: updated,
      sourceText: updated.map((s) => s.source).join('\n'),
      targetText: updated.map((s) => s.target).join('\n'),
    };
  }
  if (Array.isArray(p.structuredSegments)) {
    return {
      ...p,
      structuredSegments: updated,
      sourceText: reconstructSourceText(updated),
      targetText: reconstructTargetText(updated),
    };
  }
  return { ...p, targetText: reconstructTargetText(updated) };
}

function getLangIso(code: LanguageCode): string {
  return LANGUAGE_OPTIONS.find((l) => l.code === code)?.iso ?? 'en-US';
}

function createProject(
  name: string,
  glossaryText = '',
  glossaryEntries?: GlossaryTerm[],
  sourceLang: LanguageCode = 'EN',
  targetLang: LanguageCode = 'TR'
): Project {
  const randomSuffix = Math.random().toString(36).slice(2, 7);
  return {
    id: `proj-${Date.now()}-${randomSuffix}`,
    name,
    sourceLang,
    targetLang,
    sourceText: '',
    targetText: '',
    glossaryText,
    glossaryEntries,
    segmentationMode: 'auto',
    confirmedSegmentIds: {},
    updatedAt: Date.now(),
  };
}

function loadInitialSettings(): GeminiSettings {
  try {
    const apiKey = localStorage.getItem(STORAGE_KEYS.apiKey) ?? '';
    const savedEnabled = localStorage.getItem(STORAGE_KEYS.aiEnabled);
    const enabled =
      savedEnabled !== null ? savedEnabled === 'true' : Boolean(apiKey.trim());
    return {
      apiKey,
      model: localStorage.getItem(STORAGE_KEYS.model) ?? 'gemini-2.5-flash',
      enabled,
    };
  } catch {
    return { apiKey: '', model: 'gemini-2.5-flash', enabled: false };
  }
}

function loadInitialQaEditorSettings(): QaEditorSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.qaEditorSettings);
    if (!raw) return DEFAULT_QA_EDITOR_SETTINGS;
    return {
      ...DEFAULT_QA_EDITOR_SETTINGS,
      ...(JSON.parse(raw) as Partial<QaEditorSettings>),
    };
  } catch {
    return DEFAULT_QA_EDITOR_SETTINGS;
  }
}

function getSelectedTextAnywhere(): string {
  const activeEl = document.activeElement;
  if (
    activeEl instanceof HTMLTextAreaElement ||
    activeEl instanceof HTMLInputElement
  ) {
    const start = activeEl.selectionStart ?? 0;
    const end = activeEl.selectionEnd ?? 0;
    if (end > start) {
      return activeEl.value.slice(start, end).trim();
    }
  }
  return window.getSelection()?.toString().trim() ?? '';
}

export default function App() {
  const initialState = useMemo(() => {
    if (isTauriRuntime()) {
      const placeholder = createProject('Proje 1');
      return {
        projects: [placeholder],
        activeProjectId: placeholder.id,
        migratedCount: 0,
      };
    }
    return loadProjectsSyncFallback(createProject);
  }, []);
  const [projects, setProjects] = useState<Project[]>(initialState.projects);
  const [activeProjectId, setActiveProjectId] = useState<string>(
    initialState.activeProjectId
  );
  const isProjectsHydratedRef = useRef(!isTauriRuntime());
  const dirtyProjectIdsRef = useRef<Set<string>>(new Set());
  const orderDirtyRef = useRef<boolean>(false);

  // Navigation & Collapsible Left Sidebar state
  const [activeSection, setActiveSection] = useState<NavSection>('editor');
  const [isSidebarExpanded, setIsSidebarExpanded] = useState(false);

  const [geminiSettings, setGeminiSettings] =
    useState<GeminiSettings>(loadInitialSettings);
  const [qaEditorSettings, setQaEditorSettings] = useState<QaEditorSettings>(
    loadInitialQaEditorSettings
  );
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('qa-editor');

  const [qaByProject, setQaByProject] = useState<
    Record<string, ProjectQaState>
  >({});
  const [isAiLoading, setIsAiLoading] = useState(false);

  // Context-Aware AI Pre-Translate state
  const [translatingSegmentId, setTranslatingSegmentId] = useState<
    string | null
  >(null);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const batchAbortRef = useRef<AbortController | null>(null);

  const [rightTab, setRightTab] = useState<RightPanelTab>('qa');
  const [highlightedSegmentId, setHighlightedSegmentId] = useState<
    string | null
  >(null);
  const [highlightToken, setHighlightToken] = useState(0);
  const [toastState, setToastState] = useState<{
    message: string;
    variant: 'success' | 'error' | 'info';
    action?: {
      label: string;
      onClick: () => void;
    };
  } | null>(null);

  // Per-project Undo history for Split & Merge structural operations
  const undoSnapshotsRef = useRef<
    Record<string, Array<{ project: Project; qa: ProjectQaState }>>
  >({});

  // Drag & Drop + File Picker state
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragDepthRef = useRef(0);
  const fileImportInputRef = useRef<HTMLInputElement | null>(null);

  // Translation Memory (TM) state
  const [tmCount, setTmCount] = useState(0);
  const [tmVersion, setTmVersion] = useState(0);
  const [fuzzyMatches, setFuzzyMatches] = useState<TmMatch[]>([]);
  const [isSearchingFuzzy, setIsSearchingFuzzy] = useState(false);
  const [concordanceQuery, setConcordanceQuery] = useState('');
  const [concordanceResults, setConcordanceResults] = useState<TmEntry[]>([]);
  const [isSearchingConcordance, setIsSearchingConcordance] = useState(false);
  const tmSearchInputRef = useRef<HTMLInputElement | null>(null);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId]
  );

  const sourceLang: LanguageCode = activeProject.sourceLang ?? 'EN';
  const targetLang: LanguageCode = activeProject.targetLang ?? 'TR';
  const activeQa = qaByProject[activeProject.id] ?? EMPTY_QA_STATE;

  const openQaCount = useMemo(
    () => activeQa.issues.filter((i) => !i.applied).length,
    [activeQa.issues]
  );

  const showToast = useCallback(
    (
      msg: string,
      variant: 'success' | 'error' | 'info' = 'success',
      action?: { label: string; onClick: () => void }
    ) => {
      setToastState({ message: msg, variant, action });
    },
    []
  );

  useEffect(() => {
    if (!toastState) return;
    const duration = toastState.action
      ? 6000
      : toastState.variant === 'error'
        ? 4500
        : 2800;
    const timer = setTimeout(() => setToastState(null), duration);
    return () => clearTimeout(timer);
  }, [toastState]);

  // Hydrate projects from Rust/SQLite on Tauri startup (including one-time localStorage migration)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let cancelled = false;
    void loadAllProjectsFromStorage(createProject)
      .then((loaded) => {
        if (cancelled) return;
        dirtyProjectIdsRef.current.clear();
        orderDirtyRef.current = false;
        setProjects(loaded.projects);
        setActiveProjectId(loaded.activeProjectId);
        isProjectsHydratedRef.current = true;
        if (loaded.migratedCount > 0) {
          showToast(
            `${loaded.migratedCount} proje yerel SQLite veritabanına taşındı.`,
            'info'
          );
        }
      })
      .catch((err) => {
        if (cancelled) return;
        isProjectsHydratedRef.current = true;
        showToast(
          err instanceof Error
            ? `Projeler veritabanından yüklenemedi: ${err.message}`
            : 'Projeler veritabanından yüklenemedi.',
          'error'
        );
      });
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  // Debounced auto-save: in Tauri saves ONLY dirty project(s) to SQLite; in web saves to localStorage with error toast
  const latestProjectsRef = useRef({ projects, activeProjectId });
  latestProjectsRef.current = { projects, activeProjectId };

  const flushPendingProjectSaves = useCallback(
    async (projs: Project[], activeId: string) => {
      if (!isProjectsHydratedRef.current) return;

      if (isTauriRuntime()) {
        const dirtyIds = Array.from(dirtyProjectIdsRef.current);
        const shouldSaveOrder = orderDirtyRef.current;
        if (dirtyIds.length === 0 && !shouldSaveOrder) return;

        dirtyProjectIdsRef.current.clear();
        orderDirtyRef.current = false;

        try {
          for (const id of dirtyIds) {
            const idx = projs.findIndex((p) => p.id === id);
            if (idx !== -1) {
              await saveProjectToStorage(projs[idx], idx);
            }
          }
          if (shouldSaveOrder) {
            await saveProjectsOrderToStorage(
              projs.map((p) => p.id),
              activeId
            );
          }
        } catch (err) {
          for (const id of dirtyIds) {
            dirtyProjectIdsRef.current.add(id);
          }
          if (shouldSaveOrder) orderDirtyRef.current = true;
          showToast(
            err instanceof Error
              ? `Proje kaydedilemedi: ${err.message}`
              : 'Proje veritabanına kaydedilemedi.',
            'error'
          );
        }
        return;
      }

      // Browser (web dev) fallback — surface quota/storage errors instead of swallowing them
      if (dirtyProjectIdsRef.current.size === 0 && !orderDirtyRef.current) {
        return;
      }
      dirtyProjectIdsRef.current.clear();
      orderDirtyRef.current = false;
      try {
        saveProjectsToLocalStorage(projs, activeId);
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'Proje yerel depolamaya kaydedilemedi.',
          'error'
        );
      }
    },
    [showToast]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      void flushPendingProjectSaves(projects, activeProjectId);
    }, 400);
    return () => clearTimeout(timer);
  }, [projects, activeProjectId, flushPendingProjectSaves]);

  useEffect(() => {
    const handleBeforeUnload = () => {
      void flushPendingProjectSaves(
        latestProjectsRef.current.projects,
        latestProjectsRef.current.activeProjectId
      );
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [flushPendingProjectSaves]);

  const updateActiveProject = useCallback(
    (updater: (proj: Project) => Project) => {
      dirtyProjectIdsRef.current.add(activeProject.id);
      setProjects((prev) =>
        prev.map((p) =>
          p.id === activeProject.id
            ? { ...updater(p), updatedAt: Date.now() }
            : p
        )
      );
    },
    [activeProject.id]
  );

  const updateActiveQa = useCallback(
    (updater: (state: ProjectQaState) => ProjectQaState) => {
      setQaByProject((prev) => ({
        ...prev,
        [activeProject.id]: updater(prev[activeProject.id] ?? EMPTY_QA_STATE),
      }));
    },
    [activeProject.id]
  );

  // Structural-sharing cache for derived (plain-text) segments: unchanged segments keep
  // their previous object identity so React.memo(SegmentRow) skips re-rendering them.
  const derivedSegmentCacheRef = useRef<Map<string, Segment>>(new Map());

  const segments = useMemo(() => {
    if (Array.isArray(activeProject.structuredSegments)) {
      return activeProject.structuredSegments;
    }
    const built = buildSegments(
      activeProject.sourceText,
      activeProject.targetText,
      activeProject.segmentationMode
    );
    const locks = activeProject.lockedSegmentIds ?? {};
    const comments = activeProject.segmentComments ?? {};
    const prevCache = derivedSegmentCacheRef.current;
    const nextCache = new Map<string, Segment>();

    const result = built.map((seg) => {
      const locked = locks[seg.id] ? true : undefined;
      const comment = comments[seg.id] ? comments[seg.id] : undefined;
      const prev = prevCache.get(seg.id);
      const reusable =
        prev !== undefined &&
        prev.index === seg.index &&
        prev.lineGroup === seg.lineGroup &&
        prev.source === seg.source &&
        prev.target === seg.target &&
        prev.locked === locked &&
        prev.comment === comment;
      const finalSeg: Segment = reusable
        ? prev
        : {
            ...seg,
            ...(locked ? { locked } : {}),
            ...(comment ? { comment } : {}),
          };
      nextCache.set(seg.id, finalSeg);
      return finalSeg;
    });

    derivedSegmentCacheRef.current = nextCache;
    return result;
  }, [
    activeProject.importedFile,
    activeProject.structuredSegments,
    activeProject.sourceText,
    activeProject.targetText,
    activeProject.segmentationMode,
    activeProject.lockedSegmentIds,
    activeProject.segmentComments,
  ]);

  const glossaryTerms = useMemo(
    () => resolveProjectGlossary(activeProject),
    [activeProject]
  );

  const setProjectGlossaryTerms = useCallback(
    (nextTerms: GlossaryTerm[]) => {
      updateActiveProject((p) => ({
        ...p,
        glossaryEntries: nextTerms,
        glossaryText: serializeGlossaryToText(nextTerms),
      }));
    },
    [updateActiveProject]
  );

  const activeSegment = useMemo(
    () => segments.find((s) => s.id === highlightedSegmentId) ?? null,
    [segments, highlightedSegmentId]
  );

  // Load total TM entry count
  useEffect(() => {
    let cancelled = false;
    void getTmCount()
      .then((count) => {
        if (!cancelled) setTmCount(count);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [tmVersion]);

  // Debounced Fuzzy TM search whenever active segment source or TM contents change
  useEffect(() => {
    const querySource = activeSegment?.source.trim() ?? '';
    if (!activeSegment || !querySource) {
      setFuzzyMatches([]);
      setIsSearchingFuzzy(false);
      return;
    }

    let cancelled = false;
    setIsSearchingFuzzy(true);

    const timer = setTimeout(() => {
      void searchTmFuzzy(querySource, 60, 10)
        .then((matches) => {
          if (!cancelled) {
            setFuzzyMatches(matches);
            setIsSearchingFuzzy(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setFuzzyMatches([]);
            setIsSearchingFuzzy(false);
          }
        });
    }, 75);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeSegment?.id, activeSegment?.source, tmVersion]);

  // Concordance TM search
  useEffect(() => {
    const trimmed = concordanceQuery.trim();
    if (!trimmed) {
      setConcordanceResults([]);
      setIsSearchingConcordance(false);
      return;
    }

    let cancelled = false;
    setIsSearchingConcordance(true);

    const timer = setTimeout(() => {
      void searchTmConcordance(trimmed, 50)
        .then((results) => {
          if (!cancelled) {
            setConcordanceResults(results);
            setIsSearchingConcordance(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setConcordanceResults([]);
            setIsSearchingConcordance(false);
          }
        });
    }, 100);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [concordanceQuery, tmVersion]);

  const saveSegmentToTm = useCallback(
    (segmentId: string) => {
      if (!qaEditorSettings.autoSaveToTmOnConfirm) return;
      const seg = segments.find((s) => s.id === segmentId);
      if (!seg || !seg.source.trim() || !seg.target.trim()) return;

      void upsertTmEntry(seg.source, seg.target, activeProject.name)
        .then(() => {
          setTmVersion((v) => v + 1);
        })
        .catch(() => {});
    },
    [segments, activeProject.name, qaEditorSettings.autoSaveToTmOnConfirm]
  );

  // Navigation helpers
  const handleSelectNavSection = useCallback((section: NavSection) => {
    if (section === 'settings') {
      setSettingsTab('qa-editor');
    }
    setActiveSection(section);
  }, []);

  const openSettingsAtTab = useCallback((tab: SettingsTab) => {
    setSettingsTab(tab);
    setActiveSection('settings');
  }, []);

  // Language pair handlers
  const handleSourceLangChange = useCallback(
    (lang: LanguageCode) => {
      updateActiveProject((p) => ({ ...p, sourceLang: lang }));
    },
    [updateActiveProject]
  );

  const handleTargetLangChange = useCallback(
    (lang: LanguageCode) => {
      updateActiveProject((p) => ({ ...p, targetLang: lang }));
    },
    [updateActiveProject]
  );

  const handleSwapLanguages = useCallback(() => {
    updateActiveProject((p) => ({
      ...p,
      sourceLang: p.targetLang ?? 'TR',
      targetLang: p.sourceLang ?? 'EN',
    }));
  }, [updateActiveProject]);

  // Termbase (MultiTerm) CRUD & CSV / TBX Import-Export
  const handleAddTerm = useCallback(
    (newTerm: Omit<GlossaryTerm, 'id'>) => {
      const entry: GlossaryTerm = {
        ...newTerm,
        id: `term-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      };
      setProjectGlossaryTerms([entry, ...glossaryTerms]);
      showToast(
        entry.forbidden
          ? `Yasaklı terim eklendi: "${entry.target}"`
          : `Terim eklendi: "${entry.source}" → "${entry.target}"`
      );
    },
    [glossaryTerms, setProjectGlossaryTerms, showToast]
  );

  const handleDeleteTerm = useCallback(
    (id: string) => {
      setProjectGlossaryTerms(glossaryTerms.filter((t) => t.id !== id));
    },
    [glossaryTerms, setProjectGlossaryTerms]
  );

  const handleToggleForbiddenTerm = useCallback(
    (id: string) => {
      setProjectGlossaryTerms(
        glossaryTerms.map((t) =>
          t.id === id ? { ...t, forbidden: !t.forbidden } : t
        )
      );
    },
    [glossaryTerms, setProjectGlossaryTerms]
  );

  const handleClearTerms = useCallback(() => {
    setProjectGlossaryTerms([]);
  }, [setProjectGlossaryTerms]);

  const handleBulkAddTerms = useCallback(
    (incoming: GlossaryTerm[]) => {
      setProjectGlossaryTerms([...incoming, ...glossaryTerms]);
      showToast(`${incoming.length} terim terimceye eklendi.`);
    },
    [glossaryTerms, setProjectGlossaryTerms, showToast]
  );

  const handleImportGlossaryCsv = useCallback(
    async (file: File) => {
      try {
        if (file.size === 0) {
          showToast('Yüklenen CSV dosyası boş (0 bayt).', 'error');
          return;
        }
        const text = await file.text();
        const parsed = parseGlossaryCsv(text);
        if (parsed.length === 0) {
          showToast(
            'CSV dosyasında geçerli kaynak/hedef terim çifti bulunamadı.',
            'error'
          );
          return;
        }
        setProjectGlossaryTerms([...parsed, ...glossaryTerms]);
        showToast(`${parsed.length} terim CSV dosyasından içe aktarıldı.`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'CSV terimce dosyası okunamadı.',
          'error'
        );
      }
    },
    [glossaryTerms, setProjectGlossaryTerms, showToast]
  );

  const handleExportGlossaryCsv = useCallback(async () => {
    try {
      const res = await exportGlossaryAsCsv(activeProject.name, glossaryTerms);
      if (res.saved) {
        showToast(`${glossaryTerms.length} terim (.csv) olarak dışa aktarıldı.`);
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'CSV terimce dışa aktarma başarısız oldu.',
        'error'
      );
    }
  }, [activeProject.name, glossaryTerms, showToast]);

  const handleImportGlossaryTbx = useCallback(
    async (file: File) => {
      try {
        if (file.size === 0) {
          showToast('Yüklenen TBX dosyası boş (0 bayt).', 'error');
          return;
        }
        const text = await file.text();
        const parsed = parseGlossaryTbx(text, getLangIso(sourceLang));
        if (parsed.length === 0) {
          showToast(
            'TBX dosyasında geçerli <termEntry> veya <conceptEntry> kaydı bulunamadı.',
            'error'
          );
          return;
        }
        setProjectGlossaryTerms([...parsed, ...glossaryTerms]);
        showToast(`${parsed.length} terim TBX dosyasından içe aktarıldı.`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'TBX dosyası içe aktarılamadı.',
          'error'
        );
      }
    },
    [sourceLang, glossaryTerms, setProjectGlossaryTerms, showToast]
  );

  const handleExportGlossaryTbx = useCallback(async () => {
    try {
      const res = await exportGlossaryAsTbx(
        activeProject.name,
        glossaryTerms,
        getLangIso(sourceLang),
        getLangIso(targetLang)
      );
      if (res.saved) {
        showToast(`${glossaryTerms.length} terim (.tbx) olarak dışa aktarıldı.`);
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'TBX terimce dışa aktarma başarısız oldu.',
        'error'
      );
    }
  }, [activeProject.name, glossaryTerms, sourceLang, targetLang, showToast]);

  // Import .docx / .srt / .json / .xliff / .xlf -> auto-switches to Editor
  const handleImportTranslationFile = useCallback(
    async (file: File) => {
      try {
        const payload = await importTranslationFile(file);
        const currentIsEmpty =
          !activeProject.importedFile &&
          activeProject.sourceText.trim().length === 0 &&
          activeProject.targetText.trim().length === 0;

        if (currentIsEmpty) {
          updateActiveProject((p) => ({
            ...p,
            name: payload.projectName,
            sourceText: payload.sourceText,
            targetText: payload.targetText,
            importedFile: payload.importedFile,
            structuredSegments: payload.segments,
            confirmedSegmentIds: {},
            aiTranslatedSegmentIds: {},
            lockedSegmentIds: {},
            segmentComments: {},
          }));
          updateActiveQa(() => EMPTY_QA_STATE);
        } else {
          const newProj: Project = {
            ...createProject(
              payload.projectName,
              activeProject.glossaryText,
              glossaryTerms,
              sourceLang,
              targetLang
            ),
            sourceText: payload.sourceText,
            targetText: payload.targetText,
            importedFile: payload.importedFile,
            structuredSegments: payload.segments,
          };
          dirtyProjectIdsRef.current.add(newProj.id);
          orderDirtyRef.current = true;
          setProjects((prev) => [...prev, newProj]);
          setActiveProjectId(newProj.id);
        }

        setHighlightedSegmentId(payload.segments[0]?.id ?? null);
        setActiveSection('editor');
        showToast(
          `"${payload.projectName}" içe aktarıldı (${payload.segments.length} segment).`
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Dosya içe aktarılamadı.',
          'error'
        );
      }
    },
    [
      activeProject.importedFile,
      activeProject.sourceText,
      activeProject.targetText,
      activeProject.glossaryText,
      glossaryTerms,
      sourceLang,
      targetLang,
      updateActiveProject,
      updateActiveQa,
      showToast,
    ]
  );

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handleImportTranslationFile(file);
    }
    e.target.value = '';
  };

  // Drag & Drop handlers
  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.types.includes('Files')) {
      dragDepthRef.current++;
      setIsDraggingFile(true);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.types.includes('Files')) {
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingFile(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFile(false);

    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleImportTranslationFile(file);
    }
  };

  // Project Tabs actions
  const handleSelectProject = useCallback((projectId: string) => {
    orderDirtyRef.current = true;
    setActiveProjectId(projectId);
    setHighlightedSegmentId(null);
  }, []);

  const handleCreateProject = useCallback(() => {
    const nextNum = projects.length + 1;
    const newProj = createProject(
      `Yeni Proje ${nextNum}`,
      '',
      [],
      sourceLang,
      targetLang
    );
    dirtyProjectIdsRef.current.add(newProj.id);
    orderDirtyRef.current = true;
    setProjects((prev) => [...prev, newProj]);
    setActiveProjectId(newProj.id);
    setHighlightedSegmentId(null);
  }, [projects.length, sourceLang, targetLang]);

  const handleRenameProject = useCallback(
    (projectId: string, newName: string) => {
      dirtyProjectIdsRef.current.add(projectId);
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? { ...p, name: newName, updatedAt: Date.now() }
            : p
        )
      );
    },
    []
  );

  const handleDeleteProject = useCallback(
    (projectId: string) => {
      const targetProj = latestProjectsRef.current.projects.find(
        (p) => p.id === projectId
      );
      if (targetProj?.importedFile?.docxAssetKey) {
        deleteDocxBinaryBuffer(targetProj.importedFile.docxAssetKey);
      }

      dirtyProjectIdsRef.current.delete(projectId);
      orderDirtyRef.current = true;

      void deleteProjectFromStorage(projectId).catch((err) => {
        showToast(
          err instanceof Error
            ? `Proje veritabanından silinemedi: ${err.message}`
            : 'Proje veritabanından silinemedi.',
          'error'
        );
      });

      setProjects((prev) => {
        if (prev.length === 1) {
          const fresh = createProject('Proje 1');
          dirtyProjectIdsRef.current.add(fresh.id);
          setActiveProjectId(fresh.id);
          return [fresh];
        }
        const idx = prev.findIndex((p) => p.id === projectId);
        const remaining = prev.filter((p) => p.id !== projectId);
        if (projectId === activeProjectId) {
          const fallback = remaining[Math.max(0, idx - 1)] ?? remaining[0];
          setActiveProjectId(fallback.id);
        }
        return remaining;
      });
      setQaByProject((prev) => {
        const next = { ...prev };
        delete next[projectId];
        return next;
      });
      setHighlightedSegmentId(null);
    },
    [activeProjectId, showToast]
  );

  const handleSaveSettings = useCallback((next: GeminiSettings) => {
    setGeminiSettings(next);
    try {
      if (next.apiKey) {
        localStorage.setItem(STORAGE_KEYS.apiKey, next.apiKey);
      } else {
        localStorage.removeItem(STORAGE_KEYS.apiKey);
      }
      localStorage.setItem(STORAGE_KEYS.model, next.model);
      localStorage.setItem(STORAGE_KEYS.aiEnabled, String(next.enabled));
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSaveQaEditorSettings = useCallback((next: QaEditorSettings) => {
    setQaEditorSettings(next);
    try {
      localStorage.setItem(STORAGE_KEYS.qaEditorSettings, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleGeminiButtonClick = useCallback(() => {
    if (!geminiSettings.apiKey.trim()) {
      openSettingsAtTab('ai-api');
      return;
    }
    const nextEnabled = !geminiSettings.enabled;
    handleSaveSettings({ ...geminiSettings, enabled: nextEnabled });
    showToast(
      nextEnabled
        ? 'Gemini AI denetimi açıldı.'
        : 'Gemini AI denetimi kapatıldı.'
    );
  }, [geminiSettings, openSettingsAtTab, handleSaveSettings, showToast]);

  const handleRunQa = useCallback(async () => {
    if (segments.length === 0) return;

    setActiveSection('editor');
    setRightTab('qa');
    const projectIdAtStart = activeProject.id;
    const deterministicIssues = runDeterministicQa(
      segments,
      glossaryTerms,
      qaEditorSettings
    );

    setQaByProject((prev) => ({
      ...prev,
      [projectIdAtStart]: {
        issues: deterministicIssues,
        hasRunQa: true,
        aiError: null,
      },
    }));

    if (geminiSettings.apiKey.trim() && geminiSettings.enabled) {
      setIsAiLoading(true);
      try {
        const aiIssues = await runGeminiQa(
          segments,
          glossaryTerms,
          geminiSettings,
          sourceLang,
          targetLang
        );
        setQaByProject((prev) => ({
          ...prev,
          [projectIdAtStart]: {
            issues: [...deterministicIssues, ...aiIssues],
            hasRunQa: true,
            aiError: null,
          },
        }));
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Yapay zekâ denetimi sırasında beklenmeyen bir hata oluştu.';
        setQaByProject((prev) => ({
          ...prev,
          [projectIdAtStart]: {
            issues: deterministicIssues,
            hasRunQa: true,
            aiError: message,
          },
        }));
      } finally {
        setIsAiLoading(false);
      }
    }
  }, [
    activeProject.id,
    segments,
    glossaryTerms,
    qaEditorSettings,
    geminiSettings,
    sourceLang,
    targetLang,
  ]);

  // Stable identity (useEventCallback) so memoized rows are not invalidated on every keystroke.
  const handleSegmentTargetChange = useEventCallback(
    (segmentId: string, newTarget: string) => {
      const current = segments.find((s) => s.id === segmentId);
      if (!current || current.locked) return; // locked segments are read-only

      const updatedSegments = segments.map((seg) =>
        seg.id === segmentId ? { ...seg, target: newTarget } : seg
      );
      updateActiveProject((p) => applySegmentsToProject(p, updatedSegments));
    }
  );

  const handleBulkUpdateTargets = useEventCallback(
    (updates: Record<string, string>) => {
      const updatedSegments = segments.map((seg) =>
        updates[seg.id] !== undefined && !seg.locked
          ? { ...seg, target: updates[seg.id] }
          : seg
      );
      updateActiveProject((p) => applySegmentsToProject(p, updatedSegments));
    }
  );

  const applyAiTranslatedTarget = useCallback(
    (segmentId: string, translatedText: string, baseSegments: Segment[]) => {
      const updatedSegments = baseSegments.map((seg) =>
        seg.id === segmentId ? { ...seg, target: translatedText } : seg
      );
      updateActiveProject((p) => {
        const nextConfirmed = { ...p.confirmedSegmentIds };
        delete nextConfirmed[segmentId]; // AI pre-translations remain draft for human review
        const nextAiMap = {
          ...(p.aiTranslatedSegmentIds ?? {}),
          [segmentId]: true,
        };
        return {
          ...applySegmentsToProject(p, updatedSegments),
          confirmedSegmentIds: nextConfirmed,
          aiTranslatedSegmentIds: nextAiMap,
        };
      });
      return updatedSegments;
    },
    [updateActiveProject]
  );

  const handlePreTranslateSegment = useCallback(
    async (segmentId: string) => {
      if (!geminiSettings.apiKey.trim()) {
        showToast(
          'AI Ön Çeviri için Ayarlar → AI & API sekmesinden Gemini API anahtarı ekleyin.',
          'error'
        );
        return;
      }

      const idx = segments.findIndex((s) => s.id === segmentId);
      if (idx === -1) return;
      if (segments[idx].locked) {
        showToast(
          `Segment #${segments[idx].index} kilitli — AI Ön Çeviri uygulanmadı.`,
          'info'
        );
        return;
      }

      setTranslatingSegmentId(segmentId);
      try {
        const translated = await preTranslateSegmentWithContext({
          segments,
          segmentIndexInList: idx,
          glossaryTerms,
          settings: geminiSettings,
          sourceLang,
          targetLang,
        });
        if (translated) {
          applyAiTranslatedTarget(segmentId, translated, segments);
          showToast(
            `Segment #${segments[idx].index} AI ile ön çevrildi (inceleme bekliyor).`
          );
        }
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'AI ön çeviri sırasında hata oluştu.',
          'error'
        );
      } finally {
        setTranslatingSegmentId(null);
      }
    },
    [
      geminiSettings,
      segments,
      glossaryTerms,
      sourceLang,
      targetLang,
      applyAiTranslatedTarget,
      showToast,
    ]
  );

  // Stable per-row wrapper (avoids re-creating an inline arrow on every App render)
  const handlePreTranslateSegmentStable = useEventCallback(
    (segmentId: string) => {
      void handlePreTranslateSegment(segmentId);
    }
  );

  const handleCancelBatchPreTranslate = useCallback(() => {
    batchAbortRef.current?.abort();
  }, []);

  const handlePreTranslateEmptySegments = useCallback(async () => {
    if (!geminiSettings.apiKey.trim()) {
      showToast(
        'Toplu AI Ön Çeviri için Ayarlar → AI & API sekmesinden Gemini API anahtarı ekleyin.',
        'error'
      );
      return;
    }

    const emptyIndices = segments
      .map((s, idx) =>
        !s.locked &&
        s.source.trim().length > 0 &&
        s.target.trim().length === 0
          ? idx
          : -1
      )
      .filter((idx) => idx !== -1);

    if (emptyIndices.length === 0) {
      showToast('Ön çevrilecek boş segment bulunamadı.', 'info');
      return;
    }

    const controller = new AbortController();
    batchAbortRef.current = controller;
    setBatchProgress({ current: 0, total: emptyIndices.length });

    let workingSegments = [...segments];
    let completed = 0;
    let skipped = 0;

    try {
      for (let i = 0; i < emptyIndices.length; i++) {
        if (controller.signal.aborted) break;
        const segIdx = emptyIndices[i];
        const seg = workingSegments[segIdx];
        setBatchProgress({ current: i + 1, total: emptyIndices.length });
        setTranslatingSegmentId(seg.id);

        try {
          const translated = await preTranslateSegmentWithContext({
            segments: workingSegments,
            segmentIndexInList: segIdx,
            glossaryTerms,
            settings: geminiSettings,
            sourceLang,
            targetLang,
            signal: controller.signal,
          });

          if (translated) {
            workingSegments = applyAiTranslatedTarget(
              seg.id,
              translated,
              workingSegments
            );
            completed++;
          } else {
            skipped++;
          }
        } catch (segErr) {
          if (segErr instanceof DOMException && segErr.name === 'AbortError') {
            throw segErr;
          }
          const msg = segErr instanceof Error ? segErr.message : '';
          // Recover from single-segment malformed JSON / empty content errors without aborting the entire batch
          const isRecoverableParseError =
            msg.includes('JSON') ||
            msg.includes('boş içerik') ||
            msg.includes('çeviri metni üretmedi') ||
            msg.includes('güvenlik');
          if (isRecoverableParseError) {
            skipped++;
          } else {
            throw segErr;
          }
        }

        // Gentle throttle between sequential calls to avoid rate-limit spikes
        if (i < emptyIndices.length - 1 && !controller.signal.aborted) {
          await new Promise((r) => setTimeout(r, 250));
        }
      }

      if (controller.signal.aborted) {
        showToast(
          `Toplu ön çeviri iptal edildi (${completed} segment çevrildi).`,
          'info'
        );
      } else if (skipped > 0) {
        showToast(
          `${completed} segment AI ile ön çevrildi, ${skipped} segment yanıt hatası nedeniyle atlandı.`,
          completed > 0 ? 'info' : 'error'
        );
      } else {
        showToast(
          `${completed} boş segment bağlamlı AI ile ön çevrildi (Taslak/AI).`
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        showToast(
          `Toplu ön çeviri iptal edildi (${completed} segment çevrildi).`,
          'info'
        );
      } else {
        const baseMsg =
          err instanceof Error
            ? err.message
            : 'Toplu ön çeviri sırasında hata oluştu.';
        const suffix =
          completed > 0 ? ` (Tamamlanan ${completed} segment korundu.)` : '';
        showToast(`${baseMsg}${suffix}`, 'error');
      }
    } finally {
      setTranslatingSegmentId(null);
      setBatchProgress(null);
      batchAbortRef.current = null;
    }
  }, [
    geminiSettings,
    segments,
    glossaryTerms,
    sourceLang,
    targetLang,
    applyAiTranslatedTarget,
    showToast,
  ]);

  const handleApplyTmTarget = useCallback(
    (targetText: string, label?: string) => {
      if (!activeSegment) return;
      if (activeSegment.locked) {
        showToast(
          `Segment #${activeSegment.index} kilitli — TM çevirisi uygulanmadı.`,
          'info'
        );
        return;
      }
      handleSegmentTargetChange(activeSegment.id, targetText);
      showToast(
        label
          ? `${label} Segment #${activeSegment.index} içine uygulandı.`
          : `TM çevirisi Segment #${activeSegment.index} içine uygulandı.`
      );
    },
    [activeSegment, handleSegmentTargetChange, showToast]
  );

  // Global keyboard shortcuts:
  // - Ctrl+B: Toggle Collapsible Left Sidebar
  // - Ctrl+Shift+Enter: Run QA
  // - F3: Concordance Search in TM
  // - Ctrl+1/2/3: Apply top 3 Fuzzy TM matches
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'b'
      ) {
        e.preventDefault();
        setIsSidebarExpanded((prev) => !prev);
        return;
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        e.key === 'Enter' &&
        segments.length > 0
      ) {
        e.preventDefault();
        void handleRunQa();
        return;
      }

      if (e.key === 'F3') {
        e.preventDefault();
        const selected = getSelectedTextAnywhere();
        setActiveSection('editor');
        setRightTab('tm');
        if (selected) {
          setConcordanceQuery(selected);
        }
        requestAnimationFrame(() => {
          tmSearchInputRef.current?.focus();
          if (!selected) {
            tmSearchInputRef.current?.select();
          }
        });
        return;
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        (e.key === '1' || e.key === '2' || e.key === '3')
      ) {
        const matchIdx = Number(e.key) - 1;
        const match = fuzzyMatches[matchIdx];
        if (activeSegment && match) {
          e.preventDefault();
          handleApplyTmTarget(
            match.target_text,
            `%${match.score} TM (Ctrl+${e.key})`
          );
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleRunQa,
    segments.length,
    fuzzyMatches,
    activeSegment,
    handleApplyTmTarget,
  ]);

  /**
   * Confirms a segment and (optionally) auto-propagates its translation to every
   * other unlocked segment with the exact same trimmed source text.
   */
  const confirmSegmentWithPropagation = useEventCallback(
    (segmentId: string) => {
      const seg = segments.find((s) => s.id === segmentId);
      if (!seg) return;

      const confirmedMap = activeProject.confirmedSegmentIds;
      const sourceKey = seg.source.trim();
      const translation = seg.target;
      const propagateConfirm = qaEditorSettings.autoPropagationConfirm;
      const propagatedIds = new Set<string>();

      if (
        qaEditorSettings.autoPropagation &&
        sourceKey.length > 0 &&
        translation.trim().length > 0
      ) {
        for (const other of segments) {
          if (other.id === seg.id || other.locked) continue;
          if (other.source.trim() !== sourceKey) continue;

          const isConfirmed = Boolean(confirmedMap[other.id]);
          const isEmpty = other.target.trim().length === 0;
          if (
            !qaEditorSettings.autoPropagationOverwriteConfirmed &&
            isConfirmed &&
            !isEmpty
          ) {
            continue; // protect already-confirmed repetitions
          }
          // Skip no-op updates so untouched rows keep their identity (React.memo)
          if (other.target === translation && (!propagateConfirm || isConfirmed)) {
            continue;
          }
          propagatedIds.add(other.id);
        }
      }

      const updatedSegments =
        propagatedIds.size > 0
          ? segments.map((s) =>
              propagatedIds.has(s.id) ? { ...s, target: translation } : s
            )
          : null;

      updateActiveProject((p) => {
        const nextConfirmed = { ...p.confirmedSegmentIds, [segmentId]: true };
        if (!updatedSegments) {
          return { ...p, confirmedSegmentIds: nextConfirmed };
        }
        const nextAiMap = { ...(p.aiTranslatedSegmentIds ?? {}) };
        for (const id of propagatedIds) {
          delete nextAiMap[id]; // propagated text is a human-confirmed translation
          if (propagateConfirm) {
            nextConfirmed[id] = true;
          } else {
            delete nextConfirmed[id]; // keep as draft for review
          }
        }
        return {
          ...applySegmentsToProject(p, updatedSegments),
          confirmedSegmentIds: nextConfirmed,
          aiTranslatedSegmentIds: nextAiMap,
        };
      });

      saveSegmentToTm(segmentId);

      if (propagatedIds.size > 0) {
        showToast(
          `${propagatedIds.size} tekrar eden segmente otomatik uygulandı${
            propagateConfirm ? ' (onaylandı)' : ' (taslak)'
          }.`,
          'info'
        );
      }
    }
  );

  const handleToggleConfirmSegment = useEventCallback((segmentId: string) => {
    if (activeProject.confirmedSegmentIds[segmentId]) {
      updateActiveProject((p) => {
        const nextMap = { ...p.confirmedSegmentIds };
        delete nextMap[segmentId];
        return { ...p, confirmedSegmentIds: nextMap };
      });
      return;
    }
    confirmSegmentWithPropagation(segmentId);
  });

  const handleConfirmSegment = useEventCallback((segmentId: string) => {
    confirmSegmentWithPropagation(segmentId);
  });

  // Segment Lock / Unlock (structured projects: inline on segment; plain text: project map)
  const handleToggleLockSegment = useEventCallback((segmentId: string) => {
    const seg = segments.find((s) => s.id === segmentId);
    if (!seg) return;
    const nextLocked = !seg.locked;

    updateActiveProject((p) => {
      const nextLocks = { ...(p.lockedSegmentIds ?? {}) };
      if (nextLocked) nextLocks[segmentId] = true;
      else delete nextLocks[segmentId];

      if (Array.isArray(p.structuredSegments)) {
        return {
          ...p,
          ...(!p.importedFile ? { lockedSegmentIds: nextLocks } : {}),
          structuredSegments: p.structuredSegments.map((s) => {
            if (s.id !== segmentId) return s;
            const next: Segment = { ...s };
            if (nextLocked) next.locked = true;
            else delete next.locked;
            return next;
          }),
        };
      }
      return { ...p, lockedSegmentIds: nextLocks };
    });

    showToast(
      nextLocked
        ? `Segment #${seg.index} kilitlendi (salt-okunur).`
        : `Segment #${seg.index} kilidi açıldı.`,
      'info'
    );
  });

  // Segment Comments / Notes
  const handleSetSegmentComment = useEventCallback(
    (segmentId: string, comment: string) => {
      const seg = segments.find((s) => s.id === segmentId);
      if (!seg) return;
      const trimmed = comment.trim();

      updateActiveProject((p) => {
        const nextComments = { ...(p.segmentComments ?? {}) };
        if (trimmed) nextComments[segmentId] = trimmed;
        else delete nextComments[segmentId];

        if (Array.isArray(p.structuredSegments)) {
          return {
            ...p,
            ...(!p.importedFile ? { segmentComments: nextComments } : {}),
            structuredSegments: p.structuredSegments.map((s) => {
              if (s.id !== segmentId) return s;
              const next: Segment = { ...s };
              if (trimmed) next.comment = trimmed;
              else delete next.comment;
              return next;
            }),
          };
        }
        return { ...p, segmentComments: nextComments };
      });

      showToast(
        trimmed
          ? `Segment #${seg.index} notu kaydedildi.`
          : `Segment #${seg.index} notu silindi.`,
        trimmed ? 'success' : 'info'
      );
    }
  );

  // Refresh/clean stale QA findings when segment boundaries/indices change via Split or Merge
  const syncQaAfterStructuralChange = useCallback(
    (nextSegments: Segment[], affectedSegmentIds: Set<string>) => {
      updateActiveQa((prevQa) => {
        if (!prevQa.hasRunQa) return prevQa;
        const freshDet = runDeterministicQa(
          nextSegments,
          glossaryTerms,
          qaEditorSettings
        );
        const indexById = new Map<string, number>();
        for (const s of nextSegments) {
          indexById.set(s.id, s.index);
        }
        const survivingAiIssues = prevQa.issues
          .filter(
            (issue) =>
              issue.engine === 'ai' &&
              !affectedSegmentIds.has(issue.segmentId) &&
              indexById.has(issue.segmentId)
          )
          .map((issue) => ({
            ...issue,
            segmentIndex: indexById.get(issue.segmentId)!,
          }));

        return {
          ...prevQa,
          issues: [...freshDet, ...survivingAiIssues],
        };
      });
    },
    [updateActiveQa, glossaryTerms, qaEditorSettings]
  );

  const pushSplitMergeUndoSnapshot = useCallback(
    (projectSnapshot: Project, qaSnapshot: ProjectQaState) => {
      const stack = undoSnapshotsRef.current[projectSnapshot.id] ?? [];
      undoSnapshotsRef.current[projectSnapshot.id] = [
        ...stack.slice(-19),
        { project: projectSnapshot, qa: qaSnapshot },
      ];
    },
    []
  );

  const handleUndoSplitMerge = useEventCallback((projectId: string) => {
    const stack = undoSnapshotsRef.current[projectId];
    if (!stack || stack.length === 0) return;
    const snapshot = stack[stack.length - 1];
    undoSnapshotsRef.current[projectId] = stack.slice(0, -1);

    dirtyProjectIdsRef.current.add(projectId);
    setProjects((prev) =>
      prev.map((p) =>
        p.id === projectId
          ? { ...snapshot.project, updatedAt: Date.now() }
          : p
      )
    );
    setQaByProject((prev) => ({
      ...prev,
      [projectId]: snapshot.qa,
    }));
    showToast('Bölme / birleştirme işlemi geri alındı.', 'info');
  });

  // Segment Split (Faz 3)
  const handleSplitSegment = useEventCallback(
    (
      segmentId: string,
      sourceSplitPos: number,
      targetSplitPos?: number
    ) => {
      const idx = segments.findIndex((s) => s.id === segmentId);
      if (idx === -1) return;
      const originalSeg = segments[idx];

      try {
        const nextSegments = splitSegmentAt(
          segments,
          idx,
          sourceSplitPos,
          targetSplitPos
        );
        const part1 = nextSegments[idx];
        const part2 = nextSegments[idx + 1];
        const projId = activeProject.id;

        pushSplitMergeUndoSnapshot(activeProject, activeQa);
        updateActiveProject((p) =>
          commitSplitOrMergeToProject(p, nextSegments, [part1.id, part2.id])
        );
        syncQaAfterStructuralChange(
          nextSegments,
          new Set([originalSeg.id, part1.id, part2.id])
        );
        setHighlightedSegmentId(part1.id);

        showToast(
          `Segment #${originalSeg.index} iki parçaya bölündü (#${part1.index} ve #${part2.index}).`,
          'success',
          {
            label: 'Geri Al',
            onClick: () => handleUndoSplitMerge(projId),
          }
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Segment bölünemedi.',
          'error'
        );
      }
    }
  );

  // Segment Merge with Next (Faz 3)
  const handleMergeSegmentWithNext = useEventCallback((segmentId: string) => {
    const idx = segments.findIndex((s) => s.id === segmentId);
    if (idx === -1 || idx >= segments.length - 1) return;
    const segA = segments[idx];
    const segB = segments[idx + 1];

    try {
      const nextSegments = mergeSegments(
        segments,
        idx,
        activeProject.importedFile
      );
      const merged = nextSegments[idx];
      const projId = activeProject.id;

      pushSplitMergeUndoSnapshot(activeProject, activeQa);
      updateActiveProject((p) =>
        commitSplitOrMergeToProject(p, nextSegments, [merged.id], [segB.id])
      );
      syncQaAfterStructuralChange(
        nextSegments,
        new Set([segA.id, segB.id, merged.id])
      );
      setHighlightedSegmentId(merged.id);

      showToast(
        `Segment #${segA.index} ve #${segB.index} birleştirildi.`,
        'success',
        {
          label: 'Geri Al',
          onClick: () => handleUndoSplitMerge(projId),
        }
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Segmentler birleştirilemedi.',
        'error'
      );
    }
  });

  // Clear target texts + status of every UNLOCKED segment (sources are preserved)
  const handleClearTargets = useEventCallback(() => {
    const clearIds = new Set<string>();
    let lockedCount = 0;
    const aiMap = activeProject.aiTranslatedSegmentIds ?? {};
    for (const s of segments) {
      if (s.locked) {
        lockedCount++;
        continue;
      }
      if (
        s.target.length > 0 ||
        activeProject.confirmedSegmentIds[s.id] ||
        aiMap[s.id]
      ) {
        clearIds.add(s.id);
      }
    }

    if (clearIds.size === 0) {
      showToast('Temizlenecek hedef metin bulunamadı.', 'info');
      return;
    }

    const updatedSegments = segments.map((s) =>
      clearIds.has(s.id) && s.target.length > 0 ? { ...s, target: '' } : s
    );

    updateActiveProject((p) => {
      const nextConfirmed = { ...p.confirmedSegmentIds };
      const nextAiMap = { ...(p.aiTranslatedSegmentIds ?? {}) };
      for (const id of clearIds) {
        delete nextConfirmed[id];
        delete nextAiMap[id];
      }
      return {
        ...applySegmentsToProject(p, updatedSegments),
        confirmedSegmentIds: nextConfirmed,
        aiTranslatedSegmentIds: nextAiMap,
      };
    });
    updateActiveQa(() => EMPTY_QA_STATE);

    showToast(
      `${clearIds.size} segmentin hedef metni temizlendi${
        lockedCount > 0 ? ` (${lockedCount} kilitli segment korundu)` : ''
      }.`
    );
  });

  const handleDeleteTmEntry = useCallback(
    async (id: number) => {
      try {
        await deleteTmEntry(id);
        setTmVersion((v) => v + 1);
        showToast('TM kaydı silindi.');
      } catch {
        showToast('TM kaydı silinemedi.', 'error');
      }
    },
    [showToast]
  );

  const handleImportTmxFile = useCallback(
    async (file: File) => {
      try {
        if (file.size === 0) {
          showToast('Yüklenen TMX dosyası boş (0 bayt).', 'error');
          return;
        }
        const text = await file.text();
        const parsed = parseTmxXml(text, activeProject.name);
        if (parsed.length === 0) {
          showToast(
            'TMX dosyasında geçerli iki dilli çeviri birimi (<tu>/<tuv>) bulunamadı.',
            'error'
          );
          return;
        }
        const importedCount = await bulkUpsertTmEntries(parsed);
        setTmVersion((v) => v + 1);
        showToast(`${importedCount} segment TMX dosyasından içe aktarıldı.`);
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'TMX dosyası içe aktarılamadı.',
          'error'
        );
      }
    },
    [activeProject.name, showToast]
  );

  const handleExportTmx = useCallback(async () => {
    try {
      const allEntries = await listAllTmEntries();
      if (allEntries.length === 0) {
        showToast('Dışa aktarılacak TM kaydı yok.', 'info');
        return;
      }
      const res = await downloadTmxFile(
        allEntries,
        getLangIso(sourceLang),
        getLangIso(targetLang)
      );
      if (res.saved) {
        showToast(
          `${allEntries.length} TM kaydı (${sourceLang}→${targetLang} .tmx) olarak dışa aktarıldı.`
        );
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'TMX dışa aktarma sırasında hata oluştu.',
        'error'
      );
    }
  }, [sourceLang, targetLang, showToast]);

  const handleFocusSegment = useCallback((segmentId: string) => {
    setHighlightedSegmentId(segmentId);
    setHighlightToken((t) => t + 1);
  }, []);

  const handleSelectIssue = useCallback(
    (issue: QaIssue) => {
      handleFocusSegment(issue.segmentId);
    },
    [handleFocusSegment]
  );

  const handleApplyFix = useCallback(
    (issue: QaIssue, customFix?: string) => {
      const fixText = customFix ?? issue.suggestedFix;
      if (!fixText) return;
      const targetSeg = segments.find((s) => s.id === issue.segmentId);
      if (targetSeg?.locked) {
        showToast(
          `Segment #${targetSeg.index} kilitli — düzeltme uygulanmadı. Önce kilidi açın.`,
          'info'
        );
        return;
      }

      const updatedSegments = segments.map((seg) =>
        seg.id === issue.segmentId ? { ...seg, target: fixText } : seg
      );

      updateActiveProject((p) => applySegmentsToProject(p, updatedSegments));

      setHighlightedSegmentId(issue.segmentId);
      setHighlightToken((t) => t + 1);

      const refreshedDet = runDeterministicQa(
        updatedSegments,
        glossaryTerms,
        qaEditorSettings
      );

      updateActiveQa((state) => ({
        ...state,
        issues: state.issues.map((item) => {
          if (item.id === issue.id) {
            return { ...item, applied: true };
          }

          if (!item.applied && item.engine === 'deterministic') {
            if (
              item.category === 'source_to_target_inconsistency' ||
              item.category === 'target_to_source_inconsistency'
            ) {
              const stillExists = refreshedDet.find(
                (r) =>
                  r.segmentId === item.segmentId && r.category === item.category
              );
              if (!stillExists) {
                return { ...item, applied: true };
              }
              return {
                ...item,
                title: stillExists.title,
                description: stillExists.description,
                suggestedFix: stillExists.suggestedFix,
                conflictingSegments: stillExists.conflictingSegments,
              };
            }

            if (item.segmentId === issue.segmentId) {
              const matchingRefreshed = refreshedDet.find(
                (r) =>
                  r.segmentId === item.segmentId &&
                  r.category === item.category &&
                  r.title === item.title
              );
              if (matchingRefreshed) {
                return {
                  ...item,
                  description: matchingRefreshed.description,
                  suggestedFix: matchingRefreshed.suggestedFix,
                };
              }
            }
          }
          return item;
        }),
      }));
    },
    [
      segments,
      activeProject.importedFile,
      glossaryTerms,
      qaEditorSettings,
      updateActiveProject,
      updateActiveQa,
      showToast,
    ]
  );

  // Loading sample automatically switches to Editor
  const handleLoadSample = useCallback(() => {
    updateActiveProject((p) => ({
      ...p,
      sourceLang: 'EN',
      targetLang: 'TR',
      importedFile: undefined,
      structuredSegments: undefined,
      sourceText: SAMPLE_SOURCE_TEXT,
      targetText: SAMPLE_TARGET_TEXT,
      glossaryText: SAMPLE_GLOSSARY,
      glossaryEntries: SAMPLE_GLOSSARY_ENTRIES,
      confirmedSegmentIds: {},
      aiTranslatedSegmentIds: {},
      lockedSegmentIds: {},
      segmentComments: {},
    }));
    updateActiveQa(() => EMPTY_QA_STATE);
    setHighlightedSegmentId(null);
    setActiveSection('editor');
    showToast('Örnek İngilizce–Türkçe proje yüklendi.');
  }, [updateActiveProject, updateActiveQa, showToast]);

  const handleClearAll = useCallback(() => {
    updateActiveProject((p) => ({
      ...p,
      importedFile: undefined,
      structuredSegments: undefined,
      sourceText: '',
      targetText: '',
      confirmedSegmentIds: {},
      aiTranslatedSegmentIds: {},
      lockedSegmentIds: {},
      segmentComments: {},
    }));
    updateActiveQa(() => EMPTY_QA_STATE);
    setHighlightedSegmentId(null);
    showToast('Aktif proje metinleri temizlendi.');
  }, [updateActiveProject, updateActiveQa, showToast]);

  // Export handlers
  const handleCopyTarget = useCallback(async () => {
    try {
      await copyTargetToClipboard(activeProject.targetText);
      showToast('Hedef çeviri panoya kopyalandı.');
    } catch {
      showToast('Panoya kopyalama başarısız oldu.', 'error');
    }
  }, [activeProject.targetText, showToast]);

  const handleDownloadOriginalFormat = useCallback(async () => {
    try {
      const res = await exportOriginalFormat(activeProject, segments);
      if (res.saved) {
        showToast(
          `Orijinal formatında (.${activeProject.importedFile?.format}) dışa aktarıldı.`
        );
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Orijinal formatta dışa aktarma başarısız oldu.',
        'error'
      );
    }
  }, [activeProject, segments, showToast]);

  const handleDownloadTxt = useCallback(async () => {
    try {
      const res = await downloadTargetAsTxt(
        activeProject.name,
        activeProject.targetText
      );
      if (res.saved) {
        showToast('Hedef çeviri (.txt) kaydedildi.');
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Metin (.txt) dışa aktarma başarısız oldu.',
        'error'
      );
    }
  }, [activeProject.name, activeProject.targetText, showToast]);

  const handleDownloadMarkdown = useCallback(async () => {
    try {
      const res = await downloadQaReportAsMarkdown(
        activeProject,
        segments,
        activeQa.issues
      );
      if (res.saved) {
        showToast('QA raporu (.md) kaydedildi.');
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'QA raporu (.md) dışa aktarılamadı.',
        'error'
      );
    }
  }, [activeProject, segments, activeQa.issues, showToast]);

  const handleDownloadCsv = useCallback(async () => {
    try {
      const res = await downloadQaReportAsCsv(
        activeProject.name,
        activeQa.issues
      );
      if (res.saved) {
        showToast('QA raporu (.csv) kaydedildi.');
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'QA raporu (.csv) dışa aktarılamadı.',
        'error'
      );
    }
  }, [activeProject.name, activeQa.issues, showToast]);

  const handleExportMqmHtml = useCallback(async () => {
    try {
      const res = await downloadMqmHtmlReport(
        activeProject,
        segments,
        activeQa.issues,
        sourceLang,
        targetLang
      );
      if (res.saved) {
        showToast(
          'MQM QA Sertifikası (.html) kaydedildi — açıp PDF olarak yazdırabilirsiniz.'
        );
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'MQM QA Sertifikası dışa aktarılamadı.',
        'error'
      );
    }
  }, [
    activeProject,
    segments,
    activeQa.issues,
    sourceLang,
    targetLang,
    showToast,
  ]);

  const hasContent =
    segments.length > 0 ||
    activeProject.sourceText.trim().length > 0 ||
    activeProject.targetText.trim().length > 0;
  const hasTargetText =
    activeProject.targetText.trim().length > 0 ||
    segments.some((s) => s.target.trim().length > 0);

  return (
    <div
      className="relative min-h-screen bg-[#0B0F19] text-slate-100"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Hidden File Input for .docx, .srt, .json, .xliff, .xlf */}
      <input
        ref={fileImportInputRef}
        type="file"
        accept=".docx,.srt,.json,.xliff,.xlf"
        onChange={handleFileInputChange}
        className="hidden"
        aria-label="Çeviri dosyası içe aktar"
      />

      {/* Full-Window Drag & Drop Overlay */}
      {isDraggingFile && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-indigo-950/70 p-6 backdrop-blur-sm">
          <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-cyan-400 bg-[#0B0F19]/95 px-8 py-10 text-center shadow-2xl">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-cyan-500/20 text-cyan-300">
              <Upload className="h-7 w-7" />
            </div>
            <p className="text-base font-semibold text-white">
              Dosyayı buraya bırakın
            </p>
            <p className="text-xs leading-relaxed text-slate-300">
              Desteklenen formatlar:{' '}
              <span className="font-mono text-cyan-300">
                .docx, .srt, .json, .xliff, .xlf
              </span>
            </p>
          </div>
        </div>
      )}

      {/* Simplified Top Bar */}
      <Header
        sourceLang={sourceLang}
        targetLang={targetLang}
        onSourceLangChange={handleSourceLangChange}
        onTargetLangChange={handleTargetLangChange}
        onSwapLanguages={handleSwapLanguages}
        hasApiKey={Boolean(geminiSettings.apiKey.trim())}
        isAiEnabled={geminiSettings.enabled}
        isChecking={isAiLoading}
        hasContent={hasContent}
        hasTargetText={hasTargetText}
        hasQaReport={activeQa.hasRunQa}
        importedFormat={activeProject.importedFile?.format}
        onRunQa={() => void handleRunQa()}
        onGeminiButtonClick={handleGeminiButtonClick}
        onCopyTarget={handleCopyTarget}
        onDownloadOriginalFormat={() => void handleDownloadOriginalFormat()}
        onDownloadTxt={() => void handleDownloadTxt()}
        onDownloadMarkdown={() => void handleDownloadMarkdown()}
        onDownloadCsv={() => void handleDownloadCsv()}
        onDownloadMqmHtml={() => void handleExportMqmHtml()}
      />

      {/* App Shell: Collapsible Left Sidebar + Workspace Column */}
      <div className="flex min-h-[calc(100vh-61px)]">
        <Sidebar
          activeSection={activeSection}
          onSelectSection={handleSelectNavSection}
          isExpanded={isSidebarExpanded}
          onToggleExpand={() => setIsSidebarExpanded((prev) => !prev)}
          glossaryCount={glossaryTerms.length}
          tmCount={tmCount}
          segmentCount={segments.length}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Multi-Project Tabs stay accessible across project views */}
          <ProjectTabs
            projects={projects}
            activeProjectId={activeProject.id}
            onSelectProject={handleSelectProject}
            onCreateProject={handleCreateProject}
            onRenameProject={handleRenameProject}
            onDeleteProject={handleDeleteProject}
          />

          {/* Main Active View Container */}
          <main className="mx-auto w-full max-w-[1600px] flex-1 space-y-3.5 px-4 py-4 sm:px-6">
            {activeSection === 'editor' && (
              <>
                <ProgressBar
                  segments={segments}
                  confirmedSegmentIds={activeProject.confirmedSegmentIds}
                />

                <div className="grid items-start gap-5 lg:grid-cols-12">
                  <div className="lg:col-span-8">
                    <SideBySideEditor
                      segmentationMode={activeProject.segmentationMode}
                      importedFile={activeProject.importedFile}
                      qaEditorSettings={qaEditorSettings}
                      segments={segments}
                      glossaryTerms={glossaryTerms}
                      confirmedSegmentIds={activeProject.confirmedSegmentIds}
                      aiTranslatedSegmentIds={
                        activeProject.aiTranslatedSegmentIds ?? {}
                      }
                      translatingSegmentId={translatingSegmentId}
                      batchProgress={batchProgress}
                      onPreTranslateSegment={handlePreTranslateSegmentStable}
                      onPreTranslateEmptySegments={() =>
                        void handlePreTranslateEmptySegments()
                      }
                      onCancelBatchPreTranslate={handleCancelBatchPreTranslate}
                      onToggleConfirmSegment={handleToggleConfirmSegment}
                      onConfirmSegment={handleConfirmSegment}
                      onSegmentTargetChange={handleSegmentTargetChange}
                      onBulkUpdateTargets={handleBulkUpdateTargets}
                      onToggleLockSegment={handleToggleLockSegment}
                      onSetSegmentComment={handleSetSegmentComment}
                      onSplitSegment={handleSplitSegment}
                      onMergeSegmentWithNext={handleMergeSegmentWithNext}
                      onClearTargets={handleClearTargets}
                      onResetProject={handleClearAll}
                      issues={activeQa.issues}
                      highlightedSegmentId={highlightedSegmentId}
                      highlightToken={highlightToken}
                      onSelectSegment={setHighlightedSegmentId}
                      onLoadSample={handleLoadSample}
                      onTriggerFileImport={() =>
                        fileImportInputRef.current?.click()
                      }
                      onOpenImportView={() => setActiveSection('import-export')}
                      onNotify={showToast}
                    />
                  </div>

                  {/* Sticky Right Tabbed Sidebar: Hata Raporu | Çeviri Belleği (TM) */}
                  <div className="lg:col-span-4">
                    <aside className="flex flex-col overflow-hidden rounded-xl border border-slate-800/90 bg-[#111827]/90 lg:sticky lg:top-[76px] lg:max-h-[calc(100vh-92px)]">
                      <div
                        className="grid grid-cols-2 border-b border-slate-800/90 bg-[#0D1322] p-1"
                        role="tablist"
                        aria-label="Sağ panel sekmeleri"
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={rightTab === 'qa'}
                          onClick={() => setRightTab('qa')}
                          className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
                            rightTab === 'qa'
                              ? 'bg-[#111827] text-slate-100 shadow-sm ring-1 ring-slate-700/80'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <ShieldAlert className="h-3.5 w-3.5 text-indigo-400" />
                          <span>Hata Raporu</span>
                          {activeQa.hasRunQa && (
                            <span className="rounded-full bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                              {openQaCount}
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          role="tab"
                          aria-selected={rightTab === 'tm'}
                          onClick={() => setRightTab('tm')}
                          className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
                            rightTab === 'tm'
                              ? 'bg-[#111827] text-slate-100 shadow-sm ring-1 ring-slate-700/80'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <Database className="h-3.5 w-3.5 text-emerald-400" />
                          <span>Çeviri Belleği (TM)</span>
                          {fuzzyMatches.length > 0 ? (
                            <span className="rounded-full bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                              {fuzzyMatches.length}
                            </span>
                          ) : (
                            <span className="rounded-full bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                              {tmCount}
                            </span>
                          )}
                        </button>
                      </div>

                      {rightTab === 'qa' ? (
                        <QaReportPanel
                          embedded
                          segments={segments}
                          issues={activeQa.issues}
                          hasRunQa={activeQa.hasRunQa}
                          isAiLoading={isAiLoading}
                          aiError={activeQa.aiError}
                          hasApiKey={Boolean(geminiSettings.apiKey.trim())}
                          isAiEnabled={geminiSettings.enabled}
                          highlightedSegmentId={highlightedSegmentId}
                          onSelectIssue={handleSelectIssue}
                          onFocusSegment={handleFocusSegment}
                          onApplyFix={handleApplyFix}
                          onExportMqmHtml={() => void handleExportMqmHtml()}
                          onOpenSettings={() => openSettingsAtTab('ai-api')}
                          onEnableAi={() => {
                            handleSaveSettings({
                              ...geminiSettings,
                              enabled: true,
                            });
                            showToast('Gemini AI denetimi açıldı.');
                          }}
                        />
                      ) : (
                        <TmPanel
                          tmCount={tmCount}
                          activeSegment={activeSegment}
                          fuzzyMatches={fuzzyMatches}
                          isSearchingFuzzy={isSearchingFuzzy}
                          concordanceQuery={concordanceQuery}
                          onConcordanceQueryChange={setConcordanceQuery}
                          concordanceResults={concordanceResults}
                          isSearchingConcordance={isSearchingConcordance}
                          onApplyTmTarget={handleApplyTmTarget}
                          onDeleteTmEntry={(id) => void handleDeleteTmEntry(id)}
                          onImportTmxFile={(file) =>
                            void handleImportTmxFile(file)
                          }
                          onExportTmx={() => void handleExportTmx()}
                          searchInputRef={tmSearchInputRef}
                        />
                      )}
                    </aside>
                  </div>
                </div>
              </>
            )}

            {activeSection === 'import-export' && (
              <ImportExportView
                sourceText={activeProject.sourceText}
                targetText={activeProject.targetText}
                onSourceChange={(val) =>
                  updateActiveProject((p) => ({
                    ...p,
                    sourceText: val,
                    ...(!p.importedFile ? { structuredSegments: undefined } : {}),
                  }))
                }
                onTargetChange={(val) =>
                  updateActiveProject((p) => ({
                    ...p,
                    targetText: val,
                    ...(!p.importedFile ? { structuredSegments: undefined } : {}),
                  }))
                }
                segmentationMode={activeProject.segmentationMode}
                onSegmentationModeChange={(mode: SegmentationMode) =>
                  updateActiveProject((p) => ({
                    ...p,
                    segmentationMode: mode,
                    ...(!p.importedFile ? { structuredSegments: undefined } : {}),
                  }))
                }
                importedFile={activeProject.importedFile}
                segmentCount={segments.length}
                hasTargetText={hasTargetText}
                hasQaReport={activeQa.hasRunQa}
                onTriggerFileImport={() => fileImportInputRef.current?.click()}
                onLoadSample={handleLoadSample}
                onClearAll={handleClearAll}
                onGoToEditor={() => setActiveSection('editor')}
                onCopyTarget={handleCopyTarget}
                onDownloadOriginalFormat={() =>
                  void handleDownloadOriginalFormat()
                }
                onDownloadTxt={() => void handleDownloadTxt()}
                onDownloadMarkdown={() => void handleDownloadMarkdown()}
                onDownloadCsv={() => void handleDownloadCsv()}
                onDownloadMqmHtml={() => void handleExportMqmHtml()}
              />
            )}

            {activeSection === 'glossary' && (
              <GlossaryPanel
                fullPage
                terms={glossaryTerms}
                onAddTerm={handleAddTerm}
                onDeleteTerm={handleDeleteTerm}
                onToggleForbidden={handleToggleForbiddenTerm}
                onClearTerms={handleClearTerms}
                onBulkAddTerms={handleBulkAddTerms}
                onImportCsv={(file) => void handleImportGlossaryCsv(file)}
                onExportCsv={() => void handleExportGlossaryCsv()}
                onImportTbx={(file) => void handleImportGlossaryTbx(file)}
                onExportTbx={() => void handleExportGlossaryTbx()}
              />
            )}

            {activeSection === 'tm' && (
              <TmManagerView
                tmVersion={tmVersion}
                onDeleteTmEntry={(id) => void handleDeleteTmEntry(id)}
                onImportTmxFile={(file) => void handleImportTmxFile(file)}
                onExportTmx={() => void handleExportTmx()}
              />
            )}

            {activeSection === 'analysis' && (
              <AnalysisView
                projectName={activeProject.name}
                sourceLang={sourceLang}
                targetLang={targetLang}
                segments={segments}
                tmVersion={tmVersion}
                onNotify={showToast}
              />
            )}

            {activeSection === 'settings' && (
              <SettingsView
                activeTab={settingsTab}
                onTabChange={setSettingsTab}
                geminiSettings={geminiSettings}
                qaEditorSettings={qaEditorSettings}
                onSaveGemini={handleSaveSettings}
                onSaveQaEditor={handleSaveQaEditorSettings}
                onNotify={showToast}
              />
            )}
          </main>
        </div>
      </div>

      {toastState && (
        <div
          role={toastState.variant === 'error' ? 'alert' : 'status'}
          className={`fixed bottom-5 right-5 z-50 flex max-w-md items-center gap-2.5 rounded-xl border bg-[#111827]/95 px-4 py-2.5 text-xs font-medium shadow-2xl backdrop-blur-md ${
            toastState.variant === 'error'
              ? 'border-rose-500/50 text-rose-200'
              : toastState.variant === 'info'
                ? 'border-indigo-500/50 text-indigo-200'
                : 'border-emerald-500/40 text-emerald-200'
          }`}
        >
          {toastState.variant === 'error' ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          ) : toastState.variant === 'info' ? (
            <Info className="h-4 w-4 shrink-0 text-indigo-400" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          )}
          <span className="leading-relaxed">{toastState.message}</span>
          {toastState.action && (
            <button
              type="button"
              onClick={() => {
                const fn = toastState.action?.onClick;
                setToastState(null);
                fn?.();
              }}
              className="ml-1 inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/90 px-2.5 py-1 text-[11px] font-semibold text-slate-100 transition hover:border-indigo-400/60 hover:bg-indigo-500/25 hover:text-white"
            >
              <Undo2 className="h-3 w-3" />
              <span>{toastState.action.label}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
