export const TIMEZONE = "America/Los_Angeles";

export interface Habits {
  /** Events per hour of the day, 0-23, in TIMEZONE. */
  hours: number[];
  events: number;
}

const hourOf = new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: TIMEZONE });

/**
 * When the work happens, from the GitHub event feed (the last 90 days, at most 300 events).
 * Pushes, pull requests and reviews are counted by the hour they happened. Only the times
 * are kept: nothing about the events themselves ends up on the card.
 */
export async function fetchHabits(token: string, login: string): Promise<Habits | null> {
  const counted = new Set(["PushEvent", "PullRequestEvent", "PullRequestReviewEvent", "PullRequestReviewCommentEvent"]);
  const hours = Array<number>(24).fill(0);
  let events = 0;
  try {
    for (let page = 1; page <= 3; page++) {
      const res = await fetch(`https://api.github.com/users/${login}/events?per_page=100&page=${page}`, {
        headers: { authorization: `bearer ${token}`, accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const batch = (await res.json()) as { type: string; created_at: string }[];
      for (const e of batch) {
        if (!counted.has(e.type)) continue;
        hours[Number(hourOf.format(new Date(e.created_at)))]! += 1;
        events++;
      }
      if (batch.length < 100) break;
    }
  } catch (err) {
    console.warn(`Habits: ${(err as Error).message}, leaving them off the card`);
    return null;
  }
  return events >= 10 ? { hours, events } : null;
}

/** First hour of the three-hour stretch with the most activity. */
export function peakStart(hours: number[]): number {
  let best = 0;
  let bestSum = -1;
  for (let h = 0; h < 24; h++) {
    const sum = hours[h]! + hours[(h + 1) % 24]! + hours[(h + 2) % 24]!;
    if (sum > bestSum) [best, bestSum] = [h, sum];
  }
  return best;
}

export function clock(h: number): string {
  if (h === 0) return "midnight";
  if (h === 12) return "noon";
  return h < 12 ? `${h}am` : `${h - 12}pm`;
}
