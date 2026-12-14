import { useRef } from "react";
import { Bookmark, X } from "lucide-react";
import type { WikiArticle } from "../lib/article";
import { articleLabel } from "../lib/article";
import { likeKey } from "../lib/likeKey";
import { useDialogBehavior } from "../hooks/useDialogBehavior";

interface ReadLaterDialogProps {
  articles: WikiArticle[];
  onClose: () => void;
  onOpen: (article: WikiArticle) => void;
  onRemove: (article: WikiArticle) => void;
}

export function ReadLaterDialog({ articles, onClose, onOpen, onRemove }: ReadLaterDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogBehavior(true, onClose, dialogRef);

  return (
    <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="later-title"
        tabIndex={-1}
        className="relative bg-gray-900 border border-white/10 p-6 rounded-2xl w-full max-w-2xl h-[80dvh] flex flex-col outline-none"
        onClick={(event) => event.stopPropagation()}
      >
        <button onClick={onClose} className="absolute top-4 end-4 p-1.5 text-white/60 hover:text-white" aria-label="Close">
          <X className="w-5 h-5" />
        </button>
        <h2 id="later-title" className="text-xl font-bold mb-4 pe-10 flex items-center gap-2">
          <Bookmark className="w-5 h-5 text-blue-300" />
          <span>Read later</span>
          <span className="text-xs font-normal text-white/50 bg-white/10 px-2 py-0.5 rounded-full">{articles.length}</span>
        </h2>
        <div className="flex-1 overflow-y-auto space-y-2">
          {articles.length === 0 && (
            <p className="text-sm text-white/50 h-40 flex items-center justify-center text-center px-6">
              Save an article here when you want to come back to it. Related articles also keep the one you were reading.
            </p>
          )}
          {articles.map((article) => (
            <div key={likeKey(article)} className="flex gap-3 items-start p-3 rounded-xl bg-white/5">
              <button type="button" onClick={() => onOpen(article)} className="flex flex-1 gap-3 text-start min-w-0">
                {article.thumbnail?.source && (
                  <img src={article.thumbnail.source} alt="" className="w-14 h-14 object-cover rounded-lg" />
                )}
                <span className="min-w-0">
                  <span className="block font-semibold text-sm truncate">{articleLabel(article)}</span>
                  <span className="block text-xs text-white/60 line-clamp-2 mt-1">{article.extract}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => onRemove(article)}
                className="text-white/40 hover:text-white p-1"
                aria-label={`Remove ${articleLabel(article)} from Read later`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
