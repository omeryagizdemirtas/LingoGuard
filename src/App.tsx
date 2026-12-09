import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Database, ShieldAlert, Upload } from 'lucide-react';
import { GlossaryPanel } from './components/GlossaryPanel';
import { Header } from './components/Header';
import { ProgressBar } from './components/ProgressBar';
import { ProjectTabs } from './components/ProjectTabs';
import { QaReportPanel } from './components/QaReportPanel';
import { SettingsModal } from './components/SettingsModal';
import { SideBySideEditor } from './components/SideBySideEditor';
import { TmPanel } from './components/TmPanel';
import {
  SAMPLE_GLOSSARY,
  SAMPLE_SOURCE_TEXT,
  SAMPLE_TARGET_TEXT,
} from './data/sampleData';
import { runDeterministicQa } from './engine/deterministicQa';
import { runGeminiQa } from './engine/geminiQa';
import {
  bulkUpsertTmEntries,
  deleteTmEntry,
  getTmCount,
  listAllTmEntries,
  searchTmConcordance,
  searchTmFuzzy,
  upsertTmEntry,
} from './services/tmService';
import type {
  GeminiSettings,
  Project,
  QaIssue,
  SegmentationMode,
  TmEntry,
  TmMatch,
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
import { parseGlossaryText } from './utils/glossary';
import { buildSegments, reconstructTargetText } from './utils/segmenter';
import { downloadTmxFile, parseTmxXml } from './utils/tmxUtils';

const STORAGE_KEYS = {
  apiKey: 'lingoguard_gemini_api_key',
  model: 'lingoguard_gemini_model',
  legacyGlossary: 'lingoguard_glossary_text',
  projects: 'lingoguard_projects_v2',
  activeProjectId: 'lingoguard_active_project_id',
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

function createProject(name: string, glossaryText = ''): Project {
  const randomSuffix = Math.random().toString(36).slice(2, 7);
  return {
    id: `proj-${Date.now()}-${randomSuffix}`,
    name,
    sourceText: '',
    targetText: '',
    glossaryText,
    segmentationMode: 'auto',
    confirmedSegmentIds: {},
    updatedAt: Date.now(),
  };
}

function loadInitialSettings(): GeminiSettings {
  try {
    return {
      apiKey: localStorage.getItem(STORAGE_KEYS.apiKey) ?? '',
      model: localStorage.getItem(STORAGE_KEYS.model) ?? 'gemini-2.5-flash',
    };
  } catch {
    return { apiKey: '', model: 'gemini-2.5-flash' };
  }
}

function loadInitialProjects(): {
  projects: Project[];
  activeProjectId: string;
} {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.projects);
    if (raw) {
      const parsed = JSON.parse(raw) as Project[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        const savedActive = localStorage.getItem(STORAGE_KEYS.activeProjectId);
        const activeProjectId = parsed.some((p) => p.id === savedActive)
          ? (savedActive as string)
          : parsed[0].id;
        return { projects: parsed, activeProjectId };
      }
    }

    const legacyGlossary =
      localStorage.getItem(STORAGE_KEYS.legacyGlossary) ?? '';
    const initial = createProject('Proje 1', legacyGlossary);
    return { projects: [initial], activeProjectId: initial.id };
  } catch {
    const fallback = createProject('Proje 1');
    return { projects: [fallback], activeProjectId: fallback.id };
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
  const initialState = useMemo(() => loadInitialProjects(), []);
  const [projects, setProjects] = useState<Project[]>(initialState.projects);
  const [activeProjectId, setActiveProjectId] = useState<string>(
    initialState.activeProjectId
  );

  const [isGlossaryOpen, setIsGlossaryOpen] = useState(false);
  const [geminiSettings, setGeminiSettings] =
    useState<GeminiSettings>(loadInitialSettings);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const [qaByProject, setQaByProject] = useState<
    Record<string, ProjectQaState>
  >({});
  const [isAiLoading, setIsAiLoading] = useState(false);

  const [rightTab, setRightTab] = useState<RightPanelTab>('qa');
  const [highlightedSegmentId, setHighlightedSegmentId] = useState<
    string | null
  >(null);
  const [highlightToken, setHighlightToken] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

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

  const activeQa = qaByProject[activeProject.id] ?? EMPTY_QA_STATE;

  const openQaCount = useMemo(
    () => activeQa.issues.filter((i) => !i.applied).length,
    [activeQa.issues]
  );

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 2800);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  // Auto-save projects & active project selection to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.projects, JSON.stringify(projects));
      localStorage.setItem(STORAGE_KEYS.activeProjectId, activeProjectId);
    } catch {
      // Fallback: strip large base64 originalPayload if quota is exceeded
      try {
        const trimmed = projects.map((p) =>
          p.importedFile?.format === 'docx'
            ? {
                ...p,
                importedFile: {
                  ...p.importedFile,
                  originalPayload: undefined,
                },
              }
            : p
        );
        localStorage.setItem(STORAGE_KEYS.projects, JSON.stringify(trimmed));
        localStorage.setItem(STORAGE_KEYS.activeProjectId, activeProjectId);
      } catch {
        // ignore storage quota errors
      }
    }
  }, [projects, activeProjectId]);

  const updateActiveProject = useCallback(
    (updater: (proj: Project) => Project) => {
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

  // Derived segments: structured segments for imported files, auto-segmented for plain text
  const segments = useMemo(() => {
    if (
      activeProject.importedFile &&
      Array.isArray(activeProject.structuredSegments)
    ) {
      return activeProject.structuredSegments;
    }
    return buildSegments(
      activeProject.sourceText,
      activeProject.targetText,
      activeProject.segmentationMode
    );
  }, [
    activeProject.importedFile,
    activeProject.structuredSegments,
    activeProject.sourceText,
    activeProject.targetText,
    activeProject.segmentationMode,
  ]);

  const parsedGlossary = useMemo(
    () => parseGlossaryText(activeProject.glossaryText),
    [activeProject.glossaryText]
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

  // Fuzzy TM search whenever active segment source or TM contents change
  useEffect(() => {
    if (!activeSegment || !activeSegment.source.trim()) {
      setFuzzyMatches([]);
      setIsSearchingFuzzy(false);
      return;
    }

    let cancelled = false;
    setIsSearchingFuzzy(true);

    void searchTmFuzzy(activeSegment.source, 60, 10)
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

    return () => {
      cancelled = true;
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
      const seg = segments.find((s) => s.id === segmentId);
      if (!seg || !seg.source.trim() || !seg.target.trim()) return;

      void upsertTmEntry(seg.source, seg.target, activeProject.name)
        .then(() => {
          setTmVersion((v) => v + 1);
        })
        .catch(() => {});
    },
    [segments, activeProject.name]
  );

  // Import .docx / .srt / .json / .xliff / .xlf into current empty project or a new tab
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
          }));
          updateActiveQa(() => EMPTY_QA_STATE);
        } else {
          const newProj: Project = {
            ...createProject(payload.projectName, activeProject.glossaryText),
            sourceText: payload.sourceText,
            targetText: payload.targetText,
            importedFile: payload.importedFile,
            structuredSegments: payload.segments,
          };
          setProjects((prev) => [...prev, newProj]);
          setActiveProjectId(newProj.id);
        }

        setHighlightedSegmentId(payload.segments[0]?.id ?? null);
        showToast(
          `"${payload.projectName}" içe aktarıldı (${payload.segments.length} segment).`
        );
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Dosya içe aktarılamadı.'
        );
      }
    },
    [
      activeProject.importedFile,
      activeProject.sourceText,
      activeProject.targetText,
      activeProject.glossaryText,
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
    setActiveProjectId(projectId);
    setHighlightedSegmentId(null);
  }, []);

  const handleCreateProject = useCallback(() => {
    const nextNum = projects.length + 1;
    const newProj = createProject(`Yeni Proje ${nextNum}`);
    setProjects((prev) => [...prev, newProj]);
    setActiveProjectId(newProj.id);
    setHighlightedSegmentId(null);
  }, [projects.length]);

  const handleRenameProject = useCallback(
    (projectId: string, newName: string) => {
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
      setProjects((prev) => {
        if (prev.length === 1) {
          const fresh = createProject('Proje 1');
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
    [activeProjectId]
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
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleRunQa = useCallback(async () => {
    if (segments.length === 0) return;

    setRightTab('qa');
    const projectIdAtStart = activeProject.id;
    const deterministicIssues = runDeterministicQa(
      segments,
      parsedGlossary.terms
    );

    setQaByProject((prev) => ({
      ...prev,
      [projectIdAtStart]: {
        issues: deterministicIssues,
        hasRunQa: true,
        aiError: null,
      },
    }));

    if (geminiSettings.apiKey.trim()) {
      setIsAiLoading(true);
      try {
        const aiIssues = await runGeminiQa(
          segments,
          parsedGlossary.terms,
          geminiSettings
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
  }, [activeProject.id, segments, parsedGlossary.terms, geminiSettings]);

  const handleSegmentTargetChange = useCallback(
    (segmentId: string, newTarget: string) => {
      const updatedSegments = segments.map((seg) =>
        seg.id === segmentId ? { ...seg, target: newTarget } : seg
      );

      if (activeProject.importedFile) {
        const syncedTargetText = updatedSegments.map((s) => s.target).join('\n');
        updateActiveProject((p) => ({
          ...p,
          structuredSegments: updatedSegments,
          targetText: syncedTargetText,
        }));
      } else {
        const nextTargetText = reconstructTargetText(updatedSegments);
        updateActiveProject((p) => ({ ...p, targetText: nextTargetText }));
      }
    },
    [segments, activeProject.importedFile, updateActiveProject]
  );

  const handleApplyTmTarget = useCallback(
    (targetText: string, label?: string) => {
      if (!activeSegment) return;
      handleSegmentTargetChange(activeSegment.id, targetText);
      showToast(
        label
          ? `${label} Segment #${activeSegment.index} içine uygulandı.`
          : `TM çevirisi Segment #${activeSegment.index} içine uygulandı.`
      );
    },
    [activeSegment, handleSegmentTargetChange, showToast]
  );

  // Global keyboard shortcuts: Ctrl+Shift+Enter (QA), F3 (Concordance), Ctrl+1/2/3 (Fuzzy Apply)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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

  const handleToggleConfirmSegment = useCallback(
    (segmentId: string) => {
      const wasConfirmed = Boolean(activeProject.confirmedSegmentIds[segmentId]);
      updateActiveProject((p) => {
        const nextMap = { ...p.confirmedSegmentIds };
        if (nextMap[segmentId]) {
          delete nextMap[segmentId];
        } else {
          nextMap[segmentId] = true;
        }
        return { ...p, confirmedSegmentIds: nextMap };
      });
      if (!wasConfirmed) {
        saveSegmentToTm(segmentId);
      }
    },
    [activeProject.confirmedSegmentIds, updateActiveProject, saveSegmentToTm]
  );

  const handleConfirmSegment = useCallback(
    (segmentId: string) => {
      updateActiveProject((p) => ({
        ...p,
        confirmedSegmentIds: {
          ...p.confirmedSegmentIds,
          [segmentId]: true,
        },
      }));
      saveSegmentToTm(segmentId);
    },
    [updateActiveProject, saveSegmentToTm]
  );

  const handleDeleteTmEntry = useCallback(
    async (id: number) => {
      try {
        await deleteTmEntry(id);
        setTmVersion((v) => v + 1);
        showToast('TM kaydı silindi.');
      } catch {
        showToast('TM kaydı silinemedi.');
      }
    },
    [showToast]
  );

  const handleImportTmxFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = parseTmxXml(text, activeProject.name);
        if (parsed.length === 0) {
          showToast('TMX dosyasında geçerli çeviri birimi (<tu>) bulunamadı.');
          return;
        }
        const importedCount = await bulkUpsertTmEntries(parsed);
        setTmVersion((v) => v + 1);
        showToast(`${importedCount} segment TMX dosyasından içe aktarıldı.`);
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'TMX dosyası içe aktarılamadı.'
        );
      }
    },
    [activeProject.name, showToast]
  );

  const handleExportTmx = useCallback(async () => {
    try {
      const allEntries = await listAllTmEntries();
      if (allEntries.length === 0) {
        showToast('Dışa aktarılacak TM kaydı yok.');
        return;
      }
      downloadTmxFile(allEntries);
      showToast(`${allEntries.length} TM kaydı (.tmx) olarak dışa aktarıldı.`);
    } catch {
      showToast('TMX dışa aktarma sırasında hata oluştu.');
    }
  }, [showToast]);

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

      const updatedSegments = segments.map((seg) =>
        seg.id === issue.segmentId ? { ...seg, target: fixText } : seg
      );

      if (activeProject.importedFile) {
        updateActiveProject((p) => ({
          ...p,
          structuredSegments: updatedSegments,
          targetText: updatedSegments.map((s) => s.target).join('\n'),
        }));
      } else {
        updateActiveProject((p) => ({
          ...p,
          targetText: reconstructTargetText(updatedSegments),
        }));
      }

      setHighlightedSegmentId(issue.segmentId);
      setHighlightToken((t) => t + 1);

      const refreshedDet = runDeterministicQa(
        updatedSegments,
        parsedGlossary.terms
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
      parsedGlossary.terms,
      updateActiveProject,
      updateActiveQa,
    ]
  );

  const handleLoadSample = useCallback(() => {
    updateActiveProject((p) => ({
      ...p,
      importedFile: undefined,
      structuredSegments: undefined,
      sourceText: SAMPLE_SOURCE_TEXT,
      targetText: SAMPLE_TARGET_TEXT,
      glossaryText: SAMPLE_GLOSSARY,
      confirmedSegmentIds: {},
    }));
    updateActiveQa(() => EMPTY_QA_STATE);
    setHighlightedSegmentId(null);
  }, [updateActiveProject, updateActiveQa]);

  const handleClearAll = useCallback(() => {
    updateActiveProject((p) => ({
      ...p,
      importedFile: undefined,
      structuredSegments: undefined,
      sourceText: '',
      targetText: '',
      confirmedSegmentIds: {},
    }));
    updateActiveQa(() => EMPTY_QA_STATE);
    setHighlightedSegmentId(null);
  }, [updateActiveProject, updateActiveQa]);

  // Export handlers
  const handleCopyTarget = useCallback(async () => {
    await copyTargetToClipboard(activeProject.targetText);
    showToast('Hedef çeviri panoya kopyalandı.');
  }, [activeProject.targetText, showToast]);

  const handleDownloadOriginalFormat = useCallback(async () => {
    try {
      await exportOriginalFormat(activeProject, segments);
      showToast(
        `Orijinal formatında (.${activeProject.importedFile?.format}) dışa aktarıldı.`
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Orijinal formatta dışa aktarma başarısız oldu.'
      );
    }
  }, [activeProject, segments, showToast]);

  const handleDownloadTxt = useCallback(() => {
    downloadTargetAsTxt(activeProject.name, activeProject.targetText);
    showToast('Hedef çeviri (.txt) indirildi.');
  }, [activeProject.name, activeProject.targetText, showToast]);

  const handleDownloadMarkdown = useCallback(() => {
    downloadQaReportAsMarkdown(activeProject, segments, activeQa.issues);
    showToast('QA raporu (.md) indirildi.');
  }, [activeProject, segments, activeQa.issues, showToast]);

  const handleDownloadCsv = useCallback(() => {
    downloadQaReportAsCsv(activeProject.name, activeQa.issues);
    showToast('QA raporu (.csv) indirildi.');
  }, [activeProject.name, activeQa.issues, showToast]);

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

      <Header
        hasApiKey={Boolean(geminiSettings.apiKey.trim())}
        isChecking={isAiLoading}
        hasContent={hasContent}
        hasTargetText={hasTargetText}
        hasQaReport={activeQa.hasRunQa}
        importedFormat={activeProject.importedFile?.format}
        onRunQa={() => void handleRunQa()}
        onLoadSample={handleLoadSample}
        onTriggerFileImport={() => fileImportInputRef.current?.click()}
        onClearAll={handleClearAll}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onCopyTarget={handleCopyTarget}
        onDownloadOriginalFormat={() => void handleDownloadOriginalFormat()}
        onDownloadTxt={handleDownloadTxt}
        onDownloadMarkdown={handleDownloadMarkdown}
        onDownloadCsv={handleDownloadCsv}
      />

      {/* Multi-Project Browser-Style Tab Bar */}
      <ProjectTabs
        projects={projects}
        activeProjectId={activeProject.id}
        onSelectProject={handleSelectProject}
        onCreateProject={handleCreateProject}
        onRenameProject={handleRenameProject}
        onDeleteProject={handleDeleteProject}
      />

      <main className="mx-auto max-w-[1600px] space-y-4 px-4 py-4 sm:px-6">
        {/* Thin Translation Progress & Word Count Bar */}
        <ProgressBar
          segments={segments}
          confirmedSegmentIds={activeProject.confirmedSegmentIds}
        />

        {/* Collapsible Project-Specific Glossary Panel */}
        <GlossaryPanel
          isOpen={isGlossaryOpen}
          onToggle={() => setIsGlossaryOpen((prev) => !prev)}
          rawText={activeProject.glossaryText}
          onChange={(val) =>
            updateActiveProject((p) => ({ ...p, glossaryText: val }))
          }
          parsed={parsedGlossary}
        />

        {/* Main 2-Column CAT + QA / TM Workspace */}
        <div className="grid items-start gap-5 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <SideBySideEditor
              sourceText={activeProject.sourceText}
              targetText={activeProject.targetText}
              onSourceChange={(val) =>
                updateActiveProject((p) => ({ ...p, sourceText: val }))
              }
              onTargetChange={(val) =>
                updateActiveProject((p) => ({ ...p, targetText: val }))
              }
              segmentationMode={activeProject.segmentationMode}
              onSegmentationModeChange={(mode: SegmentationMode) =>
                updateActiveProject((p) => ({ ...p, segmentationMode: mode }))
              }
              importedFile={activeProject.importedFile}
              segments={segments}
              glossaryTerms={parsedGlossary.terms}
              confirmedSegmentIds={activeProject.confirmedSegmentIds}
              onToggleConfirmSegment={handleToggleConfirmSegment}
              onConfirmSegment={handleConfirmSegment}
              onSegmentTargetChange={handleSegmentTargetChange}
              issues={activeQa.issues}
              highlightedSegmentId={highlightedSegmentId}
              highlightToken={highlightToken}
              onSelectSegment={setHighlightedSegmentId}
              onLoadSample={handleLoadSample}
              onTriggerFileImport={() => fileImportInputRef.current?.click()}
            />
          </div>

          {/* Sticky Right Tabbed Sidebar: Hata Raporu | Çeviri Belleği (TM) */}
          <div className="lg:col-span-4">
            <aside className="flex flex-col overflow-hidden rounded-xl border border-slate-800/90 bg-[#111827]/90 lg:sticky lg:top-[76px] lg:max-h-[calc(100vh-96px)]">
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
                  issues={activeQa.issues}
                  hasRunQa={activeQa.hasRunQa}
                  isAiLoading={isAiLoading}
                  aiError={activeQa.aiError}
                  hasApiKey={Boolean(geminiSettings.apiKey.trim())}
                  highlightedSegmentId={highlightedSegmentId}
                  onSelectIssue={handleSelectIssue}
                  onFocusSegment={handleFocusSegment}
                  onApplyFix={handleApplyFix}
                  onOpenSettings={() => setIsSettingsOpen(true)}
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
                  onImportTmxFile={(file) => void handleImportTmxFile(file)}
                  onExportTmx={() => void handleExportTmx()}
                  searchInputRef={tmSearchInputRef}
                />
              )}
            </aside>
          </div>
        </div>
      </main>

      <SettingsModal
        isOpen={isSettingsOpen}
        settings={geminiSettings}
        onSave={handleSaveSettings}
        onClose={() => setIsSettingsOpen(false)}
      />

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-[#111827]/95 px-4 py-2.5 text-xs font-medium text-emerald-200 shadow-2xl backdrop-blur-md"
        >
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
