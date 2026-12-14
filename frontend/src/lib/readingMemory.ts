const SEEN_KEY = "wikitok.seen";
const HIDDEN_KEY = "wikitok.hidden";
const HISTORY_KEY = "wikitok.history";
export const HIDE_SENSITIVE_KEY = "wikitok.hideSensitive";

function readList(key: string): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

function writeList(key: string, values: string[], limit: number): void {
  try {
    localStorage.setItem(key, JSON.stringify(values.slice(-limit)));
  } catch {
    // Quota failures are surfaced by the likes store. Seen/hidden can drop quietly.
  }
}

export function loadSeen(): string[] {
  return readList(SEEN_KEY);
}

export function loadHidden(): string[] {
  return readList(HIDDEN_KEY);
}

export function rememberSeen(key: string): void {
  const next = readList(SEEN_KEY).filter((item) => item !== key);
  next.push(key);
  writeList(SEEN_KEY, next, 400);
}

export function rememberHidden(key: string): void {
  const next = readList(HIDDEN_KEY).filter((item) => item !== key);
  next.push(key);
  writeList(HIDDEN_KEY, next, 400);
}

export function forgetHidden(key: string): void {
  writeList(
    HIDDEN_KEY,
    readList(HIDDEN_KEY).filter((item) => item !== key),
    400
  );
}

export function loadHistory<T>(): T[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]") as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function saveHistory<T>(items: T[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 40)));
  } catch {
    // History is a convenience. A full disk should not break the feed.
  }
}

export function loadHideSensitive(): boolean {
  try {
    const saved = localStorage.getItem(HIDE_SENSITIVE_KEY);
    if (saved == null) return true;
    return saved !== "false";
  } catch {
    return true;
  }
}

const SCROLL_KEY = "wikitok.readerScroll";
const READER_STYLE_KEY = "wikitok.readerStyle";
const READ_LATER_KEY = "wikitok.readLater";

export type ReaderTextSize = "sm" | "md" | "lg";

export interface ReaderStyle {
  size: ReaderTextSize;
  serif: boolean;
}

export function loadReaderScroll(key: string): number {
  try {
    const parsed = JSON.parse(localStorage.getItem(SCROLL_KEY) || "{}") as unknown;
    if (!parsed || typeof parsed !== "object") return 0;
    const value = (parsed as Record<string, unknown>)[key];
    return typeof value === "number" && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function saveReaderScroll(key: string, top: number): void {
  try {
    const parsed = JSON.parse(localStorage.getItem(SCROLL_KEY) || "{}") as unknown;
    const saved = parsed && typeof parsed === "object" ? (parsed as Record<string, number>) : {};
    const entries = Object.entries(saved).filter((entry) => entry[0] !== key);
    if (top > 40) entries.push([key, Math.round(top)]);
    localStorage.setItem(SCROLL_KEY, JSON.stringify(Object.fromEntries(entries.slice(-50))));
  } catch {
    // Scroll memory is optional.
  }
}

export function loadReaderStyle(): ReaderStyle {
  try {
    const parsed = JSON.parse(localStorage.getItem(READER_STYLE_KEY) || "{}") as Partial<ReaderStyle>;
    const size = parsed.size === "sm" || parsed.size === "lg" ? parsed.size : "md";
    return { size, serif: Boolean(parsed.serif) };
  } catch {
    return { size: "md", serif: false };
  }
}

export function saveReaderStyle(style: ReaderStyle): void {
  try {
    localStorage.setItem(READER_STYLE_KEY, JSON.stringify(style));
  } catch {
    // The in-memory choice still applies for this session.
  }
}

export function loadReadLater<T>(): T[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(READ_LATER_KEY) || "[]") as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function saveReadLater<T>(items: T[]): void {
  try {
    localStorage.setItem(READ_LATER_KEY, JSON.stringify(items.slice(0, 80)));
  } catch {
    // The queue stays in memory when storage is full.
  }
}

export function saveHideSensitive(value: boolean): void {
  try {
    localStorage.setItem(HIDE_SENSITIVE_KEY, value ? "true" : "false");
  } catch {
    // The in-memory toggle still applies for this session.
  }
}
