import { useEffect, useRef, useState } from 'react';
import { FolderKanban, Plus, X } from 'lucide-react';
import type { Project } from '../types/qa';

interface ProjectTabsProps {
  projects: Project[];
  activeProjectId: string;
  onSelectProject: (projectId: string) => void;
  onCreateProject: () => void;
  onRenameProject: (projectId: string, newName: string) => void;
  onDeleteProject: (projectId: string) => void;
}

export function ProjectTabs({
  projects,
  activeProjectId,
  onSelectProject,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
}: ProjectTabsProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingId && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingId]);

  const startEditing = (project: Project) => {
    setEditingId(project.id);
    setDraftName(project.name);
  };

  const commitRename = () => {
    if (!editingId) return;
    const trimmed = draftName.trim();
    if (trimmed) {
      onRenameProject(editingId, trimmed);
    }
    setEditingId(null);
  };

  const cancelRename = () => {
    setEditingId(null);
  };

  return (
    <div className="border-b border-slate-800/90 bg-[#0D1322]/95">
      <div className="mx-auto flex max-w-[1600px] items-center gap-1 overflow-x-auto px-4 pt-2 sm:px-6">
        <div
          className="flex items-center gap-1"
          role="tablist"
          aria-label="Projeler"
        >
          {projects.map((project) => {
            const isActive = project.id === activeProjectId;
            const isEditing = editingId === project.id;

            return (
              <div
                key={project.id}
                role="tab"
                aria-selected={isActive}
                tabIndex={0}
                onClick={() => {
                  if (!isEditing) onSelectProject(project.id);
                }}
                onKeyDown={(e) => {
                  if (!isEditing && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onSelectProject(project.id);
                  }
                }}
                onDoubleClick={() => startEditing(project)}
                title="Yeniden adlandırmak için çift tıklayın"
                className={`group relative flex max-w-[230px] cursor-pointer select-none items-center gap-2 rounded-t-lg border border-b-0 px-3 py-2 text-xs font-medium transition ${
                  isActive
                    ? 'border-slate-700/90 bg-[#0B0F19] text-slate-100'
                    : 'border-transparent bg-slate-900/40 text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
                }`}
              >
                {isActive && (
                  <span className="absolute inset-x-0 top-0 h-[2px] rounded-t-lg bg-gradient-to-r from-indigo-500 to-violet-500" />
                )}

                <FolderKanban
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isActive ? 'text-indigo-400' : 'text-slate-500'
                  }`}
                />

                {isEditing ? (
                  <input
                    ref={inputRef}
                    type="text"
                    aria-label="Proje adını düzenle"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={commitRename}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitRename();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        cancelRename();
                      }
                    }}
                    className="w-28 rounded border border-indigo-500 bg-[#111827] px-1.5 py-0.5 text-xs text-slate-100 focus:outline-none"
                  />
                ) : (
                  <span className="truncate">{project.name}</span>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteProject(project.id);
                  }}
                  aria-label={`${project.name} projesini sil`}
                  title="Projeyi Sil"
                  className={`ml-0.5 rounded p-0.5 transition ${
                    isActive
                      ? 'text-slate-400 hover:bg-rose-500/20 hover:text-rose-300'
                      : 'text-slate-500 opacity-70 hover:bg-rose-500/20 hover:text-rose-300 group-hover:opacity-100'
                  }`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onCreateProject}
          aria-label="Yeni proje oluştur"
          title="Yeni Proje Oluştur"
          className="mb-1 ml-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900/90 text-slate-300 transition hover:border-indigo-500/60 hover:bg-indigo-500/15 hover:text-indigo-200"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        <span className="ml-auto hidden pb-1.5 text-[11px] text-slate-500 lg:inline">
          Yeniden adlandırmak için sekme adına çift tıklayın • Otomatik kaydedilir
        </span>
      </div>
    </div>
  );
}
