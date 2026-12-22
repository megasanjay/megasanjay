import { FAMILY, type Face, type Fonts } from "./fonts.ts";
import { languageColor } from "./colors.ts";
import { achievements } from "./achievements.ts";
import { clock, peakStart, TIMEZONE } from "./habits.ts";
import {
  busiestWeekday,
  duration,
  repoLanguageShares,
  streaks,
  wakatimeLanguageShares,
} from "./stats.ts";
import type { CardData, TopReposPeriod } from "./types.ts";

export type Theme = "light" | "dark";

const W = 820;
const PAD = 36;
/** The original project, credited in the footer and in a comment in each SVG, so anyone reading a copy can find it. */
const SOURCE = "https://github.com/megasanjay/megasanjay";
const INNER = W - PAD * 2;
/** Two side-by-side columns: languages and top repositories. */
const GAP = 48;
const COL = (INNER - GAP) / 2;
/** Width of the light band that crosses the language bar. */
const SHINE = 60;

interface Palette {
  ink: string;
  muted: string;
  rule: string;
  /** Quiet marks: off-peak hours. */
  faint: string;
  /** Heatmap, empty to busiest. */
  levels: string[];
  /** One colour per headline figure: commits, PRs, reviews, repositories. */
  accents: [string, string, string, string];
}

const PALETTE: Record<Theme, Palette> = {
  // Slate and orange, as on sanjaysoundarajan.dev.
  light: {
    ink: "#1d293d",
    muted: "#62748e",
    rule: "#e2e8f0",
    faint: "#cad5e2",
    levels: ["#f1f5f9", "#ffd7a8", "#ff8b1a", "#f05100", "#9f2d00"],
    accents: ["#f05100", "#0084d1", "#009966", "#ec003f"],
  },
  dark: {
    ink: "#e2e8f0",
    muted: "#90a1b9",
    rule: "#314158",
    faint: "#45556c",
    levels: ["#1d293d", "#7e2a0c", "#c53c00", "#fe6e00", "#ffb96d"],
    accents: ["#ff8b1a", "#00bcff", "#00d492", "#ff637e"],
  },
};

// Each text style: which font, what size, and whether it uses the muted colour.
const STYLES = {
  name: { face: "display", size: 30 },
  heading: { face: "display", size: 17 },
  title: { face: "display", size: 14 },
  bio: { face: "body", size: 14, muted: true },
  meta: { face: "body", size: 12.5, muted: true },
  label: { face: "body", size: 12.5, muted: true },
  row: { face: "body", size: 13 },
  small: { face: "body", size: 11, muted: true },
  figure: { face: "mono", size: 30 },
  num: { face: "mono", size: 12.5, muted: true },
  minor: { face: "mono", size: 15 },
} satisfies Record<string, { face: Face; size: number; muted?: boolean }>;

type Style = keyof typeof STYLES;

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const fmt = (n: number) => n.toLocaleString("en-US");

/** 785, 7.4k, 12.3k */
const compact = (n: number) =>
  n
    .toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 })
    .toLowerCase();

/** today, yesterday, 4 days ago, 3 weeks ago, 5 months ago */
function ago(iso: string, now: Date): string {
  const days = Math.floor(
    (now.getTime() - new Date(iso).getTime()) / 86_400_000,
  );
  if (days < 1) return "today";
  if (days < 2) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  if (days < 730) return `${Math.floor(days / 30)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

/**
 * Nothing moves for this long after the card loads. Embedded in a page (an <img> on
 * github.com), the card's clock starts while the browser is still decoding its avatars
 * and fonts and the page is still running its own scripts, so motion in that window
 * drops frames and visibly hitches. Holding everything back lets the first paint
 * finish before the entrance starts.
 */
const LEAD = 700;

/**
 * Entrance animation: an inline delay for an element with one of the a-* classes
 * that toSvg defines. The markup holds each element's final state, so a viewer
 * that ignores animation, or one set to reduce motion, shows the static card.
 */
const delay = (...ms: number[]) =>
  ` style="animation-delay:${ms.map((m) => `${Math.round(LEAD + m)}ms`).join(",")}"`;

export interface Rendered {
  width: number;
  height: number;
  body: string;
}

export function render(
  data: CardData,
  theme: Theme,
  fonts: Fonts,
  now: Date,
  period: TopReposPeriod = "week",
): Rendered {
  const t = PALETTE[theme];
  const out: string[] = [];

  const text = (
    x: number,
    y: number,
    s: string,
    style: Style,
    anchor?: "end",
  ) => {
    fonts.use(STYLES[style].face, s);
    const a = anchor ? ` text-anchor="${anchor}"` : "";
    out.push(
      `<text x="${+x.toFixed(1)}" y="${+y.toFixed(1)}" class="${style}"${a}>${esc(s)}</text>`,
    );
  };
  const rule = (y: number) =>
    out.push(
      `<line x1="${PAD}" x2="${W - PAD}" y1="${y}" y2="${y}" class="rule"/>`,
    );
  const measure = (style: Style, s: string) =>
    fonts.width(STYLES[style].face, s, STYLES[style].size);
  const fit = (style: Style, s: string, max: number) =>
    fonts.fit(STYLES[style].face, s, STYLES[style].size, max);

  // No header: the name, avatar, bio and follower count are already on the profile page.
  let y = PAD - 4;

  // Headline figures -------------------------------------------------------
  const figures: [number, string][] = [
    [data.totals.commits, "commits"],
    [data.totals.prs, "pull requests opened"],
    [data.totals.reviews, "pull requests reviewed"],
    [data.contributedTo, "repositories contributed to"],
  ];
  const col = INNER / figures.length;
  y += 44;
  figures.forEach(([n, label], i) => {
    const x = PAD + col * i;
    out.push(
      `<rect x="${x}" y="${y - 40}" width="20" height="3" fill="${t.accents[i]}" class="a-x"${delay(i * 90)}/>`,
    );
    text(x, y, fmt(n), "figure");
    text(x, y + 21, label, "label");
  });
  y += 44;
  const ex = data.extras;
  if (ex) {
    // A smaller stat under each headline figure, related to the one above it.
    const minor: [number, string][] = [
      [ex.stars, "stars earned"],
      [data.totals.issues, "issues opened"],
      [ex.issueComments, "issue comments"],
      [ex.organizations, "organizations"],
    ];
    y += 6;
    minor.forEach(([n, label], i) => {
      const x = PAD + col * i;
      out.push(
        `<circle cx="${x + 3}" cy="${y - 4.5}" r="3" fill="${t.accents[i]}"/>`,
      );
      const num = fmt(n);
      text(x + 12, y, num, "minor");
      const lx = x + 12 + measure("minor", num) + 6;
      text(lx, y, fit("label", label, x + col - 16 - lx), "label");
    });
    y += 24;
  }
  rule(y);

  // Calendar ---------------------------------------------------------------
  const days = data.calendar;
  y += 32;
  text(PAD, y, "The last twelve months", "heading");
  text(W - PAD, y, `${fmt(data.yearTotal)} contributions`, "meta", "end");

  const cell = 10;
  const step = 13.5;
  const gridX = PAD + 30;
  const gridY = y + 30;
  const offset = new Date(`${days[0]!.date}T00:00:00Z`).getUTCDay(); // weeks start on Sunday

  let lastLabelX = -100;
  days.forEach((d, i) => {
    const slot = i + offset;
    const wk = Math.floor(slot / 7);
    const dow = slot % 7;
    const cx = gridX + wk * step;
    const cy = gridY + dow * step;
    const date = new Date(`${d.date}T00:00:00Z`);
    // Label the column where a new month starts.
    if (
      (dow === 0 || i === 0) &&
      date.getUTCDate() <= 7 &&
      cx - lastLabelX > 30
    ) {
      text(
        cx,
        gridY - 9,
        date.toLocaleString("en-US", { month: "short", timeZone: "UTC" }),
        "small",
      );
      lastLabelX = cx;
    }
    // Two delays on active days: the entrance, then a wave in which each coloured dot swells
    // on its own, a step behind the dot to its left and above it, so it ripples diagonally
    // across the grid every 9s. Empty days only get the entrance.
    const anim =
      d.level > 0
        ? ` class="a-cell a-wave"${delay(200 + wk * 18, 2400 + wk * 18 + dow * 60)}`
        : ` class="a-cell"${delay(200 + wk * 18)}`;
    out.push(
      `<rect x="${cx}" y="${cy}" width="${cell}" height="${cell}" rx="2" fill="${t.levels[d.level]}"${anim}>` +
        `<title>${d.count} on ${d.date}</title></rect>`,
    );
  });
  // A ring that keeps pulsing out from today's cell.
  {
    const slot = days.length - 1 + offset;
    out.push(
      `<rect x="${gridX + Math.floor(slot / 7) * step}" y="${gridY + (slot % 7) * step}" width="${cell}" height="${cell}" rx="2" ` +
        `fill="none" stroke="${t.accents[0]}" class="a-pulse"/>`,
    );
  }
  for (const [dow, name] of [
    [1, "Mon"],
    [3, "Wed"],
    [5, "Fri"],
  ] as const) {
    text(PAD, gridY + dow * step + 8.5, name, "small");
  }

  y = gridY + 7 * step + 26;
  const { current, longest } = streaks(days);
  const facts = [`Longest streak ${longest} days`];
  if (current > 1) facts.push(`currently on day ${current}`);
  // Without the hourly chart there's no habits section, so its facts go here instead.
  if (!data.habits) {
    facts.push(`busiest on ${busiestWeekday(days)}s`);
    if (data.wakatime)
      facts.push(
        `${duration(data.wakatime.dailyAverage)} a day in the editor this week`,
      );
  }
  text(PAD, y, facts.join("  \u00b7  "), "meta");

  const more = W - PAD - measure("small", "more");
  const lx = more - 6 - 4 * step - cell;
  text(lx - 6, y, "less", "small", "end");
  t.levels.forEach((colour, i) => {
    out.push(
      `<rect x="${lx + i * step}" y="${y - 9}" width="${cell}" height="${cell}" rx="2" fill="${colour}"/>`,
    );
  });
  text(more, y, "more", "small");

  y += 22;
  rule(y);

  // Habits -----------------------------------------------------------------
  const habits = data.habits;
  if (habits) {
    const habitLine = [`busiest on ${busiestWeekday(days)}s`];
    if (data.wakatime)
      habitLine.push(
        `${duration(data.wakatime.dailyAverage)} a day in the editor this week`,
      );
    y += 32;
    text(PAD, y, "When the work happens", "heading");
    text(
      W - PAD,
      y,
      `last ${habits.events} pushes, PRs and reviews, Pacific time`,
      "meta",
      "end",
    );
    const chartTop = y + 18;
    const chartH = 44;
    const slot = INNER / 24;
    const peak = Math.max(1, ...habits.hours);
    const start = peakStart(habits.hours);
    const peakHours = new Set([start, (start + 1) % 24, (start + 2) % 24]);
    habits.hours.forEach((n, h) => {
      const bh = n ? Math.max((n / peak) * chartH, 2) : 1;
      const colour = peakHours.has(h) ? t.accents[0] : t.faint;
      out.push(
        `<rect x="${(PAD + h * slot + 2).toFixed(1)}" y="${(chartTop + chartH - bh).toFixed(1)}" ` +
          `width="${(slot - 4).toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" fill="${colour}" ` +
          // Left to right, with the peak hours landing a beat after their neighbours.
          // Then, for hours with any work, a ripple in which each bar stretches up from its
          // base in turn, every 12s, out of step with the calendar's. Empty hours stay still.
          (n
            ? `class="a-hour a-stretch"${delay(900 + h * 25 + (peakHours.has(h) ? 150 : 0), 3200 + h * 60)}>`
            : `class="a-hour"${delay(900 + h * 25)}>`) +
          `<title>${n} at ${clock(h)}</title></rect>`,
      );
    });
    for (const h of [0, 6, 12, 18])
      text(PAD + h * slot + 2, chartTop + chartH + 16, clock(h), "small");
    y = chartTop + chartH + 40;
    habitLine.unshift(
      `Mostly between ${clock(start)} and ${clock((start + 3) % 24)}`,
    );
    text(PAD, y, habitLine.join("  \u00b7  "), "meta");
    y += 22;
    rule(y);
  }

  // Languages | where the commits went --------------------------------------
  y += 32;
  const cw = COL;
  const left = PAD;
  const right = PAD + cw + GAP;

  // Editor time from WakaTime when it's there, otherwise bytes across repositories.
  const waka = data.wakatime;
  const shares = waka
    ? wakatimeLanguageShares(waka.languages)
    : repoLanguageShares(data.languages);
  text(left, y, waka ? "Languages this week" : "Languages", "heading");
  text(
    left + cw,
    y,
    waka
      ? `${duration(waka.totalSeconds)} in the editor`
      : "by repository size",
    "meta",
    "end",
  );
  // A week without public commits falls back to the year rather than an empty column.
  const week =
    period === "week" && data.topReposWeek?.length ? data.topReposWeek : null;
  const topRepos = week ?? data.topRepos;
  text(right, y, `Most commits this ${week ? "week" : "year"}`, "heading");
  const top = y + 20;

  const colorOf = (name: string) =>
    name === "Everything else" ? t.rule : languageColor(name, theme, t.muted);
  let bx = left;
  // The segments sweep in together, as one bar.
  out.push(`<g class="a-x"${delay(1100)}>`);
  for (const { name, share } of shares) {
    const w = Math.max(share * cw - 2, 1);
    out.push(
      `<rect x="${bx.toFixed(1)}" y="${top}" width="${w.toFixed(1)}" height="8" fill="${colorOf(name)}"/>`,
    );
    bx += share * cw;
  }
  out.push("</g>");
  // A band of light that crosses the bar every 10s. It rests outside the clip, so a
  // static card doesn't show it.
  out.push(
    `<linearGradient id="shine-${theme}"><stop offset="0" stop-color="#fff" stop-opacity="0"/>` +
      `<stop offset="0.5" stop-color="#fff" stop-opacity="${theme === "dark" ? 0.35 : 0.6}"/>` +
      `<stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`,
    `<clipPath id="lang-${theme}"><rect x="${left}" y="${top}" width="${cw}" height="8"/></clipPath>`,
    `<g clip-path="url(#lang-${theme})"><rect x="${left - SHINE}" y="${top}" width="${SHINE}" height="8" ` +
      `fill="url(#shine-${theme})" class="a-shine"/></g>`,
  );
  let ly = top + 34;
  for (const { name, share, value } of shares) {
    out.push(
      `<rect x="${left}" y="${ly - 9}" width="9" height="9" rx="4.5" fill="${colorOf(name)}"/>`,
    );
    text(left + 16, ly, name, "row");
    text(
      left + cw,
      ly,
      waka ? duration(value) : `${(share * 100).toFixed(1)}%`,
      "num",
      "end",
    );
    ly += 22;
  }
  if (waka?.editors.length) {
    const total = waka.editors.reduce((sum, e) => sum + e.seconds, 0) || 1;
    const editors = waka.editors
      .slice(0, 3)
      .map((e) => `${e.name} ${Math.round((e.seconds / total) * 100)}%`)
      .join("  \u00b7  ");
    ly += 4;
    text(left, ly, fit("meta", `Editors: ${editors}`, cw), "meta");
    ly += 22;
  }

  const most = Math.max(1, ...topRepos.map((r) => r.commits));
  let ry = top + 8;
  topRepos.forEach((r, i) => {
    const count = fmt(r.commits);
    text(right, ry, fit("row", r.name, cw - measure("num", count) - 16), "row");
    text(right + cw, ry, count, "num", "end");
    const w = Math.max((r.commits / most) * cw, 2);
    out.push(
      `<rect x="${right}" y="${ry + 6}" width="${w.toFixed(1)}" height="2" fill="${t.accents[0]}" fill-opacity="0.7" class="a-repo"` +
        // The entrance, then each bar thickens in turn every 7s.
        delay(1200 + i * 70, 3600 + i * 120) +
        "/>",
    );
    ry += 26;
  });

  y = Math.max(ly, ry) + 12;
  rule(y);

  // Achievements -------------------------------------------------------------
  const { shown: won, unlocked } = achievements(data, now);
  if (won.length) {
    y += 32;
    text(PAD, y, "Achievements", "heading");
    text(W - PAD, y, `${won.length} of ${unlocked} unlocked`, "meta", "end");
    const ax = [left, right];
    let rowY = y + 32;
    won.forEach((a, i) => {
      const x = ax[i % 2]!;
      const ay = rowY + Math.floor(i / 2) * 44;
      // The tier as four pips, coloured like the heatmap: one more lit per tier.
      for (let p = 0; p < 4; p++) {
        const lit = p < a.tier;
        const fill = lit ? t.levels[p + 1] : t.levels[0];
        // Lit pips hop in turn like a level meter, each achievement a little after the last.
        const anim = lit
          ? ` class="a-pip"${delay(1500 + i * 180 + p * 110)}`
          : "";
        out.push(
          `<rect x="${x + p * 8}" y="${ay - 9}" width="6" height="10" rx="1.5" fill="${fill}"${anim}/>`,
        );
      }
      const tx = x + 42;
      text(tx, ay, a.title, "title");
      if (a.rank) {
        const px = tx + measure("title", a.title) + 8;
        const room = x + cw - px;
        const label = a.rank;
        const w = measure("small", label) + 12;
        if (w <= room) {
          out.push(
            `<rect x="${px.toFixed(1)}" y="${ay - 12}" width="${w.toFixed(1)}" height="16" rx="8" fill="none" stroke="${t.rule}"/>`,
          );
          text(px + 6, ay, label, "small");
        }
      }
      text(tx, ay + 17, fit("meta", a.detail, x + cw - tx), "meta");
    });
    y = rowY + Math.ceil(won.length / 2) * 44 - 8;
    rule(y);
  }

  // Recently starred ---------------------------------------------------------
  const starred = data.starred;
  if (starred?.length) {
    y += 32;
    text(PAD, y, "Recently starred", "heading");
    y += 10;
    for (const r of starred) {
      y += 26;
      const when = `starred ${ago(r.starredAt, now)}`;
      text(W - PAD, y, when, "meta", "end");
      text(
        PAD,
        y,
        fit("title", r.name, INNER - measure("meta", when) - 24),
        "title",
      );
      // Up to two lines of description, with an ellipsis if there's more.
      const lines = fonts.wrap("body", r.description, STYLES.meta.size, INNER);
      lines.slice(0, 2).forEach((line, i) => {
        y += 19;
        text(
          PAD,
          y,
          i === 1 && lines.length > 2
            ? fit("meta", `${line}\u2026`, INNER)
            : line,
          "meta",
        );
      });
      y += 21;
      let sx = PAD;
      if (r.language) {
        out.push(
          `<rect x="${sx}" y="${y - 9}" width="9" height="9" rx="4.5" fill="${languageColor(r.language, theme, t.muted)}"/>`,
        );
        sx += 15;
      }
      const facts = [
        r.language,
        r.license,
        `${compact(r.stars)} stars`,
        `${compact(r.forks)} forks`,
      ]
        .filter(Boolean)
        .join("  \u00b7  ");
      text(sx, y, facts, "num");
      y += 6;
    }
    y += 20;
    rule(y);
  }

  // Stars on the user's own repositories -------------------------------------
  const gazers = data.stargazers;
  if (gazers?.length) {
    y += 32;
    text(PAD, y, "New stars on my repositories", "heading");
    text(W - PAD, y, "newest first", "meta", "end");
    const size = 20;
    y += 10;
    gazers.forEach((g, i) => {
      y += 28;
      const when = ago(g.starredAt, now);
      text(W - PAD, y, when, "meta", "end");
      const cy = y - 4.5;
      if (g.avatar) {
        const id = `sg-${theme}-${i}`;
        out.push(
          `<clipPath id="${id}"><circle cx="${PAD + size / 2}" cy="${cy}" r="${size / 2}"/></clipPath>`,
          `<image href="${g.avatar}" x="${PAD}" y="${cy - size / 2}" width="${size}" height="${size}" clip-path="url(#${id})"/>`,
        );
      } else {
        out.push(
          `<circle cx="${PAD + size / 2}" cy="${cy}" r="${size / 2}" fill="${t.rule}"/>`,
        );
      }
      // "someone  starred  repo", with the repository cut short if the line runs long.
      let x = PAD + size + 10;
      const room = W - PAD - measure("meta", when) - 24;
      const who = fit("title", g.login, (room - x) / 2);
      text(x, y, who, "title");
      x += measure("title", who) + 6;
      text(x, y, "starred", "meta");
      x += measure("meta", "starred") + 6;
      text(x, y, fit("title", g.repo, room - x), "title");
    });
    y += 26;
    rule(y);
  }

  // Recent activity ----------------------------------------------------------
  const activity = data.activity;
  if (activity?.length) {
    y += 32;
    text(PAD, y, "Recent activity", "heading");
    text(W - PAD, y, "public repositories only", "meta", "end");
    // Each kind takes the colour of the headline figure it adds to.
    const dot: Record<string, string> = {
      push: t.accents[0],
      pr: t.accents[1],
      review: t.accents[2],
      issue: t.accents[3],
      comment: t.accents[3],
    };
    y += 10;
    activity.forEach((a, i) => {
      y += 26;
      const when = ago(a.at, now);
      text(W - PAD, y, when, "meta", "end");
      const colour = dot[a.kind] ?? t.faint;
      out.push(
        `<circle cx="${PAD + 4}" cy="${y - 4.5}" r="4" fill="${colour}"/>`,
      );
      // The newest item gets the same ring as today's calendar cell, a beat behind it.
      if (i === 0)
        out.push(
          `<circle cx="${PAD + 4}" cy="${y - 4.5}" r="4" fill="none" stroke="${colour}" class="a-pulse"${delay(2800)}/>`,
        );
      const tx = PAD + 18;
      text(
        tx,
        y,
        fit("title", a.title, W - PAD - tx - measure("meta", when) - 24),
        "title",
      );
      y += 19;
      text(
        tx,
        y,
        fit(
          "meta",
          [a.repo, a.detail].filter(Boolean).join("  \u00b7  "),
          W - PAD - tx,
        ),
        "meta",
      );
      y += 4;
    });
    y += 22;
    rule(y);
  }

  // Sponsoring ---------------------------------------------------------------
  const sp = data.sponsorships;
  if (sp && (sp.sponsees.length || sp.totalCents)) {
    y += 32;
    text(PAD, y, "Sponsoring", "heading");
    const since = new Date(sp.since).toLocaleDateString("en-GB", {
      month: "long",
      year: "numeric",
    });
    const people = `${sp.count} ${sp.count === 1 ? "person or organization" : "people and organizations"}`;
    const summary = sp.totalCents
      ? `$${(sp.totalCents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })} to ${people} since ${since}`
      : `${people} since ${since}`;
    text(W - PAD, y, summary, "meta", "end");

    // Avatar and name for each sponsee, flowing onto new lines as needed.
    const size = 24;
    let cx = PAD;
    let cy = y + 22;
    sp.sponsees.forEach((s, i) => {
      const w = size + 8 + measure("row", s.login) + 22;
      if (cx + w - 22 > W - PAD && cx > PAD) {
        cx = PAD;
        cy += size + 12;
      }
      if (s.avatar) {
        const id = `sp-${theme}-${i}`;
        out.push(
          `<clipPath id="${id}"><circle cx="${cx + size / 2}" cy="${cy + size / 2}" r="${size / 2}"/></clipPath>`,
          `<image href="${s.avatar}" x="${cx}" y="${cy}" width="${size}" height="${size}" clip-path="url(#${id})"/>`,
        );
      } else {
        out.push(
          `<circle cx="${cx + size / 2}" cy="${cy + size / 2}" r="${size / 2}" fill="${t.rule}"/>`,
        );
      }
      text(cx + size + 8, cy + size / 2 + 4.5, s.login, "row");
      cx += w;
    });
    y = cy + size + 20;
    rule(y);
  }

  // Followers ----------------------------------------------------------------
  const followers = data.followerList;
  if (followers?.length) {
    y += 32;
    text(PAD, y, "Followers", "heading");
    const total = data.followers ?? followers.length;
    text(W - PAD, y, `${fmt(total)} followers, newest first`, "meta", "end");
    // Two full rows of avatars spread edge to edge.
    const size = 24;
    const cols = Math.floor((INNER + 6) / (size + 6));
    const step = (INNER - size) / (cols - 1);
    const shown = followers.slice(0, cols * 2);
    const top = y + 20;
    shown.forEach((f, i) => {
      const fx = PAD + (i % cols) * step;
      const fy = top + Math.floor(i / cols) * (size + 8);
      const r = size / 2;
      if (f.avatar) {
        const id = `fl-${theme}-${i}`;
        out.push(
          `<g><title>${esc(f.login)}</title>` +
            `<clipPath id="${id}"><circle cx="${(fx + r).toFixed(1)}" cy="${fy + r}" r="${r}"/></clipPath>` +
            `<image href="${f.avatar}" x="${fx.toFixed(1)}" y="${fy}" width="${size}" height="${size}" clip-path="url(#${id})"/></g>`,
        );
      } else {
        out.push(
          `<circle cx="${(fx + r).toFixed(1)}" cy="${fy + r}" r="${r}" fill="${t.rule}"/>`,
        );
      }
    });
    y = top + Math.ceil(shown.length / cols) * (size + 8) + 12;
    rule(y);
  }

  y += 24;
  text(
    PAD,
    y,
    "Counts include private contributions. Private repositories are not named.",
    "small",
  );
  const updated = now.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: TIMEZONE,
  });
  text(W - PAD, y, `Updated ${updated}`, "small", "end");
  y += 18;
  text(PAD, y, `Make your own with ${SOURCE.replace("https://", "")}`, "small");

  return { width: W, height: y + 22, body: out.join("\n") };
}

export function toSvg(
  r: Rendered,
  theme: Theme,
  fontFaces: string,
  label: string,
): string {
  const t = PALETTE[theme];
  const classes = Object.entries(STYLES)
    .map(([name, s]) => {
      const fill = "muted" in s && s.muted ? t.muted : t.ink;
      return `.${name} { font-family: ${FAMILY[s.face]}; font-size: ${s.size}px; fill: ${fill}; }`;
    })
    .join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${r.width}" height="${r.height}" viewBox="0 0 ${r.width} ${r.height}" role="img" aria-label="${esc(label)}">
<!-- Profile card generated by ${SOURCE}
     Want one? Setup guide: ${SOURCE}/blob/main/docs/README.md -->
<metadata>Generated by ${SOURCE}</metadata>
<style>
${fontFaces}
${classes}
.figure { letter-spacing: -0.5px; }
.rule { stroke: ${t.rule}; stroke-width: 1; }
@media (prefers-reduced-motion: no-preference) {
  .a-x, .a-y, .a-hour, .a-repo, .a-shine, .a-cell, .a-pulse, .a-pip { transform-box: fill-box; }
  .a-x { transform-origin: left; animation: grow-x 700ms cubic-bezier(0.2, 0.7, 0.2, 1) backwards; }
  .a-y { transform-origin: bottom; animation: grow-y 600ms cubic-bezier(0.2, 0.7, 0.2, 1) backwards; }
  .a-hour { transform-origin: bottom; animation: grow-y 600ms cubic-bezier(0.2, 0.7, 0.2, 1) backwards; }
  .a-stretch { animation: grow-y 600ms cubic-bezier(0.2, 0.7, 0.2, 1) backwards, stretch 12s ease-in-out infinite; }
  @keyframes stretch { 0%, 6%, 100% { transform: scaleY(1); } 3% { transform: scaleY(1.2); } }
  .a-repo { transform-origin: left; animation: grow-x 700ms cubic-bezier(0.2, 0.7, 0.2, 1) backwards, thicken 7s ease-in-out infinite; }
  .a-shine { animation: shine 10s ease-in-out ${3000 + LEAD}ms infinite backwards; }
  @keyframes thicken { 0%, 8%, 100% { transform: scaleY(1); } 4% { transform: scaleY(2); } }
  @keyframes shine { from { transform: translateX(0); } 16%, to { transform: translateX(${COL + SHINE}px); } }
  .a-cell { transform-origin: center; animation: cell-in 400ms ease-out backwards; }
  .a-wave { animation: cell-in 400ms ease-out backwards, bob 9s ease-in-out infinite; }
  @keyframes bob { 0%, 6%, 100% { transform: scale(1); } 3% { transform: scale(1.25); } }
  .a-pulse { transform-origin: center; animation: pulse 2.4s ease-out ${1600 + LEAD}ms infinite backwards; }
  .a-pip { transform-origin: bottom; animation: pip 5s ease-in-out infinite backwards; }
  @keyframes pip { 0%, 8%, 100% { transform: scaleY(1); } 4% { transform: scaleY(1.45); } }
  @keyframes grow-x { from { transform: scaleX(0); } }
  @keyframes grow-y { from { transform: scaleY(0); } }
  @keyframes cell-in { from { opacity: 0; transform: scale(0.4); } }
  @keyframes pulse { from { opacity: 0.9; transform: scale(1); } 70%, to { opacity: 0; transform: scale(2.4); } }
}
</style>
${r.body}
</svg>
`;
}
