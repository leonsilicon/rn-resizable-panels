import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const observations = [];
function device(...args) {
  return execFileSync("agent-device", args.map(String), {
    encoding: "utf8",
    timeout: 45_000,
    stdio: ["ignore", "pipe", "inherit"]
  });
}

function snapshot(label) {
  const state = JSON.parse(device("snapshot", "--json", "--actions"));
  assert.equal(state.success, true);
  observations.push({ label, ...state.data });
  return state.data.nodes;
}

function find(nodes, attribute, value) {
  const node = nodes.find((node) => node[attribute] === value);
  assert.ok(node, `No ${attribute} ${value} in native accessibility tree`);
  return node;
}

function press(nodes, label) {
  device("press", `@${find(nodes, "label", label).ref}`, "--settle");
}

function bounds(nodes, id) {
  const { rect } = find(nodes, "identifier", id);
  assert.ok(rect.width > 0 && rect.height > 0, `${id} has no native layout`);
  return rect;
}

function pan(x, y, dx, dy) {
  device("gesture", "pan", ...[x, y, dx, dy].map(Math.round), 650);
}

function gridLayout(nodes) {
  const label = find(nodes, "identifier", "grid-layout").label;
  const layout = label.match(/^Track percentages (\d+) (\d+) (\d+) (\d+)$/);
  assert.ok(layout, `Got ${label}`);
  return layout.slice(1).map(Number);
}

try {
  let nodes = snapshot("Initial Grid");
  const initial = gridLayout(nodes);
  assert.deepEqual(initial, [50, 50, 50, 50]);
  find(nodes, "label", "Resize columns");
  find(nodes, "label", "Resize rows");
  const upper = bounds(nodes, "grid-cell-a");
  const lower = bounds(nodes, "grid-cell-c");
  // The fixture gives each explicit gutter 6 points and each side of a
  // gutter 3 points of gap. Locate their intersection from measured cells.
  const boundaryX = upper.x + upper.width + 6;
  const boundaryY = (upper.y + upper.height + lower.y) / 2;
  pan(boundaryX, boundaryY, 45, -45);
  nodes = snapshot("Gridline intersection drag");
  const moved = gridLayout(nodes);
  assert.ok(
    moved[0] > initial[0] && moved[2] < initial[2],
    `Only one Grid axis moved: ${moved}`
  );
  assert.equal(
    find(nodes, "identifier", "grid-completion").label,
    "user resize complete"
  );
  press(nodes, "Restore grid");
  nodes = snapshot("Persisted Grid");
  assert.deepEqual(gridLayout(nodes), moved);

  press(nodes, "Toggle gridlines");
  nodes = snapshot("Implicit boundaries");
  const implicit = gridLayout(nodes);
  const top = bounds(nodes, "grid-cell-a");
  const spanning = bounds(nodes, "grid-cell-c");
  pan(top.x + top.width + 1, spanning.y + spanning.height / 2, -45, 0);
  nodes = snapshot("Spanning cell rejects column resize");
  assert.deepEqual(gridLayout(nodes), implicit);

  press(nodes, "Workspace scenarios");
  nodes = snapshot("Initial Workspace");
  find(nodes, "identifier", "workspace-tab-alpha");
  find(nodes, "identifier", "workspace-tab-gamma");
  press(nodes, "Alpha count 0");
  nodes = snapshot("State before docking");
  find(nodes, "label", "Alpha count 1");
  const alpha = bounds(nodes, "workspace-tab-alpha");
  const destination = bounds(nodes, "workspace-tabset-right-panels");
  const startX = alpha.x + alpha.width / 3;
  const startY = alpha.y + alpha.height / 2;
  pan(
    startX,
    startY,
    destination.x + destination.width / 2 - startX,
    destination.y + destination.height / 2 - startY
  );
  nodes = snapshot("Docked tab preserves state");
  find(nodes, "label", "Alpha in right");
  find(nodes, "label", "Alpha count 1");
  assert.match(
    find(nodes, "identifier", "workspace-change").label,
    /^move user /
  );

  press(nodes, "Open native popout");
  nodes = snapshot("Native popout surface");
  find(nodes, "label", "Popout in detached");
  press(nodes, "Close workspace popout");
  nodes = snapshot("Native popout docks to Workspace");
  assert.ok(
    nodes.some((node) => node.label?.match(/^Popout in (left|right)$/))
  );
} finally {
  if (process.env.RN_PANELS_QA_REPORT) {
    writeFileSync(
      process.env.RN_PANELS_QA_REPORT,
      JSON.stringify(observations, null, 2)
    );
  }
}
