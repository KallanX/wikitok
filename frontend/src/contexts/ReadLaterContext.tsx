import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { WikiArticle } from "../lib/article";
import { likeKey, type LikeIdentity } from "../lib/likeKey";
import { loadReadLater, saveReadLater } from "../lib/readingMemory";
import { ReadLaterContext } from "../hooks/useReadLater";

function isArticle(item: unknown): item is WikiArticle {
  return Boolean(
    item &&
      typeof item === "object" &&
      typeof (item as WikiArticle).pageid === "number" &&
      typeof (item as WikiArticle).title === "string"
  );
}

export function ReadLaterProvider({ children }: { children: ReactNode }) {
  const [readLater, setReadLater] = useState<WikiArticle[]>(() => loadReadLater<WikiArticle>().filter(isArticle));

  useEffect(() => {
    saveReadLater(readLater);
  }, [readLater]);

  const keys = useMemo(() => new Set(readLater.map((article) => likeKey(article))), [readLater]);

  const saveForLater = useCallback(
    (article: WikiArticle) => {
      const key = likeKey(article);
      if (keys.has(key)) return false;
      setReadLater((prev) => [article, ...prev.filter((item) => likeKey(item) !== key)].slice(0, 80));
      return true;
    },
    [keys]
  );

  const removeForLater = useCallback((article: LikeIdentity) => {
    const key = likeKey(article);
    setReadLater((prev) => prev.filter((item) => likeKey(item) !== key));
  }, []);

  const isSavedForLater = useCallback((article: LikeIdentity) => keys.has(likeKey(article)), [keys]);

  const value = useMemo(
    () => ({ readLater, saveForLater, removeForLater, isSavedForLater }),
    [readLater, saveForLater, removeForLater, isSavedForLater]
  );

  return <ReadLaterContext.Provider value={value}>{children}</ReadLaterContext.Provider>;
}
