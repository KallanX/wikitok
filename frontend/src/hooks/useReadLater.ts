import { createContext, useContext } from "react";
import type { WikiArticle } from "../lib/article";
import type { LikeIdentity } from "../lib/likeKey";

export interface ReadLaterContextType {
  readLater: WikiArticle[];
  saveForLater: (article: WikiArticle) => boolean;
  removeForLater: (article: LikeIdentity) => void;
  isSavedForLater: (article: LikeIdentity) => boolean;
}

export const ReadLaterContext = createContext<ReadLaterContextType | undefined>(undefined);

export function useReadLater() {
  const context = useContext(ReadLaterContext);
  if (!context) throw new Error("useReadLater must be used within a ReadLaterProvider");
  return context;
}
