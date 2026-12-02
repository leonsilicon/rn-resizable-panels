import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, posix, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { upstream } from "#snapshot";

export const nativeFamilies = ["shared", "flex", "grid", "workspace"] as const;
export type NativeFamily = (typeof nativeFamilies)[number];
type Manifest = { targets: string[]; overlays?: Record<string, string> };

export function transformNative(
  snapshot: string,
  selection: readonly NativeFamily[] = nativeFamilies
) {
  const stage = realpathSync(snapshot);
  const used = new Map<string, NativeFamily>();
  const changes = nativeFamilies
    .filter((family) => selection.includes(family))
    .map((family) => {
      const directory = fileURLToPath(
        new URL(`../native/${family}/`, import.meta.url)
      );
      const manifestPath = join(directory, "targets.json");
      const script = join(directory, "transform.ts");
      if (!existsSync(manifestPath) || !existsSync(script)) {
        throw new Error(
          `Missing native ${family} manifest or transform at ${directory}`
        );
      }
      const { targets, overlays = {} } = readManifest(manifestPath);
      for (const path of [...targets, ...Object.keys(overlays)]) {
        if (
          !path.startsWith("lib/") ||
          !safePath(path) ||
          !/\.tsx?$/.test(path) ||
          /\.(?:test|spec|d)\.tsx?$/.test(path) ||
          path === "lib/index.ts"
        ) {
          throw new Error(`Invalid native ${family} destination ${path}`);
        }
        const previous = used.get(path);
        if (previous) {
          throw new Error(
            `Native destination ${path} is assigned to both ${previous} and ${family}`
          );
        }
        used.set(path, family);
      }
      return { family, directory, script, targets, overlays };
    });

  const codemod = createRequire(import.meta.url).resolve("codemod/codemod");
  for (const { family, directory, script, targets, overlays } of changes) {
    for (const [to, from] of Object.entries(overlays)) {
      const destination = join(stage, to);
      const source = join(directory, from);
      if (
        !safePath(from) ||
        !existsSync(source) ||
        !lstatSync(source).isFile() ||
        !realpathSync(source).startsWith(realpathSync(directory) + sep)
      ) {
        throw new Error(
          `Invalid native ${family} overlay source ${from} for ${to}`
        );
      }
      if (existsSync(destination)) {
        throw new Error(
          `Native ${family} overlay would replace pinned source ${to}`
        );
      }
      mkdirSync(dirname(destination), { recursive: true });
      copyFileSync(source, destination);
    }
    for (const path of targets) {
      const file = join(stage, path);
      if (!existsSync(file) || !lstatSync(file).isFile()) {
        throw new Error(
          `Native ${family} drift at ${upstream.revision}: target ${path} does not exist`
        );
      }
      const original = readFileSync(file);
      const result = spawnSync(
        codemod,
        [
          "jssg",
          "run",
          "--language",
          path.endsWith(".tsx") ? "tsx" : "typescript",
          "--target",
          file,
          "--max-threads",
          "1",
          "--param",
          `dist=${stage}`,
          "--param",
          `file=${path}`,
          "--allow-dirty",
          "--no-interactive",
          "--disable-analytics",
          script
        ],
        { encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } }
      );
      if (result.error) throw result.error;
      if (result.status !== 0) {
        const detail =
          result.stderr.trim() ||
          result.stdout.trim() ||
          result.signal ||
          result.status;
        throw new Error(
          `Native ${family} drift at ${upstream.revision} in ${path}\n${detail}`
        );
      }
      if (original.equals(readFileSync(file))) {
        throw new Error(
          `Native ${family} drift at ${upstream.revision}: JSSG did not edit ${path}`
        );
      }
    }
  }
  return [...used.keys()].sort();
}

function safePath(path: string) {
  return (
    !posix.isAbsolute(path) &&
    posix.normalize(path) === path &&
    path !== ".." &&
    !path.startsWith("../") &&
    !path.includes("\\")
  );
}

function readManifest(path: string): Manifest {
  const manifest: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (
    !manifest ||
    typeof manifest !== "object" ||
    !("targets" in manifest) ||
    !Array.isArray(manifest.targets) ||
    manifest.targets.length === 0 ||
    !manifest.targets.every((file) => typeof file === "string")
  ) {
    throw new Error(`Expected nonempty native targets in ${path}`);
  }
  if (
    "overlays" in manifest &&
    (!manifest.overlays ||
      typeof manifest.overlays !== "object" ||
      Array.isArray(manifest.overlays) ||
      !Object.values(manifest.overlays).every(
        (source) => typeof source === "string"
      ))
  ) {
    throw new Error(
      `Expected native overlay destination-to-source mapping in ${path}`
    );
  }
  return manifest as Manifest;
}
