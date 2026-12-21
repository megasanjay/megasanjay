import type { WakaTimeWeek } from "./types.ts";

interface Entry {
  name: string;
  total_seconds: number;
}

interface StatsResponse {
  data: {
    status?: string;
    total_seconds?: number;
    daily_average?: number;
    languages?: Entry[];
    editors?: Entry[];
  };
}

/**
 * Last 7 days from the user's public WakaTime stats, or null if there's no username or the
 * API has nothing to give. WakaTime API keys now work only in its editor plugins, so this
 * reads the public profile instead: the profile's public stats range must be "Last 7 days".
 * The card is still rendered without it, so failures are logged rather than thrown.
 */
export async function fetchWakaTime(user: string | undefined): Promise<WakaTimeWeek | null> {
  if (!user) return null;
  try {
    const res = await fetch(
      `https://wakatime.com/api/v1/users/${encodeURIComponent(user)}/stats/last_7_days`,
      { signal: AbortSignal.timeout(30_000) },
    );
    if (!res.ok) {
      // The body says why (stats not public, wrong public range, unknown user, ...).
      const reason = (await res.text().catch(() => "")).slice(0, 200);
      console.warn(`WakaTime: HTTP ${res.status}${reason ? ` (${reason})` : ""}, leaving it off the card`);
      return null;
    }
    const { data } = (await res.json()) as StatsResponse;
    if (!data.total_seconds || !data.languages?.length) {
      console.warn(`WakaTime: no data yet (status ${data.status ?? "unknown"}), leaving it off the card`);
      return null;
    }
    const entries = (list: Entry[] = []) =>
      list.filter((e) => e.total_seconds > 0).map((e) => ({ name: e.name, seconds: e.total_seconds }));
    return {
      totalSeconds: data.total_seconds,
      dailyAverage: data.daily_average ?? data.total_seconds / 7,
      languages: entries(data.languages),
      editors: entries(data.editors),
    };
  } catch (err) {
    console.warn(`WakaTime: ${(err as Error).message}, leaving it off the card`);
    return null;
  }
}
