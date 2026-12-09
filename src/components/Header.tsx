import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  FileCheck2,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Loader2,
  Play,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ImportedFileFormat } from '../types/qa';

interface HeaderProps {
  hasApiKey: boolean;
  isChecking: boolean;
  hasContent: boolean;
  hasTargetText: boolean;
  hasQaReport: boolean;
  importedFormat?: ImportedFileFormat;
  onRunQa: () => void;
  onLoadSample: () => void;
  onTriggerFileImport: () => void;
  onClearAll: () => void;
  onOpenSettings: () => void;
  onCopyTarget: () => Promise<void>;
  onDownloadOriginalFormat: () => void;
  onDownloadTxt: () => void;
  onDownloadMarkdown: () => void;
  onDownloadCsv: () => void;
}

const FORMAT_EXT_LABEL: Record<ImportedFileFormat, string> = {
  docx: '.docx',
  srt: '.srt',
  json: '.json',
  xliff: '.xliff',
};

export function Header({
  hasApiKey,
  isChecking,
  hasContent,
  hasTargetText,
  hasQaReport,
  importedFormat,
  onRunQa,
  onLoadSample,
  onTriggerFileImport,
  onClearAll,
  onOpenSettings,
  onCopyTarget,
  onDownloadOriginalFormat,
  onDownloadTxt,
  onDownloadMarkdown,
  onDownloadCsv,
}: HeaderProps) {
  const [exportOpen, setExportOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const exportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!exportOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [exportOpen]);

  const handleCopy = async () => {
    await onCopyTarget();
    setCopied(true);
    setTimeout(() => {
      setCopied(false);
      setExportOpen(false);
    }, 900);
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#0B0F19]/92 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-lg shadow-indigo-500/20">
            <ShieldCheck className="h-5 w-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold tracking-tight text-slate-100 sm:text-lg">
                LingoGuard
              </h1>
              <span className="rounded-md border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 text-[11px] font-medium text-indigo-300">
                CAT + QA Studio
              </span>
              <span className="rounded border border-slate-700/80 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                v0.4.0
              </span>
            </div>
            <p className="text-xs text-slate-400">
              DOCX/SRT/JSON/XLIFF, Çeviri Belleği &amp; Hibrit Kalite Kontrol
            </p>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onTriggerFileImport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/20"
            title="Word (.docx), Altyazı (.srt), JSON (.json) veya XLIFF (.xliff/.xlf) içe aktar"
          >
            <Upload className="h-3.5 w-3.5 text-cyan-400" />
            <span>Dosya İçe Aktar</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition ${
              hasApiKey
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15'
                : 'border-slate-700/80 bg-slate-900 text-slate-300 hover:border-slate-600 hover:bg-slate-800'
            }`}
            title="Gemini API Ayarları"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{hasApiKey ? 'Gemini AI Aktif' : 'Gemini AI Ayarla'}</span>
          </button>

          <button
            type="button"
            onClick={onLoadSample}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
          >
            <FileText className="h-3.5 w-3.5 text-indigo-400" />
            <span>Örnek Yükle (EN→TR)</span>
          </button>

          {/* Export Dropdown Menu */}
          <div className="relative" ref={exportRef}>
            <button
              type="button"
              onClick={() => setExportOpen((v) => !v)}
              aria-expanded={exportOpen}
              aria-haspopup="menu"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5 text-emerald-400" />
              <span>Dışa Aktar</span>
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            </button>

            {exportOpen && (
              <div
                role="menu"
                className="absolute right-0 z-40 mt-2 w-72 overflow-hidden rounded-xl border border-slate-700/90 bg-[#111827] p-1.5 shadow-2xl"
              >
                {importedFormat && (
                  <>
                    <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-cyan-400">
                      Orijinal Dosya Biçimi
                    </div>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onDownloadOriginalFormat();
                        setExportOpen(false);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg bg-cyan-500/10 px-2.5 py-2 text-left text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20"
                    >
                      <FileCheck2 className="h-3.5 w-3.5 text-cyan-400" />
                      <span>
                        Orijinal Formatında Dışa Aktar (
                        {FORMAT_EXT_LABEL[importedFormat]})
                      </span>
                    </button>
                    <div className="my-1.5 border-t border-slate-800" />
                  </>
                )}

                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Hedef Çeviri
                </div>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasTargetText}
                  onClick={() => void handleCopy()}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-indigo-400" />
                  )}
                  <span>
                    {copied
                      ? 'Panoya Kopyalandı!'
                      : 'Hedef Çeviriyi Panoya Kopyala'}
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasTargetText}
                  onClick={() => {
                    onDownloadTxt();
                    setExportOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <FileText className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Hedef Çeviriyi İndir (.txt)</span>
                </button>

                <div className="my-1.5 border-t border-slate-800" />
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  QA Hata Raporu
                </div>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasQaReport}
                  onClick={() => {
                    onDownloadMarkdown();
                    setExportOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <FileCode2 className="h-3.5 w-3.5 text-violet-400" />
                  <span>QA Raporunu İndir (.md)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasQaReport}
                  onClick={() => {
                    onDownloadCsv();
                    setExportOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-amber-400" />
                  <span>QA Raporunu İndir (.csv)</span>
                </button>
              </div>
            )}
          </div>

          {hasContent && (
            <button
              type="button"
              onClick={onClearAll}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/60 px-2.5 py-2 text-xs font-medium text-slate-400 transition hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-300"
              title="Aktif Proje Metinlerini Temizle"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900 p-2 text-slate-300 transition hover:border-slate-600 hover:bg-slate-800 hover:text-white"
            aria-label="Ayarlar"
            title="Ayarlar"
          >
            <Settings className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onRunQa}
            disabled={isChecking || !hasContent}
            className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:from-indigo-400 hover:to-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isChecking ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Denetleniyor...</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Denetle</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
