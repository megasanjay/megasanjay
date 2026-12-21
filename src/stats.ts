import type { Day } from "./types.ts";

// Markup and config tend to drown out real code in GitHub's byte counts.
const SKIP_LANGUAGES = new Set([
  "HTML",
  "CSS",
  "SCSS",
  "Jupyter Notebook",
  "Dockerfile",
  "Makefile",
  "Shell",
]);

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function streaks(days: Day[]): { current: number; longest: number } {
  let longest = 0;
  let run = 0;
  for (const d of days) {
    run = d.count ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  // Today isn't over yet, so an empty today doesn't break the streak.
  const tail = days.at(-1)?.count === 0 ? days.slice(0, -1) : days;
  let current = 0;
  for (let i = tail.length - 1; i >= 0 && tail[i]!.count; i--) current++;
  return { current, longest };
}

export function busiestWeekday(days: Day[]): string {
  const sums = Array<number>(7).fill(0);
  for (const d of days) sums[new Date(`${d.date}T00:00:00Z`).getUTCDay()]! += d.count;
  return WEEKDAYS[sums.indexOf(Math.max(...sums))]!;
}

export type Share = { name: string; share: number; value: number };

/** Top languages by size, with the remainder folded into "Everything else". */
export function repoLanguageShares(languages: Record<string, number>, limit = 6): Share[] {
  return shares(
    Object.entries(languages).filter(([name]) => !SKIP_LANGUAGES.has(name)),
    limit,
  );
}

// WakaTime counts time, so config files are real work; only drop the unclassified buckets.
const SKIP_WAKATIME = new Set(["Other", "Text", "unknown"]);

export function wakatimeLanguageShares(languages: { name: string; seconds: number }[], limit = 6): Share[] {
  return shares(
    languages.filter((l) => !SKIP_WAKATIME.has(l.name)).map((l) => [l.name, l.seconds] as [string, number]),
    limit,
  );
}

function shares(entries: [string, number][], limit: number): Share[] {
  const ranked = [...entries].sort((a, b) => b[1] - a[1]);
  const total = ranked.reduce((sum, [, v]) => sum + v, 0) || 1;
  const top = ranked.slice(0, limit).map(([name, value]) => ({ name, value, share: value / total }));
  const restValue = ranked.slice(limit).reduce((sum, [, v]) => sum + v, 0);
  if (restValue / total > 0.005) {
    top.push({ name: "Everything else", value: restValue, share: restValue / total });
  }
  return top;
}

/** 31h 12m, 45m */
export function duration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}
