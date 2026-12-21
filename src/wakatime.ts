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
 * Last 7 days from WakaTime, or null if there is no key or the API has nothing to give.
 * The card is still rendered without it, so failures are logged rather than thrown.
 */
export async function fetchWakaTime(apiKey: string | undefined): Promise<WakaTimeWeek | null> {
  if (!apiKey) return null;
  try {
    // /users/current works with the key whether or not the profile's stats are public.
    const res = await fetch("https://wakatime.com/api/v1/users/current/stats/last_7_days", {
      headers: { authorization: `Basic ${Buffer.from(apiKey).toString("base64")}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      console.warn(`WakaTime: HTTP ${res.status}, leaving it off the card`);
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
