import type { Habits } from "./habits.ts";

export interface Day {
  date: string;
  count: number;
  /** 0 (none) to 4, GitHub's own quartiles. */
  level: number;
}

export interface CardData {
  name: string;
  login: string;
  createdAt: string;
  followers?: number;
  /** Smaller numbers shown on one line under the headline figures. */
  extras?: { issueComments: number; stars: number; organizations: number };
  contributedTo: number;
  totals: { commits: number; prs: number; reviews: number; issues: number };
  calendar: Day[];
  yearTotal: number;
  /** Public repositories with the most commits over the last year. */
  topRepos: TopRepo[];
  /** The same over the last 7 days. Missing from data saved before this was fetched. */
  topReposWeek?: TopRepo[];
  /** Bytes of code per language, summed across repositories. */
  languages: Record<string, number>;
  /** Editor time from WakaTime, when a key is configured. */
  wakatime?: WakaTimeWeek | null;
  /** When pushes and reviews happen, by hour. */
  habits?: Habits | null;
  sponsorships?: Sponsorships | null;
  achievements?: AchievementCounts | null;
  /** Most recently starred public repositories. */
  starred?: StarredRepo[] | null;
  /** The latest stars on the user's own public repositories. */
  stargazers?: Stargazer[] | null;
  /** Followers' avatars, most recent first. */
  followerList?: Follower[] | null;
  /** Latest public activity, newest first. */
  activity?: Activity[] | null;
}

/** The period "Most commits" covers. */
export type TopReposPeriod = "week" | "year";

export interface TopRepo {
  name: string;
  commits: number;
}

export interface Activity {
  kind: "push" | "pr" | "review" | "issue" | "comment" | "create" | "release";
  /** What happened, e.g. "Merged #106 fix: import in xml bench". */
  title: string;
  repo: string;
  /** A second line: a diff size, the latest commit message, a description. */
  detail: string | null;
  at: string;
}

export interface StarredRepo {
  name: string;
  description: string;
  starredAt: string;
  stars: number;
  forks: number;
  language: string | null;
  /** SPDX id, e.g. MIT. */
  license: string | null;
}

export interface Stargazer {
  login: string;
  /** Data: URI, like the other avatars. */
  avatar: string | null;
  /** The repository's name, without the owner. */
  repo: string;
  starredAt: string;
}

export interface Follower {
  login: string;
  avatar: string | null;
}

/** Counts behind the achievements that the rest of the card doesn't need. */
export interface AchievementCounts {
  publicRepos: number;
  forks: number;
  following: number;
  starred: number;
  gists: number;
  /** Discussions started plus discussion comments. */
  discussions: number;
  answers: number;
  /** Stars on the most-starred repository the user owns. */
  topStars: number;
  topForks: number;
  /** The user's place by followers and public repositories, their top repository's by
   * stars, and the totals (lower bounds) they are out of. */
  ranks: { followers?: number; repos?: number; stars?: number; users?: number; repositories?: number };
  /** Public commits by the user, and how many mention a typo or each verb. */
  commits: { total: number; typos: number; verbs: Record<string, number> } | null;
}

export interface Sponsorships {
  /** Lifetime total given, when the token is allowed to see it. */
  totalCents: number | null;
  /** When the first sponsorship started. */
  since: string;
  /** Everyone sponsored, private ones included. */
  count: number;
  /** Public sponsorships only, current ones first. */
  sponsees: { login: string; active: boolean; avatar: string | null }[];
}

export interface WakaTimeWeek {
  totalSeconds: number;
  dailyAverage: number;
  languages: { name: string; seconds: number }[];
  editors: { name: string; seconds: number }[];
}
