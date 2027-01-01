import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { answer, changedFiles, decide, explain, findGit } from "./ci-changes.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const toDevelop = { eventName: "pull_request", baseRef: "develop" };

/** Which of the two jobs run for these files, on a pull request to `develop`. */
const runs = (files, change = toDevelop) =>
  ["verify", "browser"].filter((job) => decide(job, { ...change, files }).run);

const BOTH = ["verify", "browser"];

describe("which jobs a pull request to develop runs", () => {
  /** @type {[string, string[], string[]][]} */
  const cases = [
    ["documents only", ["docs/README.md", "TRACKER.md", "articles/README.md"], []],
    ["agent instructions only", [".claude/rules/sql.md", ".agents/skills/a/SKILL.md"], []],
    ["the client", ["web/src/app/App.tsx", "TRACKER.md"], ["browser"]],
    ["a browser test", ["web/e2e/smoke.spec.ts"], ["browser"]],
    ["the API", ["api/src/index.ts", "docs/README.md"], ["verify"]],
    ["an API test", ["api/tests/integration/trip.test.ts"], ["verify"]],
    ["a migration", ["api/migrations/0099_x.sql"], ["verify"]],
    ["both sides", ["api/src/index.ts", "web/src/main.tsx"], BOTH],
    ["shared code", ["packages/shared/src/money.ts"], BOTH],
    ["one file among many that matters", ["docs/a.md", "web/b.ts", "api/c.ts", "d.md"], BOTH],
    ["the lockfile", ["package-lock.json"], BOTH],
    ["the root manifest", ["package.json"], BOTH],
    ["a workspace manifest, which npm ci reads in every job", ["web/package.json"], BOTH],
    ["the other workspace manifest", ["api/package.json"], BOTH],
    ["the Node version", [".nvmrc"], BOTH],
    ["the TypeScript base", ["tsconfig.base.json"], BOTH],
    ["lint configuration", ["eslint.config.js"], BOTH],
    ["a script", ["scripts/ci-changes.mjs"], BOTH],
    ["a workflow", [".github/workflows/checks.yml"], BOTH],
    ["a document under .github", [".github/CONTRIBUTING.md"], BOTH],
    ["a directory nobody has listed", ["tools/new.ts"], BOTH],
    ["a root file nobody has listed", ["Dockerfile"], BOTH],
    ["a directory that only starts like a safe one", ["web-admin/a.ts", "docs2/a.md"], BOTH],
    ["a safe name further down the path", ["packages/web/a.ts"], BOTH],
    ["a Markdown file that is not in the root", ["packages/shared/README.md"], BOTH],
    ["a rename out of the API, as both its paths", ["api/src/a.ts", "docs/a.ts"], ["verify"]],
    ["nothing at all", [], BOTH],
  ];
  for (const [name, files, expected] of cases) {
    it(name, () => assert.deepEqual(runs(files), expected));
  }
});

describe("whatever changed, every job runs", () => {
  const files = ["docs/README.md"];
  for (const [name, change] of [
    ["on a pull request to main", { eventName: "pull_request", baseRef: "main" }],
    ["on a pull request to another branch", { eventName: "pull_request", baseRef: "develop2" }],
    ["when the base branch is not known", { eventName: "pull_request", baseRef: "" }],
    ["on a push, which is a deploy", { eventName: "push", baseRef: "develop" }],
    ["when the event is not known", { eventName: undefined, baseRef: "develop" }],
  ]) {
    it(name, () => assert.deepEqual(runs(files, change), BOTH));
  }
});

it("an unknown job is an error, never a skip", () => {
  assert.throws(() => decide("verfiy", { ...toDevelop, files: ["docs/a.md"] }));
});

describe("against a real repository", () => {
  let dir;
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  const write = (path, text) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const commit = (message) => {
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  const baseIs = (sha) => git("update-ref", "refs/remotes/origin/develop", sha);
  /** A branch off the first commit, with this done to it. */
  const branch = (change) => {
    git("checkout", "-q", "--detach", first);
    change();
    return commit("change");
  };
  const filesAt = (headSha) => changedFiles({ baseRef: "develop", headSha, cwd: dir }).sort();
  let first;

  before(() => {
    dir = mkdtempSync(join(tmpdir(), "ci-changes-"));
    git("init", "-q");
    write("api/src/a.ts", "one\ntwo\nthree\nfour\n");
    write("docs/a.md", "text\n");
    first = commit("first");
    baseIs(first);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it("a deletion is a change", () => {
    const head = branch(() => rmSync(join(dir, "api/src/a.ts")));
    assert.deepEqual(filesAt(head), ["api/src/a.ts"]);
  });

  it("a rename is both its paths", () => {
    const head = branch(() => git("mv", "api/src/a.ts", "docs/a.ts"));
    assert.deepEqual(filesAt(head), ["api/src/a.ts", "docs/a.ts"]);
  });

  it("a name with a space, a quote and an accent arrives as it is", () => {
    const head = branch(() => write('docs/é "x" y.md', "text"));
    assert.deepEqual(filesAt(head), ['docs/é "x" y.md']);
  });

  it("every commit counts, not the last one only", () => {
    branch(() => write("api/src/b.ts", "b"));
    write("docs/b.md", "b");
    assert.deepEqual(filesAt(commit("second")), ["api/src/b.ts", "docs/b.md"]);
  });

  it("what develop gained since is not the pull request's change, merged in or not", () => {
    const onDevelop = branch(() => write("api/src/theirs.ts", "x"));
    const mine = branch(() => write("docs/mine.md", "x"));
    baseIs(onDevelop);
    assert.deepEqual(filesAt(mine), ["docs/mine.md"]);
    git("-c", "user.name=t", "-c", "user.email=t@t", "merge", "-q", "--no-edit", onDevelop);
    assert.deepEqual(filesAt(git("rev-parse", "HEAD")), ["docs/mine.md"]);
    baseIs(first);
  });

  for (const baseRef of ["", "develop2", "--output=x", "develop..main", "develop:api", "../x"]) {
    it(`a base branch named ${JSON.stringify(baseRef)} never reaches git`, () => {
      assert.throws(() => changedFiles({ baseRef, headSha: first, cwd: dir }), /base branch/);
    });
  }

  it("runs the job when git is missing, or is there and cannot be run", () => {
    const broken = join(dir, ".git", "not-git");
    writeFileSync(broken, "not a program");
    assert.throws(() => findGit(["/nowhere/git", broken]), /git was not found/);
    chmodSync(broken, 0o755);
    const env = { EVENT_NAME: "pull_request", BASE_REF: "develop", HEAD_SHA: first };
    for (const places of [["/nowhere/git"], [broken]]) {
      const result = answer("verify", env, (range) =>
        changedFiles({ ...range, cwd: dir, git: findGit(places) }),
      );
      assert.equal(result.run, true);
      assert.match(result.reason, /could not be read/);
    }
  });

  const SCRIPT = resolve(import.meta.dirname, "ci-changes.mjs");
  const run = (job, env) => {
    const output = join(dir, ".git", "output");
    const summary = join(dir, ".git", "summary");
    writeFileSync(output, "");
    writeFileSync(summary, "");
    const { status } = spawnSync(process.execPath, [SCRIPT, job], {
      cwd: dir,
      env: {
        PATH: process.env.PATH,
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: summary,
        EVENT_NAME: "pull_request",
        BASE_REF: "develop",
        ...env,
      },
    });
    return { status, output: readFileSync(output, "utf8"), summary: readFileSync(summary, "utf8") };
  };

  it("the command writes the answer and says why", () => {
    const head = branch(() => write("web/a.ts", "x"));
    const skipped = run("verify", { HEAD_SHA: head });
    assert.equal(skipped.output, "verify=false\n");
    assert.match(skipped.summary, /\*\*verify\*\* is skipped: .*\n\n- `web\/a\.ts`/);
    assert.equal(run("browser", { HEAD_SHA: head }).output, "browser=true\n");
  });

  it("a git that PATH offers first is not the one used", () => {
    const bin = join(dir, ".git", "planted");
    mkdirSync(bin);
    // It would answer with a document only, which skips the job.
    writeFileSync(join(bin, "git"), "#!/bin/sh\nprintf 'docs/a.md\\0'\n", { mode: 0o755 });
    const head = branch(() => write("api/src/c.ts", "x"));
    const result = run("verify", { HEAD_SHA: head, PATH: `${bin}:${process.env.PATH}` });
    assert.equal(result.output, "verify=true\n");
    assert.match(result.summary, /api\/src\/c\.ts/);
  });

  for (const [name, env] of [
    ["the head commit is missing, as in a shallow clone", { HEAD_SHA: "a".repeat(40) }],
    ["the head commit is not given", {}],
    ["the head commit is not a commit id", { HEAD_SHA: "--output=/tmp/x" }],
    ["the repository cannot be read", { HEAD_SHA: "a".repeat(40), GIT_DIR: "/nowhere" }],
  ]) {
    it(`runs the job when ${name}`, () => {
      const result = run("verify", env);
      assert.equal(result.output, "verify=true\n");
      assert.match(result.summary, /could not be read/);
    });
  }

  it("runs the job when the base branch was not fetched, or shares no history", () => {
    const head = branch(() => write("docs/c.md", "x"));
    git("update-ref", "-d", "refs/remotes/origin/develop");
    assert.equal(run("verify", { HEAD_SHA: head }).output, "verify=true\n");
    git("checkout", "-q", "--orphan", "elsewhere");
    baseIs(commit("unrelated"));
    assert.equal(run("verify", { HEAD_SHA: head }).output, "verify=true\n");
    baseIs(first);
  });

  it("a misspelt job fails and answers nothing, which runs the job", () => {
    const result = run("verfiy", {});
    assert.notEqual(result.status, 0);
    assert.equal(result.output, "");
  });
});

it("any failure while listing files runs the job", () => {
  const result = answer("verify", { EVENT_NAME: "pull_request", BASE_REF: "develop" }, () => {
    throw new Error("boom");
  });
  assert.equal(result.run, true);
});

it("a file name cannot add lines or markup to the summary", () => {
  const text = explain("verify", { run: true, reason: "r", because: ["a`\n# b"] });
  assert.match(text, /^- `a\?\?# b`$/m);
});

/**
 * The half of "fail open" that lives in YAML. Each of these is one word away
 * from a broken detector reading as a green check, because GitHub counts a
 * skipped job as a passed one.
 */
describe("the workflows", () => {
  const workflow = (name) => readFileSync(join(ROOT, ".github/workflows", name), "utf8");

  it("skip only on an explicit false, and not because the detector failed", () => {
    assert.match(
      workflow("integration.yml"),
      /^ {2}verify:\n(?: {4}.*\n)*? {4}if: \$\{\{ !cancelled\(\) && needs\.changes\.outputs\.verify != 'false' \}\}$/m,
    );
    assert.match(
      workflow("pr.yml"),
      /^ {2}checks:\n(?: {4}.*\n)*? {4}if: \$\{\{ !cancelled\(\) \}\}$/m,
    );
    assert.match(
      workflow("checks.yml"),
      /^ {2}browser:\n(?: {4}.*\n)*? {4}if: \$\{\{ inputs\.browser != 'false' \}\}$/m,
    );
  });

  it("never filter by path, which would leave a required check pending for ever", () => {
    for (const name of readdirSync(join(ROOT, ".github/workflows"))) {
      assert.doesNotMatch(workflow(name), /^\s*paths(-ignore)?:/m, name);
    }
  });

  it("ask for nothing to be skipped when they deploy", () => {
    for (const name of ["deploy-qa.yml", "deploy-production.yml"]) {
      assert.match(
        workflow(name),
        /^ {4}uses: \.\/\.github\/workflows\/checks\.yml\n(?! {4}with:)/m,
      );
    }
  });
});
