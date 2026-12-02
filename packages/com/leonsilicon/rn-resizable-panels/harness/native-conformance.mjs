import assert from "node:assert/strict";
import pinned from "#pinned-cases" with { type: "json" };

const exactCases = new Set(
  Object.entries(pinned)
    .filter(([, rows]) => Array.isArray(rows))
    .flatMap(([, rows]) => rows.map((row) => JSON.stringify(row)))
);

const browserContracts = {
  "css-scaling.spec.tsx":
    "CSS zoom and transforms affect browser pointer coordinates.",
  "cursor.spec.tsx":
    "Document CSS cursor styles and inheritance are browser behavior.",
  "modal-dialog.spec.tsx":
    "HTML dialog modality and browser top-layer hit testing.",
  "popover.spec.tsx": "HTML popover top-layer hit testing.",
  "default-layout.spec.tsx":
    "Browser paint, framework SSR hydration and page reload.",
  "crossDocumentEvents.test.ts":
    "Document-scoped pointer dispatch and cancellation.",
  "copyStyleSheets.test.ts":
    "CSSOM stylesheet transfer between browser documents.",
  "usePopoutWindows.test.tsx":
    "Browser Window lifecycle and cross-document events."
};

export function describeNativeSource(identity) {
  assert.ok(
    exactCases.has(JSON.stringify(identity)),
    `Unknown pinned case: ${JSON.stringify(identity)}`
  );
  const [file, , suites] = identity;
  const reason = browserContracts[file.split("/").at(-1)];
  if (reason) return { browserAssertion: reason };
  if (file.endsWith("/workspace.spec.tsx") && suites.includes("tearing off")) {
    return {
      browserAssertion:
        "Dragging beyond a browser window invokes its tear-off path."
    };
  }
  return { browserAssertion: undefined };
}

// Keep the expanded upstream title and assertion scope visible in the native runner.
// Pass the runner's regular test function and RNTL/Stim code in the case callback.
export function nativeCase(test, identity, assertion, run) {
  describeNativeSource(identity);
  assert.ok(
    assertion?.trim(),
    "Document which upstream assertion the native case exercises"
  );
  const [file, project, suites, title, occurrence] = identity;
  const name = `${file} [${project}] ${[...suites, title].join(" › ")} #${occurrence}`;
  return test(`${name} (${assertion})`, run);
}

export async function deliverLayouts({ act, fireEvent }, layouts) {
  await act(async () => {
    await Promise.all(
      layouts.map(([view, layout]) =>
        fireEvent(view, "layout", {
          nativeEvent: { layout }
        })
      )
    );
  });
}

export function responderEvent(
  { x, y },
  { identifier = 1, pointerType = "touch", button = 0 } = {}
) {
  assert.ok(
    Number.isFinite(x) && Number.isFinite(y),
    "Use finite page coordinates"
  );
  const touch = {
    identifier,
    pageX: x,
    pageY: y,
    locationX: x,
    locationY: y,
    pointerType,
    button
  };
  return {
    nativeEvent: { ...touch, changedTouches: [touch], touches: [touch] }
  };
}

// Call this after measuring the fixture. The host supplies native responder events to the package.
export async function deliverResponderGesture(
  fireEvent,
  host,
  points,
  { terminate = false, ...pointer } = {}
) {
  assert.ok(points.length > 0, "A responder gesture needs a start point");
  await fireEvent(host, "responderGrant", responderEvent(points[0], pointer));
  for (const point of points.slice(1)) {
    await fireEvent(host, "responderMove", responderEvent(point, pointer));
  }
  const final = responderEvent(points.at(-1), pointer);
  final.nativeEvent.touches = [];
  await fireEvent(
    host,
    terminate ? "responderTerminate" : "responderRelease",
    final
  );
}
