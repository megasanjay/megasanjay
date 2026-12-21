import { graphql, GraphqlResponseError } from "@octokit/graphql";
import { plain } from "./starred.ts";
import type { Activity } from "./types.ts";

interface Event {
  type: string;
  created_at: string;
  repo: { name: string };
  payload: Record<string, any>;
}

interface PrInfo {
  title: string;
  merged: boolean;
  additions: number;
  deletions: number;
  changedFiles: number;
}

interface CommitInfo {
  messageHeadline: string;
  history: { totalCount: number };
}

/** A pending row: the event it came from, plus what to ask GraphQL to fill it in. */
interface Draft {
  event: Event;
  /** Pushes to the same branch, newest first, folded into one row. */
  pushes?: Event[];
}

const ZERO = /^0+$/;
const MAX_PUSH_ROWS = 2;

/**
 * The user's most recent public activity, like the list on their GitHub profile.
 * Only the public feed is read, so private repositories never appear. Since 2025 the
 * feed leaves out pull request titles and push sizes, so those are looked up after.
 * Asked for separately so a failure only drops this section, not the card.
 */
export async function fetchActivity(token: string, login: string, limit = 5): Promise<Activity[] | null> {
  try {
    const res = await fetch(`https://api.github.com/users/${login}/events/public?per_page=100`, {
      headers: { authorization: `bearer ${token}`, accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const events = (await res.json()) as Event[];

    const drafts: Draft[] = [];
    const seen = new Set<string>();
    for (const e of events) {
      if (drafts.length === limit) break;
      if (!shown(e)) continue;
      // Pushes to a branch fold into one row, wherever they fall in the feed.
      const earlier =
        e.type === "PushEvent" &&
        drafts.find((d) => d.pushes && d.event.repo.name === e.repo.name && d.event.payload.ref === e.payload.ref);
      if (earlier) {
        earlier.pushes!.push(e);
        continue;
      }
      // Several comments or reviews on one thread make one row.
      const key = `${e.type}|${e.repo.name}|${e.payload.action ?? ""}|${e.payload.issue?.number ?? e.payload.pull_request?.number ?? e.payload.number ?? ""}`;
      if (e.type !== "PushEvent" && e.type !== "CreateEvent" && seen.has(key)) continue;
      seen.add(key);
      if (e.type === "PushEvent") {
        // Pushes far outnumber everything else; leave room for the rest.
        if (drafts.filter((d) => d.pushes).length >= MAX_PUSH_ROWS) continue;
        drafts.push({ event: e, pushes: [e] });
      } else drafts.push({ event: e });
    }
    if (!drafts.length) return null;

    // Without the lookup the rows still say what happened, just with less detail.
    const { prs, commits } = await lookUp(token, drafts).catch((err: Error) => {
      console.warn(`Activity: lookup failed (${err.message}), showing less detail`);
      return { prs: {} as Record<string, PrInfo | undefined>, commits: {} as Record<string, undefined> };
    });
    return drafts.map((d, i) => describe(d, prs[`p${i}`], commits[`c${i}`]));
  } catch (err) {
    console.warn(`Activity: ${(err as Error).message}, leaving it off the card`);
    return null;
  }
}

function shown(e: Event): boolean {
  const p = e.payload;
  switch (e.type) {
    case "PushEvent":
      return !!p.head;
    case "PullRequestEvent":
      return ["opened", "closed", "reopened"].includes(p.action);
    case "IssuesEvent":
      return ["opened", "closed", "reopened"].includes(p.action);
    case "CreateEvent":
      // Codespaces make a branch with a generated name each time one starts.
      return !(p.ref_type === "branch" && String(p.ref).startsWith("codespace-"));
    case "PullRequestReviewEvent":
    case "IssueCommentEvent":
    case "ReleaseEvent":
    case "PublicEvent":
    case "ForkEvent":
      return true;
    default:
      // Stars have their own section; deletions and the rest are noise.
      return false;
  }
}

/** Titles and sizes the event feed no longer carries, in one query. */
async function lookUp(token: string, drafts: Draft[]) {
  const fields: string[] = [];
  drafts.forEach((d, i) => {
    const [owner, name] = d.event.repo.name.split("/");
    const repo = `repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)})`;
    const p = d.event.payload;
    const number = p.pull_request?.number ?? p.number;
    if ((d.event.type === "PullRequestEvent" || d.event.type === "PullRequestReviewEvent") && number) {
      fields.push(
        `p${i}: ${repo} { pullRequest(number: ${Number(number)}) { title merged additions deletions changedFiles } }`,
      );
    }
    if (d.pushes) {
      const head = d.pushes[0]!.payload.head;
      const before = d.pushes.at(-1)!.payload.before;
      const commit = "... on Commit { messageHeadline history(first: 0) { totalCount } }";
      fields.push(
        `c${i}: ${repo} { head: object(oid: "${head}") { ${commit} }` +
          (before && !ZERO.test(before) ? ` before: object(oid: "${before}") { ${commit} }` : "") +
          " }",
      );
    }
  });
  if (!fields.length) return { prs: {}, commits: {} };

  const gql = graphql.defaults({ headers: { authorization: `bearer ${token}` } });
  let data: Record<string, any>;
  try {
    data = await gql<Record<string, any>>(`{ ${fields.join("\n")} }`);
  } catch (err) {
    // A deleted repository or force-pushed commit fails its own field; keep the rest.
    if (err instanceof GraphqlResponseError && err.data) data = err.data as Record<string, any>;
    else throw err;
  }
  const prs: Record<string, PrInfo | undefined> = {};
  const commits: Record<string, { head?: CommitInfo; before?: CommitInfo } | undefined> = {};
  for (const [key, value] of Object.entries(data ?? {})) {
    if (!value) continue;
    if (key.startsWith("p")) prs[key] = value.pullRequest ?? undefined;
    else commits[key] = value;
  }
  return { prs, commits };
}

const plural = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

function describe(
  d: Draft,
  pr: PrInfo | undefined,
  commit: { head?: CommitInfo; before?: CommitInfo } | undefined,
): Activity {
  const e = d.event;
  const p = e.payload;
  const base = { repo: e.repo.name, at: e.created_at };
  const diff = pr
    ? `${plural(pr.changedFiles, "file")} changed  \u00b7  +${pr.additions.toLocaleString("en-US")} -${pr.deletions.toLocaleString("en-US")}`
    : null;
  const ref = (number: number, title?: string) => plain(`#${number} ${title ?? ""}`).trim();

  switch (e.type) {
    case "PushEvent": {
      const branch = String(p.ref).replace(/^refs\/heads\//, "");
      const { head, before } = commit ?? {};
      // Commits added: the difference in history length, when both ends are known.
      const n = head && before ? head.history.totalCount - before.history.totalCount : 0;
      const times = d.pushes!.length;
      return {
        ...base,
        kind: "push",
        title:
          n > 0
            ? `Pushed ${plural(n, "commit")} to ${branch}`
            : `Pushed to ${branch}${times > 1 ? ` ${times} times` : ""}`,
        detail: head ? plain(head.messageHeadline) || null : null,
      };
    }
    case "PullRequestEvent": {
      const verb = p.action === "closed" ? (pr?.merged ? "Merged" : "Closed") : p.action === "reopened" ? "Reopened" : "Opened";
      return { ...base, kind: "pr", title: `${verb} ${ref(p.number, pr?.title)}`, detail: diff };
    }
    case "PullRequestReviewEvent": {
      const state = String(p.review?.state ?? "").toLowerCase();
      const verb = state === "approved" ? "Approved" : state === "changes_requested" ? "Requested changes on" : "Reviewed";
      return { ...base, kind: "review", title: `${verb} ${ref(p.pull_request?.number, pr?.title)}`, detail: diff };
    }
    case "IssuesEvent": {
      const verb = p.action === "closed" ? "Closed" : p.action === "reopened" ? "Reopened" : "Opened";
      return { ...base, kind: "issue", title: `${verb} issue ${ref(p.issue.number, p.issue.title)}`, detail: null };
    }
    case "IssueCommentEvent":
      return { ...base, kind: "comment", title: `Commented on ${ref(p.issue.number, p.issue.title)}`, detail: null };
    case "CreateEvent":
      return {
        ...base,
        kind: "create",
        title:
          p.ref_type === "repository"
            ? "Created the repository"
            : p.ref_type === "tag"
              ? `Tagged ${p.ref}`
              : `Created branch ${p.ref}`,
        detail: p.ref_type === "repository" && p.description ? plain(p.description) : null,
      };
    case "ReleaseEvent":
      return { ...base, kind: "release", title: `Released ${plain(p.release?.name || p.release?.tag_name || "")}`.trim(), detail: null };
    case "PublicEvent":
      return { ...base, kind: "create", title: "Made the repository public", detail: null };
    case "ForkEvent":
      return { ...base, kind: "create", title: `Forked to ${p.forkee?.full_name ?? "a new repository"}`, detail: null };
    default:
      return { ...base, kind: "create", title: e.type.replace(/Event$/, ""), detail: null };
  }
}
