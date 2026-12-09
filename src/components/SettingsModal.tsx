import { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, Sparkles, Trash2, X } from 'lucide-react';
import { AVAILABLE_GEMINI_MODELS } from '../engine/geminiQa';
import type { GeminiSettings } from '../types/qa';

interface SettingsModalProps {
  isOpen: boolean;
  settings: GeminiSettings;
  onSave: (next: GeminiSettings) => void;
  onClose: () => void;
}

export function SettingsModal({
  isOpen,
  settings,
  onSave,
  onClose,
}: SettingsModalProps) {
  const [apiKey, setApiKey] = useState(settings.apiKey);
  const [model, setModel] = useState(settings.model);
  const [showKey, setShowKey] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setApiKey(settings.apiKey);
      setModel(settings.model);
      setShowKey(false);
    }
  }, [isOpen, settings]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({ apiKey: apiKey.trim(), model });
    onClose();
  };

  const handleClearKey = () => {
    setApiKey('');
    onSave({ apiKey: '', model });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-700/80 bg-[#111827] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300">
              <Sparkles className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="settings-modal-title"
                className="text-sm font-semibold text-slate-100"
              >
                Yapay Zekâ (Gemini) QA Ayarları
              </h2>
              <p className="text-xs text-slate-400">
                Semantik anlam kayması, üslup ve çeviri kokusu denetimi
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
            aria-label="Kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div>
            <label
              htmlFor="gemini-api-key"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-200"
            >
              <KeyRound className="h-3.5 w-3.5 text-indigo-400" />
              Gemini API Anahtarı
            </label>
            <div className="relative">
              <input
                id="gemini-api-key"
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="AIzaSy..."
                autoComplete="off"
                className="w-full rounded-lg border border-slate-700 bg-[#0B0F19] py-2.5 pl-3 pr-10 font-mono text-xs text-slate-100 placeholder-slate-600 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-200"
                aria-label={showKey ? 'Anahtarı gizle' : 'Anahtarı göster'}
              >
                {showKey ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-400">
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>
                API anahtarınız yalnızca tarayıcınızdaki{' '}
                <code className="text-slate-300">localStorage</code> alanında
                saklanır ve doğrudan Google Gemini API&apos;sine iletilir.
              </span>
            </p>
          </div>

          <div>
            <label
              htmlFor="gemini-model"
              className="mb-1.5 block text-xs font-medium text-slate-200"
            >
              Gemini Modeli
            </label>
            <select
              id="gemini-model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#0B0F19] px-3 py-2.5 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              {AVAILABLE_GEMINI_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#0D1322] p-3 text-[11px] text-slate-400">
            <p className="font-medium text-slate-300">
              Yapay Zekâ QA hangi başlıkları kontrol eder?
            </p>
            <ul className="mt-1.5 space-y-1">
              <li>
                • <span className="text-rose-300">Anlam Kayması (Mistranslation)</span>
              </li>
              <li>
                • <span className="text-amber-300">Üslup / Register Tutarsızlığı</span>
              </li>
              <li>
                • <span className="text-sky-300">Çeviri Kokusu (Unnatural Phrasing)</span>
              </li>
            </ul>
          </div>

          {/* Footer Buttons */}
          <div className="flex items-center justify-between border-t border-slate-800 pt-4">
            {settings.apiKey ? (
              <button
                type="button"
                onClick={handleClearKey}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Anahtarı Sil
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-slate-800"
              >
                İptal
              </button>
              <button
                type="submit"
                className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-500/20 transition hover:bg-indigo-400"
              >
                Kaydet
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
