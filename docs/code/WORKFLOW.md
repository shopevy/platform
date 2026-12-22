# WORKFLOW.md: how we plan, build, review and merge

How work moves from a task card to `main`. It applies to every person and every AI agent
working in this repo. The coding rules themselves are in [../../AGENTS.md](../../AGENTS.md)
and [DESIGN.md](DESIGN.md); this document is about the process around them.

Last updated: 2026-12-22 (#2129: `dev.yml` counts the themes to gate from the last green nightly run when that is newer, §2.2). Before: 2026-12-21 (#2107: dev moved to `shopevy.com`, its hosts `*-dev`). Before: 2026-12-06 (pull requests from forks: no Claude review, `naming` checks the title only, §2.3). Before: 2026-12-01 (the gates run the themes test only for the themes a change touches; `themes.yml` runs every theme nightly, §2.2). Before: 2026-11-12 (#1441: dev moved to `dripfunnel.dev`). Before: 2026-10-26 (#921: the review reads the diff as per-file pieces from `.review/`, §7). Before: 2026-10-26 (`templates.yml` uploads prod's templates, §2.2). Before: 2026-10-17 (`templates.yml`, §2.2). Before: 2026-10-09 (#522: `@claude` in issues and pull request comments, §7).

---

## 1. Decisions

| Decision | Rejected | Why |
|---|---|---|
| **Every piece of work is one work item, one branch, one pull request**, and the work item is a GitHub issue on the Shopevy project | Several items per branch; long-lived personal branches; work without an issue | Each change can be reviewed, reverted and deployed on its own, and traced back to its card |
| **Branch names are `#<issue>/<kind>/<short-name>`**, kind `feature`, `task` or `bug` (§2) | Free-form names; `feature/<name>` without an issue | The issue links branch, commits, pull request and card; the kind says what the change is and decides whether it gets an environment |
| **Every commit message starts with `#<issue>` and a space** (§2.1) | Free-form messages | Every commit on `main` points to the card that explains it |
| **Enforced in three places** (§2.2): git hooks, a required `naming` check on every pull request, and GitHub rulesets on `main` and `dev` | Trusting people to remember | Hooks catch a mistake before the commit exists; the check and rulesets make it impossible to merge, because hooks can be skipped |
| **Claude reviews every pull request, and the check fails** (§7) — reversed 2026-09-30 (#70); it was advisory until then | Advisory only, which is what we had | Advisory meant two things went unnoticed: a review that found something, and a review that never ran at all, because `continue-on-error` made a broken token look exactly like a clean bill of health. **The cost is accepted knowingly**: a non-deterministic judgement can now turn a check red, and the temptation will be to re-run until it passes. That is not the way past it — fix the finding or reply saying why not (§7). If it goes red for bad reasons often, fix the prompt, don't loosen the check. |
| **Only new feature development gets a feature environment** (`feature/…`). Tasks and bugs run the gates only | An environment for every branch or pull request | Environments cost money and Hyperdrive slots (at most about 25 at once, [FEATURE-ENVIRONMENTS.md](FEATURE-ENVIRONMENTS.md) §5). Only a new feature needs clicking through before it merges |
| **Small pull requests: about 400 changed lines at most**, not counting generated files and the lockfile | Large pull requests that ship a whole area | A reviewer can read every line properly, so mistakes in tenancy, layers and reuse get caught |
| **`main` and `dev` are protected**: pull requests only, the `review`, `gates` and `naming` checks must pass, no force-push, no direct push or commit by anyone, AI agents included | Direct pushes | Pushing `main` is a production action ([../ARCHITECTURE.md](../ARCHITECTURE.md) §6) |
| **Reviews follow experience**: the senior developer reviews junior work; the lead reviews senior work, with `/code-review` as a second pass | Self-merge; review by whoever is free | Every change is read by someone who knows the architecture at least as well as its author |
| **Squash and merge** *(proposed)* | Merge commits; rebase merges | `main` gets one commit per work item, easy to read and to revert |

---

## 2. Kinds of work and branch names

| Kind | Use it for | Branch | Environment |
|---|---|---|---|
Every branch is **`#<issue>/<kind>/<short-name>`**: the GitHub issue number of its card, the
kind of work, and a short name.

| Kind | Use it for | Branch | Environment |
|---|---|---|---|
| **Feature** | New functionality a user can see or use: a screen, a flow, an API capability behind a screen | `#<issue>/feature/<short-name>`, e.g. `#12/feature/abandoned-carts` | **Yes**: a complete environment on `<issue>-<short-name>-*.shopevy.com` (e.g. `12-abandoned-carts-store.shopevy.com`), redeployed on every push and removed when the branch is deleted ([FEATURE-ENVIRONMENTS.md](FEATURE-ENVIRONMENTS.md)) |
| **Task** | Everything else that isn't a defect: foundations (database, tenancy, core types), refactors, tooling, CI, dependencies, docs, design-token work | `#<issue>/task/<short-name>`, e.g. `#13/task/db-foundation` | No: gates only |
| **Bug** | Fixing a defect in something already merged | `#<issue>/bug/<short-name>`, e.g. `#14/bug/money-rounding` | No: gates only |

- **The issue must exist and be open** in `dripfunnel/platform`; create the card first.
- **Short names**: lowercase letters and digits, words joined by `-`, no `/`, at most about
  20 characters. That keeps a feature's hostnames readable.
- **Quote the name in a terminal.** `#` starts a comment in the shell, so
  `git switch -c #12/feature/offers` creates nothing. Write
  `git switch -c '#12/feature/offers'` and `git push -u origin '#12/feature/offers'`.
- Only the kind decides the environment: `#13/task/feature-flags` gets none.
- A bug found in a feature that hasn't merged yet is fixed on that feature's branch, not on
  a new `bug` branch.

### 2.1 Commit messages

Every commit message starts with **`#<issue>` and a space**, then says what changed and why,
e.g. `#12 add the abandoned carts list`. Usually the number is the branch's issue; a commit
that also closes another issue names that one.

- **Pull request titles follow the same rule, with the branch's issue number**, because the
  title becomes the commit on `main` when it is squashed.
- Allowed without a number, because git writes them: `Merge …`, `fixup! #12 …`,
  `squash! #12 …`, `amend! #12 …` and `Revert "#12 …"`.
- **Git treats lines starting with `#` as comments** and deletes them when you write the
  message in an editor. `pnpm git-hooks` (§2.2) sets `core.commentChar` to `;` for this
  repo, so `#12 …` survives. `git commit -m '#12 …'` works either way.

### 2.2 How the rules are enforced

| Where | What it refuses | Can it be skipped? |
|---|---|---|
| **Git hooks** in `.githooks/`, turned on once per clone with **`pnpm git-hooks`** | Committing on `main` or `dev`; committing on a branch not named `#<issue>/<kind>/<short-name>`; a commit message without `#<issue>`; pushing to `main` or `dev`; pushing a misnamed branch | Yes, with `--no-verify`, so the next two exist |
| **`naming` check** on every pull request, last in the chain below, and again by [`naming.yml`](../../.github/workflows/naming.yml) when a title is edited | A misnamed branch; a commit or title without `#<issue>`; a title whose number isn't the branch's; a number that isn't an issue in this repo; a branch whose issue is closed | No, once it is a required check (below) |
| **GitHub rulesets** on `main` and `dev` (below) | Any push or merge that isn't a reviewed pull request with passing checks; force-push; deletion | Only by the people on the bypass list; keep it empty |

**A pull request's checks run one after another**, in
[`.github/workflows/ci.yml`](../../.github/workflows/ci.yml): `review` (§7), then `gates`
(`build typecheck lint test`), then `naming` and, beside it, `changesets` (a change to
`packages/storefront-core` must add a changeset naming it, ARCHITECTURE.md §5; added on #303).
Each starts only if the one before passed, so a red review leaves the others *skipped* until
the next push (decided 2026-10-04). `gates` runs only on a pull request into `dev` or `main`; a
stacked one skips it and runs `naming` and `changesets` after the review. A stacked pull request
moved onto `dev` gets its gates on its next push or a re-run; until then `gates` shows *skipped*,
and `dev.yml`'s own gates still stop a broken deploy. A push to `main` runs `gates` (unless the repo variable `GATES_CHECK` is `0`, #870; `GATES_CHECK=pr` skips only the pull-request run, so the gates still run on `dev.yml` and `prod.yml`, #961), and `release.yml`
(storefront-core's release, ARCHITECTURE.md §5); a push to `dev` also runs `release.yml`, for the dev channel. A push to `dev` touching `templates/storefront/**`, and each successful `release.yml` run on `dev`, runs `templates.yml`, which uploads the templates to the dev sites bucket (docs/setup/dev.md §2.8); on `main`, `release.yml`'s `templates-prod` job uploads them to prod's once the image is recorded, for the version just recorded (docs/setup/prod.md §3.6).

**The themes test** (`apps/sandbox/src/themes.test.ts`, about 3–4 minutes a theme) runs in those gates, `dev.yml` and
`prod.yml` only for the themes [`scripts/ci/themes-to-gate.sh`](../../scripts/ci/themes-to-gate.sh) names: each theme whose
folder changed, plus `baseline` when `storefront-core`, `apps/sandbox`, the rest of
`templates/storefront`, the root package files or `.github/` changed. A pull request counts from its base; `dev.yml` and
`prod.yml` from their last successful run, so a theme from a push whose gates failed is gated again (a run with
`GATES_CHECK=0` counts as passed). `dev.yml` counts from the last green `themes.yml` run on `dev` instead when that is
newer, since it passed every theme. The nightly run is listed under `dev` because `dev` is the default branch; if that
changed, no nightly run would match and `dev.yml` would count from its own last successful run. With no such commit every theme runs. [`themes.yml`](../../.github/workflows/themes.yml) runs every
theme against `dev` each night (and by hand), so a core change that breaks only a category theme shows there within a day.
A red run on `dev` opens (or adds to) the issue "The nightly themes run failed on dev", and `prod.yml` refuses to deploy
until a later run on `dev` passes. A core change shipped to prod before that night's run is the one gap (decided on #1824).
Locally, `THEMES=baseline,wellness` limits the test the same way; unset runs every theme.

The rules live in one place, [`scripts/git/naming.mjs`](../../scripts/git/naming.mjs), with
tests beside it. The hooks, the pull-request check and the feature-environment names
([FEATURE-ENVIRONMENTS.md](FEATURE-ENVIRONMENTS.md) §2) all use it.

**Rulesets to set in GitHub** (dripfunnel/platform → Settings → Rules → Rulesets; an org
owner or repo admin):

1. **`protect-main-dev`**, target branches `main` and `dev`, enforcement *Active*, bypass
   list empty:
   - Restrict deletions.
   - Block force pushes.
   - Require a pull request before merging: 1 approval; dismiss stale approvals on new
     commits; allowed merge method *Squash* (§1, *(proposed)*).
   - Require status checks to pass: `review`, `gates`, `naming` and `changesets`; branches must
     be up to date. All four, because GitHub counts a skipped check as passed, and a red review
     skips the others (it is itself required, so it still blocks).
2. **`branch-names`**, target *all branches*, excluding `main`, `dev` and the patterns
   `#*/feature/*`, `#*/task/*` and `#*/bug/*`, enforcement *Active*:
   - Restrict creations.

   Nobody can then create a branch on GitHub whose name breaks §2.

If your GitHub plan offers **metadata restrictions** (commit message and branch name
patterns, documented for GitHub Enterprise), also add a commit-message rule `^#[1-9][0-9]* `
on all branches. The `naming` check already covers it.

### 2.3 Pull requests from forks

Outside contributors work in a fork ([CONTRIBUTING.md](../../CONTRIBUTING.md)), and GitHub gives
a fork's pull request no secrets. So for a pull request from a fork:

- **`review` is skipped**, since it needs `CLAUDE_CODE_OAUTH_TOKEN`. `gates`, `naming` and
  `changesets` run after it as if it had passed. The maintainers' own review (§7) is the review.
- **`naming` checks only the title**: it starts with `#<issue> ` and that issue is open. The
  fork's branch name and commit messages are its own, because only the title reaches `dev`, as
  the squash commit.
- **Every run from an outside contributor waits for a maintainer's approval**, not only their
  first (Settings → Actions → General, the strictest "Approval for running fork pull request
  workflows" option, for all outside contributors). Read the diff before each approval: the gates
  run its code.

Everyone with write access works on branches in this repo, under the rest of §2.

---

## 3. The work item card

Every item starts as a card with these fields. A card that can't fill them in isn't ready
to start. How a card is written (the questions asked first, the templates, the draft approved
before it is created) is [HOW-TO-WRITE-A-CARD.md](HOW-TO-WRITE-A-CARD.md).

| Field | Says |
|---|---|
| **Kind and branch** | Feature, task or bug, and the branch name `#<issue>/<kind>/<short-name>` |
| **Folders** | The only folders the change may touch. Two cards in progress at once never share a folder |
| **Read first** | The doc sections that decide the design, e.g. "DATA-MODEL §5" |
| *(bug)* **Environment, Steps to reproduce, Expected, Actual** | Where it happens, numbered steps from a known state, and what should and does happen |
| **Decided** | The answers to the questions asked before the card was written, dated and attributed |
| **Do** | The steps, numbered |
| **Prompt for Claude** | The whole brief in one pasteable block: what to read, where to work, what to build and test, the gates to run |
| **Done when** | The acceptance criteria, as checkboxes anyone can verify: tests that pass, behaviour on the environment, docs updated. Required on every card |
| **Not in this item** | What looks related but belongs to a later card |
| **Needs** | Cards that must be merged first. Don't start on top of an unmerged branch |

---

## 4. Before writing code

0. **Once per clone:** run `pnpm git-hooks` (§2.2). **Once per machine:** connect Claude Code to
   GitHub ([GITHUB-MCP.md](GITHUB-MCP.md)).
   The loop you repeat for one card is [HOW-TO-WORK-A-CARD.md](HOW-TO-WORK-A-CARD.md).
1. Read the card's "Read first" sections, and [../README.md](../README.md) §4 for the area.
2. **Right place first**: find the lowest layer the change belongs to
   ([../api/README.md](../api/README.md) §4). In the SPAs, keep it in the app unless another
   app needs it too; then move it to `apps/ui/shared/` and say so
   ([../ui/shared/README.md](../ui/shared/README.md) §2).
3. **Reusable first**: search the app's own modules and `apps/ui/shared/` before writing
   anything new.
4. **Ask when the docs are silent or contradict each other.** Don't guess. Write the
   question on the card and ask the lead.

---

## 5. While building

- **Commit small and often** on your branch, each message starting with `#<issue>` (§2.1)
  and saying why.
- **Tests with the code**, not after: unit tests beside the file; integration tests in
  `apps/api/tests/`. Anything touching tenant data gets isolation tests.
- **Docs in the same change**: when the code and a doc disagree, fix the doc in the same
  pull request and say which ([../README.md](../README.md) §6).
- **No new dependency** without a stated reason in the pull request, and never one that
  does the job of an existing one.
- **No secrets** in code, commits, pull requests or screenshots.
- **Rebase on `main`** before opening the pull request, and whenever `main` changes code you
  depend on.
- If the change grows past about 400 lines, **stop and split the card** before asking for
  review.

---

## 6. The pull request

**Before opening it**, run `pnpm turbo run build typecheck lint test`. Run
`test:integration` too once it exists. Both must pass.

**The description has:**
0. **Title:** `#<issue>` of the branch, a space, and what the change does (§2.1).
1. **What and why**, in two or three sentences, and `Closes #<issue>` so the card closes
   when it merges.
2. **Docs followed**, e.g. "DATA-MODEL §5.2", and any doc changed in this pull request.
3. **Commands run and their results.** If something couldn't be run, say so.
4. **For features:** the environment's URLs from the workflow summary, and what the reviewer
   should click through.
5. **For UI:** screenshots of every designed state that changed (empty, loading, error,
   read-only, phone).
6. **Risks:** migrations, data changes, anything hard to undo.

---

## 7. Review

**Who reviews:**

| Author | Reviewer |
|---|---|
| Junior developer | Senior developer |
| Senior developer | Lead, plus `/code-review` |
| AI agent | Whoever asked for the work |

**Claude reviews every pull request too**, through
the `review` job of [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml), the first in its chain (§2.2): it reads
AGENTS.md and this section's checklist, then comments inline and once at the top.

**The check fails** (reversed 2026-09-30, §1) in two cases:

- **Claude asked for a change.** It records a verdict of `changes` whenever it posts a
  finding, on the same bar it uses to decide whether to post one at all: would it ask the
  author to change this?
- **The review didn't finish** — a missing or expired token, an API error, or no verdict
  written. It fails closed, because a review that didn't happen
  is not a review that passed.

**When it goes red, treat it exactly as a reviewer's comment** (the loop at the end of this
section): fix each point, or reply saying why not, and push. The push re-runs the review.
**Re-running the job without changing anything is not the way past it** — that is the habit
§1 accepted the risk of, and the one thing that would make this check worthless.

It still doesn't replace the reviewer above; a human approves. It needs the repository
secret `CLAUDE_CODE_OAUTH_TOKEN` (THIRD-PARTY-ACCESS.md §2.6) and nothing else: the job runs
the Claude Code CLI itself and posts its comments through `gh` with the workflow's own token,
so they appear from `github-actions`. The review reads text an author controls (the
description, the diff, the files), so it may write only through two helpers that refuse a
token-shaped body, and it cannot read the places a token lives. A pull request from a fork gets
no secrets, so the review is skipped and the rest of the chain runs without it (§2.3).

**The diff is read from the workspace.** A long `gh pr diff` is saved by Claude Code under `~/.claude`,
which the review may not read, so it would stop at "the saved diff cannot be read" without having
looked at any code (#914, #920). The job therefore writes the diff to `.review/files/`, one piece per
changed file, with `.review/index.txt` listing them, and the review reads those. A pull request whose
diff GitHub will not return (over 300 files or 20,000 lines) fails that step with a message to split it,
and no verdict is written (#921).

**Every pull request is reviewed, stacked ones included** (decided 2026-10-02, #167,
reversing the same day's decision to skip them). `anthropics/claude-code-action` validates a
pull request's **base** branch and refuses one starting with `#`
([anthropics/claude-code-action#751](https://github.com/anthropics/claude-code-action/issues/751)),
with no input or event that avoids the check, so the workflow does not use the action. Branch
names are checked by the `naming` job alone; the review has no opinion on them.

**`@claude`** runs Claude ([`claude.yml`](../../.github/workflows/claude.yml)) with the review's
token, for people with write access. Comment events run from the default branch's copy (`dev`).

- **In an issue**, through `anthropics/claude-code-action`, pinned to a release. It can reply and,
  when asked, open a branch and push. Settings, hooks and MCP servers from a checked-out branch are
  ignored (`--setting-sources user`, `--strict-mcp-config`) and reads keep out of token locations.
- **On a pull request**, through the CLI as in the review, because the action refuses a branch name
  starting with `#`, head or base. It checks out the pull request's head, drops its Claude
  configuration, reads the diff, description and conversation, and posts one reply through a helper
  that refuses token-shaped text. It never edits, commits or pushes, and never runs on a pull
  request from a fork, whose code nobody here could push.

Note that `main` has no branch protection yet (ARCHITECTURE §6: the org needs upgrading to
GitHub Team first), so today this check goes **red**, and nothing stops a merge over it.
When the ruleset is set it is required with the other two (§2.2): the gates run behind it.

Anything that becomes a core type or a shared component (`core/`, `db/scoped`,
`apps/ui/shared/`) gets a careful line-by-line review, whoever wrote it.

**The reviewer checks:**
- **Layers:**
  - imports only from its own layer or lower;
  - nothing deep-imported from another module;
  - logic in the lowest layer it belongs to.
- **Tenancy:**
  - every tenant read and write goes through `db/scoped` with a context;
  - no store, seller or partner id is taken from the client as authority;
  - isolation tests exist.
- **Reuse:**
  - nothing duplicated that already exists;
  - shared code moved to `shared/` only when a second app uses it.
- **Correctness:**
  - money is `Money`;
  - times are UTC;
  - lists are paginated;
  - errors are `DfError` with codes, and nothing internal leaks to a client.
- **UI:**
  - every designed state is present;
  - text comes from messages;
  - tokens are used, never raw colours;
  - keyboard and focus work;
  - contrast is at least 4.5:1.
- **Tests:** they cover the rules, not only the happy path. No test was weakened to pass.
- **Docs:** updated where the change makes them wrong.
- **Size and scope:** the change matches the card; nothing from "Not in this item" slipped in.

Ask for changes in the pull request, one comment per point. The author replies to or fixes
each one. The reviewer approves only when every point is closed.

---

## 8. Merge and after

1. Squash and merge once the `review`, `gates` and `naming` checks pass and the reviewer approves. Only
   after that.
2. **Delete the branch.** For a feature, this also removes its environment.
3. Move the card to done. Cards that needed this one can start now.

---

## 9. Open questions

- Squash and merge as the only allowed merge method (§1, *(proposed)*).
- A pull request template in `.github/` that carries §6's description headings.
