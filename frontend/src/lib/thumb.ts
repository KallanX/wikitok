/** JPEG photographs have no alpha channel, so the feed can skip the canvas read. */
export function isOpaquePhoto(url: string): boolean {
  return /\.jpe?g(?:[?#]|$)/i.test(url);
}

/** Downscale a Wikimedia thumbnail URL for the blurred backdrop. */
export function ambientThumb(url: string): string {
  const next = url.replace(/\/\d+px-([^/?#]+)(?=[?#]|$)/, "/40px-$1");
  return next || url;
}
