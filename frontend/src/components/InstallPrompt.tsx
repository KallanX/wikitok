import { useEffect, useState } from "react";
import { X } from "lucide-react";

const DISMISS_KEY = "wikitok.installDismissed";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
}

function isIosSafari(): boolean {
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return ios && safari;
}

export function InstallPrompt({ visible }: { visible: boolean }) {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });
  const showIos = !installed && isIosSafari();

  useEffect(() => {
    if (dismissed || isStandalone()) return;
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferred(null);
      setInstalled(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [dismissed]);

  const close = () => {
    setDismissed(true);
    setDeferred(null);
    setInstalled(true);
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // Hiding it for this visit is enough.
    }
  };

  if (!visible || dismissed || installed || isStandalone() || (!deferred && !showIos)) return null;

  return (
    <div className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] end-4 z-40 max-w-xs rounded-2xl border border-white/15 bg-gray-900/95 px-4 py-3 text-sm shadow-2xl">
      <div className="flex items-start justify-between gap-3">
        <p>
          {deferred
            ? "Install WikiTok for a full-screen feed without the browser bar."
            : "In Safari, tap Share, then Add to Home Screen. WikiTok then opens full screen."}
        </p>
        <button type="button" onClick={close} className="text-white/50 hover:text-white" aria-label="Dismiss install hint">
          <X className="w-4 h-4" />
        </button>
      </div>
      {deferred && (
        <button
          type="button"
          className="mt-2 px-3 py-1 rounded-full bg-white text-black text-xs font-semibold"
          onClick={() => {
            void deferred.prompt().then(() => close());
          }}
        >
          Install
        </button>
      )}
    </div>
  );
}
