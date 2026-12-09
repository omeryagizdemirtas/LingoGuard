export interface DiffToken {
  type: 'equal' | 'removed' | 'added';
  text: string;
}

function tokenizeWords(text: string): string[] {
  // Split into words + attached punctuation chunks for readable CAT diff
  return text.trim().split(/\s+/).filter(Boolean);
}

function normToken(token: string): string {
  return token.replace(/İ/g, 'i').toLowerCase().replace(/\u0307/g, '');
}

/**
 * Computes a word-level diff between the current source segment and a TM source match.
 * - 'equal': unchanged word
 * - 'removed': present in current source, absent in TM match
 * - 'added': present in TM match, absent in current source
 */
export function computeWordDiff(
  currentSource: string,
  tmSource: string
): DiffToken[] {
  const a = tokenizeWords(currentSource);
  const b = tokenizeWords(tmSource);
  const m = a.length;
  const n = b.length;

  // Standard LCS DP table
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (normToken(a[i]) === normToken(b[j])) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const tokens: DiffToken[] = [];
  let i = 0;
  let j = 0;

  while (i < m && j < n) {
    if (normToken(a[i]) === normToken(b[j])) {
      tokens.push({ type: 'equal', text: b[j] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      tokens.push({ type: 'removed', text: a[i] });
      i++;
    } else {
      tokens.push({ type: 'added', text: b[j] });
      j++;
    }
  }

  while (i < m) {
    tokens.push({ type: 'removed', text: a[i++] });
  }
  while (j < n) {
    tokens.push({ type: 'added', text: b[j++] });
  }

  return tokens;
}
