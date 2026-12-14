import { createContext, useContext } from "react";
import type { WikiArticle } from "../lib/article";
import type { LikeIdentity } from "../lib/likeKey";

export interface LikedArticlesContextType {
  likedArticles: WikiArticle[];
  toggleLike: (article: WikiArticle) => void;
  isLiked: (article: LikeIdentity) => boolean;
  storageWarning: string | null;
  setCollections: (article: LikeIdentity, collections: string[]) => void;
  renameCollection: (from: string, to: string) => void;
  deleteCollection: (name: string) => void;
  importLikes: (value: unknown) => number;
}

export const LikedArticlesContext = createContext<LikedArticlesContextType | undefined>(undefined);

export function useLikedArticles() {
  const context = useContext(LikedArticlesContext);
  if (!context) {
    throw new Error("useLikedArticles must be used within a LikedArticlesProvider");
  }
  return context;
}
