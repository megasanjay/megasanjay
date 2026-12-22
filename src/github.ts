import { graphql } from "@octokit/graphql";
import type { CardData, TopRepo } from "./types.ts";

const LEVELS: Record<string, number> = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
};

interface ProfileResponse {
  user: {
    name: string | null;
    login: string;
    createdAt: string;
    followers: { totalCount: number };
    issueComments: { totalCount: number };
    organizations: { totalCount: number };
    repositoriesContributedTo: { totalCount: number };
    contributionsCollection: {
      contributionYears: number[];
      contributionCalendar: {
        totalContributions: number;
        weeks: {
          contributionDays: { date: string; contributionCount: number; contributionLevel: string }[];
        }[];
      };
      commitContributionsByRepository: RepoCommits[];
    };
    week: { commitContributionsByRepository: RepoCommits[] };
  };
}

interface RepoCommits {
  repository: { nameWithOwner: string; isPrivate: boolean };
  contributions: { totalCount: number };
}

interface YearTotals {
  totalCommitContributions: number;
  totalPullRequestContributions: number;
  totalPullRequestReviewContributions: number;
  totalIssueContributions: number;
  restrictedContributionsCount: number;
}

interface ReposResponse {
  user: {
    repositories: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: {
        stargazerCount: number;
        owner: { login: string };
        languages: { edges: { size: number; node: { name: string } }[] };
      }[];
    };
  };
}

/** The busiest repositories, never printing the names of private ones. */
function topRepos(repos: RepoCommits[]): TopRepo[] {
  return repos
    .filter((r) => !r.repository.isPrivate)
    .slice(0, 6)
    .map((r) => ({ name: r.repository.nameWithOwner, commits: r.contributions.totalCount }));
}

export async function fetchCard(token: string, login: string): Promise<CardData> {
  const gql = graphql.defaults({ headers: { authorization: `bearer ${token}` } });

  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * 24 * 3_600_000);

  const { user } = await gql<ProfileResponse>(
    `query ($login: String!, $weekAgo: DateTime!, $now: DateTime!) {
      user(login: $login) {
        name login createdAt
        followers { totalCount }
        issueComments { totalCount }
        organizations { totalCount }
        repositoriesContributedTo(
          contributionTypes: [COMMIT, PULL_REQUEST, REPOSITORY]
          includeUserRepositories: true
        ) { totalCount }
        contributionsCollection {
          contributionYears
          contributionCalendar {
            totalContributions
            weeks { contributionDays { date contributionCount contributionLevel } }
          }
          commitContributionsByRepository(maxRepositories: 25) {
            repository { nameWithOwner isPrivate }
            contributions { totalCount }
          }
        }
        week: contributionsCollection(from: $weekAgo, to: $now) {
          commitContributionsByRepository(maxRepositories: 25) {
            repository { nameWithOwner isPrivate }
            contributions { totalCount }
          }
        }
      }
    }`,
    { login, weekAgo: weekAgo.toISOString(), now: now.toISOString() },
  );

  // contributionsCollection only spans a year per call, so ask for every year at once.
  const cc = user.contributionsCollection;
  const aliases = cc.contributionYears
    .map(
      (y) => `y${y}: contributionsCollection(from: "${y}-01-01T00:00:00Z", to: "${y}-12-31T23:59:59Z") {
        totalCommitContributions totalPullRequestContributions
        totalPullRequestReviewContributions totalIssueContributions
        restrictedContributionsCount
      }`,
    )
    .join("\n");
  const yearly = await gql<{ user: Record<string, YearTotals> }>(
    `query ($login: String!) { user(login: $login) { ${aliases} } }`,
    { login },
  );

  const totals = { commits: 0, prs: 0, reviews: 0, issues: 0 };
  for (const y of Object.values(yearly.user)) {
    // Private contributions only come back as a lump sum. Nearly all of them are
    // commits, so they are counted as such.
    totals.commits += y.totalCommitContributions + y.restrictedContributionsCount;
    totals.prs += y.totalPullRequestContributions;
    totals.reviews += y.totalPullRequestReviewContributions;
    totals.issues += y.totalIssueContributions;
  }

  const languages: Record<string, number> = {};
  let stars = 0; // on non-fork repositories the user owns
  let cursor: string | null = null;
  for (let page = 0; page < 4; page++) {
    // Up to 400 of the most recently pushed repositories.
    const res: ReposResponse = await gql<ReposResponse>(
      `query ($login: String!, $cursor: String) {
        user(login: $login) {
          repositories(
            first: 100, after: $cursor, isFork: false,
            ownerAffiliations: [OWNER, ORGANIZATION_MEMBER, COLLABORATOR],
            orderBy: { field: PUSHED_AT, direction: DESC }
          ) {
            pageInfo { hasNextPage endCursor }
            nodes {
              stargazerCount
              owner { login }
              languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
                edges { size node { name } }
              }
            }
          }
        }
      }`,
      { login, cursor },
    );
    for (const repo of res.user.repositories.nodes) {
      if (repo.owner.login.toLowerCase() === login.toLowerCase()) stars += repo.stargazerCount;
      for (const { size, node } of repo.languages.edges) {
        languages[node.name] = (languages[node.name] ?? 0) + size;
      }
    }
    if (!res.user.repositories.pageInfo.hasNextPage) break;
    cursor = res.user.repositories.pageInfo.endCursor;
  }

  return {
    name: user.name || user.login,
    login: user.login,
    createdAt: user.createdAt,
    followers: user.followers.totalCount,
    extras: {
      issueComments: user.issueComments.totalCount,
      stars,
      organizations: user.organizations.totalCount,
    },
    contributedTo: user.repositoriesContributedTo.totalCount,
    totals,
    calendar: cc.contributionCalendar.weeks.flatMap((w) =>
      w.contributionDays.map((d) => ({
        date: d.date,
        count: d.contributionCount,
        level: LEVELS[d.contributionLevel] ?? 0,
      })),
    ),
    yearTotal: cc.contributionCalendar.totalContributions,
    topRepos: topRepos(cc.commitContributionsByRepository),
    topReposWeek: topRepos(user.week.commitContributionsByRepository),
    languages,
  };
}

export async function fetchAvatar(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = res.headers.get("content-type") ?? "image/png";
    return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
  } catch (err) {
    console.warn(`Avatar: ${(err as Error).message}, leaving it off the card`);
    return null;
  }
}
