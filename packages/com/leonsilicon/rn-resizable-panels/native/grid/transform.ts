import type { Edit, SgNode, Transform } from "@codemod.com/jssg-types/main";
import type TSX from "@codemod.com/jssg-types/langs/tsx";

type Node = SgNode<TSX>;

const transform: Transform<TSX> = (source, { params }) => {
  const file = String(params.file);
  const root = source.root();
  const nodes = root.findAll({ rule: { pattern: "$_" } });
  const edits: Edit[] = [];

  function matching(kind: string, matches: (node: Node) => boolean) {
    return nodes.filter((node) => node.kind() === kind && matches(node));
  }

  function one(
    kind: string,
    matches: (node: Node) => boolean,
    description: string
  ) {
    const found = matching(kind, matches);
    if (found.length !== 1) {
      throw new Error(
        `Grid patch drift in ${file}: expected one ${description}, found ${found.length}`
      );
    }
    return found[0];
  }

  function replace(kind: string, before: string, after: string) {
    edits.push(
      one(kind, (node) => node.text() === before, before).replace(after)
    );
  }

  function replaceStatement(prefix: string, after: string) {
    edits.push(
      one(
        "lexical_declaration",
        (node) => node.text().startsWith(prefix),
        prefix
      ).replace(after)
    );
  }

  function addImports(imports: string) {
    const [first] = matching(
      "import_statement",
      (node) => !file.endsWith("/Cell.tsx") || node.text().endsWith('/useId";')
    );
    if (!first) throw new Error(`Grid patch drift in ${file}: missing imports`);
    const start = first.range().start.index;
    edits.push({
      startPos: start,
      endPos: start,
      insertedText: `${imports}\n`
    });
  }

  function dropImports(...names: string[]) {
    for (const name of names) {
      edits.push(
        one(
          "import_statement",
          (node) => node.text().endsWith(`/${name}";`),
          name
        ).replace("")
      );
    }
  }

  if (file === "lib/grid/types.ts") {
    const fromReact = one(
      "import_statement",
      (node) => node.text().endsWith('from "react";'),
      "React types import"
    );
    edits.push(
      fromReact.replace(`import type { ReactNode, Ref } from "react";
import type { LayoutChangeEvent } from "react-native";
import type { NativeLayoutElement, NativeStyle, NativeViewAttributes, NativeViewRef } from "../native/layout";`)
    );
    for (const [before, after, count] of [
      ["HTMLAttributes<HTMLDivElement>", 'Omit<NativeViewAttributes, "id">', 2],
      ["Ref<HTMLDivElement | null> | undefined", "NativeViewRef", 2],
      ["Ref<HTMLDivElement> | undefined", "NativeViewRef", 1],
      ["CSSProperties | undefined", "NativeStyle", 3]
    ] as const) {
      const found = nodes.filter((node) => node.text() === before);
      if (found.length !== count)
        throw new Error(
          `Grid patch drift in ${file}: expected ${count} ${before}, found ${found.length}`
        );
      found.forEach((node) => edits.push(node.replace(after)));
    }
    replace("type_identifier", "HTMLElement", "NativeLayoutElement");
    const context = one(
      "object_type",
      (node) => node.text().includes("getDisableCursor: () => boolean;"),
      "Grid context"
    );
    const end = context.range().start.index + 1;
    edits.push({
      startPos: end,
      endPos: end,
      insertedText: "\n  onGridlineLayout: (event: LayoutChangeEvent) => void;"
    });
  } else if (file.endsWith("/Cell.tsx")) {
    dropImports("useMergedRefs", "gridPlacement");
    replace("import_statement", 'import { useRef } from "react";', "");
    addImports(`import { View } from "react-native";
import { useNativeLayoutRef } from "../../native/layout";
import { useNativeCellStyle } from "../../native/gridLayout";`);
    replace(
      "shorthand_property_identifier_pattern",
      "className",
      "className: _className"
    );
    replace("object_pattern", "{ gutters, registerCell }", "{ registerCell }");
    replaceStatement(
      "const elementRef = ",
      `const { elementRef, ref, onLayout } = useNativeLayoutRef(elementRefProp, style);
  const placement = useNativeCellStyle(column, columnSpan, row, rowSpan);`
    );
    replaceStatement("const mergedRef = ", "");
    const element = one(
      "jsx_element",
      (node) => node.text().startsWith("<div"),
      "Cell DOM element"
    );
    edits.push(
      element.replace(`<View
      {...rest}
      collapsable={false}
      nativeID={id}
      testID={rest.testID ?? getTestId(rest, idProp)}
      ref={ref}
      onLayout={(event) => {
        onLayout(event);
        rest.onLayout?.(event);
      }}
      style={[style, { minHeight: 0, minWidth: 0 }, placement]}
    >
      {children}
    </View>`)
    );
  } else if (file.endsWith("/Gridline.tsx")) {
    const imports = one(
      "import_statement",
      (node) => node.text().endsWith('from "../utils/gridPlacement";'),
      "grid placement import"
    );
    edits.push(
      imports.replace(`import { isValidGridlineIndex } from "../utils/gridPlacement";
import { useNativeGridlineStyle } from "../../native/gridLayout";`)
    );
    dropImports("getCrossAxis");
    const context = one(
      "object_pattern",
      (node) =>
        node.text().includes("getDisableCursor,") &&
        node.text().includes("trackCounts,"),
      "Gridline context binding"
    );
    edits.push(
      context.replace(context.text().replace("gutters,", "onGridlineLayout,"))
    );
    replaceStatement("const crossAxis = ", "");
    replaceStatement("const crossCount = ", "");
    replaceStatement(
      "const gutterPlacement = ",
      "const placement = useNativeGridlineStyle(axis, index, crossStart, crossSpan);"
    );
    replaceStatement("const crossPlacement = ", "");
    replace(
      "jsx_attribute",
      "axisId={axisId}",
      'attributes={{ accessibilityLabel: axis === "column" ? "Resize columns" : "Resize rows", onLayout: onGridlineLayout }}\n      axisId={axisId}'
    );
    const requiredStyle = one(
      "jsx_attribute",
      (node) => node.text().startsWith("requiredStyle="),
      "gridline geometry"
    );
    edits.push(requiredStyle.replace("requiredStyle={placement}"));
  } else if (file.endsWith("/Grid.tsx")) {
    dropImports("useMergedRefs", "getInitialTrackSizes", "getClientScale");
    addImports(`import { StyleSheet, View } from "react-native";
import { useNativeLayoutRef, getNativeLayout, invalidateNativeLayout } from "../../native/layout";
import { useNativeResizeResponder } from "../../native/resizeResponder";
import { NativeGridGeometryContext } from "../../native/gridLayout";
import { syncAxisStateToCurrentSize } from "../../global/utils/syncAxisStateToCurrentSize";
import { startAxisChangeBatch, endAxisChangeBatch, updateMountedAxis } from "../../global/mutable-state/axes";`);
    replace(
      "shorthand_property_identifier_pattern",
      "className",
      "className: _className"
    );
    replaceStatement(
      "const elementRef = ",
      `const { elementRef, ref, onLayout } = useNativeLayoutRef(elementRefProp, style);
  const resizeHandlers = useNativeResizeResponder(resizeAxisIds, elementRef, rest);`
    );
    replaceStatement("const mergedRef = ", "");
    const gutterDeclaration = one(
      "lexical_declaration",
      (node) => node.text().startsWith("const gutters = "),
      "gutter presence"
    );
    edits.push(
      gutterDeclaration.replace(`${gutterDeclaration.text()}
  const [geometryRevision, updateGeometry] = useForceUpdate();
  const gutterSizesRef = useRef<Record<GridAxis, number[]>>({ column: [], row: [] });
  const refreshGutters = useStableCallback(() => {
    const gutterSizes: Record<GridAxis, number[]> = { column: [], row: [] };
    for (const [separator, placement] of inMemoryValuesRef.current.separators) {
      const { axis, index } = placement;
      if (!isValidGridlineIndex(index, getTracks(axis).length)) continue;
      const layout = getNativeLayout(separator.element);
      const size = (axis === "column" ? layout?.width : layout?.height) ?? 0;
      gutterSizes[axis][index] = Math.max(gutterSizes[axis][index] ?? 0, size);
    }
    if (JSON.stringify(gutterSizes) === JSON.stringify(gutterSizesRef.current)) return;
    gutterSizesRef.current = gutterSizes;
    updateGeometry();
    startAxisChangeBatch();
    try {
      for (const axis of registeredAxesRef.current) {
        const axisState = getMountedAxisState(axis.id);
        if (!axisState) continue;
        const synced = syncAxisStateToCurrentSize({ axis, axisState });
        if (synced?.changed) updateMountedAxis(axis, synced.state);
      }
    } finally {
      endAxisChangeBatch();
    }
  });`)
    );
    const context = one(
      "pair",
      (node) => node.text().startsWith("gutters: {"),
      "Grid context gutters"
    );
    edits.push(
      context.replace(
        "onGridlineLayout: refreshGutters,\n      " + context.text()
      )
    );
    const dependencies = one(
      "array",
      (node) => node.text().startsWith("[\n      columnTracks.length,"),
      "Grid context memo dependencies"
    );
    edits.push(
      dependencies.replace(
        dependencies
          .text()
          .replace("registerCell,", "refreshGutters,\n      registerCell,")
      )
    );
    replaceStatement(
      "const getGutterSizes = ",
      "const getGutterSizes = () => gutterSizesRef.current[axis];"
    );
    const areaSize = one(
      "pair",
      (node) => node.text().startsWith("getAxisSize: "),
      "grid resize hit region axis size"
    );
    edits.push(areaSize.replace("getAxisSize: () => measure().availableSize"));
    const cellIds = matching(
      "member_expression",
      (node) => node.text() === "cell.element.id"
    );
    if (cellIds.length !== 2)
      throw new Error("Expected two Grid aria cell ids");
    cellIds.forEach((node) => edits.push(node.replace("cell.id")));
    replaceStatement(
      "const readTemplate = ",
      `const readTemplate = () =>
    AXES.map((axis) => {
      const state = getMountedAxisState(getResizeAxisId(axis));
      return JSON.stringify(getTracks(axis).map((track) => state?.layout[track.id] ?? 1));
    }).join("|");`
    );
    replaceStatement(
      "const [gridTemplateColumns, gridTemplateRows]",
      `const geometry = useMemo(() => {
    const [columnWeights, rowWeights] = template.split("|").map((weights) => JSON.parse(weights) as number[]);
    const element = elementRef.current;
    return {
      column: measureGridAxis({ axis: "column", element, getGutterSizes: () => gutterSizesRef.current.column, hasGutters: gutters.column, weights: columnWeights }),
      row: measureGridAxis({ axis: "row", element, getGutterSizes: () => gutterSizesRef.current.row, hasGutters: gutters.row, weights: rowWeights })
    };
  }, [elementRef, geometryRevision, gutters.column, gutters.row, style, template]);
  useIsomorphicLayoutEffect(refreshGutters, [cellOrSeparatorChangeSigil, refreshGutters]);
  const flat = StyleSheet.flatten(style);
  const boxStyle = [
    flat?.gap, flat?.columnGap, flat?.rowGap,
    flat?.padding, flat?.paddingHorizontal, flat?.paddingVertical,
    flat?.paddingLeft, flat?.paddingTop, flat?.paddingRight, flat?.paddingBottom,
    flat?.borderWidth, flat?.borderLeftWidth, flat?.borderTopWidth, flat?.borderRightWidth, flat?.borderBottomWidth
  ].join("|");
  useIsomorphicLayoutEffect(() => {
    const element = elementRef.current;
    if (element) invalidateNativeLayout(element);
    updateGeometry();
  }, [boxStyle, elementRef, updateGeometry]);`
    );
    const view = one(
      "jsx_element",
      (node) => node.text().startsWith("<div"),
      "Grid root DOM element"
    );
    edits.push(
      view.replace(`<View
        {...rest}
        {...resizeHandlers}
        collapsable={false}
        nativeID={id}
        testID={rest.testID ?? getTestId(rest, idProp)}
        ref={ref}
        onLayout={(event) => {
          onLayout(event);
          updateGeometry();
          rest.onLayout?.(event);
        }}
        style={[{ height: "100%", width: "100%", overflow: "hidden" }, style]}
      >
        <GroupContext.Provider value={null}>
          <ParentGridContext.Provider value={parentGrid}>
            <ResizeAxesContext.Provider value={resizeAxisIds}>
              <NativeGridGeometryContext.Provider value={geometry}>
                {children}
              </NativeGridGeometryContext.Provider>
            </ResizeAxesContext.Provider>
          </ParentGridContext.Provider>
        </GroupContext.Provider>
      </View>`)
    );
    // These subscriptions set web data attributes only. Public useIsResizing
    // still reads the unchanged shared ResizeAxesContext on native.
    for (const name of ["useIsAxisResizing", "useIsLayoutPending"])
      dropImports(name);
    replaceStatement("const isResizing = ", "");
    replaceStatement("const isLayoutPending = ", "");
  } else if (file.endsWith("/measureGridAxis.ts")) {
    addImports(
      'import { getNativeGridAxis } from "../../native/gridLayout";\nimport type { NativeLayoutElement } from "../../native/layout";'
    );
    const fn = one(
      "function_declaration",
      (node) => node.field("name")?.text() === "measureGridAxis",
      "grid measure function"
    );
    edits.push(
      fn.replace(`function measureGridAxis({
  axis,
  element,
  getGutterSizes,
  hasGutters,
  layout,
  trackIds,
  weights
}: {
  axis: GridAxis;
  element: NativeLayoutElement | null;
  getGutterSizes: () => number[];
  hasGutters: boolean;
  layout?: { [trackId: string]: number } | undefined;
  trackIds?: string[];
  weights?: number[];
}) {
  const geometry = getNativeGridAxis(
    axis, element, getGutterSizes(), hasGutters,
    weights ?? trackIds?.map((id) => layout?.[id] ?? 1) ?? []
  );
  return { ...geometry, trackSizes: geometry.tracks.map(({ size }) => size) };
}`)
    );
    const parser = one(
      "function_declaration",
      (node) => node.field("name")?.text() === "parsePixels",
      "CSS fallback parser"
    );
    edits.push(parser.replace(""));
  } else if (file.endsWith("/calculateGridHitRegions.ts")) {
    addImports(
      'import { getNativeRect, type NativeRect as DOMRect } from "../../native/layout";'
    );
    replace(
      "call_expression",
      "cell.element.getBoundingClientRect()",
      "getNativeRect(cell.element)"
    );
    replace(
      "call_expression",
      "separator.element.getBoundingClientRect()",
      "getNativeRect(separator.element)"
    );
    replace(
      "parenthesized_expression",
      '(separator.disabled || separator.element.hasAttribute("aria-disabled"))',
      "separator.disabled"
    );
  } else if (file.endsWith("/useDefaultGridLayout.ts")) {
    addImports('import { defaultLayoutStorage } from "../../native/storage";');
    replace("identifier", "localStorage", "defaultLayoutStorage");
  } else if (
    file.endsWith("/segmentToRect.ts") ||
    file.endsWith("/setRectCrossRange.ts")
  ) {
    addImports(
      'import { createNativeRect, type NativeRect as DOMRect } from "../../native/layout";'
    );
    const rects = matching("new_expression", (node) =>
      node.text().startsWith("new DOMRect(")
    );
    if (rects.length !== 2)
      throw new Error(
        `Grid patch drift in ${file}: expected 2 DOMRect constructors`
      );
    rects.forEach((node) =>
      edits.push(
        node.replace(node.text().replace("new DOMRect", "createNativeRect"))
      )
    );
  } else if (
    file.endsWith("/getRectSegment.ts") ||
    file.endsWith("/excludeSpanningCells.ts")
  ) {
    addImports(
      'import type { NativeRect as DOMRect } from "../../native/layout";'
    );
  } else {
    throw new Error(`Unexpected Grid patch target: ${file}`);
  }

  return root.commitEdits(edits);
};

export default transform;
