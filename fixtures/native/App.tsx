import { useState } from "react";
import {
  Pressable,
  SafeAreaView,
  Text,
  View,
  type ViewStyle
} from "react-native";
import {
  Cell,
  Grid,
  Gridline,
  Group,
  Panel,
  Separator,
  TabsetCollapseButton,
  TabsetDragHandle,
  TabsetMaximizeButton,
  Workspace,
  useDefaultGridLayout,
  useDefaultLayout,
  useGridRef,
  useIsResizing,
  useParentTab,
  usePopoutWindows,
  useWorkspaceRef,
  type GridLayout,
  type Layout,
  type WorkspaceModelInput
} from "rn-resizable-panels";

const row: ViewStyle = { flexDirection: "row", flexWrap: "wrap", gap: 8 };
const button: ViewStyle = { padding: 8, backgroundColor: "#e5eaf9" };
const storage = new Map<string, string>();
const adapter = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => {
    storage.set(key, value);
  }
};

function FlexCase() {
  const [seed, remount] = useState(0);
  return (
    <>
      <Pressable onPress={() => remount((n) => n + 1)} style={button}>
        <Text>Restore flex layout</Text>
      </Pressable>
      <FlexScenario key={seed} />
    </>
  );
}

function FlexScenario() {
  const persisted = useDefaultLayout({
    id: "fixture-flex",
    storage: adapter,
    onlySaveAfterUserInteractions: true
  });
  const [layout, setLayout] = useState<Layout>();
  const [changes, reportChange] = useState(0);
  const [completion, setCompletion] = useState("initial");
  return (
    <>
      <Text testID="flex-layout">
        {layout
          ? `Panel percentages ${layout.primary.toFixed(3)} ${layout.secondary.toFixed(3)}`
          : "Measuring flex"}
      </Text>
      <Text testID="flex-changes">{`Flex layout changes ${changes}`}</Text>
      <Text testID="flex-completion">{completion}</Text>
      <Group
        id="example-flex"
        orientation="horizontal"
        defaultLayout={persisted.defaultLayout}
        onLayoutChange={(next) => {
          setLayout(next);
          reportChange((count) => count + 1);
        }}
        onLayoutChanged={(next, meta) => {
          persisted.onLayoutChanged(next, meta);
          setCompletion(
            meta.isUserInteraction ? "user flex resize" : "flex layout applied"
          );
        }}
        style={{ flex: 1 }}
      >
        <Panel
          id="primary"
          defaultSize="33.333%"
          minSize="20%"
          style={{ backgroundColor: "#d9eafa" }}
        >
          <Text>Primary</Text>
        </Panel>
        <Separator
          id="flex-divider"
          accessibilityLabel="Resize flex panels"
          style={{ width: 7, backgroundColor: "#68758c" }}
        />
        <Panel id="secondary" style={{ backgroundColor: "#edebf9" }}>
          <Text>Secondary</Text>
        </Panel>
      </Group>
    </>
  );
}

function GridCase() {
  const [seed, remount] = useState(0);
  const [explicit, setExplicit] = useState(true);
  const [released, setReleased] = useState(false);
  return (
    <>
      <View style={row}>
        <Pressable onPress={() => remount((n) => n + 1)} style={button}>
          <Text>Restore grid</Text>
        </Pressable>
        <Pressable
          onPress={() => setExplicit((value) => !value)}
          style={button}
        >
          <Text>Toggle gridlines</Text>
        </Pressable>
        <Pressable
          onPress={() => setReleased((value) => !value)}
          style={button}
        >
          <Text>Toggle release snap</Text>
        </Pressable>
      </View>
      <GridScenario key={seed} explicit={explicit} released={released} />
    </>
  );
}

function ResizingLabel() {
  return <Text>{useIsResizing() ? "Resizing grid" : "Grid idle"}</Text>;
}

function GridScenario({
  explicit,
  released
}: {
  explicit: boolean;
  released: boolean;
}) {
  const gridRef = useGridRef();
  const persisted = useDefaultGridLayout({
    id: "fixture",
    storage: adapter,
    onlySaveAfterUserInteractions: true
  });
  const [layout, setLayout] = useState<GridLayout>();
  const [completion, setCompletion] = useState("initial");
  const [moved, reportMove] = useState(0);
  function label() {
    if (!layout) return "Measuring grid";
    const values = [
      ...Object.values(layout.columns),
      ...Object.values(layout.rows)
    ];
    return `Track percentages ${values.map((size) => Math.round(size)).join(" ")}`;
  }
  return (
    <>
      <Text testID="grid-layout">{label()}</Text>
      <Text testID="grid-completion">{completion}</Text>
      <Text>{`Layout changes ${moved}`}</Text>
      <Pressable
        onPress={() => {
          const track = gridRef.current?.getTrackById("column", "sidebar");
          if (track?.isCollapsed()) track.expand();
          else track?.collapse();
        }}
        style={button}
      >
        <Text>Collapse or expand sidebar</Text>
      </Pressable>
      <Grid
        id="example-grid"
        columns={[
          {
            id: "sidebar",
            minSize: 64,
            collapsedSize: 28,
            collapsible: true,
            snapSizes: ["35%", "65%"]
          },
          { id: "main", minSize: 84 }
        ]}
        rows={[{ id: "top", minSize: 55 }, { id: "bottom" }]}
        gridRef={gridRef}
        defaultLayout={persisted.defaultLayout}
        snapBehavior={released ? "on-release" : "on-drag"}
        onLayoutChange={(next) => {
          setLayout(next);
          reportMove((count) => count + 1);
        }}
        onLayoutChanged={(next, meta) => {
          persisted.onLayoutChanged(next, meta);
          setCompletion(
            meta.isUserInteraction ? "user resize complete" : "layout applied"
          );
        }}
        style={{ flex: 1, height: undefined, gap: 3 }}
      >
        <Cell
          column={0}
          row={0}
          id="grid-cell-a"
          style={{ backgroundColor: "#d9eafa" }}
        >
          <Text>Sidebar</Text>
          <ResizingLabel />
        </Cell>
        <Cell
          column={1}
          row={0}
          id="grid-cell-b"
          style={{ backgroundColor: "#edebf9" }}
        >
          <Text>Editor</Text>
        </Cell>
        <Cell
          column={0}
          row={1}
          columnSpan={2}
          id="grid-cell-c"
          style={{ backgroundColor: "#d0eee3" }}
        >
          <Text>Spanning bottom cell</Text>
        </Cell>
        {explicit && (
          <Gridline
            type="column"
            column={1}
            row={0}
            rowSpan={1}
            style={{ width: 6, backgroundColor: "#68758c" }}
          />
        )}
        {explicit && (
          <Gridline
            type="row"
            row={1}
            style={{ height: 6, backgroundColor: "#68758c" }}
          />
        )}
      </Grid>
    </>
  );
}

const model: WorkspaceModelInput<string> = {
  version: 1,
  root: {
    type: "split",
    id: "split",
    orientation: "horizontal",
    children: [
      {
        type: "tabset",
        id: "left",
        keepWhenEmpty: true,
        collapsible: true,
        snapWidths: ["35%", "65%"],
        tabs: [
          { id: "alpha", title: "Alpha", data: "Alpha" },
          { id: "beta", title: "Beta", data: "Beta" }
        ]
      },
      {
        type: "tabset",
        id: "right",
        keepWhenEmpty: true,
        tabs: [{ id: "gamma", title: "Gamma", data: "Gamma" }]
      }
    ]
  }
};

function TabPanel({ title }: { title: string }) {
  const tab = useParentTab();
  const [counter, count] = useState(0);
  return (
    <View style={{ flex: 1, padding: 8, backgroundColor: "#e8edf3" }}>
      <Text>{`${title} in ${tab?.getTabsetId()}`}</Text>
      <Pressable onPress={() => count((n) => n + 1)} style={button}>
        <Text>{`${title} count ${counter}`}</Text>
      </Pressable>
    </View>
  );
}

function WorkspaceCase() {
  const ref = useWorkspaceRef<string>();
  const popouts = usePopoutWindows({ workspaceRef: ref });
  const [changes, setChanges] = useState("initial");
  return (
    <>
      <View style={row}>
        <Pressable
          onPress={() =>
            ref.current?.floatTab("alpha", {
              x: 36,
              y: 80,
              width: 230,
              height: 160
            })
          }
          style={button}
        >
          <Text>Float Alpha</Text>
        </Pressable>
        <Pressable onPress={() => ref.current?.setModel(model)} style={button}>
          <Text>Reset workspace</Text>
        </Pressable>
        <Pressable
          onPress={() =>
            popouts.open(
              {
                version: 1,
                root: {
                  type: "tabset",
                  id: "detached",
                  tabs: [{ id: "popout", data: "Popout", title: "Popout" }]
                }
              },
              { screenX: 24, screenY: 240, width: 260, height: 230 }
            )
          }
          style={button}
        >
          <Text>Open native popout</Text>
        </Pressable>
      </View>
      <Text testID="workspace-change">{changes}</Text>
      <Workspace
        id="example-workspace"
        workspaceRef={ref}
        defaultModel={model}
        snapBehavior="on-release"
        renderTabContent={({ data }) => <TabPanel title={data} />}
        renderTabsetToolbar={() => (
          <>
            <TabsetDragHandle>⠿</TabsetDragHandle>
            <TabsetCollapseButton>−</TabsetCollapseButton>
            <TabsetMaximizeButton>□</TabsetMaximizeButton>
          </>
        )}
        onModelChanged={(next, { reason, isUserInteraction }) => {
          setChanges(
            `${reason} ${isUserInteraction ? "user" : "imperative"} ${next.root.id}`
          );
        }}
        styles={{
          tab: { paddingHorizontal: 6, gap: 4 },
          header: { backgroundColor: "#bfd6eb" },
          floatingTabset: { backgroundColor: "#fff", borderWidth: 1 }
        }}
      />
      {popouts.render((props) => (
        <Workspace
          {...props}
          renderTabContent={({ data }) => <TabPanel title={data} />}
          style={{ backgroundColor: "#fff", borderWidth: 1 }}
        />
      ))}
    </>
  );
}

export function App() {
  const [scene, setScene] = useState<"flex" | "grid" | "workspace">("grid");
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#fff" }}>
      <View style={{ flex: 1, padding: 10, gap: 8 }}>
        <View style={row}>
          {scene !== "flex" && (
            <Pressable onPress={() => setScene("flex")} style={button}>
              <Text>Flex scenarios</Text>
            </Pressable>
          )}
          {scene !== "grid" && (
            <Pressable onPress={() => setScene("grid")} style={button}>
              <Text>Grid scenarios</Text>
            </Pressable>
          )}
          {scene !== "workspace" && (
            <Pressable onPress={() => setScene("workspace")} style={button}>
              <Text>Workspace scenarios</Text>
            </Pressable>
          )}
        </View>
        {scene === "flex" && <FlexCase />}
        {scene === "grid" && <GridCase />}
        {scene === "workspace" && <WorkspaceCase />}
      </View>
    </SafeAreaView>
  );
}
