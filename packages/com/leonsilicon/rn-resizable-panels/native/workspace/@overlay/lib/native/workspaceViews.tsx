import {
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type ViewStyle
} from "react-native";
import { useIsomorphicLayoutEffect } from "../shared/hooks/useIsomorphicLayoutEffect";
import { ParentTabContext } from "../workspace/contexts/ParentTabContext";
import { TabListContext } from "../workspace/contexts/TabListContext";
import { useDragState } from "../workspace/hooks/useDragState";
import {
  useTabsetContext,
  useWorkspaceContext
} from "../workspace/hooks/useWorkspaceContext";
import type { FloatingResizeEdge } from "../workspace/hooks/useFloatingTabsetGesture";
import { collapseTabset } from "../workspace/models/collapseTabset";
import { closeTab } from "../workspace/models/closeTab";
import { expandTabset } from "../workspace/models/expandTabset";
import { raiseFloatingTabset } from "../workspace/models/raiseFloatingTabset";
import { selectTab } from "../workspace/models/selectTab";
import type {
  DragPoint,
  FloatingTabsetNode,
  FloatingTabsetRect,
  ParentTabsetState,
  ParentTabState,
  TabNode,
  TabRenderProps,
  TabsetNode
} from "../workspace/types";
import { getTabsetState } from "../workspace/utils/getTabsetState";
import { getTabState } from "../workspace/utils/getTabState";
import { getWorkspaceEdgeShare } from "../workspace/utils/getWorkspaceEdgeShare";
import { isTabsetDragDisabled } from "../workspace/utils/isTabsetDragDisabled";
import { resolveElementValue } from "../workspace/utils/resolveElementValue";
import { Tab } from "../workspace/components/Tab";
import { TabCloseButton } from "../workspace/components/TabCloseButton";
import { TabsetSlot } from "../workspace/components/TabsetSlot";
import { TabContent } from "../workspace/components/TabContent";
import {
  containsPoint,
  getWorkspaceDirection,
  setNativeCollapsed,
  useWorkspaceLayout
} from "./workspaceLayout";
import {
  getNativeLayout,
  getNativeRect,
  type NativeLayoutElement
} from "./layout";

export function NativeText({ children }: { children: ReactNode }) {
  return typeof children === "number" || typeof children === "string" ? (
    <Text>{children}</Text>
  ) : (
    children
  );
}

const fill: ViewStyle = { flex: 1, minWidth: 0, minHeight: 0 };
const isVertical = (side: string) => side === "left" || side === "right";

export function NativeTabsetView() {
  const workspace = useWorkspaceContext("TabsetView");
  const {
    isCollapsed,
    setHeaderElement,
    setPanelsElement,
    setTabsetElement,
    tabPlacement,
    tabset
  } = useTabsetContext("TabsetView");
  const {
    disabled,
    dragGroup,
    model,
    modelIndex,
    renderTabsetToolbar,
    renderEmptyTabset,
    setActiveTabsetId,
    startFloatingGesture,
    startTabsetDrag,
    styles,
    updateModel
  } = workspace;
  const floating = modelIndex.floatingTabsetIds.has(tabset.id);
  const canDrag = !isTabsetDragDisabled(model, tabset, disabled, dragGroup);
  const args = (): [TabsetNode, ParentTabsetState] => [
    tabset,
    getTabsetState(workspace, tabset)
  ];
  const outerStyle = resolveElementValue(styles?.tabset, args);
  const vertical = isVertical(tabPlacement);
  const outer = useWorkspaceLayout(setTabsetElement, outerStyle);
  const header = useWorkspaceLayout(setHeaderElement);
  const panels = useWorkspaceLayout(setPanelsElement);
  useIsomorphicLayoutEffect(() => {
    if (outer.elementRef.current)
      setNativeCollapsed(outer.elementRef.current, isCollapsed);
  }, [outer.elementRef, isCollapsed]);
  const startDrag = (event: GestureResponderEvent) => {
    if (!canDrag) return;
    if (floating) startFloatingGesture(tabset.id, "move", event);
    else startTabsetDrag(tabset.id, event);
  };
  const headerElement = (
    <View
      collapsable={false}
      ref={header.ref}
      onLayout={header.onLayout}
      testID={`workspace-tabset-${tabset.id}-header`}
      style={[
        {
          flexDirection: vertical ? "column" : "row",
          alignItems: "stretch",
          flexShrink: 0
        },
        vertical ? { minWidth: 40 } : { minHeight: 36 },
        isCollapsed && fill,
        resolveElementValue(styles?.header, args)
      ]}
    >
      <NativeTabList onEmptyTouch={startDrag} />
      {renderTabsetToolbar && (
        <View
          style={[
            { flexDirection: vertical ? "column" : "row" },
            resolveElementValue(styles?.toolbar, args)
          ]}
        >
          {renderTabsetToolbar(tabset)}
        </View>
      )}
    </View>
  );
  const panelsElement = (
    <View
      collapsable={false}
      ref={panels.ref}
      onLayout={(event) => {
        panels.onLayout(event);
        workspace.invalidateContentLayout();
      }}
      pointerEvents={isCollapsed ? "none" : "box-none"}
      style={[
        fill,
        resolveElementValue(styles?.tabPanels, args),
        isCollapsed && { display: "none" }
      ]}
      testID={`workspace-tabset-${tabset.id}-panels`}
    >
      {tabset.tabs.length === 0 && renderEmptyTabset?.(tabset)}
    </View>
  );
  return (
    <View
      collapsable={false}
      ref={outer.ref}
      onLayout={outer.onLayout}
      onTouchStart={() => setActiveTabsetId(tabset.id)}
      style={[
        fill,
        { flexDirection: vertical ? "row" : "column", overflow: "hidden" },
        outerStyle
      ]}
      testID={`workspace-tabset-${tabset.id}`}
    >
      {tabPlacement === "right" || tabPlacement === "bottom" ? (
        <>
          {panelsElement}
          {headerElement}
        </>
      ) : (
        <>
          {headerElement}
          {panelsElement}
        </>
      )}
    </View>
  );
}

function NativeTabList({
  onEmptyTouch
}: {
  onEmptyTouch: (event: GestureResponderEvent) => void;
}) {
  const workspace = useWorkspaceContext("TabList");
  const { setTabListElement, tabset, tabPlacement, isCollapsed } =
    useTabsetContext("TabList");
  const {
    tabsetElements,
    tabListFreeSpaceStore,
    tabListOverflowStore,
    styles
  } = workspace;
  const vertical = isVertical(tabPlacement);
  const orientation = vertical
    ? ("vertical" as const)
    : ("horizontal" as const);
  const viewport = useWorkspaceLayout(setTabListElement);
  const [length, setLength] = useState(0);
  const [contentLength, setContentLength] = useState(0);
  const [offset, setOffset] = useState(0);
  const scroll = useRef<ScrollView>(null);
  const overflowing = contentLength - length > 1;
  const args = (): [TabsetNode, ParentTabsetState] => [
    tabset,
    getTabsetState(workspace, tabset)
  ];

  const report = useCallback(() => {
    const tabsetRecord = tabsetElements.get(tabset.id);
    if (!tabsetRecord) return;
    tabsetRecord.tabScrollOffset = offset;
    tabsetRecord.tabListOverflowing = overflowing;
    const hidden: string[] = [];
    const hiddenOrClipped: string[] = [];
    for (const { id } of tabset.tabs) {
      const element = tabsetRecord.tabs.get(id);
      const rect = element ? getNativeLayout(element) : undefined;
      if (!rect) continue;
      const start = (vertical ? rect.y : rect.x) - offset;
      const end = start + (vertical ? rect.height : rect.width);
      if (end <= 1 || start >= length - 1) {
        hidden.push(id);
        hiddenOrClipped.push(id);
      } else if (start < -1 || end > length + 1) hiddenOrClipped.push(id);
    }
    const previous = tabListOverflowStore.get(tabset.id);
    const reuse = (a: string[] | undefined, b: string[]) =>
      a && a.length === b.length && a.every((id, i) => id === b[i]) ? a : b;
    tabListOverflowStore.set(tabset.id, {
      hidden: reuse(previous?.hidden, hidden),
      hiddenOrClipped: reuse(previous?.hiddenOrClipped, hiddenOrClipped)
    });
    tabListFreeSpaceStore.set(tabset.id, Math.max(0, length - contentLength));
  }, [
    contentLength,
    length,
    offset,
    overflowing,
    tabListFreeSpaceStore,
    tabListOverflowStore,
    tabset,
    tabsetElements,
    vertical
  ]);

  useEffect(report, [report]);
  useEffect(() => {
    const selected = tabset.selectedId;
    const host = selected
      ? tabsetElements.get(tabset.id)?.tabs.get(selected)
      : undefined;
    const bounds = host && getNativeLayout(host);
    if (!bounds || !overflowing) return;
    const start = vertical ? bounds.y : bounds.x;
    const end = start + (vertical ? bounds.height : bounds.width);
    const desired =
      start < offset ? start : end > offset + length ? end - length : offset;
    if (desired !== offset)
      scroll.current?.scrollTo(vertical ? { y: desired } : { x: desired });
    // Only selection changes should pull the selected tab into view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabset.selectedId, length, contentLength]);
  useEffect(
    () => tabListFreeSpaceStore.retain(tabset.id),
    [tabListFreeSpaceStore, tabset.id]
  );
  useEffect(
    () => tabListOverflowStore.retain(tabset.id),
    [tabListOverflowStore, tabset.id]
  );

  const context = useMemo(
    () => ({ isOverflowing: overflowing, orientation, report }),
    [overflowing, orientation, report]
  );
  return (
    <View
      collapsable={false}
      ref={viewport.ref}
      accessibilityRole="tablist"
      onLayout={(event) => {
        viewport.onLayout(event);
        const { width, height } = event.nativeEvent.layout;
        setLength(vertical ? height : width);
      }}
      onTouchStart={(event) => {
        const { pageX, pageY } = event.nativeEvent;
        const entries = tabsetElements.get(tabset.id)?.tabs.values();
        if (
          entries &&
          Array.from(entries).some((view) =>
            containsPoint(getNativeRect(view), pageX, pageY)
          )
        )
          return;
        onEmptyTouch(event);
      }}
      testID={`workspace-tabset-${tabset.id}-tabs`}
      style={[
        fill,
        vertical
          ? { flexBasis: 0, minWidth: 40 }
          : { flexBasis: 0, minHeight: 36 },
        resolveElementValue(styles?.tabList, args)
      ]}
    >
      <ScrollView
        ref={scroll}
        horizontal={!vertical}
        scrollEnabled={overflowing}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        onContentSizeChange={(width, height) =>
          setContentLength(vertical ? height : width)
        }
        onScroll={(event) =>
          setOffset(
            vertical
              ? event.nativeEvent.contentOffset.y
              : event.nativeEvent.contentOffset.x
          )
        }
        scrollEventThrottle={16}
      >
        <TabListContext.Provider value={context}>
          {tabset.tabs.map((tab) => (
            <Tab key={tab.id} tab={tab} />
          ))}
        </TabListContext.Provider>
      </ScrollView>
      {isCollapsed && tabset.tabs.length === 0 && !workspace.disabled && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Expand tabset"
          onPress={() =>
            workspace.updateModel("expand", true, (model) =>
              expandTabset(model, tabset.id)
            )
          }
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );
}

export function NativeTab({ tab }: { tab: TabNode }) {
  const workspace = useWorkspaceContext("Tab");
  const { isCollapsed, setTabElement, tabset } = useTabsetContext("Tab");
  const {
    disabled,
    disableAllDrops,
    dragStore,
    floatingPress,
    getTabHandle,
    getTabHost,
    keyboardMove,
    model,
    renderTab,
    reorderTab,
    setActiveTabsetId,
    startTabDrag,
    styles,
    updateModel
  } = workspace;
  const bind = useCallback(
    (host: NativeLayoutElement | null) => setTabElement(tab.id, host),
    [setTabElement, tab.id]
  );
  const state = getTabState(workspace, tabset, tab);
  const args = (): [TabNode, ParentTabState] => [tab, state];
  const tabStyle = resolveElementValue(styles?.tab, args);
  const fallback = useWorkspaceLayout(bind, tabStyle);
  const tabList = useContext(TabListContext);
  const title = tab.title ?? tab.id;
  const { tabElementId } = getTabHost(tab.id);
  const dropPosition = useDragState(dragStore, ({ dropTarget }) => {
    if (
      !dropTarget ||
      !("index" in dropTarget) ||
      dropTarget.tabsetId !== tabset.id
    )
      return;
    const index = tabset.tabs.findIndex(({ id }) => id === tab.id);
    if (dropTarget.index === index) return "before";
    if (
      dropTarget.index === tabset.tabs.length &&
      index === tabset.tabs.length - 1
    )
      return "after";
  });
  const select = () => {
    setActiveTabsetId(tabset.id);
    const covered = floatingPress.coveredTabsetId === tabset.id;
    floatingPress.coveredTabsetId = undefined;
    if (isCollapsed && tabset.collapsed && !disabled) {
      updateModel("expand", true, (prev) =>
        expandTabset(selectTab(prev, tab.id), tabset.id)
      );
    } else if (state.isSelected && !isCollapsed) {
      if (!disabled && model.maximizedTabsetId !== tabset.id && !covered) {
        updateModel("collapse", true, (prev) =>
          collapseTabset(prev, tabset.id)
        );
      }
    } else {
      updateModel("select", true, (prev) => selectTab(prev, tab.id));
    }
  };
  const actions = [
    ...(!state.isCloseDisabled ? [{ name: "close", label: "Close tab" }] : []),
    ...(!state.isDragDisabled && !disableAllDrops
      ? [
          { name: "move", label: "Start moving tab" },
          { name: "previous", label: "Move tab earlier" },
          { name: "next", label: "Move tab later" },
          { name: "target", label: "Next drop location" },
          { name: "drop", label: "Drop tab here" },
          { name: "cancel", label: "Cancel moving tab" }
        ]
      : [])
  ];
  const props: TabRenderProps = {
    accessibilityRole: "tab",
    accessibilityLabel: title,
    accessibilityState: { selected: state.isSelected },
    accessibilityActions: actions,
    nativeID: tabElementId,
    testID: `workspace-tab-${tab.id}`,
    collapsable: false,
    onAccessibilityAction: ({ nativeEvent }) => {
      switch (nativeEvent.actionName) {
        case "close":
          updateModel("close", true, (prev) => closeTab(prev, tab.id));
          break;
        case "previous":
          reorderTab(tab.id, -1);
          break;
        case "next":
          reorderTab(tab.id, 1);
          break;
        case "move":
          keyboardMove.start(tab.id);
          break;
        case "target":
          keyboardMove.handleKey(tab.id, "ArrowRight");
          break;
        case "drop":
          keyboardMove.handleKey(tab.id, "Enter");
          break;
        case "cancel":
          keyboardMove.cancel(tab.id);
          break;
      }
    },
    onPress: select,
    onTouchStart: (event) => startTabDrag(tab.id, event),
    onLayout: (event) => {
      fallback.onLayout(event);
      tabList.report?.();
    },
    ref: fallback.ref,
    style: [
      { flexDirection: "row", alignItems: "center", minHeight: 36 },
      tabStyle,
      dropPosition === "before" && { borderLeftWidth: 2 },
      dropPosition === "after" && { borderRightWidth: 2 }
    ]
  };
  return (
    <ParentTabContext.Provider value={getTabHandle(tab.id)}>
      {renderTab ? (
        renderTab(tab, props)
      ) : (
        <Pressable {...props}>
          <Text>{title}</Text>
          <TabCloseButton />
        </Pressable>
      )}
    </ParentTabContext.Provider>
  );
}

const floatingEdges: FloatingResizeEdge[] = [
  "left",
  "top",
  "right",
  "bottom",
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right"
];

function floatingHandleStyle(edge: FloatingResizeEdge): ViewStyle {
  const onSide = edge.includes("left") || edge.includes("right");
  const onEnd = edge.includes("top") || edge.includes("bottom");
  return {
    position: "absolute",
    left: edge.includes("left") ? 0 : onSide ? undefined : 8,
    right: edge.includes("right") ? 0 : onSide ? undefined : 8,
    top: edge.includes("top") ? 0 : onEnd ? undefined : 8,
    bottom: edge.includes("bottom") ? 0 : onEnd ? undefined : 8,
    width: onSide ? 8 : undefined,
    height: onEnd ? 8 : undefined
  };
}

export function NativeFloatingTabsets({
  floating,
  preview
}: {
  floating: FloatingTabsetNode[];
  preview?: { id: string; rect: FloatingTabsetRect } | undefined;
}) {
  const workspace = useWorkspaceContext("FloatingTabsets");
  const { disabled, floatingPress, styles, updateModel, startFloatingGesture } =
    workspace;
  return [...floating]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((tabset) => {
      const rect = preview?.id === tabset.id ? preview.rect : tabset;
      const zIndex = 4 + 3 * floating.indexOf(tabset);
      const vertical = isVertical(
        tabset.tabPlacement ?? workspace.tabPlacement
      );
      const edges = tabset.collapsed
        ? vertical
          ? (["bottom", "top"] as const)
          : (["left", "right"] as const)
        : floatingEdges;
      const args = (): [FloatingTabsetNode, ParentTabsetState] => [
        tabset,
        getTabsetState(workspace, tabset)
      ];
      const box: ViewStyle = {
        position: "absolute",
        left: rect.x,
        top: rect.y,
        width: tabset.collapsed && vertical ? 40 : rect.width,
        height: tabset.collapsed && !vertical ? 36 : rect.height
      };
      return (
        <Fragment key={tabset.id}>
          <View
            testID={`workspace-floating-${tabset.id}`}
            onTouchStart={(event) => {
              const { pageX, pageY } = event.nativeEvent;
              floatingPress.coveredTabsetId = floating
                .slice(floating.indexOf(tabset) + 1)
                .some((above) => {
                  const view = workspace.tabsetElements.get(above.id)?.tabset;
                  return (
                    view && containsPoint(getNativeRect(view), pageX, pageY)
                  );
                })
                ? tabset.id
                : undefined;
              updateModel("raise", true, (model) =>
                raiseFloatingTabset(model, tabset.id)
              );
            }}
            style={[
              resolveElementValue(styles?.floatingTabset, args),
              box,
              { zIndex }
            ]}
          >
            <TabsetSlot tabset={tabset} />
          </View>
          {/* Resize handles sit above the stable tab content layer for this frame. */}
          {!disabled && !tabset.disableDrag && (
            <View
              pointerEvents="box-none"
              style={[box, { zIndex: zIndex + 2 }]}
            >
              {edges.map((edge) => (
                <View
                  key={edge}
                  accessible
                  accessibilityRole="adjustable"
                  accessibilityLabel={`Resize ${tabset.id} ${edge}`}
                  onTouchStart={(event) =>
                    startFloatingGesture(tabset.id, edge, event)
                  }
                  style={[
                    floatingHandleStyle(edge),
                    resolveElementValue(styles?.floatingResizeHandle, args)
                  ]}
                />
              ))}
            </View>
          )}
        </Fragment>
      );
    });
}

export function NativeTabContentLayer({
  root,
  tab
}: {
  root: NativeLayoutElement | null;
  tab: TabNode;
}) {
  const workspace = useWorkspaceContext("TabContentLayer");
  const {
    getHiddenTabBehavior,
    isTabContentLazy,
    model,
    modelIndex,
    renderTabContent,
    tabsetElements
  } = workspace;
  const tabset = modelIndex.tabsetsByTabId.get(tab.id);
  const panels = tabset && tabsetElements.get(tabset.id)?.panels;
  const rect = panels && getNativeRect(panels);
  const origin = root && getNativeRect(root);
  const [position, setPosition] = useState<{
    host: NativeLayoutElement;
    x: number;
    y: number;
    width: number;
    height: number;
  }>();
  const shown = !!tabset && getTabState(workspace, tabset, tab).isVisible;
  useIsomorphicLayoutEffect(() => {
    if (!shown || !root || !panels) return;
    let current = true;
    panels.measureLayout(root, (x, y, width, height) => {
      if (!current) return;
      setPosition((previous) =>
        previous?.host === panels &&
        previous.x === x &&
        previous.y === y &&
        previous.width === width &&
        previous.height === height
          ? previous
          : { host: panels, x, y, width, height }
      );
    });
    return () => {
      current = false;
    };
  });
  if (!tabset) return null;
  const visible = shown && !!rect && !!origin;
  const measured = position?.host === panels ? position : undefined;
  const floatIndex =
    model.floating?.findIndex(({ id }) => id === tabset.id) ?? -1;
  return (
    <View
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
      pointerEvents={visible ? "box-none" : "none"}
      onTouchStart={() => {
        workspace.setActiveTabsetId(tabset.id);
        if (floatIndex >= 0)
          workspace.updateModel("raise", true, (model) =>
            raiseFloatingTabset(model, tabset.id)
          );
      }}
      style={
        visible
          ? {
              position: "absolute",
              overflow: "hidden",
              left: measured?.x ?? rect.left - origin.left,
              top: measured?.y ?? rect.top - origin.top,
              width: measured?.width ?? rect.width,
              height: measured?.height ?? rect.height,
              zIndex:
                floatIndex >= 0
                  ? 5 + 3 * floatIndex
                  : model.maximizedTabsetId
                    ? 3
                    : 1
            }
          : { display: "none" }
      }
    >
      <TabContent
        hiddenTabBehavior={getHiddenTabBehavior(tab)}
        isLazy={isTabContentLazy(tab)}
        renderTabContent={renderTabContent}
        tab={tab}
      />
    </View>
  );
}

export function NativeWorkspaceDragFeedback({
  point,
  preview,
  root
}: {
  point: DragPoint | undefined;
  preview: ReactNode;
  root: NativeLayoutElement | null;
}) {
  const { dragStore, model, styles, tabsetElements } =
    useWorkspaceContext("DragFeedback");
  const target = useDragState(dragStore, (state) => state.dropTarget);
  if (!root) return null;
  const origin = getNativeRect(root);
  const element =
    target &&
    ("edge" in target
      ? root
      : "index" in target
        ? tabsetElements.get(target.tabsetId)?.tabList
        : tabsetElements.get(target.tabsetId)?.panels);
  const bounds = element && getNativeRect(element);
  let indicator: ViewStyle | undefined;
  if (target && bounds) {
    const region =
      "edge" in target
        ? target.edge
        : "region" in target
          ? target.region
          : "center";
    const share =
      "edge" in target
        ? getWorkspaceEdgeShare(
            model,
            target.edge,
            dragStore.getState().dragSource,
            getWorkspaceDirection(root)
          )
        : 0.5;
    const width =
      region === "left" || region === "right"
        ? bounds.width * share
        : bounds.width;
    const height =
      region === "top" || region === "bottom"
        ? bounds.height * share
        : bounds.height;
    indicator = {
      position: "absolute",
      left:
        (region === "right" ? bounds.right - width : bounds.left) - origin.left,
      top:
        (region === "bottom" ? bounds.bottom - height : bounds.top) -
        origin.top,
      width,
      height,
      borderWidth: 2,
      zIndex: 10000
    };
  }
  return (
    <>
      {indicator && (
        <View
          pointerEvents="none"
          style={[indicator, styles?.dropIndicator]}
          testID="workspace-drop-indicator"
        />
      )}
      {point && preview !== null && (
        <View
          pointerEvents="none"
          style={[
            {
              position: "absolute",
              left: point.clientX - origin.left + 12,
              top: point.clientY - origin.top + 12,
              zIndex: 10001
            },
            styles?.dragPreview
          ]}
        >
          <NativeText>{preview}</NativeText>
        </View>
      )}
    </>
  );
}
