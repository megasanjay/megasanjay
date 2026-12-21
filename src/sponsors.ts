import { graphql } from "@octokit/graphql";
import { fetchAvatar } from "./github.ts";
import type { Sponsorships } from "./types.ts";

interface SponsorsResponse {
  user: {
    // Only readable with the user's own token; null otherwise.
    totalSponsorshipAmountAsSponsorInCents: number | null;
    sponsorshipsAsSponsor: {
      nodes: {
        createdAt: string;
        isActive: boolean;
        privacyLevel: "PUBLIC" | "PRIVATE";
        sponsorable: { login?: string; avatarUrl?: string };
      }[];
    };
  };
}

/**
 * Who the user sponsors (past and present) and how much they've given in total.
 * Asked for separately so a missing scope only drops this section, not the card.
 */
export async function fetchSponsorships(token: string, login: string): Promise<Sponsorships | null> {
  try {
    const gql = graphql.defaults({ headers: { authorization: `bearer ${token}` } });
    const { user } = await gql<SponsorsResponse>(
      `query ($login: String!) {
        user(login: $login) {
          totalSponsorshipAmountAsSponsorInCents
          sponsorshipsAsSponsor(first: 100, activeOnly: false, orderBy: { field: CREATED_AT, direction: ASC }) {
            nodes {
              createdAt isActive privacyLevel
              sponsorable {
                ... on User { login avatarUrl(size: 48) }
                ... on Organization { login avatarUrl(size: 48) }
              }
            }
          }
        }
      }`,
      { login },
    );
    const nodes = user.sponsorshipsAsSponsor.nodes;
    if (!nodes.length) return null;

    // One entry per sponsee, active if any of their sponsorships still is.
    // Private sponsorships count towards the total but are never shown.
    const sponsees = new Map<string, { avatarUrl: string; active: boolean }>();
    for (const n of nodes) {
      const { login: who, avatarUrl } = n.sponsorable;
      if (n.privacyLevel === "PRIVATE" || !who || !avatarUrl) continue;
      const seen = sponsees.get(who);
      sponsees.set(who, { avatarUrl, active: n.isActive || (seen?.active ?? false) });
    }

    const list = await Promise.all(
      [...sponsees].map(async ([who, s]) => ({
        login: who,
        active: s.active,
        avatar: await fetchAvatar(s.avatarUrl),
      })),
    );
    return {
      totalCents: user.totalSponsorshipAmountAsSponsorInCents,
      since: nodes[0]!.createdAt,
      count: new Set(nodes.map((n) => n.sponsorable.login ?? n.createdAt)).size,
      // Current sponsorships first.
      sponsees: list.sort((a, b) => Number(b.active) - Number(a.active)),
    };
  } catch (err) {
    console.warn(`Sponsorships: ${(err as Error).message}, leaving them off the card`);
    return null;
  }
}
