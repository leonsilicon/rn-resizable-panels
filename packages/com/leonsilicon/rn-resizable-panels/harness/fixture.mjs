import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  globSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  writeFileSync
} from "node:fs";
import { createRequire } from "node:module";
import { delimiter, dirname, join, relative } from "node:path";
import {
  upstream,
  workspace
} from "@-/com.leonsilicon.rn-resizable-panels.build";
import { isInside, sha256 } from "#provenance";
import { readJson } from "#inventory";

export const applications = ["vite", "next", "vike", "tests"];
export const originalName = "react-resizable-panels";
export const packageName = "rn-resizable-panels";
export const publicPackage = join(workspace, "npm", packageName);

export function command(
  cwd,
  args,
  { bin = "pnpm", env = {}, input, log } = {}
) {
  const pnpm = process.env.PORT_PNPM_BIN;
  const executable = bin === "pnpm" && pnpm ? pnpm : bin;
  const result = spawnSync(executable, args, {
    cwd,
    input,
    env: {
      ...process.env,
      CI: "1",
      NEXT_TELEMETRY_DISABLED: "1",
      PUPPETEER_SKIP_DOWNLOAD: "true",
      npm_config_verify_deps_before_run: "false",
      ...(pnpm && { PATH: `${dirname(pnpm)}${delimiter}${process.env.PATH}` }),
      ...env
    },
    maxBuffer: 64 * 1024 * 1024
  });
  if (result.error) throw result.error;
  const description = `${cwd}\n${executable} ${args.join(" ")}`;
  if (log)
    writeFileSync(log, `${description}\n${result.stdout}\n${result.stderr}`);
  return {
    ...result,
    check() {
      assert.equal(
        result.status,
        0,
        `${description} exited ${result.status ?? result.signal}\n${log ?? result.stderr}`
      );
      return result.stdout;
    }
  };
}

export function save(file, data) {
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

export function snapshot(root) {
  const tree = command(
    workspace,
    ["rev-parse", `${upstream.revision}^{tree}`],
    { bin: "git" }
  );
  assert.equal(tree.check().toString().trim(), upstream.tree);
  const archive = command(workspace, ["archive", upstream.revision], {
    bin: "git"
  }).check();
  mkdirSync(root);
  command(root, ["-xf", "-"], { bin: "tar", input: archive }).check();
  const files = relativeFiles(root);
  const unitFiles = files.filter((path) => /^lib\/.+\.test\.tsx?$/.test(path));
  const e2eFiles = files.filter((path) =>
    /^integrations\/tests\/tests\/.+\.spec\.tsx?$/.test(path)
  );
  assert.equal(unitFiles.length, 94);
  assert.equal(e2eFiles.length, 15);
  const immutable = files.filter(
    (path) =>
      path === "vitest.setup.ts" ||
      path === "pnpm-lock.yaml" ||
      path.startsWith("integrations/tests/") ||
      unitFiles.includes(path) ||
      /^lib\/(?:.*\/)?test\//.test(path)
  );
  return {
    sha256: sha256(archive),
    unitFiles,
    e2eFiles,
    fixtureHashes: hashes(root, immutable),
    lockSha256: sha256(readFileSync(join(root, "pnpm-lock.yaml")))
  };
}

export function verifyFixture(root, reference, candidate) {
  const expected = { ...reference.fixtureHashes, ...candidate?.fixtureHashes };
  assert.deepEqual(
    hashes(root, Object.keys(expected)),
    expected,
    "The archived fixture tests, test helpers or approved inputs were altered"
  );
}

export function stageWeb(root, output, reference) {
  const stage = join(output, "web-stage");
  command(workspace, ["port:stage-web", stage], {
    log: join(output, "stage-web.log")
  }).check();
  const lib = join(root, "lib");
  const archiveLib = join(output, "archive-lib");
  const checkoutLib = join(realpathSync(workspace), "lib");
  renameSync(lib, archiveLib);
  renameSync(stage, lib);
  const fixtures = Object.keys(reference.fixtureHashes)
    .filter((path) => path.startsWith("lib/"))
    .map((path) => path.slice(4));
  for (const path of fixtures) {
    const destination = join(lib, path);
    const original = join(archiveLib, path);
    if (existsSync(destination)) {
      assert.deepEqual(
        readFileSync(destination),
        readFileSync(original),
        `Staged test changed: ${path}`
      );
      continue;
    }
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(original, destination);
  }
  verifyFixture(root, reference);
  const modules = hashes(
    lib,
    relativeFiles(lib).filter((path) => !fixtures.includes(path))
  );
  assert.ok(modules["index.ts"], "Staged web entry missing");
  const manifest = join(output, "staged-web.json");
  save(manifest, { lib, archiveLib, checkoutLib, fixtures, modules });
  return manifest;
}

export function addInstrumentation(root, log) {
  const harness = join(root, ".port-harness");
  mkdirSync(harness);
  copyFileSync(
    join(import.meta.dirname, "provenance.mjs"),
    join(harness, "provenance.mjs")
  );
  writeFileSync(
    join(harness, "provenance.d.mts"),
    `export function packedPackageProvenance(): { name: string };
export function stagedSourceProvenance(): { name: string };
`
  );
  writeFileSync(
    join(root, "vitest.port.config.ts"),
    `import config from "./vitest.config";
import { defineConfig, mergeConfig } from "vitest/config";
import { stagedSourceProvenance } from "./.port-harness/provenance.mjs";
export default mergeConfig(config, defineConfig({ plugins: [stagedSourceProvenance()] }));
`
  );
  const require = createRequire(import.meta.url);
  const codemod = require.resolve("codemod/codemod");
  const script = join(import.meta.dirname, "fixture-config.ts");
  for (const path of [
    "vite/vite.config.ts",
    "vike/vite.config.ts",
    "next/next.config.ts"
  ]) {
    const target = join(root, "integrations", path);
    const original = readFileSync(target);
    command(
      root,
      [
        "jssg",
        "run",
        "--language",
        "typescript",
        "--target",
        target,
        "--allow-dirty",
        "--no-interactive",
        "--disable-analytics",
        script
      ],
      {
        bin: codemod,
        log: join(log, `instrument-${path.split("/")[0]}.log`)
      }
    ).check();
    assert.ok(
      !readFileSync(target).equals(original),
      `JSSG did not instrument ${path}`
    );
  }
}

export function packAndInstall(root, output, archive) {
  if (!archive) {
    command(workspace, ["port:build", "--web-only"], {
      log: join(output, "port-build.log")
    }).check();
    const result = command(
      publicPackage,
      ["pack", "--pack-destination", output],
      {
        log: join(output, "port-pack.log")
      }
    )
      .check()
      .toString()
      .trim()
      .split("\n")
      .at(-1);
    archive = join(output, result.trim().split("/").at(-1));
  }
  const bytes = readFileSync(archive);
  const tarball = `.port-harness/${packageName}.tgz`;
  writeFileSync(join(root, tarball), bytes);
  const { parse, stringify } = createRequire(
    createRequire(join(root, "package.json")).resolve("vite/package.json")
  )("yaml");
  const lock = join(root, "pnpm-lock.yaml");
  const originalLock = readFileSync(lock);
  const original = parse(originalLock.toString());
  writeFileSync(join(output, "original-pnpm-lock.yaml"), originalLock);
  const changedImporters = [
    { path: ".", field: "devDependencies", name: packageName },
    ...applications.map((app) => ({
      path: `integrations/${app}`,
      field: "dependencies",
      name: originalName
    }))
  ];
  for (const { path, field, name } of changedImporters) {
    const file = join(root, path, "package.json");
    const config = readJson(file);
    const destination = join(output, "original-importers", path);
    mkdirSync(destination, { recursive: true });
    copyFileSync(file, join(destination, "package.json"));
    assert.equal(config[field][name], path === "." ? undefined : "workspace:*");
    config[field][name] =
      `file:${relative(join(root, path), join(root, tarball))}`;
    save(file, config);
  }
  command(
    root,
    [
      "install",
      "--lockfile-only",
      "--offline",
      "--no-frozen-lockfile",
      "--recursive"
    ],
    {
      log: join(output, "packed-lock-resolution.log")
    }
  ).check();
  const resolved = parse(readFileSync(lock, "utf8"));
  const candidate = lockWithPackage(
    original,
    resolved,
    changedImporters,
    output
  );
  writeFileSync(lock, stringify(candidate, { lineWidth: 0 }));
  command(root, ["install", "--offline", "--frozen-lockfile", "--recursive"], {
    log: join(output, "packed-install.log")
  }).check();
  const candidateLock = readFileSync(lock);
  assert.deepEqual(
    parse(candidateLock.toString()),
    candidate,
    "Packed install changed pinned versions"
  );
  writeFileSync(join(output, "candidate-pnpm-lock.yaml"), candidateLock);

  const publicLink = join(root, "node_modules", packageName);
  const installed = realpathSync(publicLink);
  assert.ok(
    isInside(join(root, "node_modules/.pnpm"), installed),
    "Expected pnpm tarball store resolution"
  );
  const manifest = readJson(join(installed, "package.json"));
  assert.equal(manifest.name, packageName);
  assert.equal(manifest.version, upstream.version);
  assert.deepEqual(
    readJson(join(installed, "dist/provenance.json")).upstream,
    upstream
  );
  for (const app of applications) {
    const alias = join(root, "integrations", app, "node_modules", originalName);
    assert.ok(
      lstatSync(alias).isSymbolicLink(),
      `Expected pinned dependency link: ${alias}`
    );
    assert.equal(
      realpathSync(alias),
      installed,
      `Wrong tarball installed at ${alias}`
    );
  }
  return {
    installed,
    manifest,
    archive,
    sha256: sha256(bytes),
    fixtureHashes: hashes(root, [
      "pnpm-lock.yaml",
      "integrations/tests/package.json"
    ])
  };
}

function lockWithPackage(original, candidate, importers, output) {
  const expected = structuredClone(original);
  const changes = [];
  for (const { path, field, name } of importers) {
    const previous = original.importers[path][field][name];
    const next = candidate.importers[path][field][name];
    assert.match(next.specifier, /^file:/);
    assert.match(next.version, /file:.*rn-resizable-panels\.tgz/);
    expected.importers[path][field][name] = next;
    changes.push({ path, field, name, previous, next });
  }
  for (const section of ["packages", "snapshots"]) {
    // Re-resolving can reorder pnpm's cyclic ESLint peer snapshots. Keep the entire original
    // graph and augment it with only the newly resolved tarball and its importer links.
    const newEntries = Object.keys(candidate[section]).filter((key) =>
      /^rn-resizable-panels@file:.*rn-resizable-panels\.tgz/.test(key)
    );
    assert.ok(newEntries.length, `Missing packed entry in lockfile ${section}`);
    for (const key of newEntries) {
      assert.ok(
        !(key in original[section]),
        `Unexpected pinned package collision: ${key}`
      );
      expected[section][key] = candidate[section][key];
    }
  }
  save(join(output, "candidate-lock-diff.json"), changes);
  return expected;
}

export function traceRecords(path) {
  assert.ok(existsSync(path), `No resolver trace: ${path}`);
  return readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}

export function relativeFiles(root) {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)))
    .sort();
}

function hashes(root, files) {
  return Object.fromEntries(
    files.map((path) => [path, sha256(readFileSync(join(root, path)))])
  );
}

export function nextMapProvenance(root, packed) {
  const app = join(root, "integrations/next");
  const matches = [];
  for (const mapPath of globSync(".next/**/*.js.map", { cwd: app })) {
    const map = readJson(join(app, mapPath));
    const sections = map.sections?.map((section) => section.map) ?? [map];
    for (const section of sections) {
      for (const [index, source] of (section.sources ?? []).entries()) {
        const path = source.match(
          /\/node_modules\/(?:rn-resizable-panels|react-resizable-panels)\/(dist\/web(?:-cjs)?\/[^?]+\.(?:cjs|js))(?:\?|$)/
        )?.[1];
        if (!path) continue;
        const expectedFile = realpathSync(join(packed.installed, path));
        assert.ok(isInside(packed.installed, expectedFile));
        const bytes = readFileSync(expectedFile, "utf8");
        assert.equal(
          section.sourcesContent?.[index],
          bytes,
          `Next bundle does not contain tarball bytes: ${source}`
        );
        matches.push({ mapPath, source, sha256: sha256(bytes) });
      }
    }
  }
  assert.ok(
    matches.some(({ mapPath }) => mapPath.startsWith(".next/static/")),
    "Next client source maps did not contain the installed package"
  );
  assert.ok(
    matches.some(({ mapPath }) => mapPath.startsWith(".next/server/")),
    "Next server source maps did not contain the installed package"
  );
  return matches;
}
