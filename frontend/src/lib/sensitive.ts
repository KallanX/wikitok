const TITLE =
  /pornograph|hentai|(?<![\w-])erotic\b|nudity|nude (?:photo|image|model)|sex work|sexual(?:ly)? (?:content|assault|abuse|fetish)|explicit sexual|\bxxx\b|child sexual|bestiality|إباح|色情|ポルノ|포르노|порнограф/i;

const CATEGORY =
  /pornograph|hentai|(?<![\w-])erotic\b|nudity|nude (?:photo|image|model|art)|sex work|sexual (?:content|acts|fetish|abuse)|explicit (?:content|sexual)|child sexual|bestiality|إباح|色情|ポルノ|포르노|порнограф/i;

function categoryLabel(category: string): string {
  return category.replace(/^category:/i, "").trim();
}

export function looksSensitive(title: string, categories: string[] = []): boolean {
  if (TITLE.test(title)) return true;
  return categories.some((category) => CATEGORY.test(categoryLabel(category)));
}

export function isDisambiguation(page: {
  title?: string;
  pageprops?: Record<string, unknown> | null;
}): boolean {
  if (page.pageprops && Object.prototype.hasOwnProperty.call(page.pageprops, "disambiguation")) {
    return true;
  }
  return /disambiguation|消歧义|消歧義|曖昧さ回避|동음이의/i.test(page.title || "");
}
