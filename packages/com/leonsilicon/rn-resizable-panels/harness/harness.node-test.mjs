import assert from "node:assert/strict";
import test from "node:test";
import { audit, population } from "#inventory";
import {
  deliverLayouts,
  deliverResponderGesture,
  describeNativeSource,
  nativeCase
} from "#native-conformance";
import pinned from "#pinned-cases" with { type: "json" };

test("case audit catches missing parameter occurrences and added skips", () => {
  const first = {
    path: "lib/example.test.ts",
    project: "node",
    suites: ["group"],
    title: "same title",
    occurrence: 1,
    status: "passed"
  };
  const second = { ...first, occurrence: 2 };
  const reference = [first, second];
  const expected = population(reference);
  const files = [first.path];
  assert.deepEqual(audit(reference, expected, files, "original"), []);
  assert.throws(
    () => audit([first], expected, files, "incomplete"),
    /case inventory differs/
  );
  const drift = audit(
    [first, { ...second, status: "skipped" }],
    expected,
    files,
    "generated",
    reference
  );
  assert.equal(drift[0]?.reason, "added skip");
  assert.equal(drift[0]?.occurrence, 2);
});

test("native fixture preserves pinpoint identity and sends React Native events", async () => {
  const browser = pinned.chromium.find(([file]) =>
    file.endsWith("/css-scaling.spec.tsx")
  );
  assert.match(describeNativeSource(browser).browserAssertion, /CSS zoom/);
  const portable = pinned.vitest.find(([file]) =>
    file.endsWith("/calculateDefaultLayout.test.ts")
  );
  assert.equal(describeNativeSource(portable).browserAssertion, undefined);
  assert.throws(
    () => describeNativeSource([...portable.slice(0, 4), -1]),
    /Unknown pinned case/
  );

  const calls = [];
  const fireEvent = async (view, type, data) =>
    calls.push([view, type, data.nativeEvent]);
  await nativeCase(
    async (title, run) => {
      assert.ok(title.includes(portable[3]));
      await run();
    },
    portable,
    "retains initial default sizes",
    async () => {
      await deliverLayouts({ act: async (callback) => callback(), fireEvent }, [
        ["group", { x: 0, y: 0, width: 200, height: 100 }]
      ]);
      await deliverResponderGesture(
        fireEvent,
        "group",
        [
          { x: 100, y: 0 },
          { x: 90, y: 1 }
        ],
        {
          identifier: 7,
          terminate: true
        }
      );
    }
  );
  assert.deepEqual(
    calls.map(([, type]) => type),
    ["layout", "responderGrant", "responderMove", "responderTerminate"]
  );
  assert.equal(calls[0][2].layout.width, 200);
  assert.equal(calls[1][2].identifier, 7);
  assert.equal(calls[2][2].pageX, 90);
  assert.deepEqual(calls[3][2].touches, []);
});
