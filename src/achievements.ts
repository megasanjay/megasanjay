import { graphql } from "@octokit/graphql";
import { clock } from "./habits.ts";
import { streaks } from "./stats.ts";
import type { AchievementCounts, CardData } from "./types.ts";

/**
 * Achievements in the spirit of lowlighter/metrics: each one has four tiers, shown as
 * no prefix, "Great", "Super" and "Master". The first group keeps that plugin's titles
 * and thresholds; the "quirks" after them are this card's own.
 */
export interface Achievement {
  title: string;
  /** 1 to 4. */
  tier: number;
  detail: string;
  /** "ranked 163k of 150m+ users", where GitHub search can place the user. */
  rank?: string;
  /** How far past the entry threshold, toward the top one, for ordering within a tier. */
  progress: number;
  quirk?: boolean;
}

const PREFIX = ["", "", "Great ", "Super ", "Master "];
const VERBS = ["fix", "add", "update", "remove", "refactor", "bump"] as const;
// The title for whichever verb a user's commit messages lean on most.
const VERB_TITLES: Record<(typeof VERBS)[number], string> = {
  fix: "Fixer",
  add: "Builder",
  update: "Tinkerer",
  remove: "Declutterer",
  refactor: "Refactorer",
  bump: "Bumper",
};

interface CountsResponse {
  user: {
    followers: { totalCount: number };
    following: { totalCount: number };
    starredRepositories: { totalCount: number };
    gists: { totalCount: number };
    repositoryDiscussions: { totalCount: number };
    repositoryDiscussionComments: { totalCount: number };
    answers: { totalCount: number };
    published: { totalCount: number };
    forks: { totalCount: number };
    popular: { nodes: { stargazerCount: number; forkCount: number }[] };
  };
}

/**
 * The counts behind the achievements that the main query doesn't already cover, where
 * GitHub search ranks the user, and what their public commit messages say. Each stage
 * fails on its own, so a slow search drops the ranks and not the section.
 */
export async function fetchAchievements(token: string, login: string): Promise<AchievementCounts | null> {
  const gql = graphql.defaults({ headers: { authorization: `bearer ${token}` } });
  let counts: AchievementCounts;
  try {
    const { user } = await gql<CountsResponse>(
      `query ($login: String!) {
        user(login: $login) {
          followers { totalCount }
          following { totalCount }
          starredRepositories { totalCount }
          gists(privacy: PUBLIC) { totalCount }
          repositoryDiscussions { totalCount }
          repositoryDiscussionComments { totalCount }
          answers: repositoryDiscussionComments(onlyAnswers: true) { totalCount }
          published: repositories(privacy: PUBLIC, ownerAffiliations: OWNER) { totalCount }
          forks: repositories(privacy: PUBLIC, ownerAffiliations: OWNER, isFork: true) { totalCount }
          popular: repositories(
            first: 100, privacy: PUBLIC, ownerAffiliations: OWNER, isFork: false,
            orderBy: { field: STARGAZERS, direction: DESC }
          ) { nodes { stargazerCount forkCount } }
        }
      }`,
      { login },
    );
    counts = {
      publicRepos: user.published.totalCount,
      forks: user.forks.totalCount,
      following: user.following.totalCount,
      starred: user.starredRepositories.totalCount,
      gists: user.gists.totalCount,
      discussions: user.repositoryDiscussions.totalCount + user.repositoryDiscussionComments.totalCount,
      answers: user.answers.totalCount,
      topStars: user.popular.nodes[0]?.stargazerCount ?? 0,
      topForks: Math.max(0, ...user.popular.nodes.map((r) => r.forkCount)),
      ranks: {},
      commits: null,
    };

    // How many users or repositories are strictly ahead, the same way metrics ranks them.
    const ahead = await gql<Record<string, { userCount?: number; repositoryCount?: number }>>(
      `query ($followers: String!, $repos: String!, $stars: String!) {
        followers: search(type: USER, query: $followers, first: 1) { userCount }
        repos: search(type: USER, query: $repos, first: 1) { userCount }
        stars: search(type: REPOSITORY, query: $stars, first: 1) { repositoryCount }
      }`,
      {
        followers: `followers:>${user.followers.totalCount}`,
        repos: `repos:>${counts.publicRepos}`,
        stars: `stars:>${counts.topStars}`,
      },
    );
    counts.ranks.followers = ahead.followers!.userCount! + 1;
    counts.ranks.repos = ahead.repos!.userCount! + 1;
    counts.ranks.stars = ahead.stars!.repositoryCount! + 1;
  } catch (err) {
    console.warn(`Achievements: ${(err as Error).message}, leaving them off the card`);
    return null;
  }

  // Searching all of GitHub runs out of time and returns what it counted so far, so
  // these are lower bounds and get shown with a "+".
  try {
    const all = await gql<Record<string, { userCount?: number; repositoryCount?: number }>>(
      `{
        users: search(type: USER, query: "type:user", first: 1) { userCount }
        repositories: search(type: REPOSITORY, query: "is:public", first: 1) { repositoryCount }
      }`,
    );
    counts.ranks.users = all.users!.userCount;
    counts.ranks.repositories = all.repositories!.repositoryCount;
  } catch (err) {
    console.warn(`Achievements: totals unavailable (${(err as Error).message})`);
  }

  counts.commits = await commitWords(token, login);
  return counts;
}

/** Public commits whose messages contain each word, from commit search. */
async function commitWords(token: string, login: string): Promise<AchievementCounts["commits"]> {
  const count = async (word?: string) => {
    const q = encodeURIComponent(`author:${login}${word ? ` ${word}` : ""}`);
    const url = `https://api.github.com/search/commits?q=${q}&per_page=1`;
    const get = () =>
      fetch(url, {
        headers: { authorization: `bearer ${token}`, accept: "application/vnd.github+json" },
        signal: AbortSignal.timeout(30_000),
      });
    let res = await get();
    // Search 403s are usually rate limits: GitHub says how long to wait, so wait once (up to a minute).
    const wait = rateLimitWait(res);
    if (wait !== null && wait <= 60_000) {
      await new Promise((r) => setTimeout(r, wait));
      res = await get();
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(`HTTP ${res.status}${body.message ? `: ${body.message}` : ""}`);
    }
    return ((await res.json()) as { total_count: number }).total_count;
  };
  try {
    // One at a time: search has its own, tighter rate limit.
    const total = await count();
    const typos = await count("typo");
    const verbs: Record<string, number> = {};
    for (const v of VERBS) verbs[v] = await count(v);
    return { total, typos, verbs };
  } catch (err) {
    console.warn(`Achievements: commit search failed (${(err as Error).message})`);
    return null;
  }
}

/** Milliseconds GitHub asks us to wait before retrying, or null if this isn't a rate limit. */
function rateLimitWait(res: Response): number | null {
  if (res.status !== 403 && res.status !== 429) return null;
  const retryAfter = res.headers.get("retry-after");
  if (retryAfter) return Number(retryAfter) * 1000;
  if (res.headers.get("x-ratelimit-remaining") === "0") {
    const reset = Number(res.headers.get("x-ratelimit-reset")) * 1000;
    return Math.max(0, reset - Date.now()) + 1000;
  }
  return null;
}

/** 163291 → "163k", 85465 → "85.5k" */
export function compact(n: number): string {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumSignificantDigits: 3 })
    .format(n)
    .toLowerCase();
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/**
 * The user's achievements, best first, cut to `limit`. Ranked ones are always kept, and
 * room is set aside for a few quirks so the list isn't all big numbers.
 */
export function achievements(
  data: CardData,
  now: Date,
  limit = 12,
  quirkSlots = 4,
): { shown: Achievement[]; unlocked: number } {
  const all: Achievement[] = [];
  const add = (
    name: string,
    value: number,
    thresholds: [number, number, number, number, number],
    detail: string,
    extra: Partial<Achievement> = {},
  ) => {
    const tier = thresholds.slice(0, 4).filter((t) => value >= t).length;
    if (!tier) return;
    const lo = thresholds[tier - 1]!;
    const hi = thresholds[tier]!;
    const progress = Math.min(1, (value - lo) / Math.max(hi - lo, 1));
    const title = PREFIX[tier] + (PREFIX[tier] ? name.toLowerCase() : name);
    all.push({ title, tier, detail, progress, ...extra });
  };

  const a = data.achievements;
  const r = a?.ranks;
  const ranked = (n: number | undefined, total: number | undefined, what: string) =>
    n ? `ranked ${compact(n)}${total ? ` of ${compact(total)}+ ${what}` : ""}` : undefined;

  // The original plugin's set ------------------------------------------------
  if (a) {
    add("Developer", a.publicRepos, [1, 20, 50, 100, 250], `Published ${plural(a.publicRepos, "public repository", "public repositories")}`, {
      rank: ranked(r?.repos, r?.users, "users"),
    });
    add("Forker", a.forks, [1, 5, 10, 20, 50], `Forked ${plural(a.forks, "public repository", "public repositories")}`);
    add("Maintainer", a.topStars, [1, 1000, 5000, 10000, 25000], `Maintaining a repository with ${plural(a.topStars, "star")}`, {
      rank: ranked(r?.stars, r?.repositories, "repositories"),
    });
    add("Inspirer", a.topForks, [1, 100, 500, 1000, 2500], `Maintaining a repository forked ${plural(a.topForks, "time")}`);
    add("Stargazer", a.starred, [1, 200, 500, 1000, 2500], `Starred ${plural(a.starred, "repository", "repositories")}`);
    add("Follower", a.following, [1, 200, 500, 1000, 2500], `Following ${plural(a.following, "user")}`);
    add("Gister", a.gists, [1, 20, 50, 100, 250], `Published ${plural(a.gists, "gist")}`);
    add("Chatter", a.discussions, [1, 200, 500, 1000, 2500], `Participated in discussions ${plural(a.discussions, "time")}`);
    add("Helper", a.answers, [1, 20, 50, 100, 250], `Answered ${plural(a.answers, "discussion")}`);
  }
  const followers = data.followers ?? 0;
  add("Influencer", followers, [1, 200, 500, 1000, 2500], `Followed by ${plural(followers, "user")}`, {
    rank: ranked(r?.followers, r?.users, "users"),
  });
  add("Contributor", data.totals.prs, [1, 200, 500, 1000, 2500], `Opened ${plural(data.totals.prs, "pull request")}`);
  add("Reviewer", data.totals.reviews, [1, 200, 500, 1000, 2500], `Reviewed ${plural(data.totals.reviews, "pull request")}`);
  const orgs = data.extras?.organizations ?? 0;
  add("Worker", orgs, [1, 2, 4, 8, 10], `Joined ${plural(orgs, "organization")}`);
  const languages = Object.keys(data.languages).length;
  add("Polyglot", languages, [1, 4, 8, 16, 32], `Using ${languages} different languages`);
  const years = Math.floor((now.getTime() - Date.parse(data.createdAt)) / (365.25 * 86_400_000));
  add("Member", years, [1, 3, 5, 10, 15], `Registered ${plural(years, "year")} ago`);
  const sponsoring = data.sponsorships?.count ?? 0;
  add("Sponsor", sponsoring, [1, 3, 5, 10, 25], `Sponsoring ${plural(sponsoring, "developer")}`);

  // Quirks -------------------------------------------------------------------
  const quirk = { quirk: true };
  const h = data.habits;
  if (h) {
    const share = (from: number, to: number) => {
      let n = 0;
      for (let i = from; i !== to; i = (i + 1) % 24) n += h.hours[i]!;
      return n / h.events;
    };
    const night = share(22, 5);
    const morning = share(5, 9);
    // Whichever is more pronounced, measured against an even spread over the day.
    if (night / (7 / 24) >= morning / (4 / 24)) {
      add("Night owl", night * 100, [20, 30, 40, 50, 75], `${Math.round(night * 100)}% of activity between ${clock(22)} and ${clock(5)}`, quirk);
    } else {
      add("Early bird", morning * 100, [15, 20, 30, 40, 60], `${Math.round(morning * 100)}% of activity before ${clock(9)}`, quirk);
    }
  }

  const days = data.calendar;
  const total = days.reduce((s, d) => s + d.count, 0) || 1;
  const weekend = days
    .filter((d) => [0, 6].includes(new Date(`${d.date}T00:00:00Z`).getUTCDay()))
    .reduce((s, d) => s + d.count, 0);
  const weekendPct = Math.round((weekend / total) * 100);
  add("Weekend warrior", weekendPct, [10, 15, 20, 25, 35], `${weekendPct}% of contributions on weekends`, quirk);

  const { longest } = streaks(days);
  add("Marathoner", longest, [7, 14, 30, 100, 365], `${plural(longest, "day")} in a row without a break`, quirk);

  const best = days.reduce((m, d) => (d.count > m.count ? d : m), days[0]!);
  const bestDate = new Date(`${best.date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  add("Sprinter", best.count, [10, 25, 50, 100, 200], `${plural(best.count, "contribution")} on ${bestDate} alone`, quirk);

  if (data.totals.reviews > data.totals.prs && data.totals.prs) {
    const ratio = data.totals.reviews / data.totals.prs;
    add("Gatekeeper", ratio * 10, [12, 15, 20, 30, 50], `Reviews ${ratio.toFixed(1)} pull requests for every one opened`, quirk);
  }

  const c = a?.commits;
  if (c?.total) {
    const [verb, n] = Object.entries(c.verbs).sort((x, y) => y[1] - x[1])[0] ?? ["fix", 0];
    const pct = Math.round((n / c.total) * 100);
    add(VERB_TITLES[verb as keyof typeof VERB_TITLES], pct, [10, 20, 30, 40, 60], `\u201c${verb}\u201d in ${pct}% of public commit messages`, quirk);
    add("Proofreader", c.typos, [1, 10, 50, 100, 250], `Owned up to ${plural(c.typos, "typo")} in commit messages`, quirk);
  }

  const order = (x: Achievement, y: Achievement) => y.tier - x.tier || y.progress - x.progress;
  all.sort(order);
  const withRank = all.filter((x) => x.rank);
  const quirks = all.filter((x) => x.quirk).slice(0, quirkSlots);
  const rest = all
    .filter((x) => !x.quirk && !x.rank)
    .slice(0, Math.max(0, limit - quirks.length - withRank.length));
  return { shown: [...withRank, ...rest, ...quirks].sort(order), unlocked: all.length };
}
