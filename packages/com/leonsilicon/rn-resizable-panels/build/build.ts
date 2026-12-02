import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compile, publicNames } from "#compile";
import { type NativeFamily, transformNative } from "#native";
import {
  pinnedLibraryFiles,
  upstream,
  verifyLicense,
  workspace,
  writeSnapshot
} from "#snapshot";

const packagePath = join(workspace, "npm/rn-resizable-panels");
const scratchPrefix = fileURLToPath(new URL("./.stage-", import.meta.url));
const sourceMetadata = ["LICENSE.md", "package.json", "pnpm-lock.yaml"];

export async function buildPackage({ webOnly = false } = {}) {
  const stage = mkdtempSync(scratchPrefix);
  try {
    const webSource = join(stage, "web");
    writeSnapshot(webSource, [...pinnedLibraryFiles(), ...sourceMetadata]);
    verifyLicense(webSource, packagePath);
    const sourceManifest = JSON.parse(
      readFileSync(join(webSource, "package.json"), "utf8")
    ) as {
      name: string;
      version: string;
    };
    if (
      sourceManifest.name !== "react-resizable-panels" ||
      sourceManifest.version !== upstream.version
    ) {
      throw new Error(
        `Unexpected package manifest at upstream revision ${upstream.revision}`
      );
    }
    const names = publicNames(join(webSource, "lib/index.ts"));
    const dist = join(stage, "dist");
    await compile("web", webSource, dist, names);

    if (!webOnly) {
      const nativeSource = join(stage, "native");
      cpSync(webSource, nativeSource, { recursive: true });
      transformNative(nativeSource);
      await compile("native", nativeSource, dist, names);
    }
    writeFileSync(
      join(dist, "provenance.json"),
      JSON.stringify(
        {
          upstream,
          upstreamLockSha256: createHash("sha256")
            .update(readFileSync(join(webSource, "pnpm-lock.yaml")))
            .digest("hex"),
          tools: {
            codemod: "1.18.7",
            jssgTypes: "1.6.3",
            esbuild: "0.27.2",
            typescript: "5.9.3",
            pnpm: "10.34.9"
          },
          vendoredSources: [
            {
              module: "lib/vendor/stacking-order.ts",
              upstream: "https://github.com/Rich-Harris/stacking-order",
              revision: "2.0.0",
              license: "MIT"
            }
          ],
          entry: "lib/index.ts",
          exports: names,
          targets: webOnly ? ["web", "web-cjs"] : ["native", "web", "web-cjs"]
        },
        null,
        2
      ) + "\n"
    );
    verifyPackageExports(dist, webOnly);
    installOutput(dist, join(packagePath, "dist"), join(stage, "previous"));
    console.log(
      `Generated rn-resizable-panels from ${upstream.revision}${webOnly ? " (web only)" : ""}`
    );
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

export function stageSource(
  platform: "web" | "native",
  destination: string,
  selection?: readonly NativeFamily[]
) {
  const output = resolve(destination);
  if (existsSync(output) && readdirSync(output).length) {
    throw new Error(`Staged source destination must be empty: ${output}`);
  }
  const stage = mkdtempSync(scratchPrefix);
  try {
    writeSnapshot(stage, pinnedLibraryFiles());
    if (platform === "native") transformNative(stage, selection);
    mkdirSync(output, { recursive: true });
    cpSync(join(stage, "lib"), output, {
      recursive: true,
      errorOnExist: true,
      force: false
    });
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

function verifyPackageExports(dist: string, webOnly: boolean) {
  const manifest = JSON.parse(
    readFileSync(join(packagePath, "package.json"), "utf8")
  ) as {
    exports: {
      ".": Record<string, string | { types: string; default: string }>;
    };
  };
  const targets = manifest.exports["."];
  const expected = [
    "react-native",
    "react-server",
    "browser",
    "import",
    "require",
    "default"
  ];
  if (Object.keys(targets).join() !== expected.join()) {
    throw new Error(
      `Unexpected package condition order: ${Object.keys(targets).join(", ")}`
    );
  }
  for (const [condition, target] of Object.entries(targets)) {
    if (condition === "react-native" && webOnly) continue;
    if (
      typeof target !== "string" &&
      Object.keys(target).join() !== "types,default"
    ) {
      throw new Error(`Expected types before default for ${condition}`);
    }
    for (const file of typeof target === "string"
      ? [target]
      : Object.values(target)) {
      if (
        !file.startsWith("./dist/") ||
        !existsSync(join(dist, file.slice("./dist/".length)))
      ) {
        throw new Error(`Missing output for ${condition}: ${file}`);
      }
    }
  }
}

function installOutput(source: string, destination: string, previous: string) {
  const lock = join(packagePath, ".dist-lock");
  try {
    mkdirSync(lock);
  } catch (error) {
    throw new Error(`Cannot reserve npm output directory at ${lock}`, {
      cause: error
    });
  }
  try {
    const hadOutput = existsSync(destination);
    if (hadOutput) renameSync(destination, previous);
    try {
      renameSync(source, destination);
    } catch (error) {
      if (hadOutput) renameSync(previous, destination);
      throw error;
    }
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}
