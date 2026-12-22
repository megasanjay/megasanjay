# Use this profile card on your own profile

This repository draws a profile card from your GitHub activity and saves it as two SVG files, one for light mode and one for dark mode. A scheduled GitHub Action redraws the card every six hours and commits the new files. Your profile README shows whichever file matches the viewer's theme.

The card shows:

- a contribution heatmap for the last twelve months, with your streaks
- the hours you usually work (or WakaTime time, if you connect it)
- your languages, and the repositories with the most commits this week (or this year, if you prefer)
- achievements, repositories you recently starred, the latest stars on your own repositories, and recent activity
- the people you sponsor, and your followers' avatars

If a section has no data, it is left off the card.

The last line of the card, and a comment inside each SVG, credit the [original project](https://github.com/megasanjay/megasanjay) so anyone who finds your card can make their own. Please leave them in.

## Requirements

- A GitHub account.
- A profile repository: a public repository named exactly like your username (for example `octocat/octocat`). GitHub shows its `README.md` on your profile page.
- To run it on your own machine (optional): [mise](https://mise.jdx.dev), or Node 26 and pnpm 12 installed some other way.

## Setup

### 1. Copy the files into your profile repository

Copy these files and folders from this repository into the root of your profile repository:

```text
src/
package.json
pnpm-lock.yaml
tsconfig.json
mise.toml
.gitignore
.github/workflows/metrics.yml
```

You don't need to copy `profile-light.svg` or `profile-dark.svg`. The workflow creates them on its first run.

### 2. Create a token

The card reads your profile through the GitHub API, and it needs a token for that.

1. Open [Settings → Developer settings → Personal access tokens → Tokens (classic)](https://github.com/settings/tokens).
2. Select **Generate new token (classic)**.
3. Tick the `read:user` and `repo` scopes. The `repo` scope lets the card count contributions to your private repositories. Only totals are shown. Private repository names are never drawn on the card.
4. Set an expiry date, generate the token, and copy it.

When the token expires, the workflow fails. To fix it, create a new token and update the secret from step 3.

### 3. Add the token as a repository secret

In your profile repository, open **Settings → Secrets and variables → Actions** and select **New repository secret**.

| Name            | Value                 | Required |
| --------------- | --------------------- | -------- |
| `METRICS_TOKEN` | The token from step 2 | Yes      |

To show your editor time from WakaTime, open your [WakaTime profile settings](https://wakatime.com/settings/profile), make your stats public, and set the public stats range to **Last 7 days**. No WakaTime key is needed. The card reads the public stats of the user with your GitHub username; if your WakaTime username is different, add it as a repository variable named `WAKATIME_USER` (under **Variables** on the same page). Without public stats, the card shows the hours you push and review code instead.

### 4. Show the card in your README

Add this to the `README.md` of your profile repository. Replace `your-username`.

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./profile-dark.svg" />
  <img alt="GitHub activity for your-username" src="./profile-light.svg" />
</picture>
```

### 5. Run the workflow

Push your changes. The push starts the workflow. You can also open the **Actions** tab, select **Profile card**, and select **Run workflow**.

After about a minute, the workflow commits `profile-light.svg` and `profile-dark.svg`, and the card appears on your profile. The workflow then runs again every six hours. It only commits when the card has changed.

## Customize the card

Most settings are in the source code. Change them in your copy and push. The workflow redraws the card.

| To change                                                                         | Edit                                                                                                 |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Whether "Most commits" covers the last 7 days or the last year                     | Nothing in the code: add a repository variable named `TOP_REPOS_PERIOD` set to `week` (default) or `year`, then run the workflow |
| The time zone of the "When the work happens" chart and the "Updated" date         | `TIMEZONE` in `src/habits.ts`                                                                        |
| The colours for light and dark mode                                               | `PALETTE` in `src/render.ts`                                                                         |
| Languages left out of the language chart (HTML, CSS, Shell and others by default) | `SKIP_LANGUAGES` in `src/stats.ts`                                                                   |
| The fonts                                                                         | `FILES` in `src/fonts.ts`. Install the matching `@fontsource` package with `pnpm add`.               |
| How often the card is redrawn                                                     | The `cron` line in `.github/workflows/metrics.yml`                                                   |
| How many starred repositories, new stars or followers are shown | The `limit` argument of `fetchStarred` or `fetchStargazers` in `src/starred.ts`, or `fetchFollowers` in `src/followers.ts` |

If you had no public commits in the last 7 days, "Most commits" shows the year instead.

The fonts only include Latin characters. If your name or bio uses another script, the viewer's system font is used for those characters.

## Run it on your own machine

You can preview the card before you push.

```sh
mise install          # installs Node and pnpm at the pinned versions
pnpm install
METRICS_TOKEN=ghp_... pnpm render your-username
```

This writes `profile-light.svg` and `profile-dark.svg` to the current folder. Open them in a browser to check them. Add `WAKATIME_USER=your-wakatime-username` before the command to include WakaTime, or `TOP_REPOS_PERIOD=year` to show the year's most-committed repositories.

When you run it on your own machine, the fetched data is cached in `.cache/` for 6 hours. Running it again in that time draws the card from the cache without calling the APIs, so you can work on the layout or colours quickly. Add `--fresh` to fetch new data anyway. The cache isn't used in CI.

To keep a copy of the data for longer, save it to a file and draw the card from that file:

```sh
METRICS_TOKEN=ghp_... pnpm render your-username --save data.json
pnpm render --sample data.json
```

Files that end in `.data.json` are ignored by git, so a name like `me.data.json` keeps your saved data out of commits.

Other options:

- `--out <folder>` writes the SVG files to another folder.
- `pnpm typecheck` checks the code for type errors. The workflow runs it before each redraw.

## Troubleshooting

**The workflow fails with "Bad credentials".** The `METRICS_TOKEN` secret is missing, mistyped, or the token has expired. Create a new token and update the secret.

**The workflow fails when it pushes the commit.** Open **Settings → Actions → General** and, under **Workflow permissions**, select **Read and write permissions**.

**Private contributions are missing.** Make sure the token has the `repo` scope. Also turn on **Include private contributions on my profile** in your profile settings.

**The card on your profile doesn't change.** GitHub caches images for a few minutes. Reload the page after a while.

**A section is missing.** Sections are left off when there is no data for them. For example, "Sponsoring" only appears if you sponsor someone. The workflow log shows what each step fetched, and marks a section that returned nothing with `--`.

## Credits

Inspired by [lowlighter/metrics](https://github.com/lowlighter/metrics). The main achievements use the titles and thresholds from its achievements plugin.
