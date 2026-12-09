import {
  ArrowDownUp,
  BarChart3,
  BookOpen,
  Columns2,
  Database,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
} from 'lucide-react';

export type NavSection =
  | 'editor'
  | 'import-export'
  | 'glossary'
  | 'tm'
  | 'analysis'
  | 'settings';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  isExpanded: boolean;
  onToggleExpand: () => void;
  glossaryCount: number;
  tmCount: number;
  segmentCount: number;
}

interface NavItemConfig {
  id: NavSection;
  label: string;
  icon: typeof Columns2;
  badge?: number;
}

export function Sidebar({
  activeSection,
  onSelectSection,
  isExpanded,
  onToggleExpand,
  glossaryCount,
  tmCount,
  segmentCount,
}: SidebarProps) {
  const mainItems: NavItemConfig[] = [
    {
      id: 'editor',
      label: 'Editör',
      icon: Columns2,
      badge: segmentCount > 0 ? segmentCount : undefined,
    },
    {
      id: 'import-export',
      label: 'İçe / Dışa Aktar',
      icon: ArrowDownUp,
    },
    {
      id: 'glossary',
      label: 'Terimce',
      icon: BookOpen,
      badge: glossaryCount > 0 ? glossaryCount : undefined,
    },
    {
      id: 'tm',
      label: 'Çeviri Belleği (TM)',
      icon: Database,
      badge: tmCount > 0 ? tmCount : undefined,
    },
    {
      id: 'analysis',
      label: 'Analiz & Bütçe',
      icon: BarChart3,
    },
  ];

  const renderNavButton = (item: NavItemConfig) => {
    const Icon = item.icon;
    const isActive = activeSection === item.id;

    return (
      <div key={item.id} className="group/nav relative">
        <button
          type="button"
          onClick={() => onSelectSection(item.id)}
          aria-current={isActive ? 'page' : undefined}
          aria-label={item.label}
          title={!isExpanded ? item.label : undefined}
          className={`relative flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-xs font-medium transition ${
            isExpanded ? 'justify-start' : 'justify-center'
          } ${
            isActive
              ? 'bg-indigo-500/15 text-indigo-200 ring-1 ring-inset ring-indigo-500/35'
              : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
          }`}
        >
          {isActive && (
            <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-indigo-400" />
          )}

          <Icon
            className={`h-[18px] w-[18px] shrink-0 ${
              isActive ? 'text-indigo-400' : 'text-slate-400 group-hover/nav:text-slate-200'
            }`}
          />

          {isExpanded && (
            <span className="flex flex-1 items-center justify-between gap-2 overflow-hidden whitespace-nowrap">
              <span className="truncate">{item.label}</span>
              {item.badge !== undefined && (
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                    isActive
                      ? 'bg-indigo-500/25 text-indigo-200'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </span>
          )}
        </button>

        {/* Tooltip when collapsed */}
        {!isExpanded && (
          <div className="pointer-events-none invisible absolute left-full top-1/2 z-50 ml-2.5 -translate-y-1/2 whitespace-nowrap rounded-lg border border-slate-700 bg-[#111827] px-2.5 py-1.5 text-xs font-medium text-slate-100 shadow-xl opacity-0 transition group-hover/nav:visible group-hover/nav:opacity-100">
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span className="ml-1.5 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-indigo-300">
                {item.badge}
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      aria-label="Ana gezinme çubuğu"
      style={{ width: isExpanded ? 220 : 56 }}
      className="sticky top-[61px] z-20 flex h-[calc(100vh-61px)] shrink-0 flex-col justify-between border-r border-slate-800/90 bg-[#0D1322]/95 px-2 py-3 transition-[width] duration-200 ease-out"
    >
      {/* Top Expand/Collapse Toggle + Main Navigation */}
      <div className="flex flex-col gap-1.5">
        <div
          className={`mb-1 flex items-center ${
            isExpanded ? 'justify-between px-1' : 'justify-center'
          }`}
        >
          {isExpanded && (
            <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Çalışma Alanı
            </span>
          )}
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={isExpanded}
            aria-label={isExpanded ? 'Menüyü daralt' : 'Menüyü genişlet'}
            title={
              isExpanded
                ? 'Menüyü daralt (Ctrl+B)'
                : 'Menüyü genişlet (Ctrl+B)'
            }
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-slate-900/90 text-slate-400 transition hover:border-slate-700 hover:bg-slate-800 hover:text-slate-100"
          >
            {isExpanded ? (
              <PanelLeftClose className="h-4 w-4" />
            ) : (
              <PanelLeftOpen className="h-4 w-4" />
            )}
          </button>
        </div>

        <nav className="flex flex-col gap-1" aria-label="Bölümler">
          {mainItems.map(renderNavButton)}
        </nav>
      </div>

      {/* Bottom-Pinned Settings Item */}
      <div className="border-t border-slate-800/80 pt-2">
        {renderNavButton({
          id: 'settings',
          label: 'Ayarlar',
          icon: Settings,
        })}
        {isExpanded && (
          <div className="mt-2 px-2 text-center font-mono text-[10px] text-slate-500">
            Menü: <kbd className="rounded border border-slate-800 bg-slate-900 px-1 py-0.5 text-slate-400">Ctrl+B</kbd>
          </div>
        )}
      </div>
    </aside>
  );
}
