import { graphql } from "@octokit/graphql";
import { fetchAvatar } from "./github.ts";
import type { Follower } from "./types.ts";

interface FollowersResponse {
  user: { followers: { nodes: { login: string; avatarUrl: string }[] } };
}

/**
 * Avatars of the user's followers, most recent first.
 * Asked for separately so a failure only drops this section, not the card.
 */
export async function fetchFollowers(token: string, login: string, limit = 50): Promise<Follower[] | null> {
  try {
    const gql = graphql.defaults({ headers: { authorization: `bearer ${token}` } });
    const { user } = await gql<FollowersResponse>(
      `query ($login: String!, $first: Int!) {
        user(login: $login) {
          followers(first: $first) { nodes { login avatarUrl(size: 48) } }
        }
      }`,
      { login, first: limit },
    );
    const list = await Promise.all(
      user.followers.nodes.map(async (f) => ({ login: f.login, avatar: await fetchAvatar(f.avatarUrl) })),
    );
    return list.length ? list : null;
  } catch (err) {
    console.warn(`Followers: ${(err as Error).message}, leaving them off the card`);
    return null;
  }
}
