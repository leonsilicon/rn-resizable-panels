import type { Edit, SgNode, Transform } from "@codemod.com/jssg-types/main";
import type TSX from "@codemod.com/jssg-types/langs/tsx";

type Node = SgNode<TSX>;

const transform: Transform<TSX> = (source, { params }) => {
  const file = String(params.file);
  const name = file.split("/").at(-1);
  const root = source.root();
  const nodes = root.findAll({ rule: { pattern: "$_" } });
  const edits: Edit[] = [];
  function all(kind: string, filter: (node: Node) => boolean) {
    return nodes.filter((node) => node.kind() === kind && filter(node));
  }
  function one(
    kind: string,
    filter: (node: Node) => boolean,
    description: string
  ) {
    const found = all(kind, filter);
    if (found.length !== 1)
      throw new Error(
        `Workspace patch drift in ${file}: expected one ${description}, found ${found.length}`
      );
    return found[0];
  }
  function edit(kind: string, before: string, after: string, count = 1) {
    const found = all(kind, (node) => node.text() === before);
    if (found.length !== count)
      throw new Error(
        `Workspace patch drift in ${file}: expected ${count} ${before}, found ${found.length}`
      );
    found.forEach((node) => edits.push(node.replace(after)));
  }
  function lexical(prefix: string, text: string) {
    edits.push(
      one(
        "lexical_declaration",
        (node) => node.text().startsWith(prefix),
        prefix
      ).replace(text)
    );
  }
  function fn(name: string, text: string | ((before: string) => string)) {
    const node = one(
      "function_declaration",
      (node) => node.field("name")?.text() === name,
      name
    );
    edits.push(
      node.replace(typeof text === "function" ? text(node.text()) : text)
    );
  }
  function type(name: string, update: (before: string) => string) {
    const node = one(
      "type_alias_declaration",
      (node) => node.field("name")?.text() === name,
      name
    );
    edits.push(node.replace(update(node.text())));
  }
  function substitute(before: string, from: string, to: string) {
    if (!before.includes(from))
      throw new Error(`Workspace patch drift in ${file}: missing ${from}`);
    return before.replace(from, to);
  }
  function imports(code: string) {
    const first =
      all("import_statement", () => true)[0] ??
      root.children().find((node) => node.isNamed());
    if (!first) throw new Error(`Workspace patch drift in ${file}: no imports`);
    const start = first.range().start.index;
    edits.push({ startPos: start, endPos: start, insertedText: `${code}\n` });
  }
  function dropImports(...names: string[]) {
    for (const name of names) {
      edits.push(
        one(
          "import_statement",
          (node) =>
            node.text().endsWith(`/${name}";`) ||
            node.text().endsWith(`from "${name}";`),
          name
        ).replace("")
      );
    }
  }
  function removeEffect(match: string) {
    const node = one(
      "expression_statement",
      (node) => node.text().startsWith("use") && node.text().includes(match),
      match
    );
    edits.push(node.replace(""));
  }
  function nativeElementAlias() {
    imports(
      'import type { NativeLayoutElement as HTMLElement, NativeLayoutElement as HTMLDivElement } from "../../native/layout";'
    );
  }
  function replaceHost(
    name: string,
    guard: string,
    replacement: string,
    preserveProps = false
  ) {
    fn(name, (before) => {
      if (!before.includes(guard))
        throw new Error(`Workspace patch drift in ${file}: missing ${guard}`);
      if (preserveProps) return replacement;
      return `function ${name}() { return ${replacement}; }`;
    });
  }

  switch (name) {
    case "types.ts": {
      const original = one(
        "import_statement",
        (node) => node.text().endsWith('from "react";'),
        "React types"
      );
      edits.push(
        original.replace(`import type { ReactNode, Ref, RefCallback, RefObject } from "react";
import type { PressableProps, View } from "react-native";
import type { NativeStyle, NativeViewAttributes, NativeViewRef } from "../native/layout";
import type { NativeWorkspaceDragEvent, NativeWorkspaceDropData } from "../native/workspaceGestures";`)
      );
      type(
        "TabRenderProps",
        () => `type TabRenderProps = Omit<PressableProps, "style" | "children"> & {
  style?: NativeStyle;
  ref: RefCallback<View>;
};`
      );
      type(
        "PopoutWindow",
        () => `type PopoutWindow = {
  id: string;
  surface: RefObject<View | null>;
  close: () => void;
};`
      );
      edit(
        "generic_type",
        "HTMLAttributes<HTMLDivElement>",
        "NativeViewAttributes",
        2
      );
      edit(
        "union_type",
        '"children" | "defaultValue"',
        '"children" | "defaultValue" | "id"'
      );
      edit(
        "generic_type",
        "ButtonHTMLAttributes<HTMLButtonElement>",
        "PressableProps"
      );
      edit(
        "union_type",
        "Ref<HTMLDivElement | null> | undefined",
        "NativeViewRef"
      );
      edit(
        "union_type",
        "PointerEvent | ReactPointerEvent<Element>",
        "NativeWorkspaceDragEvent"
      );
      edit("type_identifier", "DataTransfer", "NativeWorkspaceDropData");
      type("ExternalDragOptions", (before) =>
        substitute(
          before,
          "  tab: TabNode<TabData>;\n};",
          "} & ({ tab: TabNode<TabData>; data?: never } | { data: NativeWorkspaceDropData; tab?: never });"
        )
      );
      const css = all(
        "type_identifier",
        (node) => node.text() === "CSSProperties"
      );
      if (css.length < 10)
        throw new Error("Expected Workspace CSS style types");
      css.forEach((node) => edits.push(node.replace("NativeStyle")));
      break;
    }
    case "Workspace.tsx": {
      nativeElementAlias();
      imports(`import { Text, View, StyleSheet, useWindowDimensions } from "react-native";
import { getNativeRect, useNativeLayoutRef } from "../../native/layout";
import { useNativeWorkspaceGestures } from "../../native/workspaceGestures";
import { NativeFloatingTabsets, NativeTabContentLayer, NativeWorkspaceDragFeedback } from "../../native/workspaceViews";`);
      dropImports(
        "react-dom",
        "useMergedRefs",
        "useExternalDrop",
        "useTabDrag",
        "useFloatingTabsetGesture",
        "TabContent",
        "FloatingTabsets",
        "DropIndicator",
        "DragPreview",
        "moveElement",
        "supportsMoveBefore",
        "subscribeToNothing",
        "measureTabListOverflow"
      );
      imports(
        'import type { TabListOverflowState } from "../../native/workspaceLayout";'
      );
      lexical("const VISUALLY_HIDDEN", "");
      lexical(
        "const rootElementRef",
        `const { elementRef: rootElementRef, ref: rootViewRef, onLayout: onRootLayout } = useNativeLayoutRef(elementRefProp, style);
  const [, refreshContentLayout] = useState(0);
  const invalidateContentLayout = useCallback(() => refreshContentLayout((v) => v + 1), []);
  const { elementRef: layoutRef, ref: layoutViewRef, onLayout: onWorkspaceLayout } = useNativeLayoutRef();`
      );
      lexical("const layoutRef = useRef", "");
      lexical(
        "const [rootElement, setRootElement]",
        "const rootElement = rootElementRef.current;"
      );
      lexical("const mergedRef", "");
      lexical("const ownerDocument = ", "");
      const doc = one(
        "if_statement",
        (node) => node.text().startsWith("if (!host.element && ownerDocument)"),
        "owner-document host creation"
      );
      edits.push(doc.replace(""));
      edit("array", "[id, ownerDocument, tabHosts]", "[id, tabHosts]");
      lexical("const tabHostParkingRef", "");
      lexical("const parkTabHost", "");
      removeEffect('rootElement.addEventListener("pointerdown", clear, true)');
      const hostRemove = one(
        "expression_statement",
        (node) => node.text() === "host.element?.remove();",
        "host cleanup"
      );
      edits.push(hostRemove.replace(""));
      edit("array_pattern", "[tabId, host]", "[tabId]");
      lexical("const isHydrating", "");
      lexical("const shouldServerRenderTabContent", "");
      lexical(
        "const [unitsReference",
        `const { width: viewportWidth, height: viewportHeight, fontScale } = useWindowDimensions();
  const unitsReference = useMemo(() => rootElement ? { element: rootElement } : null,
    [rootElement, viewportWidth, viewportHeight, fontScale]);`
      );
      removeEffect('ownerWindow?.addEventListener("resize", update)');
      lexical("const startFloatingGesture", "");
      lexical("const areNewTabDropsDisabled", "");
      const rect = one(
        "lexical_declaration",
        (node) => node.text().startsWith("const rect = tabsetElements"),
        "tear-off rect"
      );
      edits.push(
        rect.replace(`const sourceHost = tabsetElements.get(sourceNode.tabset.id)?.tabset;
      const rect = sourceHost ? getNativeRect(sourceHost) : undefined;`)
      );
      lexical(
        "const {\n    dragSource,\n    isCopy,",
        `const {
    dragSource, floatingPreview, isCopy, isTearOff, newTabPreview, previewPoint,
    responder, startExternalDrag, startFloatingGesture, startTabDrag, startTabsetDrag
  } = useNativeWorkspaceGestures({
    canCopy, canTearOff, disabled, dragGroup, dragStore,
    getAcceptExternalDrop: () => acceptExternalDrop as AcceptExternalDrop | undefined,
    getDragNode, getFloatingMinimumSize, getDragSourceInfo, getLayoutElement: () => layoutRef.current,
    getModel, getRootElement, isDropDisabled, isExternalDropDisabled, isNewTabDropDisabled,
    onDrop, onNewTabDrop: handleNewTabDrop, onTearOff: handleTearOff,
    onTransferIn: handleTransferIn, onTransferOut: handleTransferOut,
    tabsetElements, updateModel, workspaceId: id
  });`
      );
      lexical("const getAcceptExternalDrop", "");
      lexical("const isExternalDragOver", "");
      const ctx = one(
        "lexical_declaration",
        (node) =>
          node
            .text()
            .startsWith("const context = useMemo<WorkspaceContextType>"),
        "Workspace context memo"
      );
      let context = ctx.text();
      for (const line of [
        "isHydrating",
        "parkTabHost",
        "shouldServerRenderTabContent"
      ]) {
        context = context.replaceAll(`      ${line},\n`, "");
      }
      edits.push(
        ctx.replace(
          context.replaceAll(
            "      isTabContentLazy,",
            "      isTabContentLazy,\n      invalidateContentLayout,"
          )
        )
      );
      removeEffect('toggleAttribute("inert"');
      lexical(
        "const maximizedOverlay",
        `const maximizedOverlay = maximizedTabset && (
    <View style={[StyleSheet.absoluteFill, { zIndex: 2 }]}>
      <TabsetSlot isMaximizedOverlay tabset={maximizedTabset} />
    </View>
  );`
      );
      lexical("const floatingLayer", "");
      lexical(
        "const portals",
        `const tabContent = Array.from(modelIndex.tabsById.values(), (tab) => (
    <NativeTabContentLayer key={tab.id} root={rootElement} tab={tab} />
  ));`
      );
      const drag = one(
        "if_statement",
        (node) => node.text().startsWith("if (newTabPreview) {"),
        "drag preview resolution"
      );
      edits.push(
        drag.replace(`if (newTabPreview) {
    dragTab = newTabPreview.tab;
  } else {
    if (dragSource?.type === "tab") dragTab = modelIndex.tabsById.get(dragSource.tabId);
    if (dragSource?.type === "tabset") dragTabset = modelIndex.tabsetsById.get(dragSource.tabsetId);
  }`)
      );
      const render = one(
        "jsx_element",
        (node) => node.text().startsWith("<ParentWorkspaceContext.Provider"),
        "Workspace providers"
      );
      edits.push(
        render.replace(`<ParentWorkspaceContext.Provider value={parentWorkspace}>
      <WorkspaceStoreContext.Provider value={store}>
        <WorkspaceContext.Provider value={context}>
          <View
            {...rest}
            {...responder}
            collapsable={false}
            testID={rest.testID ?? getTestId(rest, idProp)}
            nativeID={id}
            ref={rootViewRef}
            onLayout={(event) => {
              onRootLayout(event);
              invalidateContentLayout();
              rest.onLayout?.(event);
            }}
            style={[{ position: "relative", flex: 1, overflow: "hidden" }, style]}
          >
            <View
              collapsable={false}
              ref={layoutViewRef}
              onLayout={(event) => { onWorkspaceLayout(event); invalidateContentLayout(); }}
              pointerEvents={maximizedTabset ? "none" : "box-none"}
              accessibilityElementsHidden={!!maximizedTabset}
              importantForAccessibility={maximizedTabset ? "no-hide-descendants" : "auto"}
              style={{ flex: 1 }}
            >
              {layout}
            </View>
            {maximizedOverlay}
            {model.floating && <NativeFloatingTabsets floating={model.floating} preview={floatingPreview} />}
            {tabContent}
            <Text accessibilityLiveRegion="polite" style={{ position: "absolute", opacity: 0 }}>
              {keyboardMoveAnnouncement}
            </Text>
            <NativeWorkspaceDragFeedback root={rootElement} point={previewPoint} preview={dragPreview} />
          </View>
        </WorkspaceContext.Provider>
      </WorkspaceStoreContext.Provider>
    </ParentWorkspaceContext.Provider>`)
      );
      edit(
        "shorthand_property_identifier_pattern",
        "className",
        "className: _className"
      );
      edit(
        "object_assignment_pattern",
        "serverRenderTabContent = false",
        "serverRenderTabContent: _serverRenderTabContent"
      );
      edit(
        "shorthand_property_identifier_pattern",
        "isKeyboardMoving",
        "isKeyboardMoving: _isKeyboardMoving"
      );
      break;
    }
    case "WorkspaceContext.ts":
      nativeElementAlias();
      imports(
        'import type { GestureResponderEvent } from "react-native";\nimport type { TabListOverflowState } from "../../native/workspaceLayout";'
      );
      dropImports("measureTabListOverflow");
      type("WorkspaceContextType", (before) =>
        before
          .replaceAll("ReactPointerEvent<HTMLElement>", "GestureResponderEvent")
          .replace(
            "  isHydrating: boolean;",
            "  invalidateContentLayout: () => void;"
          )
          .replace(/  parkTabHost: [^\n]+\n/, "")
          .replace(/  shouldServerRenderTabContent: [^\n]+\n/, "")
      );
      break;
    case "TabsetContext.ts":
      nativeElementAlias();
      type("TabsetContextType", (before) =>
        substitute(
          before,
          "  setHeaderElement",
          "  setTabElement: (id: string, element: HTMLElement | null) => void;\n  setHeaderElement"
        )
      );
      break;
    case "TabListContext.ts": {
      const context = one(
        "object_type",
        (node) => node.text().includes("isOverflowing: boolean;"),
        "tab list measurement context"
      );
      edits.push(
        context.replace(
          context
            .text()
            .replace(
              "  orientation: Orientation;",
              "  orientation: Orientation;\n  report?: () => void;"
            )
        )
      );
      break;
    }
    case "createTabsetElementRegistry.ts":
      nativeElementAlias();
      type("TabsetElements", (before) =>
        substitute(
          before,
          "  panels:",
          `  header: HTMLElement | null;
  tabs: Map<string, HTMLElement>;
  tabPlacement: "left" | "right" | "top" | "bottom";
  tabScrollOffset: number;
  tabListOverflowing: boolean;
  panels:`
        )
      );
      break;
    case "Tab.tsx":
      all("import_statement", () => true).forEach((node, index) =>
        edits.push(
          node.replace(
            index === 0
              ? 'import { NativeTab } from "../../native/workspaceViews";\nimport type { TabNode } from "../types";'
              : ""
          )
        )
      );
      replaceHost(
        "TabComponent",
        "const props: TabRenderProps",
        "function TabComponent({ tab }: { tab: TabNode }) { return <NativeTab tab={tab} />; }",
        true
      );
      break;
    case "TabsetView.tsx":
      all("import_statement", () => true).forEach((node, index) =>
        edits.push(
          node.replace(
            index === 0
              ? 'import { NativeTabsetView } from "../../native/workspaceViews";'
              : ""
          )
        )
      );
      replaceHost(
        "TabsetViewComponent",
        "isTabsetDragStart",
        "<NativeTabsetView />"
      );
      break;
    case "TabsetSlot.tsx": {
      nativeElementAlias();
      imports(`import { createNativeLayoutObserver, getNativeRect } from "../../native/layout";
import { getHostSize, getNativeChromeSize } from "../../native/workspaceLayout";`);
      dropImports("measureChromeSize", "measureCollapsedSize");
      lexical(
        "const [headerElement, setHeaderElement]",
        "const [headerElement, setHeaderElementState] = useState<HTMLElement | null>(null);"
      );
      lexical(
        "const [elements]",
        `const [elements] = useState<TabsetElements>(() => ({
    header: null, panels: null, tabList: null, tabset: null, tabs: new Map(), tabPlacement, tabScrollOffset: 0, tabListOverflowing: false
  }));
  elements.tabPlacement = tabPlacement;
  const setHeaderElement = useCallback((element: HTMLElement | null) => {
    elements.header = element;
    setHeaderElementState(element);
  }, [elements]);
  const setTabElement = useCallback((id: string, element: HTMLElement | null) => {
    if (element) elements.tabs.set(id, element);
    else elements.tabs.delete(id);
  }, [elements]);`
      );
      edit(
        "call_expression",
        "panelsElement.getBoundingClientRect()",
        "getNativeRect(panelsElement)"
      );
      const chrome = one(
        "call_expression",
        (node) => node.text().startsWith("measureChromeSize("),
        "chrome measure"
      );
      edits.push(
        chrome.replace("getNativeChromeSize(tabsetElement, panelsElement)")
      );
      const collapsed = one(
        "call_expression",
        (node) => node.text().startsWith("measureCollapsedSize("),
        "collapsed measure"
      );
      edits.push(
        collapsed.replace(
          `getHostSize(headerElement, tabPlacement === "left" || tabPlacement === "right" ? "horizontal" : "vertical")`
        )
      );
      lexical(
        "const ResizeObserver =",
        "const ResizeObserver = createNativeLayoutObserver;"
      );
      edit(
        "new_expression",
        "new ResizeObserver(measure)",
        "ResizeObserver(measure)"
      );
      const context = one(
        "lexical_declaration",
        (node) =>
          node.text().startsWith("const context = useMemo<TabsetContextType>"),
        "tabset context"
      );
      edits.push(
        context.replace(
          context
            .text()
            .replaceAll(
              "      setTabListElement,",
              "      setTabElement,\n      setTabListElement,"
            )
        )
      );
      break;
    }
    case "TabContent.tsx": {
      imports('import { View } from "react-native";');
      const host = one(
        "jsx_element",
        (node) => node.text().startsWith("<div"),
        "tab content element"
      );
      edits.push(
        host.replace(`<View nativeID={panelId}
      aria-labelledby={tabElementId}
      style={[{ flex: 1 }, resolveElementValue(styles?.tabContent, getArgs)]}
    >
      <ParentTabsetContext.Provider value={getTabsetHandle(tabset.id)}>
        <ParentTabContext.Provider value={getTabHandle(tab.id)}>
          {content}
        </ParentTabContext.Provider>
      </ParentTabsetContext.Provider>
    </View>`)
      );
      break;
    }
    case "SplitView.tsx": {
      nativeElementAlias();
      imports(`import { StyleSheet } from "react-native";
import { getRegisteredAxis } from "../../global/mutable-state/axes";
import { createNativeLayoutObserver } from "../../native/layout";
import { getHostSize } from "../../native/workspaceLayout";`);
      dropImports("isHTMLElement");
      lexical(
        "const getGroupSize",
        "const getGroupSize = () => getHostSize(groupElementRef.current, split.orientation);"
      );
      const measure = one(
        "expression_statement",
        (node) =>
          node.text().startsWith("useIsomorphicLayoutEffect") &&
          node.text().includes("MutationObserver"),
        "split separator observer"
      );
      edits.push(
        measure.replace(`useIsomorphicLayoutEffect(() => {
    if (!groupElement) return;
    const measure = () => {
      const axis = getRegisteredAxis(groupId);
      if (!axis) return;
      const horizontal = split.orientation === "horizontal";
      const flat = StyleSheet.flatten(style);
      const gap = (horizontal ? flat?.columnGap : flat?.rowGap) ?? flat?.gap;
      const gapSize = typeof gap === "number" ? gap : typeof gap === "string"
        ? getGroupSize() * Number.parseFloat(gap) / 100 : 0;
      const size = axis.separators.reduce((value, separator) => value + getHostSize(separator.element, split.orientation), 0);
      reportSeparatorsSize(split.id, size + gapSize * Math.max(0, axis.items.length + axis.separators.length - 1));
    };
    const observer = createNativeLayoutObserver(measure);
    observer.observe(groupElement);
    getRegisteredAxis(groupId)?.separators.forEach((separator) => observer.observe(separator.element));
    measure();
    return () => observer.disconnect();
  }, [groupElement, groupId, childIds, renderSeparator, reportSeparatorsSize, split.orientation, styleKey]);`)
      );
      edit("jsx_attribute", "style={style}", "style={[{ flex: 1 }, style]}");
      const separator = one(
        "jsx_self_closing_element",
        (node) => node.text() === "<Separator />",
        "default split separator"
      );
      edits.push(
        separator.replace(
          '<Separator style={split.orientation === "horizontal" ? { width: 8 } : { height: 8 }} />'
        )
      );
      break;
    }
    case "TabCloseButton.tsx":
    case "TabsetCollapseButton.tsx":
    case "TabsetMaximizeButton.tsx": {
      imports(`import { Pressable } from "react-native";
import { NativeText } from "../../native/workspaceViews";`);
      const button = one(
        "jsx_element",
        (node) => node.text().startsWith("<button"),
        "Workspace button host"
      );
      const nativeButton = button
        .text()
        .replace("<button", '<Pressable accessibilityRole="button"')
        .replace("</button>", "</Pressable>")
        .replace('      type="button"\n', "")
        .replace("      tabIndex={-1}\n", "")
        .replace("      className={resolved.className}\n", "")
        .replace(
          "      title={resolved.title}\n",
          "      accessibilityHint={resolved.title}\n"
        )
        .replaceAll("aria-label=", "accessibilityLabel=")
        .replaceAll("aria-controls=", "aria-controls=")
        .replaceAll("onClick", "onPress")
        .replace(
          "{resolved.children}",
          "<NativeText>{resolved.children}</NativeText>"
        );
      edits.push(button.replace(nativeButton));
      edit("shorthand_property_identifier_pattern", "onClick", "onPress");
      break;
    }
    case "TabsetDragHandle.tsx": {
      imports(`import { View } from "react-native";
import { NativeText } from "../../native/workspaceViews";
import { WorkspaceContext } from "../contexts/WorkspaceContext";`);
      lexical(
        "const isDragDisabled",
        `const workspace = useContext(WorkspaceContext);
  const isDragDisabled = tabsetState?.isDragDisabled ?? true;`
      );
      const host = one(
        "jsx_element",
        (node) => node.text().startsWith("<div"),
        "tabset drag handle"
      );
      edits.push(
        host.replace(`<View
      {...rest}
      accessibilityHint={resolved.title}
      accessibilityLabel={rest.accessibilityLabel ?? "Move tabset"}
      accessibilityState={{ disabled: isDragDisabled }}
      style={resolved.style}
      onTouchStart={(event) => {
        rest.onTouchStart?.(event);
        if (event.defaultPrevented || !parentTabset || !workspace || isDragDisabled) return;
        if (parentTabset.isFloating()) workspace.startFloatingGesture(parentTabset.id, "move", event);
        else workspace.startTabsetDrag(parentTabset.id, event);
      }}
    >
      <NativeText>{resolved.children}</NativeText>
    </View>`)
      );
      break;
    }
    case "useFloatingTabsetGesture.ts":
      for (const node of all(
        "import_statement",
        (node) => !node.text().includes("FloatingTabsetRect, MinimumSize")
      ))
        edits.push(node.replace(""));
      for (const kind of ["function_declaration"] as const) {
        for (const name of ["getGestureFields", "getFloatingTabsetElement"])
          fn(name, "");
        const hook = one(
          "export_statement",
          (node) =>
            node.text().startsWith("export function useFloatingTabsetGesture"),
          "browser floating gesture listener"
        );
        edits.push(hook.replace(""));
        const resize = one(
          kind,
          (node) => node.field("name")?.text() === "resize",
          "portable floating resize calculation"
        );
        edits.push(
          resize.replace(
            "export " +
              resize
                .text()
                .replace("function resize(", "function resizeFloatingRect(")
          )
        );
      }
      lexical("const GESTURE_THRESHOLD", "");
      lexical("const STYLE_PROPERTIES", "");
      break;
    case "useKeyboardMove.ts":
      nativeElementAlias();
      removeEffect('rootElement.addEventListener("pointerdown", cancel, true)');
      removeEffect(
        "rootElement.ownerDocument.defaultView ?? rootElement.ownerDocument"
      );
      break;
    case "isRightToLeft.ts":
      const first = root.children().find((node) => node.isNamed());
      if (!first) throw new Error("Missing Workspace direction source");
      const start = first.range().start.index;
      edits.push({
        startPos: start,
        endPos: start,
        insertedText:
          'import { getWorkspaceDirection } from "../../native/workspaceLayout";\n'
      });
      fn(
        "isRightToLeft",
        "function isRightToLeft(element: Parameters<typeof getWorkspaceDirection>[0]) { return getWorkspaceDirection(element); }"
      );
      break;
    case "createId.ts":
      imports(
        'import { getNativeWorkspaceIdBytes } from "../../native/workspaceLayout";'
      );
      edit(
        "call_expression",
        "crypto.getRandomValues(new Uint8Array(16))",
        "getNativeWorkspaceIdBytes()"
      );
      break;
    case "getDropRegion.ts":
      imports(
        'import type { NativeRect as DOMRect } from "../../native/layout";'
      );
      break;
    case "getHiddenTabIds.ts":
      dropImports("measureTabListOverflow");
      imports(
        'import type { TabListOverflowState } from "../../native/workspaceLayout";'
      );
      break;
    case "getDefaultFloatingRect.ts":
      nativeElementAlias();
      imports(`import { getNativeRect } from "../../native/layout";
import { getHostSize, getNativeCollapsed } from "../../native/workspaceLayout";`);
      edit(
        "member_expression",
        "layoutElement.offsetWidth",
        'getHostSize(layoutElement, "horizontal")'
      );
      edit(
        "member_expression",
        "layoutElement.offsetHeight",
        'getHostSize(layoutElement, "vertical")'
      );
      edit(
        "call_expression",
        "layoutElement.getBoundingClientRect()",
        "getNativeRect(layoutElement)"
      );
      edit(
        "call_expression",
        "tabsetElement.getBoundingClientRect()",
        "getNativeRect(tabsetElement)"
      );
      edit(
        "call_expression",
        'tabsetElement.hasAttribute("data-tabset-collapsed")',
        "getNativeCollapsed(tabsetElement)"
      );
      break;
    case "measureSplitSizes.ts":
      nativeElementAlias();
      imports(
        'import { getRegisteredAxis } from "../../global/mutable-state/axes";'
      );
      lexical(
        "const element =",
        "const axisId = `${workspaceId}-${splitId}`;\n  const element = getRegisteredAxis(axisId)?.element;"
      );
      edit(
        "call_expression",
        "getSplitAxisSize(element.id)",
        "getSplitAxisSize(axisId)"
      );
      break;
    case "measureAddedTabsetSize.ts": {
      nativeElementAlias();
      imports(
        'import { getRegisteredAxis } from "../../global/mutable-state/axes";\nimport { getNativeRect } from "../../native/layout";'
      );
      const branch = one(
        "if_statement",
        (node) =>
          node
            .text()
            .startsWith("if (model.maximizedTabsetId === destination.id)"),
        "native split host lookup"
      );
      edits.push(
        branch.replace(`splitElement = parent?.orientation === orientation
      ? getRegisteredAxis(\x60\x24{workspaceId}-\x24{parent.id}\x60)?.element
      : getTabsetElement(destination.id);
    if (parent?.orientation === orientation) groupId = \x60\x24{workspaceId}-\x24{parent.id}\x60;`)
      );
      lexical(
        "let splitElement",
        "let splitElement: HTMLElement | null | undefined;\n  let groupId: string | undefined;"
      );
      lexical(
        "const groupId =",
        'if (splitElement === layoutElement && root.type === "split") groupId = `${workspaceId}-${root.id}`;'
      );
      edit(
        "call_expression",
        "splitElement.getBoundingClientRect()",
        "getNativeRect(splitElement)"
      );
      fn("findAncestorSplitElement", "");
      break;
    }
    case "resolveStatefulProps.ts":
      imports('import type { NativeStyle } from "../../native/layout";');
      edit(
        "import_statement",
        'import type { CSSProperties, ReactNode } from "react";',
        'import type { ReactNode } from "react";'
      );
      edit("type_identifier", "CSSProperties", "NativeStyle");
      break;
    case "sizeToPixels.ts":
      nativeElementAlias();
      break;
    case "usePopoutWindows.tsx": {
      dropImports("react-dom", "copyStyleSheets", "getPopupPosition");
      imports(`import type { View } from "react-native";
import { NativePopoutSurface } from "../../native/workspacePopout";`);
      type("Entry", (before) =>
        before.replace(
          "openedAt: { screenX: number; screenY: number };",
          "rect: PopoutWindowRect;"
        )
      );
      const stop = one(
        "if_statement",
        (node) => node.text().startsWith("if (!entry.popout.window.closed)"),
        "browser window close"
      );
      edits.push(stop.replace(""));
      lexical(
        "const getState",
        `const getState = useCallback(
    () => Array.from(entriesRef.current.values(), (entry) => ({
      model: entry.props.workspaceRef.current?.getModel() ?? entry.model,
      rect: entry.rect
    })),
    []
  );`
      );
      const lifecycle = one(
        "expression_statement",
        (node) =>
          node.text().startsWith("useEffect(") &&
          node.text().includes("window.addEventListener"),
        "browser popout lifecycle"
      );
      edits.push(
        lifecycle.replace(
          lifecycle
            .text()
            .replace(
              '    window.addEventListener("pagehide", reportAndCloseAll);\n',
              ""
            )
            .replace(
              '      window.removeEventListener("pagehide", reportAndCloseAll);\n',
              ""
            )
        )
      );
      lexical("const { height, screenX, screenY, width } = rect", "");
      lexical("const popup = ", "");
      const blocked = one(
        "if_statement",
        (node) => node.text().startsWith("if (!popup)"),
        "browser popup blocked"
      );
      edits.push(blocked.replace(""));
      lexical("const { copyStyles", "const { onOpen } = optionsRef.current;");
      lexical("const stopCopyingStyles", "");
      lexical("const container", "");
      const append = one(
        "expression_statement",
        (node) => node.text().includes("popup.document.body.append"),
        "browser popup mounting"
      );
      edits.push(append.replace(""));
      const entry = one(
        "lexical_declaration",
        (node) => node.text().startsWith("const entry: Entry"),
        "popout entry"
      );
      edits.push(
        entry.replace(
          entry
            .text()
            .replace(
              /dispose: \(\) => \{[\s\S]*?\n        \},/,
              "dispose: () => {},"
            )
            .replace(/openedAt: \{[\s\S]*?\n        \},/, "rect: { ...rect },")
            .replace(
              "popout: { container, id: `popout-${nextPopoutId++}`, window: popup },",
              'popout: { id: `popout-${nextPopoutId++}`, surface: { current: null } as RefObject<View | null>, close: () => close(entry, "user") },'
            )
        )
      );
      lexical("const onPageHide", "");
      const bind = one(
        "expression_statement",
        (node) =>
          node
            .text()
            .includes('popup.addEventListener("pagehide", onPageHide)'),
        "browser popout listener"
      );
      edits.push(bind.replace(""));
      const render = one(
        "pair",
        (node) => node.text().startsWith("render: (renderWorkspace)"),
        "popout render"
      );
      edits.push(
        render.replace(`render: (renderWorkspace) =>
        entries.map(({ popout, props, rect }) => (
          <NativePopoutSurface key={popout.id} popout={popout} rect={rect}>
            {renderWorkspace(props, popout)}
          </NativePopoutSurface>
        ))`)
      );
      break;
    }
    default:
      throw new Error(`Unexpected Workspace patch target: ${file}`);
  }
  return root.commitEdits(edits);
};

export default transform;
