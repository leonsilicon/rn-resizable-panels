import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const workspace = fileURLToPath(
  new URL("../../../../../", import.meta.url)
);

export const upstream = {
  repository: "https://github.com/bvaughn/react-resizable-panels",
  revision: "afcd60a8f3e0b96acb046a5a11a40f8e0e028911",
  tree: "0553e1601f399f6a57230a8933f5ff3b9e2f0313",
  version: "4.27.0",
  license: "MIT"
} as const;

export function pinnedLibraryFiles() {
  return git(
    "ls-tree",
    "-r",
    "--name-only",
    "-z",
    upstream.revision,
    "--",
    "lib"
  )
    .toString()
    .split("\0")
    .filter(
      (file) =>
        /\.tsx?$/.test(file) && !/\.(test|spec)\.tsx?$|\/test\//.test(file)
    );
}

export function writeSnapshot(
  destination: string,
  paths: readonly string[] = []
) {
  const actualTree = git("rev-parse", `${upstream.revision}^{tree}`)
    .toString()
    .trim();
  if (actualTree !== upstream.tree) {
    throw new Error(
      `Upstream tree drift at ${upstream.revision}: expected ${upstream.tree}, found ${actualTree}`
    );
  }
  mkdirSync(destination, { recursive: true });
  const archive = git("archive", upstream.revision, "--", ...paths);
  execFileSync("tar", ["-xf", "-", "-C", destination], { input: archive });
}

export function verifyLicense(snapshot: string, publicPackage: string) {
  if (
    !readFileSync(join(snapshot, "LICENSE.md")).equals(
      readFileSync(join(publicPackage, "LICENSE.md"))
    )
  ) {
    throw new Error(
      `The npm LICENSE.md must match upstream at ${upstream.revision}`
    );
  }
}

function git(...args: string[]) {
  return execFileSync("git", args, {
    cwd: workspace,
    maxBuffer: 64 * 1024 * 1024
  });
}
