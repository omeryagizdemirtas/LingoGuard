import {
  LANGUAGE_OPTIONS,
  SEVERITY_LABELS,
  type LanguageCode,
  type Project,
  type QaIssue,
  type Segment,
} from '../types/qa';
import { countSourceWords } from './analysisUtils';

export type MqmVerdict = 'pass' | 'revision' | 'fail';

export interface MqmSummary {
  score: number;
  verdict: MqmVerdict;
  verdictLabel: string;
  totalSourceWords: number;
  wordFloor: number;
  criticalCount: number;
  warningCount: number;
  suggestionCount: number;
  totalPenalty: number;
}

export const MQM_WEIGHTS = {
  critical: 5,
  warning: 2,
  suggestion: 0.5,
} as const;

export function calculateMqmScore(
  segments: Segment[],
  issues: QaIssue[]
): MqmSummary {
  const totalSourceWords = segments.reduce(
    (sum, seg) => sum + countSourceWords(seg.source),
    0
  );
  // Floor of 100 words prevents tiny texts from plummeting unfairly on 1-2 issues
  const wordFloor = Math.max(100, totalSourceWords);

  const openIssues = issues.filter((i) => !i.applied);
  const criticalCount = openIssues.filter(
    (i) => i.severity === 'critical'
  ).length;
  const warningCount = openIssues.filter(
    (i) => i.severity === 'warning'
  ).length;
  const suggestionCount = openIssues.filter(
    (i) => i.severity === 'suggestion'
  ).length;

  const totalPenalty = Number(
    (
      criticalCount * MQM_WEIGHTS.critical +
      warningCount * MQM_WEIGHTS.warning +
      suggestionCount * MQM_WEIGHTS.suggestion
    ).toFixed(1)
  );

  const rawScore = 100 - (totalPenalty / wordFloor) * 100;
  const score = Number(Math.max(0, Math.min(100, rawScore)).toFixed(1));

  let verdict: MqmVerdict = 'fail';
  let verdictLabel = 'Kaldı (Fail)';
  if (score >= 95) {
    verdict = 'pass';
    verdictLabel = 'Geçti (Pass)';
  } else if (score >= 85) {
    verdict = 'revision';
    verdictLabel = 'Revizyon Gerekli';
  }

  return {
    score,
    verdict,
    verdictLabel,
    totalSourceWords,
    wordFloor,
    criticalCount,
    warningCount,
    suggestionCount,
    totalPenalty,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugify(name: string): string {
  return (
    name
      .trim()
      .toLocaleLowerCase('tr-TR')
      .replace(/ç/g, 'c')
      .replace(/ğ/g, 'g')
      .replace(/ı/g, 'i')
      .replace(/ö/g, 'o')
      .replace(/ş/g, 's')
      .replace(/ü/g, 'u')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'lingoguard-proje'
  );
}

export function buildMqmHtmlReport(
  project: Project,
  segments: Segment[],
  issues: QaIssue[],
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): string {
  const mqm = calculateMqmScore(segments, issues);
  const now = new Date().toLocaleString('tr-TR');
  const confirmedCount = segments.filter((s) =>
    Boolean(project.confirmedSegmentIds[s.id])
  ).length;
  const completionPct =
    segments.length > 0
      ? Math.round((confirmedCount / segments.length) * 100)
      : 0;

  const srcLangLabel =
    LANGUAGE_OPTIONS.find((l) => l.code === sourceLang)?.label ?? sourceLang;
  const tgtLangLabel =
    LANGUAGE_OPTIONS.find((l) => l.code === targetLang)?.label ?? targetLang;

  const verdictBadgeColor =
    mqm.verdict === 'pass'
      ? { bg: '#ecfdf5', text: '#047857', border: '#6ee7b7' }
      : mqm.verdict === 'revision'
        ? { bg: '#fffbeb', text: '#b45309', border: '#fcd34d' }
        : { bg: '#fff1f2', text: '#be123c', border: '#fda4af' };

  // Group counts by category
  const categoryCounts = new Map<string, number>();
  for (const issue of issues) {
    if (issue.applied) continue;
    categoryCounts.set(
      issue.categoryLabel,
      (categoryCounts.get(issue.categoryLabel) ?? 0) + 1
    );
  }

  const categoryRowsHtml =
    categoryCounts.size === 0
      ? `<tr><td colspan="2" style="text-align:center;color:#64748b;padding:14px;">Açık kategori hatası bulunmuyor.</td></tr>`
      : Array.from(categoryCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .map(
            ([cat, count]) => `
            <tr>
              <td>${escapeHtml(cat)}</td>
              <td style="text-align:right;font-weight:600;">${count}</td>
            </tr>`
          )
          .join('');

  const issueRowsHtml =
    issues.length === 0
      ? `<tr><td colspan="6" style="text-align:center;color:#047857;padding:24px;font-weight:600;">Tebrikler! Tüm segmentler kalite kontrolünden hatasız geçti.</td></tr>`
      : issues
          .map((issue) => {
            const sevStyle = issue.applied
              ? 'background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;'
              : issue.severity === 'critical'
                ? 'background:#fff1f2;color:#be123c;border:1px solid #fecdd3;'
                : issue.severity === 'warning'
                  ? 'background:#fffbeb;color:#b45309;border:1px solid #fde68a;'
                  : 'background:#f0f9ff;color:#0369a1;border:1px solid #bae6fd;';
            const statusText = issue.applied
              ? 'Uygulandı'
              : SEVERITY_LABELS[issue.severity];
            return `
            <tr style="${issue.applied ? 'opacity:0.65;' : ''}">
              <td style="font-family:monospace;font-weight:700;white-space:nowrap;">#${issue.segmentIndex}</td>
              <td style="white-space:nowrap;"><span class="pill" style="${sevStyle}">${escapeHtml(statusText)}</span></td>
              <td style="white-space:nowrap;">${escapeHtml(issue.categoryLabel)}</td>
              <td><strong>${escapeHtml(issue.title)}</strong><div style="margin-top:3px;color:#475569;">${escapeHtml(issue.description)}</div></td>
              <td style="font-size:12px;color:#0f766e;">${issue.suggestedFix ? escapeHtml(issue.suggestedFix) : '—'}</td>
              <td style="white-space:nowrap;font-size:11px;color:#64748b;">${issue.engine === 'ai' ? 'Gemini AI' : 'Kural'}</td>
            </tr>`;
          })
          .join('');

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>LingoGuard QA Sertifikası — ${escapeHtml(project.name)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 20px;
      background: #f1f5f9;
      color: #0f172a;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      line-height: 1.5;
    }
    .sheet {
      max-width: 1020px;
      margin: 0 auto;
      background: #ffffff;
      border-radius: 16px;
      border: 1px solid #e2e8f0;
      box-shadow: 0 10px 30px rgba(15, 23, 42, 0.06);
      overflow: hidden;
    }
    .topbar {
      background: linear-gradient(135deg, #1e1b4b 0%, #312e81 55%, #4338ca 100%);
      color: #ffffff;
      padding: 28px 32px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .brand { font-size: 13px; text-transform: uppercase; letter-spacing: 0.12em; color: #c7d2fe; font-weight: 700; }
    h1 { margin: 4px 0 6px; font-size: 24px; font-weight: 700; }
    .meta { font-size: 13px; color: #e0e7ff; }
    .print-btn {
      background: #ffffff;
      color: #312e81;
      border: none;
      border-radius: 10px;
      padding: 10px 18px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
    }
    .print-btn:hover { background: #eef2ff; }
    .content { padding: 28px 32px; }
    .hero-grid {
      display: grid;
      grid-template-columns: 1.2fr 2fr;
      gap: 20px;
      margin-bottom: 24px;
    }
    .score-card {
      border-radius: 14px;
      border: 1px solid ${verdictBadgeColor.border};
      background: ${verdictBadgeColor.bg};
      padding: 20px;
      display: flex;
      flex-direction: column;
      justify-content: center;
    }
    .score-label { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: ${verdictBadgeColor.text}; }
    .score-value { font-size: 44px; font-weight: 800; line-height: 1.1; margin: 6px 0; color: #0f172a; }
    .verdict-pill {
      display: inline-block;
      align-self: flex-start;
      padding: 4px 12px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      background: ${verdictBadgeColor.text};
      color: #ffffff;
    }
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
    }
    .stat-box {
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 14px;
      background: #f8fafc;
    }
    .stat-title { font-size: 11px; color: #64748b; text-transform: uppercase; font-weight: 600; }
    .stat-num { font-size: 20px; font-weight: 700; margin-top: 4px; color: #0f172a; }
    .stat-sub { font-size: 11px; color: #64748b; margin-top: 2px; }
    h2 { font-size: 15px; margin: 24px 0 10px; color: #1e293b; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th {
      text-align: left;
      background: #f8fafc;
      color: #475569;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 10px 12px;
      border-bottom: 1px solid #cbd5e1;
    }
    td { padding: 10px 12px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 6px; font-size: 11px; font-weight: 700; }
    .footer {
      padding: 16px 32px;
      background: #f8fafc;
      border-top: 1px solid #e2e8f0;
      font-size: 11px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
    }
    @media (max-width: 760px) {
      .hero-grid { grid-template-columns: 1fr; }
      .stats-grid { grid-template-columns: repeat(2, 1fr); }
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .sheet { box-shadow: none; border: none; border-radius: 0; }
      .print-btn { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="topbar">
      <div>
        <div class="brand">LingoGuard v0.6.0 • MQM Kalite Kontrol Sertifikası</div>
        <h1>${escapeHtml(project.name)}</h1>
        <div class="meta">Dil Çifti: <strong>${escapeHtml(srcLangLabel)} → ${escapeHtml(tgtLangLabel)}</strong> &nbsp;|&nbsp; Tarih: <strong>${escapeHtml(now)}</strong></div>
      </div>
      <button class="print-btn" onclick="window.print()">PDF Olarak Yazdır / Kaydet</button>
    </div>

    <div class="content">
      <div class="hero-grid">
        <div class="score-card">
          <div class="score-label">MQM Kalite Puanı</div>
          <div class="score-value">${mqm.score.toFixed(1)}<span style="font-size:20px;color:#64748b;font-weight:600;"> / 100</span></div>
          <span class="verdict-pill">${escapeHtml(mqm.verdictLabel)}</span>
          <div style="margin-top:10px;font-size:11px;color:#475569;">
            Toplam Ceza: <strong>${mqm.totalPenalty}</strong> puan &nbsp;•&nbsp; Taban: <strong>${mqm.wordFloor}</strong> kelime
          </div>
        </div>

        <div class="stats-grid">
          <div class="stat-box">
            <div class="stat-title">Segmentler</div>
            <div class="stat-num">${segments.length}</div>
            <div class="stat-sub">${confirmedCount} onaylı (%${completionPct})</div>
          </div>
          <div class="stat-box">
            <div class="stat-title">Kaynak Kelime</div>
            <div class="stat-num">${mqm.totalSourceWords}</div>
            <div class="stat-sub">MQM taban: ${mqm.wordFloor}</div>
          </div>
          <div class="stat-box">
            <div class="stat-title">Kritik (×5)</div>
            <div class="stat-num" style="color:#be123c;">${mqm.criticalCount}</div>
            <div class="stat-sub">${(mqm.criticalCount * 5).toFixed(1)} ceza puanı</div>
          </div>
          <div class="stat-box">
            <div class="stat-title">Uyarı (×2)</div>
            <div class="stat-num" style="color:#b45309;">${mqm.warningCount}</div>
            <div class="stat-sub">${(mqm.warningCount * 2).toFixed(1)} ceza puanı</div>
          </div>
          <div class="stat-box">
            <div class="stat-title">Öneri (×0.5)</div>
            <div class="stat-num" style="color:#0369a1;">${mqm.suggestionCount}</div>
            <div class="stat-sub">${(mqm.suggestionCount * 0.5).toFixed(1)} ceza puanı</div>
          </div>
          <div class="stat-box">
            <div class="stat-title">Toplam Bulgu</div>
            <div class="stat-num">${issues.length}</div>
            <div class="stat-sub">${issues.filter((i) => i.applied).length} çözüldü</div>
          </div>
        </div>
      </div>

      <h2>Kategori Dağılımı (Açık Bulgular)</h2>
      <table style="max-width:460px;margin-bottom:20px;">
        <thead>
          <tr><th>Kategori</th><th style="text-align:right;">Adet</th></tr>
        </thead>
        <tbody>${categoryRowsHtml}</tbody>
      </table>

      <h2>Detaylı Hata Listesi</h2>
      <table>
        <thead>
          <tr>
            <th>Seg</th>
            <th>Önem / Durum</th>
            <th>Kategori</th>
            <th>Açıklama</th>
            <th>Düzeltme Önerisi</th>
            <th>Motor</th>
          </tr>
        </thead>
        <tbody>${issueRowsHtml}</tbody>
      </table>
    </div>

    <div class="footer">
      <span>LingoGuard CAT + QA Studio v0.6.0 ile oluşturuldu</span>
      <span>MQM Ağırlıkları: Kritik = 5, Uyarı = 2, Öneri = 0.5 (≥95 Geçti, 85–94.9 Revizyon, &lt;85 Kaldı)</span>
    </div>
  </div>
</body>
</html>`;
}

export function downloadMqmHtmlReport(
  project: Project,
  segments: Segment[],
  issues: QaIssue[],
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): void {
  const html = buildMqmHtmlReport(
    project,
    segments,
    issues,
    sourceLang,
    targetLang
  );
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${slugify(project.name)}-qa-sertifikasi.html`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1200);
}
