import { graphql } from "@octokit/graphql";
import { fetchAvatar } from "./github.ts";
import type { Stargazer, StarredRepo } from "./types.ts";

interface StarredResponse {
  user: {
    starredRepositories: {
      edges: {
        starredAt: string;
        node: {
          nameWithOwner: string;
          description: string | null;
          isPrivate: boolean;
          stargazerCount: number;
          forkCount: number;
          primaryLanguage: { name: string } | null;
          licenseInfo: { spdxId: string | null; name: string } | null;
        };
      }[];
    };
  };
}

/**
 * The repositories the user starred most recently.
 * Asked for separately so a failure only drops this section, not the card.
 */
export async function fetchStarred(token: string, login: string, limit = 3): Promise<StarredRepo[] | null> {
  try {
    const gql = graphql.defaults({ headers: { authorization: `bearer ${token}` } });
    const { user } = await gql<StarredResponse>(
      `query ($login: String!, $first: Int!) {
        user(login: $login) {
          starredRepositories(first: $first, orderBy: { field: STARRED_AT, direction: DESC }) {
            edges {
              starredAt
              node {
                nameWithOwner description isPrivate stargazerCount forkCount
                primaryLanguage { name }
                licenseInfo { spdxId name }
              }
            }
          }
        }
      }`,
      // Ask for a few extra in case some are private and get dropped.
      { login, first: limit + 5 },
    );
    const repos = user.starredRepositories.edges
      .filter((e) => !e.node.isPrivate)
      .slice(0, limit)
      .map(({ starredAt, node: r }) => {
        const license = r.licenseInfo?.spdxId;
        return {
          name: r.nameWithOwner,
          description: plain(r.description ?? ""),
          starredAt,
          stars: r.stargazerCount,
          forks: r.forkCount,
          language: r.primaryLanguage?.name ?? null,
          // NOASSERTION means GitHub couldn't tell which licence it is.
          license: license && license !== "NOASSERTION" ? license : null,
        };
      });
    return repos.length ? repos : null;
  } catch (err) {
    console.warn(`Starred: ${(err as Error).message}, leaving them off the card`);
    return null;
  }
}

interface StargazersResponse {
  user: {
    repositories: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: {
        name: string;
        stargazerCount: number;
        stargazers: { edges: { starredAt: string; node: { login: string; avatarUrl: string } }[] };
      }[];
    };
  };
}

/**
 * The latest stars on the user's own public repositories: who starred which one, newest first.
 * Each repository is asked for its newest few stars, then they are merged.
 * Asked for separately so a failure only drops this section, not the card.
 */
export async function fetchStargazers(token: string, login: string, limit = 5): Promise<Stargazer[] | null> {
  try {
    const gql = graphql.defaults({ headers: { authorization: `bearer ${token}` } });
    const found: { login: string; avatarUrl: string; repo: string; starredAt: string }[] = [];
    let cursor: string | null = null;
    // Stop after ten pages (1,000 repositories) so an account with many doesn't run forever.
    for (let page = 0; page < 10; page++) {
      const res: StargazersResponse = await gql<StargazersResponse>(
        `query ($login: String!, $cursor: String, $per: Int!) {
          user(login: $login) {
            repositories(first: 100, after: $cursor, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false) {
              pageInfo { hasNextPage endCursor }
              nodes {
                name stargazerCount
                stargazers(first: $per, orderBy: { field: STARRED_AT, direction: DESC }) {
                  edges { starredAt node { login avatarUrl(size: 40) } }
                }
              }
            }
          }
        }`,
        { login, cursor, per: limit },
      );
      for (const repo of res.user.repositories.nodes) {
        for (const { starredAt, node } of repo.stargazers.edges) {
          // Your own stars on your own repositories aren't news.
          if (node.login.toLowerCase() !== login.toLowerCase())
            found.push({ login: node.login, avatarUrl: node.avatarUrl, repo: repo.name, starredAt });
        }
      }
      if (!res.user.repositories.pageInfo.hasNextPage) break;
      cursor = res.user.repositories.pageInfo.endCursor;
    }
    const newest = found.sort((a, b) => b.starredAt.localeCompare(a.starredAt)).slice(0, limit);
    const list = await Promise.all(
      newest.map(async ({ avatarUrl, ...s }) => ({ ...s, avatar: await fetchAvatar(avatarUrl) })),
    );
    return list.length ? list : null;
  } catch (err) {
    console.warn(`Stargazers: ${(err as Error).message}, leaving them off the card`);
    return null;
  }
}

/** Drop emoji and :shortcodes:, which the embedded fonts can't draw. */
export function plain(s: string): string {
  return s
    .replace(/:[a-z0-9_+-]+:/g, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}
