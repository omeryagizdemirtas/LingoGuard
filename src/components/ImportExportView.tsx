import {
  ArrowRight,
  Award,
  Copy,
  Download,
  FileCheck2,
  FileCode2,
  FileInput,
  FileSpreadsheet,
  FileText,
  Languages,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ImportedFileInfo, SegmentationMode } from '../types/qa';

interface ImportExportViewProps {
  sourceText: string;
  targetText: string;
  onSourceChange: (val: string) => void;
  onTargetChange: (val: string) => void;
  segmentationMode: SegmentationMode;
  onSegmentationModeChange: (mode: SegmentationMode) => void;
  importedFile?: ImportedFileInfo;
  segmentCount: number;
  hasTargetText: boolean;
  hasQaReport: boolean;
  onTriggerFileImport: () => void;
  onLoadSample: () => void;
  onClearAll: () => void;
  onGoToEditor: () => void;
  onCopyTarget: () => Promise<void>;
  onDownloadOriginalFormat: () => void;
  onDownloadTxt: () => void;
  onDownloadMarkdown: () => void;
  onDownloadCsv: () => void;
  onDownloadMqmHtml: () => void;
}

export function ImportExportView({
  sourceText,
  targetText,
  onSourceChange,
  onTargetChange,
  segmentationMode,
  onSegmentationModeChange,
  importedFile,
  segmentCount,
  hasTargetText,
  hasQaReport,
  onTriggerFileImport,
  onLoadSample,
  onClearAll,
  onGoToEditor,
  onCopyTarget,
  onDownloadOriginalFormat,
  onDownloadTxt,
  onDownloadMarkdown,
  onDownloadCsv,
  onDownloadMqmHtml,
}: ImportExportViewProps) {
  return (
    <div className="space-y-5">
      {/* Page Title */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            İçe / Dışa Aktar &amp; Ham Metin Düzenleyici
          </h2>
          <p className="text-xs text-slate-400">
            Gerçek çeviri dosyalarını yükleyin, ham metin yapıştırın veya
            tamamlanan çeviri/QA çıktılarını dışa aktarın.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onLoadSample}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/25"
          >
            <FileText className="h-3.5 w-3.5" />
            Örnek Yükle (EN→TR)
          </button>

          {segmentCount > 0 && (
            <button
              type="button"
              onClick={onGoToEditor}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-400"
            >
              <span>Editöre Geç ({segmentCount} segment)</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* File Import Dropzone Card */}
      <section className="rounded-xl border border-dashed border-cyan-500/45 bg-cyan-950/10 p-6 transition hover:border-cyan-400/70">
        <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-300">
              <Upload className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Dosya İçe Aktar (veya pencereye sürükleyip bırakın)
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Desteklenen formatlar:{' '}
                <span className="font-mono text-cyan-300">.docx</span> (Word),{' '}
                <span className="font-mono text-fuchsia-300">.srt</span>{' '}
                (Altyazı),{' '}
                <span className="font-mono text-amber-300">.json</span>{' '}
                (Yerelleştirme),{' '}
                <span className="font-mono text-emerald-300">
                  .xliff / .xlf
                </span>{' '}
                (CAT). Dosya yüklendiğinde otomatik olarak Editör sekmesine
                geçilir.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onTriggerFileImport}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 text-xs font-semibold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-400"
          >
            <Upload className="h-4 w-4" />
            Dosya Seç
          </button>
        </div>
      </section>

      {/* Raw Text Paste / Edit Section */}
      <section className="overflow-hidden rounded-xl border border-slate-800/90 bg-[#111827]/85">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-4 py-3">
          <div className="flex items-center gap-2">
            <FileInput className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Ham Metin İçe Aktar / Düzenle
            </h3>
            <span className="rounded-full border border-slate-700 bg-slate-800/80 px-2 py-0.5 font-mono text-[11px] text-slate-300">
              {segmentCount} segment
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!importedFile && (
              <div
                className="inline-flex rounded-lg border border-slate-800 bg-[#0B0F19] p-0.5 text-[11px]"
                role="group"
                aria-label="Segmentasyon modu"
              >
                <button
                  type="button"
                  onClick={() => onSegmentationModeChange('auto')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    segmentationMode === 'auto'
                      ? 'bg-indigo-500/20 text-indigo-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Satır + Cümle
                </button>
                <button
                  type="button"
                  onClick={() => onSegmentationModeChange('line')}
                  className={`rounded-md px-2.5 py-1 font-medium transition ${
                    segmentationMode === 'line'
                      ? 'bg-indigo-500/20 text-indigo-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Sadece Satır
                </button>
              </div>
            )}

            {(sourceText.trim() || targetText.trim() || importedFile) && (
              <button
                type="button"
                onClick={onClearAll}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Aktif Projeyi Temizle
              </button>
            )}
          </div>
        </div>

        {importedFile ? (
          <div className="p-5 text-xs text-slate-300">
            Bu proje yapılandırılmış{' '}
            <strong className="font-mono text-cyan-300">
              {importedFile.fileName}
            </strong>{' '}
            dosyasından oluşturulduğu için belge yapısı (stiller/zaman
            kodları/anahtarlar) korunur. Segmentleri düzenlemek için{' '}
            <button
              type="button"
              onClick={onGoToEditor}
              className="font-semibold text-indigo-300 underline underline-offset-2 hover:text-indigo-200"
            >
              Editör
            </button>{' '}
            sekmesine geçebilir veya yeni bir dosya yükleyebilirsiniz.
          </div>
        ) : (
          <div className="grid gap-4 p-4 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="source-textarea"
                  className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300"
                >
                  <Languages className="h-3.5 w-3.5 text-indigo-400" />
                  Kaynak Metin (Source)
                </label>
                <span className="font-mono text-[11px] text-slate-500">
                  {sourceText.length} karakter
                </span>
              </div>
              <textarea
                id="source-textarea"
                value={sourceText}
                onChange={(e) => onSourceChange(e.target.value)}
                rows={9}
                placeholder="Kaynak metni buraya yazın veya yapıştırın..."
                className="w-full resize-y rounded-lg border border-slate-700/80 bg-[#0B0F19] p-3 text-sm leading-relaxed text-slate-100 placeholder-slate-600 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="target-textarea"
                  className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300"
                >
                  <Languages className="h-3.5 w-3.5 text-emerald-400" />
                  Hedef Metin (Target)
                </label>
                <span className="font-mono text-[11px] text-slate-500">
                  {targetText.length} karakter
                </span>
              </div>
              <textarea
                id="target-textarea"
                value={targetText}
                onChange={(e) => onTargetChange(e.target.value)}
                rows={9}
                placeholder="Hedef çeviriyi buraya yazın veya yapıştırın..."
                className="w-full resize-y rounded-lg border border-slate-700/80 bg-[#0B0F19] p-3 text-sm leading-relaxed text-slate-100 placeholder-slate-600 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
              />
            </div>
          </div>
        )}
      </section>

      {/* Export Options Grid */}
      <section className="rounded-xl border border-slate-800/90 bg-[#111827]/85 p-4">
        <div className="mb-3 flex items-center gap-2">
          <Download className="h-4 w-4 text-emerald-400" />
          <h3 className="text-sm font-semibold text-slate-100">
            Dışa Aktarma Seçenekleri
          </h3>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {importedFile && (
            <button
              type="button"
              onClick={onDownloadOriginalFormat}
              className="flex items-start gap-3 rounded-xl border border-cyan-500/40 bg-cyan-500/10 p-3.5 text-left transition hover:bg-cyan-500/20"
            >
              <FileCheck2 className="mt-0.5 h-5 w-5 shrink-0 text-cyan-400" />
              <div>
                <p className="text-xs font-semibold text-cyan-200">
                  Orijinal Formatında Dışa Aktar (.{importedFile.format})
                </p>
                <p className="mt-0.5 text-[11px] text-cyan-200/75">
                  Biçimlendirme, zaman kodları veya anahtarlar korunarak indirir.
                </p>
              </div>
            </button>
          )}

          <button
            type="button"
            disabled={!hasTargetText}
            onClick={() => void onCopyTarget()}
            className="flex items-start gap-3 rounded-xl border border-slate-800 bg-[#0D1322] p-3.5 text-left transition hover:border-indigo-500/40 hover:bg-slate-800/60 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Copy className="mt-0.5 h-5 w-5 shrink-0 text-indigo-400" />
            <div>
              <p className="text-xs font-semibold text-slate-100">
                Hedef Çeviriyi Panoya Kopyala
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Tüm çevrilmiş hedef metni tek tıkla panoya kopyalar.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!hasTargetText}
            onClick={onDownloadTxt}
            className="flex items-start gap-3 rounded-xl border border-slate-800 bg-[#0D1322] p-3.5 text-left transition hover:border-emerald-500/40 hover:bg-slate-800/60 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileText className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            <div>
              <p className="text-xs font-semibold text-slate-100">
                Hedef Çeviriyi İndir (.txt)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Düz metin dosyası olarak kaydeder.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!hasQaReport}
            onClick={onDownloadMarkdown}
            className="flex items-start gap-3 rounded-xl border border-slate-800 bg-[#0D1322] p-3.5 text-left transition hover:border-violet-500/40 hover:bg-slate-800/60 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileCode2 className="mt-0.5 h-5 w-5 shrink-0 text-violet-400" />
            <div>
              <p className="text-xs font-semibold text-slate-100">
                QA Hata Raporunu İndir (.md)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Markdown tablo biçiminde kalite raporu.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!hasQaReport}
            onClick={onDownloadCsv}
            className="flex items-start gap-3 rounded-xl border border-slate-800 bg-[#0D1322] p-3.5 text-left transition hover:border-amber-500/40 hover:bg-slate-800/60 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <div>
              <p className="text-xs font-semibold text-slate-100">
                QA Hata Raporunu İndir (.csv)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Excel uyumlu UTF-8 BOM tablo çıktısı.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!hasQaReport}
            onClick={onDownloadMqmHtml}
            className="flex items-start gap-3 rounded-xl border border-slate-800 bg-[#0D1322] p-3.5 text-left transition hover:border-indigo-500/40 hover:bg-slate-800/60 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Award className="mt-0.5 h-5 w-5 shrink-0 text-indigo-400" />
            <div>
              <p className="text-xs font-semibold text-slate-100">
                MQM QA Sertifikası (.html / PDF)
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Yazdırılabilir kalite puanı sertifikası ve PDF raporu.
              </p>
            </div>
          </button>
        </div>
      </section>
    </div>
  );
}
