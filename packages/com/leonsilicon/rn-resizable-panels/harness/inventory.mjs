import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";

export function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

export function vitestCases(file, root) {
  const report = readJson(file);
  assert.equal(
    report.numTotalTests,
    report.testResults.reduce(
      (sum, suite) => sum + suite.assertionResults.length,
      0
    )
  );
  return indexed(
    report.testResults.flatMap((suite) => {
      const path = relative(root, suite.name);
      assert.ok(
        suite.assertionResults.length,
        `No Vitest cases collected in ${path}`
      );
      const environment = /^\s*\/\/\s*@vitest-environment jsdom\b/m.test(
        readFileSync(resolve(root, path), "utf8")
      )
        ? "jsdom"
        : "node";
      return suite.assertionResults.map((test) => ({
        path,
        project: environment,
        suites: test.ancestorTitles,
        title: test.title,
        status: test.status === "pending" ? "skipped" : test.status
      }));
    })
  );
}

export function playwrightCases(file, listed = false) {
  const report = readJson(file);
  assert.deepEqual(
    report.errors,
    [],
    `Playwright infrastructure errors in ${file}`
  );
  function walk(suite, parents = []) {
    const suites =
      suite.title === suite.file && parents.length === 0
        ? parents
        : [...parents, suite.title];
    return [
      ...(suite.specs ?? []).flatMap((spec) =>
        spec.tests.map((test) => ({
          path: `integrations/tests/${spec.file}`,
          project: test.projectName,
          suites,
          title: spec.title,
          status: listed
            ? "listed"
            : (test.results.at(-1)?.status ?? "not-run"),
          expectedStatus: test.expectedStatus,
          attempts: test.results.map(({ status }) => status),
          annotations: test.annotations
        }))
      ),
      ...(suite.suites ?? []).flatMap((child) => walk(child, suites))
    ];
  }
  return indexed(report.suites.flatMap((suite) => walk(suite)));
}

function indexed(cases) {
  const counts = new Map();
  return cases.map((test) => {
    const key = JSON.stringify([
      test.path,
      test.project,
      test.suites,
      test.title
    ]);
    const occurrence = (counts.get(key) ?? 0) + 1;
    counts.set(key, occurrence);
    return { ...test, occurrence };
  });
}

export function identity(test) {
  return [test.path, test.project, test.suites, test.title, test.occurrence];
}

export function population(cases) {
  return cases.map(identity).sort(compareIdentity);
}

function compareIdentity(a, b) {
  return Buffer.compare(
    Buffer.from(JSON.stringify(a)),
    Buffer.from(JSON.stringify(b))
  );
}

export function audit(cases, selected, expectedFiles, label, reference) {
  assert.deepEqual(
    population(cases),
    selected,
    `${label} case inventory differs`
  );
  assert.deepEqual(
    [...new Set(cases.map(({ path }) => path))].sort(),
    expectedFiles,
    `${label} file inventory differs`
  );
  const original = new Map(
    reference?.map((test) => [JSON.stringify(identity(test)), test])
  );
  const failures = [];
  for (const test of cases) {
    const prior = original.get(JSON.stringify(identity(test)));
    if (test.status === "skipped" && prior?.status !== "skipped" && reference) {
      failures.push({ reason: "added skip", ...test });
    } else if (prior?.status === "skipped" && test.status !== "skipped") {
      failures.push({ reason: "original skip changed", ...test });
    } else if (
      (test.expectedStatus === "passed" && test.status === "skipped") ||
      !["passed", "skipped"].includes(test.status) ||
      (test.attempts?.length ?? 0) > 1 ||
      (prior && prior.expectedStatus !== test.expectedStatus)
    ) {
      failures.push({ reason: "unexpected outcome", ...test });
    }
  }
  return failures;
}
