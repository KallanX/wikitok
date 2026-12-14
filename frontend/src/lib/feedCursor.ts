export interface FeedCursor {
  gsroffset?: string;
  day?: string;
  index?: number;
}

export const POPULAR_LOOKBACK_DAYS = 30;
export const FEED_PAGE_SIZE = 20;

export function formatUtcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function yesterdayUtcDay(now = new Date()): string {
  return previousUtcDay(formatUtcDay(now));
}

export function previousUtcDay(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  const utc = new Date(Date.UTC(year, (month || 1) - 1, date || 1));
  utc.setUTCDate(utc.getUTCDate() - 1);
  return utc.toISOString().slice(0, 10);
}

export function daysBefore(start: string, day: string): number {
  const from = Date.parse(`${start}T00:00:00Z`);
  const to = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.round((from - to) / 86_400_000);
}

export function splitUtcDay(day: string): { year: string; month: string; day: string } {
  const [year, month, date] = day.split("-");
  return { year, month, day: date };
}
