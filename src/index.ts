/**
 * Render profile-light.svg and profile-dark.svg.
 *
 *   METRICS_TOKEN=... [WAKATIME_USER=...] pnpm render megasanjay
 *   pnpm render --sample data.json      # from saved data, no API calls
 *   pnpm render megasanjay --save data.json
 *   TOP_REPOS_PERIOD=year pnpm render megasanjay   # "Most commits" over a week (default) or year
 *
 * Outside CI, fetched data is cached in .cache/ for CACHE_HOURS, so re-rendering while
 * working on the layout doesn't hit the APIs again. Pass --fresh to ignore the cache.
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { Fonts } from "./fonts.ts";
import { fetchCard } from "./github.ts";
import { fetchWakaTime } from "./wakatime.ts";
import { fetchHabits } from "./habits.ts";
import { fetchSponsorships } from "./sponsors.ts";
import { fetchAchievements } from "./achievements.ts";
import { fetchStargazers, fetchStarred } from "./starred.ts";
import { fetchFollowers } from "./followers.ts";
import { fetchActivity } from "./activity.ts";
import { render, toSvg, type Theme } from "./render.ts";
import type { CardData, TopReposPeriod } from "./types.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    sample: { type: "string" },
    save: { type: "string" },
    out: { type: "string", default: "." },
    fresh: { type: "boolean", default: false },
  },
});

/** How long a local cache of fetched data stays good. */
const CACHE_HOURS = 6;
const CACHE_DIR = ".cache";
const useCache = !process.env.CI;

const period = (process.env.TOP_REPOS_PERIOD || "week") as TopReposPeriod;
if (period !== "week" && period !== "year") {
  console.error(`TOP_REPOS_PERIOD must be "week" or "year", not "${period}"`);
  process.exit(1);
}

const started = performance.now();
const secs = (from: number) => `${((performance.now() - from) / 1000).toFixed(1)}s`;

/** Run one fetch, logging when it starts, how long it took and what came back. */
async function step<T>(label: string, work: Promise<T>, summary: (value: NonNullable<T>) => string): Promise<T> {
  const t0 = performance.now();
  console.log(`  ... ${label}`);
  try {
    const value = await work;
    console.log(
      value == null
        ? `  --  ${label}: nothing returned, section left off (${secs(t0)})`
        : `  ok  ${label}: ${summary(value)} (${secs(t0)})`,
    );
    return value;
  } catch (err) {
    console.error(`  !!  ${label} failed after ${secs(t0)}: ${(err as Error).message}`);
    throw err;
  }
}

async function load(): Promise<CardData> {
  if (values.sample) {
    console.log(`Loading saved data from ${values.sample}`);
    return JSON.parse(readFileSync(values.sample, "utf8")) as CardData;
  }
  const login = positionals[0] ?? process.env.GITHUB_REPOSITORY_OWNER;
  const cacheFile = login && `${CACHE_DIR}/${login}.data.json`;
  if (useCache && cacheFile && !values.fresh && existsSync(cacheFile)) {
    const ageHours = (Date.now() - statSync(cacheFile).mtimeMs) / 3_600_000;
    if (ageHours < CACHE_HOURS) {
      console.log(`Using cached data from ${cacheFile} (${ageHours.toFixed(1)}h old, --fresh to refetch)`);
      return JSON.parse(readFileSync(cacheFile, "utf8")) as CardData;
    }
    console.log(`Cache ${cacheFile} is ${ageHours.toFixed(1)}h old, refetching`);
  }
  const token = process.env.METRICS_TOKEN;
  if (!login || !token) {
    console.error("usage: METRICS_TOKEN=... [WAKATIME_USER=...] pnpm render <login>");
    process.exit(1);
  }
  console.log(`Fetching data for ${login}`);
  if (!process.env.WAKATIME_USER) console.log("  (no WAKATIME_USER, WakaTime will be skipped)");
  const [card, wakatime, habits, sponsorships, achievements, starred, stargazers, followerList, activity] = await Promise.all([
    step("profile and contributions", fetchCard(token, login), (c) =>
      `${c.yearTotal} contributions this year, ${c.totals.commits} commits all time, ` +
      `${Object.keys(c.languages).length} languages, ${c.topRepos.length} top repositories`),
    step("WakaTime", fetchWakaTime(process.env.WAKATIME_USER), (w) =>
      `${Math.round(w.totalSeconds / 3600)}h this week, ${w.languages.length} languages`),
    step("work hours", fetchHabits(token, login), (h) => `${h.events} events`),
    step("sponsorships", fetchSponsorships(token, login), (s) =>
      `${s.count} sponsored, ${s.sponsees.length} public`),
    step("achievement counts", fetchAchievements(token, login), (a) =>
      `${a.publicRepos} public repositories, ${a.commits?.total ?? "no"} public commits checked`),
    step("recently starred", fetchStarred(token, login), (r) => r.map((x) => x.name).join(", ")),
    step("stars on own repositories", fetchStargazers(token, login), (s) =>
      s.map((x) => `${x.login} on ${x.repo}`).join(", ")),
    step("followers", fetchFollowers(token, login), (f) =>
      `${f.length} avatars, ${f.filter((x) => !x.avatar).length} failed to download`),
    step("recent activity", fetchActivity(token, login), (a) => `${a.length} items`),
  ]);
  console.log(`Fetched everything in ${secs(started)}`);
  const data = { ...card, wakatime, habits, sponsorships, achievements, starred, stargazers, followerList, activity };
  if (values.save) {
    writeFileSync(values.save, JSON.stringify(data, null, 2));
    console.log(`Saved data to ${values.save}`);
  }
  if (useCache) {
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(cacheFile!, JSON.stringify(data));
    console.log(`Cached data in ${cacheFile}`);
  }
  return data;
}

const data = await load();
const fonts = new Fonts();
const now = new Date();
const themes: Theme[] = ["light", "dark"];

// Lay out both themes first so the font subsets cover every character drawn.
console.log("Laying out the card");
const rendered = themes.map((theme) => [theme, render(data, theme, fonts, now, period)] as const);
console.log("Subsetting fonts");
const fontFaces = await fonts.fontFaces();

for (const [theme, r] of rendered) {
  const file = `${values.out}/profile-${theme}.svg`;
  const svg = toSvg(r, theme, fontFaces, `GitHub activity for ${data.login}`);
  writeFileSync(file, svg);
  console.log(`Wrote ${file} (${r.width}x${r.height}, ${Math.round(Buffer.byteLength(svg) / 1024)} KB)`);
}
console.log(`Done in ${secs(started)}`);
