import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '../services/tmService';
import type { Project } from '../types/qa';
import { arrayBufferToBase64, base64ToArrayBuffer } from './downloadUtils';

export const PROJECT_STORAGE_KEYS = {
  legacyGlossary: 'lingoguard_glossary_text',
  projects: 'lingoguard_projects_v2',
  activeProjectId: 'lingoguard_active_project_id',
  migratedFlag: 'lingoguard_projects_migrated_v1',
} as const;

const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

interface LoadedProjectsPayload {
  projects_json: string[];
  active_project_id: string | null;
}

interface ProjectBlobPayload {
  file_name: string;
  mime_type: string;
  data_base64: string;
}

export interface LoadedProjectsResult {
  projects: Project[];
  activeProjectId: string;
  migratedCount: number;
}

// In-memory store for DOCX binary archives (avoids re-reading SQLite during the active session)
const docxBinaryMemoryStore = new Map<string, ArrayBuffer>();

// Tracks docxAssetKeys already persisted to SQLite project_blobs so keystroke autosaves never re-send binary payloads
const persistedBlobAssetKeys = new Set<string>();

export function setDocxBinaryBuffer(
  assetKey: string,
  buffer: ArrayBuffer
): void {
  docxBinaryMemoryStore.set(assetKey, buffer);
}

export function getDocxBinaryBuffer(assetKey: string): ArrayBuffer | undefined {
  return docxBinaryMemoryStore.get(assetKey);
}

export function deleteDocxBinaryBuffer(assetKey: string): void {
  docxBinaryMemoryStore.delete(assetKey);
  persistedBlobAssetKeys.delete(assetKey);
}

function stripDocxPayloadForJson(project: Project): Project {
  if (
    project.importedFile?.format === 'docx' &&
    project.importedFile.originalPayload !== undefined
  ) {
    const { originalPayload: _omitted, ...restFile } = project.importedFile;
    return {
      ...project,
      importedFile: restFile,
    };
  }
  return project;
}

function readLegacyLocalProjects(): {
  projects: Project[];
  activeProjectId: string | null;
} | null {
  try {
    const raw = localStorage.getItem(PROJECT_STORAGE_KEYS.projects);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Project[];
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const activeProjectId = localStorage.getItem(
      PROJECT_STORAGE_KEYS.activeProjectId
    );
    return { projects: parsed, activeProjectId };
  } catch {
    return null;
  }
}

export function loadProjectsSyncFallback(
  createDefaultProject: (name: string, glossaryText?: string) => Project
): LoadedProjectsResult {
  const local = readLegacyLocalProjects();
  if (local) {
    const activeProjectId = local.projects.some(
      (p) => p.id === local.activeProjectId
    )
      ? (local.activeProjectId as string)
      : local.projects[0].id;
    return {
      projects: local.projects,
      activeProjectId,
      migratedCount: 0,
    };
  }

  let legacyGlossary = '';
  try {
    legacyGlossary =
      localStorage.getItem(PROJECT_STORAGE_KEYS.legacyGlossary) ?? '';
  } catch {
    legacyGlossary = '';
  }

  const initial = createDefaultProject('Proje 1', legacyGlossary);
  return {
    projects: [initial],
    activeProjectId: initial.id,
    migratedCount: 0,
  };
}

export async function saveProjectToStorage(
  project: Project,
  sortOrder?: number
): Promise<void> {
  if (!isTauriRuntime()) return;

  let blobBase64: string | null = null;
  let blobFileName: string | null = null;
  let blobMimeType: string | null = null;
  let assetKeyToMark: string | null = null;

  const isDocx = project.importedFile?.format === 'docx';
  if (isDocx && project.importedFile) {
    const assetKey = project.importedFile.docxAssetKey;
    if (
      assetKey &&
      !persistedBlobAssetKeys.has(assetKey) &&
      docxBinaryMemoryStore.has(assetKey)
    ) {
      const buf = docxBinaryMemoryStore.get(assetKey)!;
      blobBase64 = arrayBufferToBase64(buf);
      blobFileName = project.importedFile.fileName;
      blobMimeType = DOCX_MIME_TYPE;
      assetKeyToMark = assetKey;
    } else if (project.importedFile.originalPayload) {
      blobBase64 = project.importedFile.originalPayload;
      blobFileName = project.importedFile.fileName;
      blobMimeType = DOCX_MIME_TYPE;
      if (assetKey) assetKeyToMark = assetKey;
    }
  }

  const serializable = stripDocxPayloadForJson(project);
  const clearBlob = !isDocx;

  await invoke('save_project', {
    id: serializable.id,
    name: serializable.name,
    dataJson: JSON.stringify(serializable),
    updatedAt: serializable.updatedAt || Date.now(),
    sortOrder: sortOrder ?? null,
    blobBase64,
    blobFileName,
    blobMimeType,
    clearBlob,
  });

  if (assetKeyToMark) {
    persistedBlobAssetKeys.add(assetKeyToMark);
  }
}

export async function saveProjectsOrderToStorage(
  projectIds: string[],
  activeProjectId: string
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('save_projects_order', {
    projectIds,
    activeProjectId,
  });
}

export async function deleteProjectFromStorage(
  projectId: string
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke('delete_project', { projectId });
}

export async function loadProjectBlob(
  projectId: string
): Promise<ArrayBuffer | null> {
  if (!isTauriRuntime()) return null;
  const payload = await invoke<ProjectBlobPayload | null>('load_project_blob', {
    projectId,
  });
  if (!payload?.data_base64) return null;
  return base64ToArrayBuffer(payload.data_base64);
}

export async function loadAllProjectsFromStorage(
  createDefaultProject: (name: string, glossaryText?: string) => Project
): Promise<LoadedProjectsResult> {
  if (!isTauriRuntime()) {
    return loadProjectsSyncFallback(createDefaultProject);
  }

  const payload = await invoke<LoadedProjectsPayload>('load_all_projects');
  const parsedProjects: Project[] = [];

  for (const rawJson of payload.projects_json) {
    try {
      const proj = JSON.parse(rawJson) as Project;
      if (proj && typeof proj.id === 'string') {
        parsedProjects.push(proj);
      }
    } catch {
      // skip malformed rows rather than crashing startup
    }
  }

  if (parsedProjects.length > 0) {
    const activeProjectId = parsedProjects.some(
      (p) => p.id === payload.active_project_id
    )
      ? (payload.active_project_id as string)
      : parsedProjects[0].id;
    return {
      projects: parsedProjects,
      activeProjectId,
      migratedCount: 0,
    };
  }

  // SQLite is empty: attempt one-time automatic migration from legacy localStorage
  const legacy = readLegacyLocalProjects();
  if (legacy && legacy.projects.length > 0) {
    const activeProjectId = legacy.projects.some(
      (p) => p.id === legacy.activeProjectId
    )
      ? (legacy.activeProjectId as string)
      : legacy.projects[0].id;

    const cleanedProjects: Project[] = [];
    for (let i = 0; i < legacy.projects.length; i++) {
      const proj = legacy.projects[i];
      await saveProjectToStorage(proj, i);
      cleanedProjects.push(stripDocxPayloadForJson(proj));
    }

    await saveProjectsOrderToStorage(
      cleanedProjects.map((p) => p.id),
      activeProjectId
    );

    try {
      localStorage.setItem(PROJECT_STORAGE_KEYS.migratedFlag, 'true');
      localStorage.removeItem(PROJECT_STORAGE_KEYS.projects);
      localStorage.removeItem(PROJECT_STORAGE_KEYS.activeProjectId);
    } catch {
      // ignore cleanup errors if localStorage is restricted
    }

    return {
      projects: cleanedProjects,
      activeProjectId,
      migratedCount: cleanedProjects.length,
    };
  }

  // Brand-new workspace: seed initial project in SQLite
  let legacyGlossary = '';
  try {
    legacyGlossary =
      localStorage.getItem(PROJECT_STORAGE_KEYS.legacyGlossary) ?? '';
  } catch {
    legacyGlossary = '';
  }

  const initial = createDefaultProject('Proje 1', legacyGlossary);
  await saveProjectToStorage(initial, 0);
  await saveProjectsOrderToStorage([initial.id], initial.id);

  return {
    projects: [initial],
    activeProjectId: initial.id,
    migratedCount: 0,
  };
}

/**
 * Browser (web dev) fallback persistence.
 * Never swallows quota/storage errors silently — throws a user-facing Turkish error.
 */
export function saveProjectsToLocalStorage(
  projects: Project[],
  activeProjectId: string
): void {
  try {
    localStorage.setItem(
      PROJECT_STORAGE_KEYS.projects,
      JSON.stringify(projects)
    );
    localStorage.setItem(PROJECT_STORAGE_KEYS.activeProjectId, activeProjectId);
  } catch (err) {
    const isQuota =
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' ||
        err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        err.code === 22 ||
        err.code === 1014);

    if (isQuota) {
      throw new Error(
        'Tarayıcı yerel depolama (localStorage) kotası doldu — proje kaydedilemedi. Büyük projeler için masaüstü (SQLite) sürümünü kullanın veya eski sekmeleri temizleyin.'
      );
    }
    throw new Error(
      err instanceof Error
        ? `Proje yerel depolamaya kaydedilemedi: ${err.message}`
        : 'Proje yerel depolamaya kaydedilemedi.'
    );
  }
}
