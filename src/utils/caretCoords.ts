export interface CaretViewportCoords {
  left: number;
  top: number;
  bottom: number;
  lineHeight: number;
}

const MIRROR_STYLE_PROPS = [
  'boxSizing',
  'width',
  'overflowX',
  'overflowY',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'borderTopStyle',
  'borderRightStyle',
  'borderBottomStyle',
  'borderLeftStyle',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'fontStyle',
  'fontVariant',
  'fontWeight',
  'fontStretch',
  'fontSize',
  'fontFamily',
  'lineHeight',
  'letterSpacing',
  'wordSpacing',
  'textAlign',
  'textTransform',
  'textIndent',
  'tabSize',
] as const;

let cachedMirrorEl: HTMLDivElement | null = null;

function getMirrorElement(): HTMLDivElement {
  if (cachedMirrorEl && cachedMirrorEl.isConnected) {
    return cachedMirrorEl;
  }
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.style.position = 'fixed';
  el.style.top = '-9999px';
  el.style.left = '-9999px';
  el.style.visibility = 'hidden';
  el.style.pointerEvents = 'none';
  el.style.whiteSpace = 'pre-wrap';
  el.style.wordWrap = 'break-word';
  el.style.overflowWrap = 'break-word';
  document.body.appendChild(el);
  cachedMirrorEl = el;
  return el;
}

/**
 * Computes viewport (position: fixed) coordinates for the caret at `position`
 * inside a `<textarea>` using a lightweight reusable mirror div.
 */
export function getTextareaCaretCoords(
  textarea: HTMLTextAreaElement,
  position: number
): CaretViewportCoords {
  const rect = textarea.getBoundingClientRect();
  const computed = window.getComputedStyle(textarea);
  const mirror = getMirrorElement();

  for (const prop of MIRROR_STYLE_PROPS) {
    mirror.style[prop] = computed[prop];
  }

  // Match exact rendered width so line wrapping matches 1:1
  mirror.style.width = `${rect.width}px`;
  mirror.style.height = 'auto';

  const safePos = Math.max(0, Math.min(position, textarea.value.length));
  mirror.textContent = textarea.value.slice(0, safePos);

  const marker = document.createElement('span');
  // Zero-width space ensures trailing empty lines still report accurate height/offset
  marker.textContent = textarea.value.slice(safePos, safePos + 1) || '\u200b';
  mirror.appendChild(marker);

  const parsedLineHeight = parseFloat(computed.lineHeight);
  const parsedFontSize = parseFloat(computed.fontSize) || 14;
  const lineHeight = Number.isFinite(parsedLineHeight)
    ? parsedLineHeight
    : Math.round(parsedFontSize * 1.5);

  const left = rect.left + marker.offsetLeft - textarea.scrollLeft;
  const top = rect.top + marker.offsetTop - textarea.scrollTop;

  // Clean children to avoid retaining references
  mirror.textContent = '';

  return {
    left: Math.max(rect.left, Math.min(left, rect.right)),
    top,
    bottom: top + lineHeight,
    lineHeight,
  };
}
