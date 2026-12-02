import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync
} from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";
import { act, createElement as h, createRef } from "react";
import { createRoot } from "react-dom/client";
import { layout, view, View } from "#test-view";

const pack = process.env.RN_PANELS_PACK_PATH;
assert.ok(pack, "Set RN_PANELS_PACK_PATH to a tarball produced by pnpm pack");
const fixture = mkdtempSync(join(tmpdir(), "panels-packed-native-"));
const packagePath = join(fixture, "node_modules/rn-resizable-panels");
mkdirSync(packagePath, { recursive: true });
execFileSync("tar", [
  "-xzf",
  resolve(pack),
  "--strip-components=1",
  "-C",
  packagePath
]);
const require = createRequire(import.meta.url);
symlinkSync(
  dirname(require.resolve("react/package.json")),
  join(fixture, "node_modules/react"),
  "dir"
);

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier === "react-native" &&
      context.parentURL?.startsWith(
        pathToFileURL(realpathSync(packagePath)).href
      )
    ) {
      return { url: import.meta.resolve("#test-view"), shortCircuit: true };
    }
    return nextResolve(specifier, context);
  }
});
const entry = createRequire(join(fixture, "consumer.cjs")).resolve(
  "rn-resizable-panels"
);
assert.equal(entry, join(realpathSync(packagePath), "dist/native/index.js"));
const { Group, Panel, Separator, useDefaultLayout } = await import(
  pathToFileURL(entry).href
);
const { window } = new JSDOM("<!doctype html><html><body></body></html>");
Object.assign(globalThis, {
  window,
  document: window.document,
  IS_REACT_ACT_ENVIRONMENT: true
});

after(() => {
  hooks.deregister();
  window.close();
  rmSync(fixture, { recursive: true, force: true });
});

async function render(testContext, initial) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  testContext.after(async () => {
    await act(async () => root.unmount());
    container.remove();
  });
  const update = (element) => act(async () => root.render(element));
  await update(initial);
  return update;
}

function group(props = {}, panelProps = {}, separatorProps = {}) {
  return h(
    Group,
    { id: "group", ...props },
    h(Panel, { id: "a", ...panelProps }),
    h(Separator, { id: "division", ...separatorProps }),
    h(Panel, { id: "b" })
  );
}

const pointer = (x, y, identifier = 1) => ({
  nativeEvent: { pageX: x, pageY: y, identifier, pointerType: "touch" },
  isDefaultPrevented: () => false
});

function pairLayouts({
  width = 500,
  handle = 4,
  first = 248,
  x = 0,
  y = 0
} = {}) {
  layout("group", x, y, width, 50);
  layout("a", 0, 0, first, 50, { x, y });
  layout("division", first, 0, handle, 50, { x, y });
  layout("b", first + handle, 0, width - first - handle, 50, { x, y });
}

// lib/flex/components/Panel.test.tsx > onResize prop > should report an exact percentage (and rounded pixels) for fractional sizes
test("fractional native layout reports an exact percentage and rounded pixels", async (t) => {
  const received = [];
  await render(
    t,
    h(
      Group,
      { id: "group" },
      h(Panel, {
        id: "a",
        onResize(...args) {
          received.push(args);
        }
      }),
      h(Panel, { id: "b" })
    )
  );
  await act(async () => {
    layout("group", 0, 0, 1000, 50);
    layout("a", 0, 0, 400.4, 50);
    layout("b", 400.4, 0, 599.6, 50);
  });
  assert.deepEqual(received, [
    [{ asPercentage: 40.04, inPixels: 400 }, "a", undefined]
  ]);
});

// lib/flex/components/Group.test.tsx > fractional flex-grow > measures the group's size after a panel is removed
test("removal uses available group size while old items still fill part of it", async (t) => {
  const groupRef = createRef();
  const tree = (ids) =>
    h(
      Group,
      { id: "group", groupRef },
      ids.map((id) =>
        h(Panel, { key: id, id, maxSize: id === "a" ? 220 : undefined })
      )
    );
  const update = await render(t, tree(["a", "b", "c"]));
  await act(async () => {
    layout("group", 0, 0, 600, 50);
    layout("a", 0, 0, 200, 50);
    layout("b", 200, 0, 200, 50);
    layout("c", 400, 0, 200, 50);
  });
  const initial = groupRef.current.getLayout();
  assert.deepEqual(Object.keys(initial), ["a", "b", "c"]);
  for (const size of Object.values(initial)) {
    assert.ok(Math.abs(size - 100 / 3) < 0.001);
  }
  await act(async () => groupRef.current.setLayout({ a: 33, b: 27, c: 40 }));
  await update(tree(["a", "b"]));
  assert.deepEqual(groupRef.current.getLayout(), { a: 36.667, b: 63.333 });
  await update(tree(["a", "b", "c"]));
  assert.deepEqual(groupRef.current.getLayout(), { a: 33, b: 27, c: 40 });
});

// lib/flex/components/Group.test.tsx > should support reordering keyed Panels between stable Separators
test("keyed panel reorder changes the separator's primary item", async (t) => {
  const groupRef = createRef();
  const tree = (ids) =>
    h(Group, { id: "group", groupRef }, [
      h(Panel, { key: ids[0], id: ids[0] }),
      h(Separator, { key: "separator", id: "division" }),
      h(Panel, { key: ids[1], id: ids[1] })
    ]);
  const update = await render(t, tree(["a", "b"]));
  await act(async () => pairLayouts());
  await update(tree(["b", "a"]));
  assert.deepEqual(Object.keys(groupRef.current.getLayout()), ["b", "a"]);
  await act(async () =>
    view("division").props.onAccessibilityAction({
      nativeEvent: { actionName: "increment" }
    })
  );
  assert.deepEqual(groupRef.current.getLayout(), { b: 55, a: 45 });
});

// lib/flex/components/ResizePreview.test.tsx > horizontal, explicit separators preview all moved boundaries and commit on release
// lib/global/utils/updateActiveHitRegion.test.ts > missed pointer-up commits the last preview rather than the later hover position
test("a native responder previews a resize and termination commits its last position", async (t) => {
  const groupRef = createRef();
  const completed = [];
  await render(
    t,
    group({
      groupRef,
      resizePreviewMode: "separator",
      onLayoutChanged(next, meta) {
        completed.push([next, meta.isUserInteraction]);
      }
    })
  );
  await act(async () => pairLayouts({ x: 27, y: 60 }));
  assert.deepEqual(completed, [[{ a: 50, b: 50 }, false]]);
  const host = () => view("group").props;
  const nearBoundary = pointer(277, 80);
  assert.equal(host().onStartShouldSetResponder(nearBoundary), true);
  assert.equal(host().onStartShouldSetResponderCapture(nearBoundary), true);
  assert.equal(host().onStartShouldSetResponder(pointer(160, 80)), false);
  await act(async () => host().onResponderGrant(nearBoundary));
  assert.equal(host().onResponderTerminationRequest(nearBoundary), true);
  await act(async () => host().onResponderMove(pointer(326.6, 80)));
  assert.equal(host().onResponderTerminationRequest(pointer(326.6, 80)), false);
  assert.deepEqual(groupRef.current.getLayout(), { a: 50, b: 50 });
  await act(async () => host().onResponderMove(pointer(520, 80, 2)));
  await act(async () => host().onResponderTerminate(pointer(600, 80)));
  assert.deepEqual(groupRef.current.getLayout(), { a: 60, b: 40 });
  assert.deepEqual(completed.at(-1), [{ a: 60, b: 40 }, true]);
});

// lib/flex/components/snapSizes.test.tsx > on-release extras > should snap if the drag is cancelled
test("native cancellation applies on-release snap sizes to a live layout", async (t) => {
  const groupRef = createRef();
  await render(
    t,
    group(
      { groupRef, snapBehavior: "on-release" },
      { snapSizes: ["25%", "50%", "75%"] }
    )
  );
  await act(async () => pairLayouts());
  const host = () => view("group").props;
  await act(async () => host().onResponderGrant(pointer(250, 20)));
  await act(async () => host().onResponderMove(pointer(353, 20)));
  assert.equal(groupRef.current.getLayout().a, 70.766);
  await act(async () => host().onResponderTerminate(pointer(0, 20)));
  assert.deepEqual(groupRef.current.getLayout(), { a: 75, b: 25 });
});

// lib/global/dom/calculateHitRegions.test.ts > tests for interleaved non-panel children
test("both panel edges are draggable while intervening content keeps its own touch area", async (t) => {
  await render(
    t,
    h(
      Group,
      { id: "group" },
      h(Panel, { id: "a" }),
      h(View, { testID: "static", style: { width: 100 } }),
      h(Panel, { id: "b" })
    )
  );
  await act(async () => {
    layout("group", 0, 0, 500, 50);
    layout("a", 0, 0, 200, 50);
    layout("static", 200, 0, 100, 50);
    layout("b", 300, 0, 200, 50);
  });
  const start = view("group").props.onStartShouldSetResponder;
  assert.equal(start(pointer(198, 25)), true);
  assert.equal(start(pointer(251, 25)), false);
  assert.equal(start(pointer(302, 25)), true);
});

test("a horizontal RTL group resizes its panels in physical order", async (t) => {
  const groupRef = createRef();
  await render(t, group({ groupRef, style: { direction: "rtl" } }));
  await act(async () => {
    layout("group", 0, 0, 500, 50);
    layout("b", 0, 0, 248, 50);
    layout("division", 248, 0, 4, 50);
    layout("a", 252, 0, 248, 50);
  });
  const host = () => view("group").props;
  await act(async () => host().onResponderGrant(pointer(250, 25)));
  await act(async () => host().onResponderMove(pointer(299.6, 25)));
  await act(async () => host().onResponderRelease(pointer(299.6, 25)));
  assert.deepEqual(groupRef.current.getLayout(), { b: 60, a: 40 });
});

// lib/flex/components/Separator.test.tsx > disabled prop > keyboard resizing follows changes to disabled state
test("vertical key input and accessibility increments honor disabled separators", async (t) => {
  const groupRef = createRef();
  const tree = (disabled) =>
    group({ groupRef, orientation: "vertical" }, {}, { disabled });
  const update = await render(t, tree(true));
  await act(async () => {
    layout("group", 0, 0, 120, 304);
    layout("a", 0, 0, 120, 150);
    layout("division", 0, 150, 120, 4);
    layout("b", 0, 154, 120, 150);
  });
  const separator = () => view("division").props;
  await act(async () =>
    separator().onKeyDown({ nativeEvent: { key: "ArrowDown" } })
  );
  assert.equal(groupRef.current.getLayout().a, 50);
  await update(tree(false));
  await act(async () =>
    separator().onKeyDown({ nativeEvent: { key: "ArrowDown" } })
  );
  assert.equal(groupRef.current.getLayout().a, 55);
  assert.equal(separator().accessibilityValue.now, 55);
  await act(async () =>
    separator().onAccessibilityAction({
      nativeEvent: { actionName: "decrement" }
    })
  );
  assert.equal(groupRef.current.getLayout().a, 50);
});

// lib/flex/components/Group.test.tsx > constraints applied because of Group size changes > imperative expand restores a preserve-pixel-size panel
test("the imperative API restores a collapsed fixed-size panel when the group grows", async (t) => {
  const groupRef = createRef();
  const panelRef = createRef();
  await render(
    t,
    group(
      { groupRef },
      {
        panelRef,
        defaultSize: 100,
        collapsible: true,
        groupResizeBehavior: "preserve-pixel-size"
      }
    )
  );
  await act(async () => pairLayouts({ width: 504, first: 100 }));
  assert.deepEqual(panelRef.current.getSize(), {
    asPercentage: 20,
    inPixels: 100
  });
  assert.equal(view("a").props.style.flexBasis, 0);
  await act(async () => panelRef.current.collapse());
  assert.equal(panelRef.current.isCollapsed(), true);
  await act(async () => pairLayouts({ width: 1004, first: 0 }));
  await act(async () => panelRef.current.expand());
  assert.deepEqual(groupRef.current.getLayout(), { a: 10, b: 90 });
});

// lib/flex/hooks/useDefaultLayout.test.tsx > legacy layout fallback > updates persisted modern layout
test("synchronous native storage restores the requested layout and records a user resize", async (t) => {
  const groupRef = createRef();
  const saved = new Map([
    ["react-resizable-panels:persisted", JSON.stringify({ a: 30, b: 70 })]
  ]);
  const storage = {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value)
  };
  function Persisted() {
    const { defaultLayout, onLayoutChanged } = useDefaultLayout({
      id: "persisted",
      storage,
      onlySaveAfterUserInteractions: true
    });
    return group({ defaultLayout, onLayoutChanged, groupRef });
  }
  await render(t, h(Persisted));
  await act(async () => pairLayouts({ width: 504, first: 150 }));
  assert.deepEqual(groupRef.current.getLayout(), { a: 30, b: 70 });
  await act(async () => groupRef.current.setLayout({ a: 45, b: 55 }));
  assert.equal(
    saved.get("react-resizable-panels:persisted"),
    '{"a":30,"b":70}'
  );
  await act(async () =>
    view("division").props.onAccessibilityAction({
      nativeEvent: { actionName: "increment" }
    })
  );
  assert.equal(
    saved.get("react-resizable-panels:persisted"),
    '{"a":50,"b":50}'
  );
});
