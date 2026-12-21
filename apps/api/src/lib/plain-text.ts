function collectStrings(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    const s = value.trim();
    if (s) out.push(s);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) collectStrings(item, out);
  }
}

/**
 * Some models answer a chat question with a JSON object instead of plain text.
 * If the whole answer is a JSON object, join its text values into readable paragraphs.
 * Normal text (including text with braces inside sentences) is returned unchanged.
 */
export function toPlainAnswer(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) return raw;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return raw;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return raw;
  const parts: string[] = [];
  collectStrings(parsed, parts);
  return parts.length > 0 ? parts.join('\n\n') : raw;
}
