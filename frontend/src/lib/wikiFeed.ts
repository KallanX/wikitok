import type { Language } from "../languages";
import { APP_VERSION } from "../version";
import type { WikiArticle, WikiThumbnail } from "./article";
import { likeKey } from "./likeKey";
import { isDisambiguation, looksSensitive } from "./sensitive";
import {
  daysBefore,
  FEED_PAGE_SIZE,
  POPULAR_LOOKBACK_DAYS,
  previousUtcDay,
  splitUtcDay,
  yesterdayUtcDay,
  type FeedCursor,
} from "./feedCursor";
import { topicDiscoveryQuery, topicSearchTerm } from "./topics";
import { withVariant } from "./variantUrl";

const API_HEADERS = {
  "Api-User-Agent": `WikiTok/${APP_VERSION} (https://github.com/KallanX/wikitok)`,
};
const REQUEST_TIMEOUT_MS = 12_000;

export class WikiRequestError extends Error {
  readonly timedOut: boolean;
  readonly status: number;

  constructor(message: string, timedOut = false, status = 0) {
    super(message);
    this.name = "WikiRequestError";
    this.timedOut = timedOut;
    this.status = status;
  }
}

interface RawPage {
  title?: string;
  varianttitles?: Record<string, string>;
  extract?: string;
  pageid?: number;
  missing?: string;
  canonicalurl?: string;
  thumbnail?: WikiThumbnail;
  pageprops?: Record<string, unknown>;
  categories?: { title: string }[];
  index?: number;
}

interface QueryPayload {
  query?: { pages?: Record<string, RawPage> };
  continue?: { gsroffset?: number | string };
  error?: { code?: string; info?: string };
}

export interface FeedBatch {
  articles: WikiArticle[];
  timedOut: boolean;
  failed: boolean;
}

export interface FeedLoad {
  articles: WikiArticle[];
  timedOut: boolean;
  failed: boolean;
  exhausted: boolean;
  cursor: FeedCursor | null;
  needsLikes: boolean;
}

interface PageBatch extends FeedBatch {
  nextOffset?: string;
}

const EMPTY_LOAD: FeedLoad = {
  articles: [],
  timedOut: false,
  failed: false,
  exhausted: false,
  cursor: null,
  needsLikes: false,
};

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function fetchWiki(
  url: string,
  parent: AbortSignal,
  attempt = 0,
  headers: HeadersInit = API_HEADERS
): Promise<unknown> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const signal = AbortSignal.any([parent, timeout]);
  let response: Response;
  try {
    response = await fetch(url, { signal, headers });
  } catch (error) {
    if (parent.aborted) throw error;
    if (timeout.aborted) throw new WikiRequestError("The Wikipedia request timed out.", true);
    throw error;
  }

  if (response.status === 429 && attempt < 1) {
    const retryAfter = Number(response.headers.get("Retry-After"));
    const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1500;
    await sleep(Math.min(delay, 5000), parent);
    return fetchWiki(url, parent, attempt + 1, headers);
  }
  if (!response.ok) {
    throw new WikiRequestError(`Wikipedia responded with ${response.status}`, false, response.status);
  }

  const data = (await response.json()) as QueryPayload;
  if (data?.error?.code === "maxlag" && attempt < 1) {
    await sleep(1500, parent);
    return fetchWiki(url, parent, attempt + 1, headers);
  }
  if (data?.error) {
    throw new WikiRequestError(data.error.info || "Wikipedia request failed");
  }
  return data;
}

async function safeWiki(
  url: string,
  signal: AbortSignal,
  headers?: HeadersInit
): Promise<FeedBatch & { data?: unknown }> {
  try {
    const data = await fetchWiki(url, signal, 0, headers);
    return { data, articles: [], timedOut: false, failed: false };
  } catch (error) {
    if (signal.aborted) throw error;
    const timedOut = error instanceof WikiRequestError && error.timedOut;
    return { articles: [], timedOut, failed: !timedOut };
  }
}

function queryUrl(api: string, params: Record<string, string>): string {
  return `${api}${new URLSearchParams({
    format: "json",
    origin: "*",
    maxlag: "5",
    ...params,
  }).toString()}`;
}

const PAGE_FIELDS: Record<string, string> = {
  action: "query",
  prop: "extracts|info|pageimages|pageprops|categories",
  inprop: "url|varianttitles",
  exintro: "1",
  exlimit: "max",
  exsentences: "6",
  explaintext: "1",
  piprop: "thumbnail",
  pithumbsize: "800",
  pilimit: "max",
  ppprop: "disambiguation",
  cllimit: "max",
  clshow: "!hidden",
};

export function pagesFromPayload(
  data: unknown,
  lang: Language,
  hideSensitive: boolean
): WikiArticle[] {
  const pages = Object.values(((data as QueryPayload)?.query?.pages ?? {}) as Record<string, RawPage>);
  const articles: WikiArticle[] = [];
  for (const page of pages) {
    if (!page || typeof page.pageid !== "number" || page.missing != null || !page.title) continue;
    if (isDisambiguation(page)) continue;
    const categories = (page.categories ?? []).map((category) => category.title).filter(Boolean);
    if (hideSensitive && looksSensitive(page.title, categories)) continue;
    const extract = (page.extract || "").trim();
    if (extract.length <= 20 || !page.thumbnail?.source) continue;
    articles.push({
      title: page.title,
      displaytitle: page.varianttitles?.[lang.id] || page.title,
      extract,
      pageid: page.pageid,
      lang: lang.id,
      thumbnail: page.thumbnail,
      categories,
      url: withVariant(
        page.canonicalurl || `${lang.article}${encodeURIComponent(page.title)}`,
        lang.id
      ),
    });
  }
  return articles;
}

function keepFresh(articles: WikiArticle[], seen: Set<number>, hidden: Set<string>): WikiArticle[] {
  return articles.filter(
    (article) => !seen.has(article.pageid) && !hidden.has(likeKey(article))
  );
}

function dedupe(articles: WikiArticle[]): WikiArticle[] {
  const seen = new Set<string>();
  const unique: WikiArticle[] = [];
  for (const article of articles) {
    const key = likeKey(article);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(article);
  }
  return unique;
}

async function queryPages(
  lang: Language,
  params: Record<string, string>,
  signal: AbortSignal,
  hideSensitive: boolean,
  seen: Set<number>,
  hidden: Set<string>
): Promise<PageBatch> {
  const result = await safeWiki(queryUrl(lang.api, { ...PAGE_FIELDS, ...params }), signal);
  if (!result.data) return result;
  const offset = (result.data as QueryPayload).continue?.gsroffset;
  return {
    articles: keepFresh(pagesFromPayload(result.data, lang, hideSensitive), seen, hidden),
    timedOut: false,
    failed: false,
    nextOffset: offset == null || offset === "" ? undefined : String(offset),
  };
}

export async function fetchRandomBatch(
  lang: Language,
  signal: AbortSignal,
  hideSensitive: boolean,
  seen: Set<number>,
  hidden: Set<string>
): Promise<FeedBatch> {
  return queryPages(
    lang,
    { generator: "random", grnnamespace: "0", grnlimit: "20" },
    signal,
    hideSensitive,
    seen,
    hidden
  );
}

export async function fetchTopicBatch(
  lang: Language,
  topic: string,
  signal: AbortSignal,
  hideSensitive: boolean,
  seen: Set<number>,
  hidden: Set<string>,
  offset?: string
): Promise<PageBatch> {
  const discovery = topicDiscoveryQuery(topic);
  const fallback = topicSearchTerm(topic, lang.id);
  const queries = offset ? [discovery ?? fallback] : discovery ? [discovery, fallback] : [fallback];
  let last: PageBatch = { articles: [], timedOut: false, failed: true };
  for (const search of queries) {
    const params: Record<string, string> = {
      generator: "search",
      gsrsearch: search,
      gsrnamespace: "0",
      gsrlimit: String(FEED_PAGE_SIZE),
    };
    if (offset) params.gsroffset = offset;
    last = await queryPages(lang, params, signal, hideSensitive, seen, hidden);
    if (last.articles.length > 0 || last.timedOut || last.failed || last.nextOffset) return last;
  }
  return last;
}

function projectName(lang: Language): string {
  return new URL(lang.api).host.replace(/\.org$/, "");
}

const popularTitleCache = new Map<string, string[]>();
const todayArticleCache = new Map<string, WikiArticle[]>();

function titlesFromPopularPayload(data: unknown): string[] {
  const payload = data as { items?: { articles?: { article?: string }[] }[] };
  const titles: string[] = [];
  for (const item of payload.items?.[0]?.articles ?? []) {
    const name = item.article || "";
    if (
      !name ||
      name === "Main_Page" ||
      name === "-" ||
      /^(Special|Wikipedia|Portal|File|Category|Talk|User):/i.test(name)
    ) {
      continue;
    }
    titles.push(name.replace(/_/g, " "));
    if (titles.length >= 200) break;
  }
  return titles;
}

async function popularTitleList(
  lang: Language,
  day: string,
  signal: AbortSignal
): Promise<FeedBatch & { titles: string[] }> {
  const key = `${lang.id}:${day}`;
  const cached = popularTitleCache.get(key);
  if (cached) return { articles: [], timedOut: false, failed: false, titles: cached };
  const parts = splitUtcDay(day);
  const url = `https://wikimedia.org/api/rest_v1/metrics/pageviews/top/${projectName(lang)}/all-access/${parts.year}/${parts.month}/${parts.day}`;
  // The pageview host rejects the custom Api-User-Agent preflight, so this call stays header-free.
  const result = await safeWiki(url, signal, {});
  if (!result.data) return { ...result, titles: [] };
  const titles = titlesFromPopularPayload(result.data);
  popularTitleCache.set(key, titles);
  return { articles: [], timedOut: false, failed: false, titles };
}

interface FeedPage {
  pageid?: number;
  title?: string;
  displaytitle?: string;
  normalizedtitle?: string;
  extract?: string;
  description?: string;
  thumbnail?: WikiThumbnail;
  content_urls?: { desktop?: { page?: string } };
}

function feedTitle(page: FeedPage): string {
  const raw = (page.normalizedtitle || page.displaytitle || page.title || "").replace(/<[^>]+>/g, "").trim();
  if (raw.includes("_") && !raw.includes(" ")) return raw.replace(/_/g, " ");
  return raw;
}

function pagesFromOnThisDay(data: unknown, lang: Language, hideSensitive: boolean): WikiArticle[] {
  const record = data as Record<string, { pages?: FeedPage[] }[] | undefined>;
  const articles: WikiArticle[] = [];
  for (const bucket of ["selected", "events", "births", "deaths", "holidays"]) {
    for (const entry of record[bucket] ?? []) {
      for (const page of entry.pages ?? []) {
        const title = feedTitle(page);
        if (!page.pageid || !title) continue;
        const extract = (page.extract || page.description || "").trim();
        if (extract.length <= 20 || !page.thumbnail?.source) continue;
        if (hideSensitive && looksSensitive(title)) continue;
        const desktop = page.content_urls?.desktop?.page;
        articles.push({
          title,
          displaytitle: title,
          extract,
          pageid: page.pageid,
          lang: lang.id,
          thumbnail: page.thumbnail,
          url: withVariant(desktop || `${lang.article}${encodeURIComponent(title)}`, lang.id),
        });
      }
    }
  }
  return articles;
}

async function onThisDayList(
  lang: Language,
  signal: AbortSignal,
  hideSensitive: boolean,
  now = new Date()
): Promise<FeedBatch> {
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const day = String(now.getUTCDate()).padStart(2, "0");
  const key = `${lang.id}:${month}/${day}:${hideSensitive}`;
  const cached = todayArticleCache.get(key);
  if (cached) return { articles: cached, timedOut: false, failed: false };
  const host = new URL(lang.api).host;
  const result = await safeWiki(`https://${host}/api/rest_v1/feed/onthisday/all/${month}/${day}`, signal);
  if (!result.data) return result;
  const articles = dedupe(pagesFromOnThisDay(result.data, lang, hideSensitive));
  todayArticleCache.set(key, articles);
  return { articles, timedOut: false, failed: false };
}

export async function fetchParsedHtml(
  lang: Language,
  article: { pageid?: number; title?: string },
  signal: AbortSignal
): Promise<string> {
  const load = async (query: Record<string, string>) => {
    const result = await safeWiki(
      queryUrl(lang.api, {
        action: "parse",
        prop: "text",
        variant: lang.id,
        ...query,
      }),
      signal
    );
    const data = result.data as { parse?: { text?: { "*"?: string } } } | undefined;
    return data?.parse?.text?.["*"] || "";
  };

  if (article.pageid) {
    const html = await load({ pageid: String(article.pageid) });
    if (html) return html;
  }
  if (article.title) return load({ page: article.title });
  return "";
}

export async function fetchArticlesByTitles(
  lang: Language,
  titles: string[],
  signal: AbortSignal,
  hideSensitive: boolean
): Promise<WikiArticle[]> {
  if (titles.length === 0) return [];
  const batch = await queryPages(lang, { titles: titles.join("|") }, signal, hideSensitive, new Set(), new Set());
  return batch.articles;
}

export async function fetchArticleById(
  lang: Language,
  pageid: number,
  signal: AbortSignal,
  hideSensitive: boolean
): Promise<WikiArticle | null> {
  const batch = await queryPages(
    lang,
    { pageids: String(pageid) },
    signal,
    hideSensitive,
    new Set(),
    new Set()
  );
  return batch.articles[0] ?? null;
}

export interface LangLink {
  lang: string;
  autonym: string;
  title: string;
  url: string;
}

export async function fetchLangLinks(
  lang: Language,
  pageid: number,
  signal: AbortSignal
): Promise<LangLink[]> {
  const result = await safeWiki(
    queryUrl(lang.api, {
      action: "query",
      prop: "langlinks",
      lllimit: "80",
      llprop: "url|autonym|langname",
      pageids: String(pageid),
    }),
    signal
  );
  if (!result.data) return [];
  const pages = Object.values(
    ((result.data as QueryPayload).query?.pages ?? {}) as Record<
      string,
      { langlinks?: { lang: string; autonym?: string; "*": string; url?: string }[] }
    >
  );
  const links = pages[0]?.langlinks ?? [];
  return links
    .filter((link) => link.lang && link["*"])
    .map((link) => ({
      lang: link.lang,
      autonym: link.autonym || link.lang,
      title: link["*"],
      url: link.url || "",
    }));
}

export async function searchArticles(
  lang: Language,
  term: string,
  signal: AbortSignal,
  hideSensitive: boolean
): Promise<WikiArticle[]> {
  const query = term.trim();
  if (query.length < 2) return [];
  const batch = await queryPages(
    lang,
    {
      generator: "search",
      gsrsearch: query,
      gsrnamespace: "0",
      gsrlimit: "8",
    },
    signal,
    hideSensitive,
    new Set(),
    new Set()
  );
  return batch.articles;
}

export async function fetchRelatedArticles(
  lang: Language,
  title: string,
  signal: AbortSignal,
  hideSensitive: boolean,
  seen: Set<number>,
  hidden: Set<string>
): Promise<WikiArticle[]> {
  const batch = await queryPages(
    lang,
    {
      generator: "search",
      gsrsearch: `morelike:${title}`,
      gsrnamespace: "0",
      gsrlimit: "8",
    },
    signal,
    hideSensitive,
    seen,
    hidden
  );
  return batch.articles.filter((article) => article.title !== title);
}

function pageLoad(batch: PageBatch, cursor: FeedCursor | null): FeedLoad {
  const finished = !batch.nextOffset && !batch.failed && !batch.timedOut;
  return {
    articles: batch.articles,
    timedOut: batch.timedOut,
    failed: batch.failed && batch.articles.length === 0,
    exhausted: finished,
    cursor: finished ? null : cursor,
    needsLikes: false,
  };
}

async function loadPopular(input: {
  lang: Language;
  signal: AbortSignal;
  hideSensitive: boolean;
  seen: Set<number>;
  hidden: Set<string>;
  cursor: FeedCursor | null;
  now: Date;
}): Promise<FeedLoad> {
  const start = yesterdayUtcDay(input.now);
  let day = input.cursor?.day ?? start;
  let index = input.cursor?.index ?? 0;
  for (let hop = 0; hop < 6; hop += 1) {
    if (daysBefore(start, day) > POPULAR_LOOKBACK_DAYS) return { ...EMPTY_LOAD, exhausted: true };
    const listed = await popularTitleList(input.lang, day, input.signal);
    if (listed.timedOut || listed.failed) {
      return { ...EMPTY_LOAD, timedOut: listed.timedOut, failed: listed.failed, cursor: { day, index } };
    }
    if (index >= listed.titles.length) {
      day = previousUtcDay(day);
      index = 0;
      continue;
    }
    const slice = listed.titles.slice(index, index + FEED_PAGE_SIZE);
    const batch = await queryPages(
      input.lang,
      { titles: slice.join("|") },
      input.signal,
      input.hideSensitive,
      input.seen,
      input.hidden
    );
    if (batch.timedOut || batch.failed) {
      return { ...EMPTY_LOAD, timedOut: batch.timedOut, failed: batch.failed, cursor: { day, index } };
    }
    const nextIndex = index + slice.length;
    const cursor =
      nextIndex >= listed.titles.length ? { day: previousUtcDay(day), index: 0 } : { day, index: nextIndex };
    const finished = daysBefore(start, cursor.day ?? day) > POPULAR_LOOKBACK_DAYS;
    if (batch.articles.length > 0) {
      return {
        articles: batch.articles,
        timedOut: false,
        failed: false,
        exhausted: finished,
        cursor: finished ? null : cursor,
        needsLikes: false,
      };
    }
    if (finished) return { ...EMPTY_LOAD, exhausted: true };
    day = cursor.day ?? day;
    index = cursor.index ?? 0;
  }
  const exhausted = daysBefore(start, day) > POPULAR_LOOKBACK_DAYS;
  return { ...EMPTY_LOAD, exhausted, cursor: exhausted ? null : { day, index } };
}

async function loadToday(input: {
  lang: Language;
  signal: AbortSignal;
  hideSensitive: boolean;
  seen: Set<number>;
  hidden: Set<string>;
  cursor: FeedCursor | null;
  now: Date;
}): Promise<FeedLoad> {
  const listed = await onThisDayList(input.lang, input.signal, input.hideSensitive, input.now);
  if (listed.timedOut || listed.failed) {
    return { ...EMPTY_LOAD, timedOut: listed.timedOut, failed: listed.failed, cursor: input.cursor };
  }
  let index = input.cursor?.index ?? 0;
  let fresh: WikiArticle[] = [];
  for (let hop = 0; hop < 6 && index < listed.articles.length && fresh.length === 0; hop += 1) {
    const slice = listed.articles.slice(index, index + FEED_PAGE_SIZE);
    index += slice.length;
    fresh = keepFresh(slice, input.seen, input.hidden);
  }
  const exhausted = fresh.length === 0 && index >= listed.articles.length;
  return {
    articles: fresh,
    timedOut: false,
    failed: false,
    exhausted,
    cursor: exhausted ? null : { index },
    needsLikes: false,
  };
}

async function loadTopic(input: {
  lang: Language;
  topic: string;
  signal: AbortSignal;
  hideSensitive: boolean;
  seen: Set<number>;
  hidden: Set<string>;
  cursor: FeedCursor | null;
}): Promise<FeedLoad> {
  let offset = input.cursor?.gsroffset;
  let last: PageBatch = { articles: [], timedOut: false, failed: true };
  for (let hop = 0; hop < 4; hop += 1) {
    last = await fetchTopicBatch(
      input.lang,
      input.topic,
      input.signal,
      input.hideSensitive,
      input.seen,
      input.hidden,
      offset
    );
    if (last.timedOut || last.failed) break;
    if (last.articles.length > 0 || !last.nextOffset) break;
    offset = last.nextOffset;
  }
  const cursor = last.nextOffset ? { gsroffset: last.nextOffset } : null;
  return pageLoad(last, last.articles.length > 0 || last.nextOffset ? cursor : null);
}

async function loadForYou(input: {
  lang: Language;
  signal: AbortSignal;
  hideSensitive: boolean;
  seen: Set<number>;
  hidden: Set<string>;
  cursor: FeedCursor | null;
  seeds: string[];
}): Promise<FeedLoad> {
  const seeds = input.seeds.map((title) => title.trim()).filter(Boolean).slice(0, 5);
  if (seeds.length === 0) return { ...EMPTY_LOAD, exhausted: true, needsLikes: true };
  let offset = input.cursor?.gsroffset;
  let last: PageBatch = { articles: [], timedOut: false, failed: true };
  for (let hop = 0; hop < 4; hop += 1) {
    const params: Record<string, string> = {
      generator: "search",
      gsrsearch: `morelike:${seeds.join("|")}`,
      gsrnamespace: "0",
      gsrlimit: String(FEED_PAGE_SIZE),
    };
    if (offset) params.gsroffset = offset;
    last = await queryPages(input.lang, params, input.signal, input.hideSensitive, input.seen, input.hidden);
    if (last.timedOut || last.failed) break;
    if (last.articles.length > 0 || !last.nextOffset) break;
    offset = last.nextOffset;
  }
  const cursor = last.nextOffset ? { gsroffset: last.nextOffset } : null;
  return pageLoad(last, last.articles.length > 0 || last.nextOffset ? cursor : null);
}

export async function loadFeed(input: {
  lang: Language;
  topic: string;
  signal: AbortSignal;
  hideSensitive: boolean;
  seen: Set<number>;
  hidden: Set<string>;
  cursor?: FeedCursor | null;
  seeds?: string[];
  now?: Date;
}): Promise<FeedLoad> {
  const { lang, topic, signal, hideSensitive, hidden } = input;
  const seen = new Set(input.seen);
  const cursor = input.cursor ?? null;
  const now = input.now ?? new Date();
  if (topic === "popular") {
    return loadPopular({ lang, signal, hideSensitive, seen, hidden, cursor, now });
  }
  if (topic === "today") {
    return loadToday({ lang, signal, hideSensitive, seen, hidden, cursor, now });
  }
  if (topic === "foryou") {
    return loadForYou({ lang, signal, hideSensitive, seen, hidden, cursor, seeds: input.seeds ?? [] });
  }
  if (topic === "all") {
    let collected: WikiArticle[] = [];
    let timedOut = false;
    let failed = false;
    for (let attempt = 0; attempt < 3 && collected.length === 0; attempt += 1) {
      const [first, second] = await Promise.all([
        fetchRandomBatch(lang, signal, hideSensitive, seen, hidden),
        fetchRandomBatch(lang, signal, hideSensitive, seen, hidden),
      ]);
      timedOut = timedOut || first.timedOut || second.timedOut;
      failed = failed || first.failed || second.failed;
      collected = dedupe([...collected, ...first.articles, ...second.articles]);
      for (const article of collected) seen.add(article.pageid);
      if (timedOut && collected.length > 0) break;
    }
    return {
      articles: collected,
      timedOut,
      failed: failed && collected.length === 0,
      exhausted: false,
      cursor: null,
      needsLikes: false,
    };
  }

  return loadTopic({ lang, topic, signal, hideSensitive, seen, hidden, cursor });
}
