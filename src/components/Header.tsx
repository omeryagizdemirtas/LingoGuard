import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Award,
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
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  LANGUAGE_OPTIONS,
  type ImportedFileFormat,
  type LanguageCode,
} from '../types/qa';

interface HeaderProps {
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  onSourceLangChange: (lang: LanguageCode) => void;
  onTargetLangChange: (lang: LanguageCode) => void;
  onSwapLanguages: () => void;
  hasApiKey: boolean;
  isAiEnabled: boolean;
  isChecking: boolean;
  hasContent: boolean;
  hasTargetText: boolean;
  hasQaReport: boolean;
  importedFormat?: ImportedFileFormat;
  onRunQa: () => void;
  onGeminiButtonClick: () => void;
  onCopyTarget: () => Promise<void>;
  onDownloadOriginalFormat: () => void;
  onDownloadTxt: () => void;
  onDownloadMarkdown: () => void;
  onDownloadCsv: () => void;
  onDownloadMqmHtml: () => void;
}

const FORMAT_EXT_LABEL: Record<ImportedFileFormat, string> = {
  docx: '.docx',
  srt: '.srt',
  json: '.json',
  xliff: '.xliff',
};

export function Header({
  sourceLang,
  targetLang,
  onSourceLangChange,
  onTargetLangChange,
  onSwapLanguages,
  hasApiKey,
  isAiEnabled,
  isChecking,
  hasContent,
  hasTargetText,
  hasQaReport,
  importedFormat,
  onRunQa,
  onGeminiButtonClick,
  onCopyTarget,
  onDownloadOriginalFormat,
  onDownloadTxt,
  onDownloadMarkdown,
  onDownloadCsv,
  onDownloadMqmHtml,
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
    <header className="sticky top-0 z-30 h-[61px] border-b border-slate-800/90 bg-[#0B0F19]/95 backdrop-blur-md">
      <div className="flex h-full items-center justify-between gap-3 px-4">
        {/* Minimal Brand + Version */}
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 shadow-md shadow-indigo-500/20">
            <ShieldCheck className="h-5 w-5 text-white" />
          </div>
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold tracking-tight text-slate-100">
              LingoGuard
            </h1>
            <span className="hidden rounded-md border border-indigo-500/30 bg-indigo-500/10 px-1.5 py-0.5 text-[11px] font-medium text-indigo-300 sm:inline">
              CAT + QA Studio
            </span>
            <span className="rounded border border-slate-700/80 bg-slate-800/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
              v{__APP_VERSION__}
            </span>
          </div>
        </div>

        {/* Focused Top Bar Controls: Language Pair, Gemini AI Toggle, Export, Denetle */}
        <div className="flex items-center gap-2">
          {/* Active Language Pair Selector */}
          <div
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-900/90 px-1.5 py-1"
            role="group"
            aria-label="Dil çifti seçici"
          >
            <select
              aria-label="Kaynak dil"
              value={sourceLang}
              onChange={(e) =>
                onSourceLangChange(e.target.value as LanguageCode)
              }
              className="cursor-pointer rounded bg-transparent px-1.5 py-0.5 font-mono text-xs font-semibold text-indigo-300 focus:bg-slate-900 focus:outline-none"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code} className="bg-[#111827]">
                  {opt.code}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onSwapLanguages}
              aria-label="Kaynak ve hedef dili değiştir"
              title="Dil yönünü değiştir (Swap)"
              className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-indigo-300"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
            </button>

            <select
              aria-label="Hedef dil"
              value={targetLang}
              onChange={(e) =>
                onTargetLangChange(e.target.value as LanguageCode)
              }
              className="cursor-pointer rounded bg-transparent px-1.5 py-0.5 font-mono text-xs font-semibold text-emerald-300 focus:bg-slate-900 focus:outline-none"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code} className="bg-[#111827]">
                  {opt.code}
                </option>
              ))}
            </select>
          </div>

          {/* Gemini AI Toggle Button */}
          <button
            type="button"
            onClick={onGeminiButtonClick}
            aria-pressed={hasApiKey ? isAiEnabled : undefined}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
              hasApiKey && isAiEnabled
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/20'
                : hasApiKey && !isAiEnabled
                  ? 'border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
                  : 'border-slate-700/80 bg-slate-900 text-slate-300 hover:border-slate-600 hover:bg-slate-800'
            }`}
            title={
              !hasApiKey
                ? 'Gemini API anahtarı girmek için tıklayın (AI & API sekmesi)'
                : isAiEnabled
                  ? 'Gemini AI denetimi açık — kapatmak için tıklayın'
                  : 'Gemini AI denetimi kapalı — açmak için tıklayın'
            }
          >
            {hasApiKey && (
              <span
                className={`h-2 w-2 rounded-full ${
                  isAiEnabled ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
            )}
            <Sparkles className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {!hasApiKey
                ? 'Gemini AI'
                : isAiEnabled
                  ? 'Gemini AI: Açık'
                  : 'Gemini AI: Kapalı'}
            </span>
          </button>

          {/* Quick Export Dropdown */}
          <div className="relative" ref={exportRef}>
            <button
              type="button"
              onClick={() => setExportOpen((v) => !v)}
              aria-expanded={exportOpen}
              aria-haspopup="menu"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Dışa Aktar</span>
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
                <button
                  type="button"
                  role="menuitem"
                  disabled={!hasQaReport}
                  onClick={() => {
                    onDownloadMqmHtml();
                    setExportOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Award className="h-3.5 w-3.5 text-indigo-400" />
                  <span>MQM QA Sertifikası (.html / PDF)</span>
                </button>
              </div>
            )}
          </div>

          {/* Primary QA CTA */}
          <button
            type="button"
            onClick={onRunQa}
            disabled={isChecking || !hasContent}
            className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-indigo-500 to-violet-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:from-indigo-400 hover:to-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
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
