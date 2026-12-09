import { SEVERITY_LABELS, type Project, type QaIssue, type Segment } from '../types/qa';

function sanitizeFileName(name: string): string {
  const cleaned = name
    .trim()
    .toLocaleLowerCase('tr-TR')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'lingoguard-proje';
}

function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function copyTargetToClipboard(targetText: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(targetText);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = targetText;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

export function downloadTargetAsTxt(projectName: string, targetText: string): void {
  const slug = sanitizeFileName(projectName);
  triggerFileDownload(`${slug}-ceviri.txt`, targetText, 'text/plain;charset=utf-8');
}

export function downloadQaReportAsMarkdown(
  project: Project,
  segments: Segment[],
  issues: QaIssue[]
): void {
  const slug = sanitizeFileName(project.name);
  const now = new Date().toLocaleString('tr-TR');
  const confirmedCount = segments.filter((s) => project.confirmedSegmentIds[s.id]).length;
  const pct = segments.length > 0 ? Math.round((confirmedCount / segments.length) * 100) : 0;

  const openIssues = issues.filter((i) => !i.applied);
  const criticalCount = openIssues.filter((i) => i.severity === 'critical').length;
  const warningCount = openIssues.filter((i) => i.severity === 'warning').length;
  const suggestionCount = openIssues.filter((i) => i.severity === 'suggestion').length;

  const lines: string[] = [
    `# LingoGuard QA Raporu — ${project.name}`,
    '',
    `- **Tarih:** ${now}`,
    `- **Segment İlerlemesi:** ${confirmedCount} / ${segments.length} onaylandı (%${pct})`,
    `- **Açık Bulgu Özeti:** Toplam ${openIssues.length} (Kritik: ${criticalCount}, Uyarı: ${warningCount}, Öneri: ${suggestionCount})`,
    '',
    '## Bulgular',
    '',
  ];

  if (issues.length === 0) {
    lines.push('Hiçbir kalite hatası bulunamadı.');
  } else {
    lines.push('| Segment | Önem | Kategori | Motor | Durum | Başlık | Açıklama | Düzeltme Önerisi |');
    lines.push('| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |');
    const escMd = (text: string) => text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
    for (const issue of issues) {
      lines.push(
        `| #${issue.segmentIndex} | ${SEVERITY_LABELS[issue.severity]} | ${escMd(issue.categoryLabel)} | ${
          issue.engine === 'ai' ? 'Gemini AI' : 'Kural'
        } | ${issue.applied ? 'Uygulandı' : 'Açık'} | ${escMd(issue.title)} | ${escMd(
          issue.description
        )} | ${escMd(issue.suggestedFix ?? '—')} |`
      );
    }
  }

  triggerFileDownload(`${slug}-qa-raporu.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
}

export function downloadQaReportAsCsv(projectName: string, issues: QaIssue[]): void {
  const slug = sanitizeFileName(projectName);
  const escCsv = (val: string) => `"${val.replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;

  const headers = [
    'Segment',
    'Önem',
    'Kategori',
    'Motor',
    'Durum',
    'Başlık',
    'Açıklama',
    'Düzeltme Önerisi',
  ];

  const rows = issues.map((issue) =>
    [
      `#${issue.segmentIndex}`,
      SEVERITY_LABELS[issue.severity],
      issue.categoryLabel,
      issue.engine === 'ai' ? 'Gemini AI' : 'Kural',
      issue.applied ? 'Uygulandı' : 'Açık',
      issue.title,
      issue.description,
      issue.suggestedFix ?? '',
    ]
      .map(escCsv)
      .join(',')
  );

  // Prefix UTF-8 BOM so Turkish characters open cleanly in Microsoft Excel
  const csvContent = '\uFEFF' + [headers.map(escCsv).join(','), ...rows].join('\r\n');
  triggerFileDownload(`${slug}-qa-raporu.csv`, csvContent, 'text/csv;charset=utf-8');
}
