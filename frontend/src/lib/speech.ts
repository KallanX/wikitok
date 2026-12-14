export function pickVoice(lang: string): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  const normalize = (value: string) => value.toLowerCase().replace(/_/g, "-");
  const needle = normalize(lang);
  const base = needle.split("-")[0];
  return (
    voices.find((voice) => normalize(voice.lang) === needle) ||
    voices.find((voice) => normalize(voice.lang).startsWith(needle)) ||
    voices.find((voice) => normalize(voice.lang).startsWith(base))
  );
}

export function whenVoicesReady(): Promise<void> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return Promise.resolve();
  if (window.speechSynthesis.getVoices().length > 0) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(resolve, 400);
    window.speechSynthesis.addEventListener(
      "voiceschanged",
      () => {
        window.clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });
}

export function speakPlainText(options: {
  text: string;
  lang: string;
  rate: number;
  onend: () => void;
  onerror: () => void;
}): void {
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(options.text);
  utterance.lang = options.lang;
  utterance.rate = options.rate;
  const voice = pickVoice(options.lang);
  if (voice) utterance.voice = voice;
  utterance.onend = options.onend;
  utterance.onerror = options.onerror;
  window.speechSynthesis.speak(utterance);
}
