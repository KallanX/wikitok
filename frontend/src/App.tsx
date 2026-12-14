import { useEffect, useRef, useCallback, useState } from "react";
import { WikiCard } from "./components/WikiCard";
import { Loader2, Search, X, Download, ChevronUp, BookOpen, History, Upload, Bookmark, Undo2 } from "lucide-react";
import { LanguageSelector } from "./components/LanguageSelector";
import { SearchDialog } from "./components/SearchDialog";
import { HistoryDialog } from "./components/HistoryDialog";
import { UpdatePrompt } from "./components/UpdatePrompt";
import { InstallPrompt } from "./components/InstallPrompt";
import { ReadLaterDialog } from "./components/ReadLaterDialog";
import { useLikedArticles } from "./hooks/useLikedArticles";
import { useReadLater } from "./hooks/useReadLater";
import { useLocalization } from "./hooks/useLocalization";
import { useWikiArticles } from "./hooks/useWikiArticles";
import { useDialogBehavior } from "./hooks/useDialogBehavior";
import { ReaderModal } from "./components/ReaderModal";
import { TopicSelector } from "./components/TopicSelector";
import { LANGUAGES } from "./languages";
import type { WikiArticle } from "./lib/article";
import { articleLabel } from "./lib/article";
import { downloadJson } from "./lib/download";
import { likeKey } from "./lib/likeKey";
import { prefersReducedMotion } from "./lib/motion";
import { loadHideSensitive, loadHistory, rememberSeen, saveHideSensitive, saveHistory } from "./lib/readingMemory";
import { FEED_TOPICS } from "./lib/topics";
import { appArticleHref, readFeedLocation } from "./lib/variantUrl";
import { APP_VERSION } from "./version";

const RENDER_WINDOW = 2;

function App() {
  const [showAbout, setShowAbout] = useState(false);
  const [showLikes, setShowLikes] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showReadLater, setShowReadLater] = useState(false);
  const [undoHide, setUndoHide] = useState<{ article: WikiArticle; index: number } | null>(null);
  const [queueNote, setQueueNote] = useState<string | null>(null);
  const [collectionName, setCollectionName] = useState("");
  const [confirmDeleteCollection, setConfirmDeleteCollection] = useState(false);
  const [activeArticleForReader, setActiveArticleForReader] = useState<WikiArticle | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [collectionFilter, setCollectionFilter] = useState("all");
  const [importNote, setImportNote] = useState<string | null>(null);
  const [hasScrolled, setHasScrolled] = useState(false);
  const [activeArticleIndex, setActiveArticleIndex] = useState(0);
  const [hideSensitive, setHideSensitive] = useState(loadHideSensitive);
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  const [coarsePointer, setCoarsePointer] = useState(false);
  const [history, setHistory] = useState<WikiArticle[]>(() =>
    loadHistory<WikiArticle>().filter((item) => item && typeof item.pageid === "number" && typeof item.title === "string")
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const observerTarget = useRef<HTMLDivElement>(null);
  const aboutRef = useRef<HTMLDivElement>(null);
  const likesRef = useRef<HTMLDivElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const activeIndexRef = useRef(0);
  const observerLock = useRef(0);
  const linkedPage = useRef(typeof window === "undefined" ? undefined : readFeedLocation(window.location.search).pageid);
  const pendingScroll = useRef<number | null>(null);
  const articlesRef = useRef<WikiArticle[]>([]);

  const { likedArticles, toggleLike, storageWarning, setCollections, renameCollection, deleteCollection, importLikes } =
    useLikedArticles();
  const { readLater, saveForLater, removeForLater, isSavedForLater } = useReadLater();
  const { currentLanguage } = useLocalization();
  const likeTitles = likedArticles
    .filter((article) => !article.lang || article.lang === currentLanguage.id)
    .slice(0, 5)
    .map((article) => article.title);
  const {
    articles,
    loading,
    isFetchingMore,
    error,
    exhausted,
    needsLikes,
    topic,
    setTopic,
    fetchArticles,
    retry,
    openArticle,
    dismissArticle,
    restoreArticle,
    loadRelated,
  } = useWikiArticles(hideSensitive, likeTitles);
  const feedKey = `${currentLanguage.id}:${topic}`;
  const [seenFeed, setSeenFeed] = useState(feedKey);
  if (seenFeed !== feedKey) {
    setSeenFeed(feedKey);
    setActiveArticleIndex(0);
  }
  if (articles.length > 0 && activeArticleIndex >= articles.length) {
    setActiveArticleIndex(articles.length - 1);
  }

  const closeAbout = useCallback(() => setShowAbout(false), []);
  const closeLikes = useCallback(() => setShowLikes(false), []);
  useDialogBehavior(showAbout, closeAbout, aboutRef);
  useDialogBehavior(showLikes, closeLikes, likesRef);

  const rememberIndex = useCallback((index: number) => {
    activeIndexRef.current = index;
    setActiveArticleIndex(index);
    const article = articlesRef.current[index];
    if (!article) return;
    rememberSeen(likeKey(article));
    setHistory((prev) => {
      const next = [article, ...prev.filter((item) => likeKey(item) !== likeKey(article))].slice(0, 40);
      saveHistory(next);
      return next;
    });
  }, []);

  const scrollToIndex = useCallback(
    (index: number) => {
      if (!containerRef.current || index < 0 || index >= articles.length) return;
      observerLock.current = Date.now() + 700;
      rememberIndex(index);
      containerRef.current.scrollTo({
        top: index * containerRef.current.clientHeight,
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
      document.getElementById(`feed-card-${index}`)?.focus({ preventScroll: true });
    },
    [articles.length, rememberIndex]
  );

  const handleObserver = useCallback(
    (entries: IntersectionObserverEntry[]) => {
      const [target] = entries;
      if (target?.isIntersecting) fetchArticles();
    },
    [fetchArticles]
  );

  useEffect(() => {
    const root = containerRef.current;
    const target = observerTarget.current;
    if (!root || !target) return;
    const observer = new IntersectionObserver(handleObserver, {
      root,
      rootMargin: "100% 0px",
      threshold: 0.01,
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [handleObserver]);

  const commitVisibleIndex = useCallback(
    (force: boolean) => {
      const root = containerRef.current;
      if (!root || Date.now() < observerLock.current) return;
      const height = root.clientHeight;
      if (height <= 0) return;
      const position = root.scrollTop / height;
      const index = Math.round(position);
      // Ignore the middle of a swipe so a fast flick does not record every card it passes.
      if (!force && Math.abs(position - index) > 0.18) return;
      if (index !== activeIndexRef.current && index >= 0 && index < articlesRef.current.length) {
        rememberIndex(index);
      }
    },
    [rememberIndex]
  );

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const onScrollEnd = () => commitVisibleIndex(true);
    root.addEventListener("scrollend", onScrollEnd);
    return () => root.removeEventListener("scrollend", onScrollEnd);
  }, [commitVisibleIndex]);

  useEffect(() => {
    if (!undoHide) return;
    const timer = window.setTimeout(() => setUndoHide(null), 6000);
    return () => window.clearTimeout(timer);
  }, [undoHide]);

  useEffect(() => {
    if (!queueNote) return;
    const timer = window.setTimeout(() => setQueueNote(null), 2500);
    return () => window.clearTimeout(timer);
  }, [queueNote]);

  useEffect(() => {
    articlesRef.current = articles;
  });

  useEffect(() => {
    if (error || exhausted) return;
    if (articles.length > 0 && articles.length - activeArticleIndex <= 8) fetchArticles();
  }, [activeArticleIndex, articles.length, fetchArticles, error, exhausted]);

  useEffect(() => {
    activeIndexRef.current = 0;
    containerRef.current?.scrollTo({ top: 0 });
  }, [feedKey]);

  useEffect(() => {
    activeIndexRef.current = activeArticleIndex;
  }, [activeArticleIndex]);

  useEffect(() => {
    if (pendingScroll.current == null || pendingScroll.current >= articles.length) return;
    const index = pendingScroll.current;
    pendingScroll.current = null;
    const behavior = prefersReducedMotion() ? "auto" : "smooth";
    containerRef.current?.scrollTo({
      top: index * (containerRef.current?.clientHeight || 0),
      behavior,
    });
    document.getElementById(`feed-card-${index}`)?.focus({ preventScroll: true });
  }, [articles.length]);

  useEffect(() => {
    const article = articles[activeArticleIndex];
    const pageid = article?.pageid ?? (articles.length === 0 ? linkedPage.current : undefined);
    const href = appArticleHref({
      origin: window.location.origin,
      path: window.location.pathname,
      lang: currentLanguage.id,
      topic,
      pageid,
    });
    if (href !== window.location.href) window.history.replaceState(null, "", href);
  }, [activeArticleIndex, articles, currentLanguage.id, topic]);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const offOnline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", offOnline);
    const pointer = window.matchMedia("(pointer: coarse)");
    const syncPointer = () => setCoarsePointer(pointer.matches);
    syncPointer();
    pointer.addEventListener("change", syncPointer);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", offOnline);
      pointer.removeEventListener("change", syncPointer);
    };
  }, []);

  const handleScroll = () => {
    if (!containerRef.current) return;
    if (containerRef.current.scrollTop > 50 && !hasScrolled) setHasScrolled(true);
    commitVisibleIndex(false);
  };

  const hideArticle = useCallback(
    (article: WikiArticle) => {
      const index = articles.findIndex((item) => likeKey(item) === likeKey(article));
      dismissArticle(article);
      setUndoHide({ article, index: Math.max(0, index) });
      setConfirmDeleteCollection(false);
    },
    [articles, dismissArticle]
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (showAbout || showLikes || showSearch || showHistory || showReadLater || activeArticleForReader) return;

      if (event.key === "ArrowDown" || event.key.toLowerCase() === "j") {
        event.preventDefault();
        scrollToIndex(activeIndexRef.current + 1);
      } else if (event.key === "ArrowUp" || event.key.toLowerCase() === "k") {
        event.preventDefault();
        scrollToIndex(activeIndexRef.current - 1);
      } else if (event.key.toLowerCase() === "l") {
        if (event.repeat) return;
        event.preventDefault();
        const currentArticle = articles[activeIndexRef.current];
        if (currentArticle) toggleLike(currentArticle);
      } else if (event.key.toLowerCase() === "n") {
        if (event.repeat) return;
        event.preventDefault();
        const currentArticle = articles[activeIndexRef.current];
        if (currentArticle) hideArticle(currentArticle);
      } else if (event.key === "Escape") {
        setShowAbout(false);
        setShowLikes(false);
        setShowSearch(false);
        setShowHistory(false);
        setShowReadLater(false);
        setActiveArticleForReader(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [articles, showAbout, showLikes, showSearch, showHistory, showReadLater, activeArticleForReader, toggleLike, hideArticle, scrollToIndex]);

  const shareCollection = async (name: string) => {
    const selected = likedArticles.filter((article) => (article.collections ?? []).includes(name));
    const text = selected.map((article) => articleLabel(article)).join("\n");
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: `WikiTok · ${name}`, text, url: window.location.origin });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    downloadJson(
      `wikitok-${name.replace(/\s+/g, "-").toLowerCase()}.json`,
      selected.map((article) => ({
        title: article.title,
        displaytitle: article.displaytitle,
        lang: article.lang ?? null,
        url: article.url,
        extract: article.extract,
        pageid: article.pageid,
        thumbnail: article.thumbnail?.source || null,
        collections: article.collections ?? [],
      }))
    );
  };

  const showArticle = (article: WikiArticle) => {
    pendingScroll.current = 0;
    activeIndexRef.current = 0;
    setActiveArticleIndex(0);
    openArticle(article);
    setShowSearch(false);
    setShowHistory(false);
    setShowLikes(false);
  };

  const query = searchQuery.trim().toLowerCase();
  const collectionNames = Array.from(
    new Set(likedArticles.flatMap((article) => article.collections ?? []))
  ).sort((a, b) => a.localeCompare(b));
  const filteredLikedArticles = likedArticles.filter((article) => {
    if (collectionFilter !== "all" && !(article.collections ?? []).includes(collectionFilter)) return false;
    if (!query) return true;
    const title = articleLabel(article).toLowerCase();
    const extract = article.extract?.toLowerCase() ?? "";
    return title.includes(query) || extract.includes(query);
  });

  const handleExport = () => {
    downloadJson(
      `wikitok-favorites-${new Date().toISOString().split("T")[0]}.json`,
      likedArticles.map((article) => ({
        title: article.title,
        displaytitle: article.displaytitle,
        lang: article.lang ?? null,
        url: article.url,
        extract: article.extract,
        pageid: article.pageid,
        thumbnail: article.thumbnail?.source || null,
        collections: article.collections ?? [],
      }))
    );
  };

  const handleImport = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      const added = importLikes(parsed);
      setImportNote(added === 0 ? "Those articles are already in your likes." : `Added ${added} liked articles.`);
    } catch {
      setImportNote("That file isn't a WikiTok likes export.");
    }
  };

  const scrollToTop = () => scrollToIndex(0);

  return (
    <div
      id="feed"
      ref={containerRef}
      onScroll={handleScroll}
      role="feed"
      aria-busy={loading}
      aria-label="Wikipedia articles"
      className="feed-scroller w-full bg-black text-white overflow-y-scroll hide-scroll relative"
    >
      <header className="fixed top-0 left-0 right-0 z-40 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] flex items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-2 min-w-0">
          <button
            onClick={scrollToTop}
            className="text-2xl font-black text-white drop-shadow-md hover:opacity-85 transition-opacity tracking-tight"
          >
            WikiTok
          </button>
        </div>

        <div className="pointer-events-auto hidden sm:flex absolute left-1/2 -translate-x-1/2 top-[max(0.75rem,env(safe-area-inset-top))] z-10">
          <TopicSelector
            topics={[...FEED_TOPICS]}
            activeTopic={topic}
            onSelectTopic={(id) => {
              setTopic(id);
              scrollToTop();
            }}
            size="md"
          />
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            onClick={() => setShowSearch(true)}
            className="p-2 rounded-full bg-black/40 hover:bg-black/60 border border-white/10 text-white/80"
            aria-label="Search Wikipedia"
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            onClick={() => setShowHistory(true)}
            className="p-2 rounded-full bg-black/40 hover:bg-black/60 border border-white/10 text-white/80"
            aria-label="Recently viewed"
          >
            <History className="w-4 h-4" />
          </button>
          <button
            onClick={() => setShowReadLater(true)}
            className="p-2 rounded-full bg-black/40 hover:bg-black/60 border border-white/10 text-white/80 relative"
            aria-label="Read later"
          >
            <Bookmark className="w-4 h-4" />
            {readLater.length > 0 && (
              <span className="absolute -top-1 -end-1 min-w-4 h-4 px-1 rounded-full bg-blue-500 text-white text-[10px] font-bold flex items-center justify-center">
                {readLater.length > 9 ? "9+" : readLater.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setShowAbout(true)}
            className="px-2.5 py-1 rounded-full bg-black/40 hover:bg-black/60 border border-white/10 text-xs text-white/80 hover:text-white transition-all backdrop-blur-md"
          >
            About
          </button>
          <button
            onClick={() => setShowLikes(true)}
            className="px-2.5 py-1 rounded-full bg-black/40 hover:bg-black/60 border border-white/10 text-xs text-white/80 hover:text-white transition-all backdrop-blur-md flex items-center gap-1.5"
          >
            <span>Likes</span>
            {likedArticles.length > 0 && (
              <span className="min-w-4 h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
                {likedArticles.length > 99 ? "99+" : likedArticles.length}
              </span>
            )}
          </button>
          <LanguageSelector />
        </div>
      </header>

      <div
        className="fixed left-0 right-0 z-30 sm:hidden flex items-center justify-center pointer-events-none px-4"
        style={{ top: "calc(env(safe-area-inset-top, 0px) + 3.35rem)" }}
      >
        <div data-topic-scroll className="pointer-events-auto overflow-x-auto max-w-full hide-scroll">
          <TopicSelector
            topics={[...FEED_TOPICS]}
            activeTopic={topic}
            onSelectTopic={(id) => {
              setTopic(id);
              scrollToTop();
            }}
            size="sm"
          />
        </div>
      </div>

      {!hasScrolled && articles.length > 0 && (
        <div className="fixed top-[46%] left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 pointer-events-none flex flex-col items-center gap-1 rounded-full bg-black/55 px-3 py-2 text-white/80 animate-bounce">
          <span className="text-[11px] uppercase tracking-wider font-semibold">
            {coarsePointer ? "Swipe up for next" : "Scroll for next"}
          </span>
          <ChevronUp className="w-4 h-4" />
        </div>
      )}

      {showAbout && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-50 flex items-center justify-center p-4 fade-in" onClick={closeAbout}>
          <div
            ref={aboutRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="about-title"
            tabIndex={-1}
            className="bg-gray-900 border border-white/10 z-50 p-6 md:p-8 rounded-2xl max-w-md w-full max-h-[85dvh] overflow-y-auto relative shadow-2xl outline-none"
            onClick={(event) => event.stopPropagation()}
          >
            <button onClick={closeAbout} className="absolute top-4 right-4 p-1.5 rounded-full text-white/60 hover:text-white hover:bg-white/10" aria-label="Close">
              <X className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2.5 mb-3 pe-8">
              <h2 id="about-title" className="text-xl md:text-2xl font-bold">About WikiTok</h2>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400 border border-blue-500/20 font-mono font-medium tracking-wide">
                v{APP_VERSION}
              </span>
            </div>
            <p className="text-gray-300 text-sm md:text-base mb-4 leading-relaxed">
              A TikTok-style vertical feed for discovering Wikipedia articles in multiple languages.
              Popular and Today keep paging through what people are reading. For you follows articles you have liked.
              The other chips walk Wikipedia's topic index.
            </p>
            <label className="flex items-center justify-between gap-3 text-sm text-gray-200 border border-white/10 rounded-xl px-3 py-2 mb-4">
              <span>Hide sensitive topics</span>
              <input
                type="checkbox"
                checked={hideSensitive}
                onChange={(event) => {
                  setHideSensitive(event.target.checked);
                  saveHideSensitive(event.target.checked);
                }}
              />
            </label>
            <div className="space-y-2 text-sm text-gray-400 border-t border-white/10 pt-4">
              <p>
                Maintained &amp; updated by{" "}
                <a href="https://github.com/KallanX" target="_blank" rel="noopener noreferrer" className="text-white hover:underline font-medium">KallanX</a>
              </p>
              <p>
                Originally created with ❤️ by{" "}
                <a href="https://x.com/Aizkmusic" target="_blank" rel="noopener noreferrer" className="text-white hover:underline font-medium">@Aizkmusic</a>
              </p>
              <p>
                Check out the code on{" "}
                <a href="https://github.com/KallanX/wikitok" target="_blank" rel="noopener noreferrer" className="text-white hover:underline font-medium">GitHub</a>{" "}
                (forked from{" "}
                <a href="https://github.com/IsaacGemal/wikitok" target="_blank" rel="noopener noreferrer" className="text-white hover:underline">IsaacGemal/wikitok</a>)
              </p>
            </div>
            <div className="mt-6 pt-4 border-t border-white/10 text-xs text-white/40 flex justify-between gap-3">
              <span>Keyboard: ↓/↑ or J/K to browse</span>
              <span>L like · N hide</span>
            </div>
          </div>
        </div>
      )}

      {showLikes && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-50 flex items-center justify-center p-4 fade-in" onClick={closeLikes}>
          <div
            ref={likesRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="likes-title"
            tabIndex={-1}
            className="bg-gray-900 border border-white/10 z-50 p-6 rounded-2xl w-full max-w-2xl h-[80dvh] max-h-[85dvh] flex flex-col relative shadow-2xl outline-none"
            onClick={(event) => event.stopPropagation()}
          >
            <button onClick={closeLikes} className="absolute top-4 end-4 p-1.5 rounded-full text-white/60 hover:text-white hover:bg-white/10" aria-label="Close">
              <X className="w-5 h-5" />
            </button>
            <div className="flex justify-between items-center mb-4 pe-10 gap-2">
              <h2 id="likes-title" className="text-xl font-bold flex items-center gap-2">
                <span>Liked Articles</span>
                <span className="text-xs font-normal text-white/50 bg-white/10 px-2 py-0.5 rounded-full">{likedArticles.length}</span>
              </h2>
              <div className="flex gap-2">
                {likedArticles.length > 0 && (
                  <button onClick={handleExport} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-medium" title="Export liked articles to JSON">
                    <Download className="w-3.5 h-3.5" />
                    <span>Export</span>
                  </button>
                )}
                <button onClick={() => importRef.current?.click()} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-medium">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import</span>
                </button>
              </div>
            </div>
            {storageWarning && <p className="text-xs text-amber-300 mb-3">{storageWarning}</p>}
            {importNote && <p className="text-xs text-white/70 mb-3">{importNote}</p>}
            <input
              ref={importRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleImport(file);
                event.target.value = "";
              }}
            />
            <div className="relative mb-3">
              <label htmlFor="likes-search" className="sr-only">Search liked articles</label>
              <input
                id="likes-search"
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search liked articles..."
                className="w-full bg-gray-800 text-white px-4 py-2.5 ps-10 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 border border-white/5 text-sm"
              />
              <Search className="w-4 h-4 text-white/50 absolute start-3.5 top-1/2 -translate-y-1/2" />
            </div>
            <div className="flex gap-2 overflow-x-auto pb-3">
              <button type="button" onClick={() => { setCollectionFilter("all"); setConfirmDeleteCollection(false); }} className={`px-2.5 py-1 rounded-full text-xs ${collectionFilter === "all" ? "bg-white text-black" : "bg-white/10"}`}>All</button>
              {collectionNames.map((name) => (
                <button key={name} type="button" onClick={() => { setCollectionFilter(name); setCollectionName(name); setConfirmDeleteCollection(false); }} className={`px-2.5 py-1 rounded-full text-xs ${collectionFilter === name ? "bg-white text-black" : "bg-white/10"}`}>{name}</button>
              ))}
            </div>
            {collectionFilter !== "all" && (
              <form
                className="flex flex-wrap gap-2 mb-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const name = collectionName.trim();
                  if (!name) return;
                  renameCollection(collectionFilter, name);
                  setCollectionFilter(name);
                  setConfirmDeleteCollection(false);
                }}
              >
                <label className="sr-only" htmlFor="rename-collection">Collection name</label>
                <input
                  id="rename-collection"
                  value={collectionName}
                  onChange={(event) => setCollectionName(event.target.value)}
                  className="flex-1 min-w-32 bg-black/30 text-xs text-white px-2 py-1.5 rounded-lg border border-white/10"
                />
                <button type="submit" className="px-2.5 py-1 rounded-full bg-white/10 text-xs">Rename</button>
                <button
                  type="button"
                  onClick={() => void shareCollection(collectionFilter)}
                  className="px-2.5 py-1 rounded-full bg-white/10 text-xs"
                >
                  Share
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!confirmDeleteCollection) {
                      setConfirmDeleteCollection(true);
                      return;
                    }
                    deleteCollection(collectionFilter);
                    setCollectionFilter("all");
                    setConfirmDeleteCollection(false);
                  }}
                  className="px-2.5 py-1 rounded-full bg-red-500/20 text-red-200 text-xs"
                >
                  {confirmDeleteCollection ? "Confirm delete" : "Delete"}
                </button>
              </form>
            )}
            <div className="flex-1 overflow-y-auto min-h-0 space-y-3 pe-1">
              {filteredLikedArticles.length === 0 ? (
                <div className="h-48 flex items-center justify-center text-white/50 text-sm">
                  {searchQuery || collectionFilter !== "all" ? "No matches found." : "No liked articles yet."}
                </div>
              ) : (
                filteredLikedArticles.map((article) => {
                  const languageName = LANGUAGES.find((language) => language.id === article.lang)?.name;
                  return (
                    <div key={likeKey(article)} className="flex gap-4 items-start p-3 rounded-xl bg-white/5 hover:bg-white/10 transition-colors">
                      {article.thumbnail?.source && (
                        <img
                          src={article.thumbnail.source}
                          alt=""
                          className="w-16 h-16 object-cover rounded-lg flex-shrink-0 cursor-pointer"
                          onClick={() => setActiveArticleForReader(article)}
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-start gap-2">
                          <button onClick={() => setActiveArticleForReader(article)} className="font-bold text-sm text-start hover:text-blue-300 truncate">
                            {articleLabel(article)}
                          </button>
                          <button onClick={() => toggleLike(article)} className="text-white/40 hover:text-red-400 p-1 rounded-full" aria-label="Remove from likes">
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        {languageName && <p className="text-[10px] uppercase tracking-wide text-white/40 mt-0.5">{languageName}</p>}
                        <p className="text-xs text-white/70 line-clamp-2 mt-1">{article.extract}</p>
                        <form
                          className="mt-2 flex gap-2"
                          onSubmit={(event) => {
                            event.preventDefault();
                            const data = new FormData(event.currentTarget);
                            const name = String(data.get("collection") || "");
                            if (!name.trim()) return;
                            setCollections(article, [...(article.collections ?? []), name]);
                            event.currentTarget.reset();
                          }}
                        >
                          <label className="sr-only" htmlFor={`collection-${likeKey(article)}`}>Add to collection</label>
                          <input
                            id={`collection-${likeKey(article)}`}
                            name="collection"
                            placeholder="Add to collection"
                            className="flex-1 bg-black/30 text-xs text-white px-2 py-1 rounded-lg border border-white/10"
                          />
                        </form>
                        <button
                          onClick={() => setActiveArticleForReader(article)}
                          className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300 mt-2 font-medium"
                        >
                          <BookOpen className="w-3 h-3" />
                          <span>Read in app</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {showSearch && (
        <SearchDialog
          language={currentLanguage}
          hideSensitive={hideSensitive}
          onClose={() => setShowSearch(false)}
          onOpen={showArticle}
        />
      )}
      {showHistory && (
        <HistoryDialog articles={history} onClose={() => setShowHistory(false)} onOpen={showArticle} />
      )}
      {showReadLater && (
        <ReadLaterDialog
          articles={readLater}
          onClose={() => setShowReadLater(false)}
          onOpen={showArticle}
          onRemove={removeForLater}
        />
      )}

      {articles.map((article, index) => {
        const key = `${article.lang ?? "article"}-${article.pageid}`;
        if (Math.abs(index - activeArticleIndex) > RENDER_WINDOW) {
          return (
            <div
              key={key}
              data-feed-card
              data-index={index}
              className="feed-screen w-full"
              aria-hidden="true"
            />
          );
        }
        return (
          <WikiCard
            key={key}
            article={article}
            index={index}
            topic={topic}
            hideSensitive={hideSensitive}
            isActive={index === activeArticleIndex}
            onDismiss={hideArticle}
            savedForLater={isSavedForLater(article)}
            onReadLater={(current) => {
              if (isSavedForLater(current)) removeForLater(current);
              else saveForLater(current);
            }}
            onOpenArticle={openArticle}
            onRelated={(current) => {
              if (saveForLater(current)) setQueueNote("Saved the open article to Read later.");
              pendingScroll.current = index + 1;
              void loadRelated(current).then((added) => {
                if (added === 0) pendingScroll.current = null;
              });
            }}
          />
        );
      })}

      <div ref={observerTarget} className="h-px w-full" aria-hidden="true" />

      {needsLikes && articles.length === 0 && !loading && (
        <div className="feed-screen w-full flex flex-col items-center justify-center gap-3 text-white/70 px-6 text-center">
          <p className="text-sm">Like a few articles and For you will follow them.</p>
          <button type="button" onClick={() => setTopic("all")} className="px-4 py-2 rounded-full bg-white text-black text-sm font-semibold">
            Back to random
          </button>
        </div>
      )}

      {exhausted && !needsLikes && (
        <div className="feed-screen w-full flex flex-col items-center justify-center gap-3 text-white/70 px-6 text-center">
          <p className="text-sm">
            {articles.length === 0 ? "Nothing else turned up for this topic." : "You've reached the end of this topic."}
          </p>
          <button type="button" onClick={() => setTopic("all")} className="px-4 py-2 rounded-full bg-white text-black text-sm font-semibold">
            Back to random
          </button>
        </div>
      )}

      {isFetchingMore && articles.length > 0 && (
        <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-30 pointer-events-none flex items-center gap-2 rounded-full bg-black/70 border border-white/10 px-3 py-1.5 text-white/70">
          <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
          <span className="text-[11px] uppercase tracking-wider font-semibold">Loading</span>
        </div>
      )}

      {loading && articles.length === 0 && !error && (
        <div className="feed-screen w-full flex flex-col items-center justify-center gap-3 text-white/80">
          <Loader2 className="h-8 w-8 animate-spin text-blue-400" />
          <span className="text-sm font-medium tracking-wide">
            {online ? "Discovering articles..." : "You're offline. Reconnect to load new articles."}
          </span>
        </div>
      )}

      {!loading && !online && articles.length === 0 && (
        <div className="feed-screen w-full flex flex-col items-center justify-center gap-3 text-white/80 px-6 text-center">
          <p className="text-sm">You're offline. Saved likes and history are still on this device.</p>
          <button type="button" onClick={() => setShowLikes(true)} className="px-4 py-2 rounded-full bg-white text-black text-sm font-semibold">
            Open likes
          </button>
        </div>
      )}

      {error && (
        <div
          className={`${
            articles.length === 0
              ? "feed-screen w-full"
              : "fixed bottom-[max(4.5rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-30 max-w-sm w-[calc(100%-2rem)]"
          } flex flex-col items-center justify-center gap-3 text-center text-white/80 px-6`}
        >
          <p className="text-sm">{online ? error : "You're offline. Reconnect, then try again."}</p>
          <button type="button" onClick={retry} className="px-4 py-2 rounded-full bg-white text-black text-sm font-semibold">
            Try again
          </button>
        </div>
      )}

      {activeArticleForReader && (
        <ReaderModal
          article={activeArticleForReader}
          hideSensitive={hideSensitive}
          topic={topic}
          onOpenArticle={(article) => {
            openArticle(article);
            setActiveArticleForReader(article);
          }}
          onClose={() => setActiveArticleForReader(null)}
        />
      )}
      {undoHide && (
        <div className="fixed bottom-[max(4.5rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-full bg-gray-900/95 border border-white/15 px-4 py-2 text-sm shadow-2xl">
          <span>Hidden</span>
          <button
            type="button"
            className="inline-flex items-center gap-1 text-blue-300 font-semibold"
            onClick={() => {
              restoreArticle(undoHide.article, undoHide.index);
              setUndoHide(null);
            }}
          >
            <Undo2 className="w-3.5 h-3.5" />
            Undo
          </button>
        </div>
      )}
      {queueNote && (
        <div role="status" className="fixed top-[max(5.5rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-40 rounded-full bg-black/80 border border-white/15 px-3 py-1.5 text-xs text-white/80">
          {queueNote}
        </div>
      )}
      <InstallPrompt visible={hasScrolled} />
      <UpdatePrompt />
    </div>
  );
}

export default App;
