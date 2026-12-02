import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { upstream } from "@-/com.leonsilicon.rn-resizable-panels.build";
import {
  addInstrumentation,
  command,
  nextMapProvenance,
  packAndInstall,
  save,
  snapshot,
  stageWeb,
  traceRecords,
  verifyFixture
} from "#fixture";
import {
  audit,
  playwrightCases,
  population,
  readJson,
  vitestCases
} from "#inventory";
import { originalExports, verifyPublicEntries } from "#public-entry";
import { isInside } from "#provenance";

const [providedArchive, ...extra] = process.argv.slice(2);
assert.ok(
  !extra.length,
  "Usage: node run.mjs [/absolute/path/to/rn-resizable-panels.tgz]"
);
const archive = providedArchive ? realpathSync(providedArchive) : undefined;
const output = realpathSync(mkdtempSync(join(tmpdir(), "panels-parity-")));
const root = join(output, "fixture");
const browsers = process.env.PORT_CHROMIUM_CACHE
  ? realpathSync(process.env.PORT_CHROMIUM_CACHE)
  : join(output, "playwright-chromium");
const pinned = readJson(join(import.meta.dirname, "pinned-cases.json"));
assert.equal(pinned.upstream, upstream.revision);
console.log(`Panels parity artifacts: ${output}`);

const source = snapshot(root);
save(join(output, "reference-source.json"), { upstream, ...source });
const logs = join(output, "logs");
mkdirSync(logs);
const errors = [];
const outcomes = {};

function run(label, args, env = {}) {
  console.log(label);
  return command(root, args, { env, log: join(logs, `${label}.log`) });
}

function checked(label, callback) {
  try {
    outcomes[label] = callback();
  } catch (error) {
    errors.push({ check: label, message: error.message });
    console.error(`${label}: ${error.message.split("\n")[0]}`);
  } finally {
    save(join(output, "summary.json"), { upstream, outcomes, errors });
  }
  return outcomes[label];
}

function vitest(role, env = {}) {
  const name = `${role}-vitest`;
  const raw = join(output, `${name}.json`);
  const workers = process.env.PORT_VITEST_WORKERS;
  assert.ok(
    workers === undefined || /^[1-9]\d*$/.test(workers),
    "Invalid PORT_VITEST_WORKERS"
  );
  const result = run(
    name,
    [
      "run",
      "test:ci",
      "lib/",
      "--reporter=json",
      `--outputFile=${raw}`,
      ...(workers ? [`--maxWorkers=${workers}`] : []),
      ...(role === "generated" ? ["--config=vitest.port.config.ts"] : [])
    ],
    env
  );
  const cases = vitestCases(raw, root);
  save(join(output, `${name}-cases.json`), cases);
  const report = readJson(raw);
  assert.equal(result.signal, null);
  assert.equal(
    report.success,
    result.status === 0,
    `${role} Vitest process and report disagree`
  );
  return { status: result.status, cases };
}

const ssrSpec = "integrations/tests/tests/default-layout.spec.tsx";
const lanes = [
  { name: "chromium", apps: "vite", args: ["--project=chromium"] },
  { name: "chromium-popup", apps: "vite", args: ["--project=chromium: popup"] },
  {
    name: "ssr",
    apps: "next,vike,vite",
    args: ["tests/default-layout.spec.tsx"]
  }
];

function playwright(role, lane, listed = false) {
  const name = `${role}-${lane.name}${listed ? "-list" : ""}`;
  const raw = join(output, `${name}.json`);
  const result = run(
    name,
    [
      "e2e:test",
      ...lane.args,
      "--reporter=json",
      ...(listed ? ["--list"] : [])
    ],
    {
      E2E_APPS: lane.apps,
      PWDEBUG: "0",
      PLAYWRIGHT_BROWSERS_PATH: browsers,
      PLAYWRIGHT_JSON_OUTPUT_FILE: raw
    }
  );
  const cases = playwrightCases(raw, listed);
  save(join(output, `${name}-cases.json`), cases);
  if (listed) result.check();
  assert.equal(result.signal, null);
  return { status: result.status, cases };
}

function checkPlaywright(role, lane, reference) {
  const expected = pinned[lane.name];
  const files = source.e2eFiles.filter((path) =>
    lane.name === "ssr" ? path === ssrSpec : path !== ssrSpec
  );
  const listed = playwright(role, lane, true);
  assert.deepEqual(
    population(listed.cases),
    expected,
    `${role} ${lane.name} collection differs`
  );
  const run = playwright(role, lane);
  const failures = audit(
    run.cases,
    expected,
    files,
    `${role} ${lane.name}`,
    reference?.cases
  );
  if (role === "generated")
    assert.ok(reference, `Original ${lane.name} outcomes unavailable`);
  return { ...run, failures };
}

function outcome({ cases, ...result }) {
  return { ...result, count: cases.length };
}

const packageManager =
  readJson(join(root, "package.json")).packageManager ?? "pnpm@10.34.9";
const pnpm = run("pnpm-version", ["--version"]).check().toString().trim();
assert.equal(
  `pnpm@${pnpm}`,
  packageManager,
  "Set PORT_PNPM_BIN to the pinned pnpm executable"
);
run("frozen-install", ["install", "--frozen-lockfile", "--recursive"]).check();
verifyFixture(root, source);
if (!process.env.PORT_CHROMIUM_CACHE) {
  run(
    "install-chromium",
    [
      "-C",
      "integrations/tests",
      "exec",
      "playwright",
      "install",
      "chromium",
      "--only-shell"
    ],
    {
      PLAYWRIGHT_BROWSERS_PATH: browsers
    }
  ).check();
}

const reference = {};
checked("reference-unit", () => {
  reference.unit = vitest("reference");
  const failures = audit(
    reference.unit.cases,
    pinned.vitest,
    source.unitFiles,
    "reference Vitest"
  );
  return outcome({ ...reference.unit, failures });
});

checked("reference-build", () => {
  run("reference-build", ["build"]).check();
  run("reference-tsc", ["tsc"]).check();
  reference.exports = originalExports(root);
  return reference.exports;
});
checked("reference-vite", () => {
  run("reference-vite-build", [
    "-C",
    "integrations/vite",
    "exec",
    "vite",
    "build"
  ]).check();
  return true;
});
for (const lane of lanes.slice(0, 2)) {
  checked(`reference-${lane.name}`, () => {
    reference[lane.name] = checkPlaywright("reference", lane);
    return outcome(reference[lane.name]);
  });
}
checked("reference-framework-build", () => {
  run("reference-framework-build", ["integrations:build"]).check();
  return true;
});
checked("reference-ssr", () => {
  reference.ssr = checkPlaywright("reference", lanes[2]);
  return outcome(reference.ssr);
});
verifyFixture(root, source);

addInstrumentation(root, logs);
const stageManifest = stageWeb(root, output, source);
const stageTrace = join(output, "staged-web-resolution.jsonl");
checked("generated-unit", () => {
  const run = vitest("generated", {
    PORT_STAGE_MANIFEST: stageManifest,
    PORT_RESOLUTION_TRACE: stageTrace
  });
  const loaded = new Set(traceRecords(stageTrace).map(({ path }) => path));
  for (const path of [
    "index.ts",
    "flex/components/Group.tsx",
    "grid/components/Grid.tsx",
    "workspace/components/Workspace.tsx"
  ]) {
    assert.ok(loaded.has(path), `Vitest did not execute staged ${path}`);
  }
  assert.ok(reference.unit, "Original Vitest inventory unavailable");
  const failures = audit(
    run.cases,
    pinned.vitest,
    source.unitFiles,
    "generated Vitest",
    reference.unit.cases
  );
  return outcome({ ...run, loaded: loaded.size, failures });
});

const packed = packAndInstall(root, output, archive);
save(join(output, "packed.json"), packed);
checked("packed-public-entries", () => {
  assert.ok(
    reference.exports,
    "Original production export surface unavailable"
  );
  const entries = verifyPublicEntries(root, packed, reference.exports);
  save(join(output, "packed-entry-resolution.json"), entries);
  return entries.length;
});

for (const app of ["vite", "vike", "next"]) {
  const directory = app === "next" ? ".next" : "dist";
  const path = join(root, "integrations", app, directory);
  if (existsSync(path)) rmSync(path, { recursive: true });
}
const bundleTrace = join(output, "packed-browser-resolution.jsonl");
const packedEnv = {
  PORT_PACKED_PACKAGE: packed.installed,
  PORT_RESOLUTION_TRACE: bundleTrace
};
checked("generated-vite", () => {
  run(
    "generated-vite-build",
    ["-C", "integrations/vite", "exec", "vite", "build"],
    packedEnv
  ).check();
  const bundled = traceRecords(bundleTrace).filter(
    ({ kind }) => kind === "bundle"
  );
  assert.ok(
    bundled.some(({ file }) => isInside(packed.installed, file)),
    "Vite bundled no tarball entry"
  );
  return true;
});
for (const lane of lanes.slice(0, 2)) {
  checked(`generated-${lane.name}`, () =>
    outcome(checkPlaywright("generated", lane, reference[lane.name]))
  );
}
checked("generated-framework-build", () => {
  run("generated-framework-build", ["integrations:build"], packedEnv).check();
  run(
    "generated-vike-types",
    ["-C", "integrations/vike", "run", "tsc"],
    packedEnv
  ).check();
  const trace = traceRecords(bundleTrace);
  const vike = trace.filter(({ importer }) =>
    importer?.startsWith(join(root, "integrations/vike/"))
  );
  assert.ok(
    vike.some(
      ({ kind, environment }) => kind === "resolve" && environment === "client"
    ),
    "Vike did not resolve the tarball in its client environment"
  );
  assert.ok(
    vike.some(({ environment }) => environment === "ssr"),
    "Vike did not resolve the tarball in its SSR environment"
  );
  const next = nextMapProvenance(root, packed);
  save(join(output, "packed-next-resolution.json"), next);
  return true;
});
checked("generated-ssr", () =>
  outcome(checkPlaywright("generated", lanes[2], reference.ssr))
);
checked("generated-build-types", () => {
  run("generated-build-docs", ["build:docs"]).check();
  run("generated-tsc", ["tsc"]).check();
  return true;
});
verifyFixture(root, source, packed);

for (const [check, result] of Object.entries(outcomes)) {
  const failures = result?.failures;
  const status = result?.status ?? 0;
  if (failures?.length || status) errors.push({ check, status, failures });
}
save(join(output, "summary.json"), { upstream, outcomes, errors });
if (errors.length) {
  console.error(
    `Panels parity found ${errors.length} failing checks. See ${join(output, "summary.json")}.`
  );
  process.exitCode = 1;
}
