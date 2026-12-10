import { useEffect, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Repeat2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AVAILABLE_GEMINI_MODELS } from '../engine/geminiQa';
import {
  DEFAULT_QA_EDITOR_SETTINGS,
  type GeminiSettings,
  type QaEditorSettings,
  type SettingsTab,
} from '../types/qa';

interface SettingsViewProps {
  activeTab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  geminiSettings: GeminiSettings;
  qaEditorSettings: QaEditorSettings;
  onSaveGemini: (next: GeminiSettings) => void;
  onSaveQaEditor: (next: QaEditorSettings) => void;
  onNotify: (msg: string) => void;
}

export function SettingsView({
  activeTab,
  onTabChange,
  geminiSettings,
  qaEditorSettings,
  onSaveGemini,
  onSaveQaEditor,
  onNotify,
}: SettingsViewProps) {
  const [apiKey, setApiKey] = useState(geminiSettings.apiKey);
  const [model, setModel] = useState(geminiSettings.model);
  const [aiEnabled, setAiEnabled] = useState(geminiSettings.enabled);
  const [showKey, setShowKey] = useState(false);

  const [qaDraft, setQaDraft] = useState<QaEditorSettings>(qaEditorSettings);

  useEffect(() => {
    setApiKey(geminiSettings.apiKey);
    setModel(geminiSettings.model);
    setAiEnabled(geminiSettings.enabled);
  }, [geminiSettings]);

  useEffect(() => {
    setQaDraft(qaEditorSettings);
  }, [qaEditorSettings]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedKey = apiKey.trim();
    const nextEnabled =
      trimmedKey.length > 0
        ? !geminiSettings.apiKey.trim()
          ? true
          : aiEnabled
        : false;

    onSaveGemini({
      apiKey: trimmedKey,
      model,
      enabled: nextEnabled,
    });
    onSaveQaEditor({
      ...qaDraft,
      minLengthRatioPct: Math.max(10, Math.min(95, qaDraft.minLengthRatioPct)),
      maxLengthRatioPct: Math.max(110, Math.min(500, qaDraft.maxLengthRatioPct)),
      maxSubtitleCps: Math.max(5, Math.min(50, qaDraft.maxSubtitleCps)),
      maxSubtitleLineLength: Math.max(
        20,
        Math.min(100, qaDraft.maxSubtitleLineLength)
      ),
    });
    onNotify('Ayarlar kaydedildi.');
  };

  const handleClearKey = () => {
    setApiKey('');
    setAiEnabled(false);
    onSaveGemini({ apiKey: '', model, enabled: false });
    onNotify('Gemini API anahtarı silindi.');
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300">
          {activeTab === 'qa-editor' ? (
            <SlidersHorizontal className="h-5 w-5" />
          ) : (
            <Sparkles className="h-5 w-5" />
          )}
        </div>
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            Uygulama Ayarları
          </h2>
          <p className="text-xs text-slate-400">
            Deterministik QA eşikleri, editör tercihleri ve Gemini API
            yapılandırması
          </p>
        </div>
      </div>

      {/* Tabbed Container */}
      <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#111827]/90">
        <div
          className="grid grid-cols-2 border-b border-slate-800 bg-[#0D1322] p-1.5"
          role="tablist"
          aria-label="Ayar sekmeleri"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'qa-editor'}
            onClick={() => onTabChange('qa-editor')}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition ${
              activeTab === 'qa-editor'
                ? 'bg-[#111827] text-slate-100 shadow-sm ring-1 ring-slate-700/80'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-indigo-400" />
            <span>QA &amp; Editör</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ai-api'}
            onClick={() => onTabChange('ai-api')}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition ${
              activeTab === 'ai-api'
                ? 'bg-[#111827] text-slate-100 shadow-sm ring-1 ring-slate-700/80'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
            <span>AI &amp; API</span>
            {apiKey.trim() && (
              <span
                className={`h-2 w-2 rounded-full ${
                  aiEnabled ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
            )}
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="space-y-4 p-5">
            {activeTab === 'qa-editor' ? (
              <>
                <div className="rounded-xl border border-slate-800 bg-[#0D1322]/80 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-200">
                      Kural Tabanlı (Deterministik) QA Kontrolleri
                    </span>
                    <button
                      type="button"
                      onClick={() => setQaDraft(DEFAULT_QA_EDITOR_SETTINGS)}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-400 transition hover:text-indigo-300"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Varsayılanlara Sıfırla
                    </button>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {(
                      [
                        {
                          key: 'checkNumbersAndDates',
                          label: 'Sayı ve Tarih Uyuşmazlığı',
                        },
                        {
                          key: 'checkLengthAnomaly',
                          label: 'Uzunluk Anomalisi',
                        },
                        {
                          key: 'checkGlossary',
                          label: 'Terimce & Yasaklı Terim',
                        },
                        {
                          key: 'checkTags',
                          label: 'Etiket (Tag) Uyuşmazlığı',
                        },
                        {
                          key: 'checkInconsistency',
                          label: 'Tutarsızlık Kontrolü (Xbench)',
                        },
                      ] as const
                    ).map((item) => (
                      <label
                        key={item.key}
                        className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-800/80 bg-[#0B0F19]/80 px-3 py-2.5 text-xs text-slate-200 transition hover:border-slate-700"
                      >
                        <input
                          type="checkbox"
                          checked={qaDraft[item.key]}
                          onChange={(e) =>
                            setQaDraft((prev) => ({
                              ...prev,
                              [item.key]: e.target.checked,
                            }))
                          }
                          className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                        />
                        <span>{item.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="grid gap-3.5 rounded-xl border border-slate-800 bg-[#0D1322]/80 p-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="setting-min-len"
                      className="mb-1 block text-[11px] font-medium text-slate-300"
                    >
                      Uzunluk Alt Sınırı (%)
                    </label>
                    <input
                      id="setting-min-len"
                      type="number"
                      min={10}
                      max={95}
                      value={qaDraft.minLengthRatioPct}
                      onChange={(e) =>
                        setQaDraft((prev) => ({
                          ...prev,
                          minLengthRatioPct: Number(e.target.value) || 45,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-[#0B0F19] px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="setting-max-len"
                      className="mb-1 block text-[11px] font-medium text-slate-300"
                    >
                      Uzunluk Üst Sınırı (%)
                    </label>
                    <input
                      id="setting-max-len"
                      type="number"
                      min={110}
                      max={500}
                      value={qaDraft.maxLengthRatioPct}
                      onChange={(e) =>
                        setQaDraft((prev) => ({
                          ...prev,
                          maxLengthRatioPct: Number(e.target.value) || 185,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-[#0B0F19] px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="setting-max-cps"
                      className="mb-1 block text-[11px] font-medium text-slate-300"
                    >
                      Altyazı Maks. Okuma Hızı (CPS)
                    </label>
                    <input
                      id="setting-max-cps"
                      type="number"
                      min={5}
                      max={50}
                      value={qaDraft.maxSubtitleCps}
                      onChange={(e) =>
                        setQaDraft((prev) => ({
                          ...prev,
                          maxSubtitleCps: Number(e.target.value) || 20,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-[#0B0F19] px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="setting-max-line"
                      className="mb-1 block text-[11px] font-medium text-slate-300"
                    >
                      Altyazı Maks. Satır Uzunluğu (krk)
                    </label>
                    <input
                      id="setting-max-line"
                      type="number"
                      min={20}
                      max={100}
                      value={qaDraft.maxSubtitleLineLength}
                      onChange={(e) =>
                        setQaDraft((prev) => ({
                          ...prev,
                          maxSubtitleLineLength: Number(e.target.value) || 42,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-[#0B0F19] px-3 py-2 font-mono text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-[#0D1322]/80 p-4">
                  <label className="flex cursor-pointer items-center justify-between gap-3 text-xs text-slate-200">
                    <div>
                      <span className="font-semibold">
                        Onaylanan segmentleri otomatik TM&apos;ye kaydet
                      </span>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        Segment <code>Ctrl+Enter</code> veya onay butonuyla
                        onaylandığında yerel Çeviri Belleğine otomatik kaydedilir.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={qaDraft.autoSaveToTmOnConfirm}
                      onChange={(e) =>
                        setQaDraft((prev) => ({
                          ...prev,
                          autoSaveToTmOnConfirm: e.target.checked,
                        }))
                      }
                      className="h-4 w-4 shrink-0 rounded border-slate-600 bg-slate-900 accent-emerald-500"
                    />
                  </label>
                </div>

                {/* v1.1.0 — Auto-Propagation */}
                <div className="rounded-xl border border-slate-800 bg-[#0D1322]/80 p-4">
                  <div className="mb-3 flex items-center gap-2">
                    <Repeat2 className="h-4 w-4 text-indigo-400" />
                    <span className="text-xs font-semibold text-slate-200">
                      Tekrar Eden Segmentler
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {(
                      [
                        {
                          key: 'autoPropagation',
                          label: 'Otomatik Yayılım (Auto-Propagation)',
                          description:
                            'Bir segment onaylandığında, birebir aynı kaynak metne sahip kilitsiz tekrarların hedefi bu çeviriyle otomatik doldurulur.',
                          dependsOnMain: false,
                        },
                        {
                          key: 'autoPropagationOverwriteConfirmed',
                          label: 'Onaylı segmentlerin üzerine yaz',
                          description:
                            'Kapalıyken yalnızca boş veya taslak (onaylanmamış) tekrarlara yayılır; onaylı tekrarlar korunur.',
                          dependsOnMain: true,
                        },
                        {
                          key: 'autoPropagationConfirm',
                          label: 'Yayılan segmentleri de onayla',
                          description:
                            'Kapalıyken yayılan tekrarlar inceleme için Taslak olarak işaretlenir; açıkken doğrudan Onaylandı durumuna alınır.',
                          dependsOnMain: true,
                        },
                      ] as const
                    ).map((item) => {
                      const disabled =
                        item.dependsOnMain && !qaDraft.autoPropagation;
                      const checked = qaDraft[item.key];
                      return (
                        <div
                          key={item.key}
                          className={`flex items-center justify-between gap-3 rounded-lg border border-slate-800/80 bg-[#0B0F19]/80 px-3 py-2.5 transition ${
                            item.dependsOnMain ? 'ml-4' : ''
                          } ${disabled ? 'opacity-45' : ''}`}
                        >
                          <div>
                            <span className="text-xs font-semibold text-slate-200">
                              {item.label}
                            </span>
                            <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                              {item.description}
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={checked}
                            aria-label={item.label}
                            disabled={disabled}
                            onClick={() =>
                              setQaDraft((prev) => ({
                                ...prev,
                                [item.key]: !prev[item.key],
                              }))
                            }
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:cursor-not-allowed ${
                              checked ? 'bg-indigo-500' : 'bg-slate-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                                checked ? 'translate-x-6' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* v1.1.0 Faz 2 — AutoSuggest */}
                <div className="rounded-xl border border-slate-800 bg-[#0D1322]/80 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-semibold text-slate-200">
                        Otomatik Tamamlama (AutoSuggest)
                      </span>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                        Yazarken terimce karşılıklarını, kaynak etiketlerini ve
                        sayı/bağlantı yer tutucularını imleç altında önerir (
                        <code>Ctrl+Space</code> ile manuel açılabilir,{' '}
                        <code>Tab</code> / <code>Enter</code> ile eklenir).
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={qaDraft.autoSuggestEnabled}
                      aria-label="Otomatik Tamamlama (AutoSuggest)"
                      onClick={() =>
                        setQaDraft((prev) => ({
                          ...prev,
                          autoSuggestEnabled: !prev.autoSuggestEnabled,
                        }))
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                        qaDraft.autoSuggestEnabled
                          ? 'bg-indigo-500'
                          : 'bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                          qaDraft.autoSuggestEnabled
                            ? 'translate-x-6'
                            : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0D1322] p-4">
                  <div>
                    <p className="text-xs font-semibold text-slate-100">
                      Gemini Yapay Zekâ Denetimi
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Anahtar kayıtlıyken üst çubuktaki Gemini AI butonundan da
                      doğrudan açıp kapatabilirsiniz.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={aiEnabled}
                    disabled={!apiKey.trim()}
                    onClick={() => setAiEnabled((v) => !v)}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-40 ${
                      aiEnabled ? 'bg-emerald-500' : 'bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                        aiEnabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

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
                      onChange={(e) => {
                        const val = e.target.value;
                        setApiKey(val);
                        if (val.trim() && !apiKey.trim()) {
                          setAiEnabled(true);
                        }
                      }}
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
                      API anahtarınız yalnızca yerel{' '}
                      <code className="text-slate-300">localStorage</code>{' '}
                      alanında saklanır ve doğrudan Google Gemini API&apos;sine
                      iletilir.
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

                <div className="rounded-lg border border-slate-800 bg-[#0D1322] p-3.5 text-[11px] text-slate-400">
                  <p className="font-medium text-slate-300">
                    Yapay Zekâ QA hangi başlıkları kontrol eder?
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    <li>
                      •{' '}
                      <span className="text-rose-300">
                        Anlam Kayması (Mistranslation)
                      </span>
                    </li>
                    <li>
                      •{' '}
                      <span className="text-amber-300">
                        Üslup / Register Tutarsızlığı
                      </span>
                    </li>
                    <li>
                      •{' '}
                      <span className="text-sky-300">
                        Çeviri Kokusu (Unnatural Phrasing)
                      </span>
                    </li>
                  </ul>
                </div>
              </>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-slate-800 bg-[#0D1322]/70 px-5 py-3.5">
            {activeTab === 'ai-api' && geminiSettings.apiKey ? (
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

            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-500/20 transition hover:bg-indigo-400"
            >
              <Check className="h-3.5 w-3.5" />
              Ayarları Kaydet
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
