import type { WikiArticle } from "./article";
import { languageFromId } from "./language";
import { likeKey } from "./likeKey";
import { fetchParsedHtml } from "./wikiFeed";
import { prepareWikipediaHtml } from "./wikiHtml";

const DB_NAME = "wikitok";
const STORE = "articles";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function loadCachedArticle(key: string): Promise<string | null> {
  try {
    const db = await openDb();
    const text = await requestResult(db.transaction(STORE).objectStore(STORE).get(key));
    db.close();
    return typeof text === "string" && text.trim() ? text : null;
  } catch {
    return null;
  }
}

export async function saveCachedArticle(key: string, html: string): Promise<void> {
  const stored = html.trim().slice(0, 400_000);
  if (!stored) return;
  const db = await openDb();
  await requestResult(db.transaction(STORE, "readwrite").objectStore(STORE).put(stored, key));
  db.close();
}

export async function cacheArticleHtml(article: WikiArticle): Promise<void> {
  try {
    const lang = languageFromId(article.lang);
    if (!lang) return;
    const raw = await fetchParsedHtml(lang, article, AbortSignal.timeout(12_000));
    if (!raw.trim()) return;
    await saveCachedArticle(likeKey(article), prepareWikipediaHtml(raw, article.url));
  } catch {
    // A failed download leaves the like itself saved.
  }
}
