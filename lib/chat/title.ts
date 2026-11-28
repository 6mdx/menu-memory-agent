export const TITLE_MAX = 40;

/** First-message title: whitespace collapsed, cut at a word boundary at or before 40 characters. */
export function makeTitle(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= TITLE_MAX) return t;
  const cut = t.lastIndexOf(" ", TITLE_MAX);
  return `${(cut > 0 ? t.slice(0, cut) : t.slice(0, TITLE_MAX)).trimEnd()}…`;
}

/** Text of a UIMessage parts array. Non-text parts and malformed entries are ignored. */
export function textOf(parts: unknown[]): string {
  return parts
    .map((p) => (p && typeof p === "object" && (p as { type?: unknown }).type === "text" ? (p as { text?: unknown }).text : undefined))
    .filter((t): t is string => typeof t === "string" && t.length > 0)
    .join(" ");
}
