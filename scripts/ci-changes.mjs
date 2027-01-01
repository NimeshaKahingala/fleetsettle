#!/usr/bin/env node
/**
 * Decides whether a pull request needs one of the two slow CI jobs (GAP-363).
 *
 *   node scripts/ci-changes.mjs verify     integration.yml, the database check
 *   node scripts/ci-changes.mjs browser    pr.yml, the Playwright suite
 *
 * Writes `<job>=true|false` to $GITHUB_OUTPUT. Only the exact text `false`
 * skips anything: the workflows run the job for `true`, for nothing at all and
 * for a script that never started.
 *
 * Deny by default: `CANNOT_AFFECT` lists what a job is known not to read, and
 * any other path runs it. A new directory therefore runs everything until
 * somebody shows it does not have to. IG §9.3 owns the rule.
 */

import { execFileSync } from "node:child_process";
import { accessSync, appendFileSync, constants } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Prose and agent instructions: no package imports them, no workflow step reads them. */
const PROSE = [
  /^docs\//,
  /^articles\//,
  /^\.claude\//,
  /^\.agents\//,
  /^[^/]+\.md$/, // the root only: TRACKER.md, CLAUDE.md, DEPLOYMENT.md, ...
];

/**
 * Every entry was checked by following imports and by running the job's work
 * without the path. `ci-changes.test.mjs` holds the two sides apart since.
 */
const CANNOT_AFFECT = {
  // The API and its tests import `packages/shared` and nothing under `web/`.
  verify: [/^web\//, ...PROSE],
  // The client and its specs import `packages/shared` and nothing under `api/`:
  // every `/api` response in `web/e2e` is a mock.
  browser: [/^api\//, ...PROSE],
};

/** Inside a safe directory and still not safe: `npm ci` reads every workspace's manifest. */
const AFFECTS_EVERY_JOB = /(^|\/)package\.json$/;

export const JOBS = Object.keys(CANNOT_AFFECT);

/**
 * @param {string} job
 * @param {{ eventName?: string, baseRef?: string, files: readonly string[] }} change
 * @returns {{ run: boolean, reason: string, because: string[] }}
 */
export function decide(job, { eventName, baseRef, files }) {
  const safe = CANNOT_AFFECT[job];
  if (!safe) throw new Error(`no such job: ${job}`);

  if (eventName !== "pull_request") {
    return { run: true, reason: "this is not a pull request", because: [] };
  }
  // `main` is the production deploy decision. Anything that is not `develop`
  // by name runs too, so an unset variable cannot skip a job.
  if (baseRef !== "develop") {
    return {
      run: true,
      reason: `the pull request goes to ${baseRef || "an unknown branch"}, not develop`,
      because: [],
    };
  }
  // Nothing changed is more likely a wrong comparison than a real answer.
  if (files.length === 0) {
    return { run: true, reason: "no changed file was found", because: [] };
  }

  const because = files.filter((f) => AFFECTS_EVERY_JOB.test(f) || !safe.some((p) => p.test(f)));
  return because.length > 0
    ? { run: true, reason: "these files can affect it", because }
    : { run: false, reason: "none of the changed files can affect it", because: [...files] };
}

/** The branches a pull request is compared with. Anything else is not a name to hand to git. */
const BASES = ["develop", "main"];

/**
 * Where git is installed: Linux and the GitHub runner, macOS, Homebrew. Named
 * in full, so that no directory somebody put on PATH can supply another one.
 */
const GIT = ["/usr/bin/git", "/usr/local/bin/git", "/opt/homebrew/bin/git"];

/** @param {readonly string[]} places */
export function findGit(places = GIT) {
  for (const place of places) {
    try {
      accessSync(place, constants.X_OK);
      return place;
    } catch {
      // Not here; the next place may have it.
    }
  }
  throw new Error("git was not found");
}

/**
 * Every path the pull request changes, all of its commits together: from where
 * it left the base branch to its head.
 *
 * The base is the branch as fetched, not the payload's `base.sha`, which can
 * be older than the last merge of `develop` into the pull request. Everything
 * in that merge would then count as the pull request's own change.
 *
 * `--no-renames` lists a renamed file under its old path and its new one, so
 * moving a file out of `api/` still runs `verify`. `-z` leaves names unquoted.
 *
 * @param {{ baseRef: string, headSha: string | undefined, cwd?: string, git?: string }} range
 */
export function changedFiles({ baseRef, headSha, cwd, git = findGit() }) {
  if (!BASES.includes(baseRef)) throw new Error("the base branch is not one this compares with");
  if (!/^[0-9a-f]{40}$/.test(headSha ?? "")) throw new Error("the head commit is not known");
  return execFileSync(
    git,
    [
      "diff",
      "--name-only",
      "--no-renames",
      "-z",
      `refs/remotes/origin/${baseRef}...${headSha}`,
      "--",
    ],
    { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  )
    .split("\0")
    .filter(Boolean);
}

/**
 * {@link decide}, with every way of not knowing turned into "run it".
 *
 * @param {string} job
 * @param {NodeJS.ProcessEnv} env
 * @param {typeof changedFiles} listFiles
 */
export function answer(job, env, listFiles = changedFiles) {
  const { EVENT_NAME: eventName, BASE_REF: baseRef, HEAD_SHA: headSha } = env;
  try {
    // Only the one case that could skip needs git at all.
    const mightSkip = eventName === "pull_request" && baseRef === "develop";
    const files = mightSkip ? listFiles({ baseRef, headSha }) : [];
    return decide(job, { eventName, baseRef, files });
  } catch (err) {
    const message = err instanceof Error ? err.message.split("\n")[0] : String(err);
    return { run: true, reason: `the changed files could not be read (${message})`, because: [] };
  }
}

const SHOWN = 20;

/** What the log and the step summary say, so a skipped check is never a mystery. */
export function explain(job, { run, reason, because }) {
  const more = because.length - SHOWN;
  return [
    `**${job}** ${run ? "runs" : "is skipped"}: ${reason}.`,
    "",
    // A file name is the pull request author's text: as code it stays text.
    ...because.slice(0, SHOWN).map((f) => `- \`${f.replace(/[`\r\n]/g, "?")}\``),
    ...(more > 0 ? [`- and ${more} more`] : []),
    "",
  ].join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const job = process.argv[2];
  if (!JOBS.includes(job)) {
    console.error(`usage: node scripts/ci-changes.mjs <${JOBS.join("|")}>`);
    process.exit(2);
  }
  const result = answer(job, process.env);
  const text = explain(job, result);
  console.log(text);
  const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${text}\n`);
  // Last, so that a failure above leaves no answer, and no answer runs the job.
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `${job}=${result.run}\n`);
}
