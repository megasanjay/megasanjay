import { graphql } from "@octokit/graphql";
import type { StarredRepo } from "./types.ts";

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

/** Drop emoji and :shortcodes:, which the embedded fonts can't draw. */
export function plain(s: string): string {
  return s
    .replace(/:[a-z0-9_+-]+:/g, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}
