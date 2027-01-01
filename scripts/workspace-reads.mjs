/**
 * Which files of a workspace name a path in one they must not read. IG §9.3
 * skips a slow CI job because "nothing under `api/` reads `web/`", and the
 * other way round. `ci-changes.test.mjs` holds that with this.
 *
 * It reads text, so it sees a path that is written down: in an import, in a
 * string, or as the parts of one `join(…)`. A path put together from variables
 * is not seen. Comments do not count.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import ts from "typescript";
import { findGit } from "./ci-changes.mjs";

/** What each directory may not read. `packages/` is read by both, so through it either would reach the other. */
const MUST_NOT_READ = { api: ["web"], web: ["api"], packages: ["api", "web"] };

/** Never an env file: those are named by what they hold, not by one of these. */
const SCRIPT = /\.[cm]?[jt]sx?$/;
const JSON_FILE = /\.jsonc?$/;
const MARKUP = /\.(css|html)$/;

/** Every path and piece of text the file writes down, without its comments. */
function textsIn(path, source) {
  if (MARKUP.test(path)) {
    const bare = source.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, " ");
    return bare.split(/["'()]/).map((text) => ({ text }));
  }
  const file = JSON_FILE.test(path)
    ? ts.parseJsonText(path, source)
    : ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const found = [];
  const visit = (node) => {
    // Plain strings, and the written part of a template before its first value.
    if (ts.isStringLiteralLike(node) || node.kind === ts.SyntaxKind.TemplateHead) {
      const { parent } = node;
      const isImport =
        parent !== undefined &&
        (ts.isImportDeclaration(parent) ||
          ts.isExportDeclaration(parent) ||
          ts.isExternalModuleReference(parent) ||
          ts.isLiteralTypeNode(parent) ||
          (ts.isCallExpression(parent) && parent.expression.kind === ts.SyntaxKind.ImportKeyword));
      found.push({ text: node.text, isImport });
    }
    // join(ROOT, "web", "src") and resolve(here, "..", "..", "web").
    if (ts.isCallExpression(node)) {
      const parts = node.arguments.filter((arg) => ts.isStringLiteralLike(arg));
      if (parts.length > 1) found.push({ text: parts.map((part) => part.text).join("/") });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** The paths in `path`, a file under `api/`, `web/` or `packages/`, that lead where it must not read. */
export function crossings(path, source) {
  const [side] = path.split("/");
  const others = MUST_NOT_READ[side] ?? [];
  const leadsAcross = (to) => others.some((other) => to === other || to.startsWith(`${other}/`));
  const isPackage = (word) =>
    others.some((o) => word === `@fleetsettle/${o}` || word.startsWith(`@fleetsettle/${o}/`));

  const found = new Set();
  for (const { text, isImport } of textsIn(path, source)) {
    // A command or a list in one string is read word by word.
    for (const word of text.split(/[\s=:,;'"()]+/)) {
      if (word === "") continue;
      // An import starts at its own file. Any other path may start at the
      // workspace or at the root, where npm runs a script.
      const starts = isImport ? [posix.dirname(path)] : [posix.dirname(path), side, "."];
      const relative = /^\.\.?\//.test(word);
      const named = !isImport && !relative && word.includes("/") && leadsAcross(word);
      const led = relative && starts.some((from) => leadsAcross(posix.join(from, word)));
      if (isPackage(word) || named || led) found.add(word);
    }
  }
  return [...found];
}

/** Every crossing in the repository, as `file: path`. New files count before they are committed. */
export function allCrossings(root) {
  const args = ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--"];
  const files = execFileSync(findGit(), [...args, ...Object.keys(MUST_NOT_READ)], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
    .split("\0")
    .filter((f) => [SCRIPT, JSON_FILE, MARKUP].some((kind) => kind.test(f)))
    .filter((f) => existsSync(join(root, f)));
  return {
    files,
    crossed: files.flatMap((f) =>
      crossings(f, readFileSync(join(root, f), "utf8")).map((to) => `${f}: ${to}`),
    ),
  };
}
