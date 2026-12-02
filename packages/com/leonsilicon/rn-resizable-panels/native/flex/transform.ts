import type { Edit, SgNode, Transform } from "@codemod.com/jssg-types/main";
import type TSX from "@codemod.com/jssg-types/langs/tsx";

type Node = SgNode<TSX>;

const transform: Transform<TSX> = (source, { params }) => {
  const file = params.file;
  if (
    typeof file !== "string" ||
    !source
      .filename()
      .replaceAll("\\", "/")
      .endsWith("/" + file)
  ) {
    throw new Error(`Native flex patch cannot resolve ${source.filename()}`);
  }
  const root = source.root();
  const edits: Edit[] = [];

  function one(nodes: Node[], description: string) {
    if (nodes.length !== 1) {
      throw new Error(
        `Native flex drift in ${file}: expected one ${description}, found ${nodes.length}`
      );
    }
    return nodes[0];
  }

  function find(kind: string, predicate: (node: Node) => boolean) {
    return root.findAll({ rule: { kind } }).filter(predicate);
  }

  function exact(kind: string, before: string, after: string) {
    edits.push(
      one(
        find(kind, (node) => node.text() === before),
        before
      ).replace(after)
    );
  }

  function all(kind: string, before: string, after: string, count: number) {
    const matches = find(kind, (node) => node.text() === before);
    if (matches.length !== count) {
      throw new Error(
        `Native flex drift in ${file}: expected ${count} ${before} elements, found ${matches.length}`
      );
    }
    for (const node of matches) edits.push(node.replace(after));
  }

  function addImports(code: string) {
    const first = find("import_statement", () => true)[0];
    if (!first)
      throw new Error(`Native flex drift in ${file}: no import statements`);
    const position = first.range().start.index;
    edits.push({
      startPos: position,
      endPos: position,
      insertedText: code + "\n"
    });
  }

  function findHost(
    kind: "jsx_element" | "jsx_self_closing_element",
    attribute: string,
    guard: string
  ) {
    return one(
      find(kind, (node) => {
        const opening =
          kind === "jsx_element"
            ? node.children().find((child) => child.is("jsx_opening_element"))
            : node;
        return (
          opening?.field("name")?.text() === "div" &&
          opening.text().includes(attribute) &&
          node.text().includes(guard)
        );
      }),
      `host with ${attribute}`
    );
  }

  switch (file) {
    case "lib/flex/components/Group.tsx": {
      addImports(`import { View } from "react-native";
import { useNativeLayoutRef } from "../../native/layout";
import { useNativeResizeResponder } from "../../native/resizeResponder";
import { createNativeFlexLayoutStrategy, NativeFlexDirection, sortNativeFlexElements, useNativeFlexChildren } from "../../native/flexLayout";`);
      exact(
        "import_statement",
        'import { useMergedRefs } from "../../shared/hooks/useMergedRefs";',
        ""
      );
      exact(
        "import_statement",
        'import { isInDocumentOrder } from "../utils/isInDocumentOrder";',
        ""
      );
      exact(
        "import_statement",
        'import { sortByDocumentPosition } from "../utils/sortByDocumentPosition";',
        ""
      );
      exact(
        "import_statement",
        'import { sortByElementOffset } from "../utils/sortByElementOffset";',
        ""
      );
      exact(
        "lexical_declaration",
        "const elementRef = useRef<HTMLDivElement | null>(null);",
        `const { elementRef, ref: mergedRef, onLayout } = useNativeLayoutRef(elementRefProp, style);
  const flexChildren = useNativeFlexChildren(children, style, elementRef);
  const { direction, signature: childOrder } = flexChildren;
  const responder = useNativeResizeResponder(resizeAxisIds, elementRef, rest);`
      );
      exact(
        "lexical_declaration",
        "const domOrderRef = useRef<HTMLElement[]>([]);",
        ""
      );
      exact(
        "lexical_declaration",
        "const mergedRef = useMergedRefs(elementRef, elementRefProp);",
        ""
      );
      const orderComments = find("comment", (node) =>
        [
          "// DOM order of registered",
          "// used to detect children",
          "// Keyed Panels/Separators can be moved",
          "// so registration order may be stale",
          "// when that happens",
          "// This compares DOM order",
          '// e.g. "flex-direction: row-reverse"',
          "// Additions and removals are handled"
        ].some((prefix) => node.text().startsWith(prefix))
      );
      if (orderComments.length !== 9)
        throw new Error(
          `Native flex drift in ${file}: panel order comments changed (${orderComments.length})`
        );
      for (const comment of orderComments) edits.push(comment.replace(""));
      exact(
        "call_expression",
        "sortByElementOffset(orientation, [\n          ...inMemoryValues.panels,\n          panel\n        ])",
        "[...inMemoryValues.panels, panel]"
      );
      exact(
        "call_expression",
        "sortByElementOffset(orientation, [\n          ...inMemoryValues.separators,\n          separator\n        ])",
        "[...inMemoryValues.separators, separator]"
      );
      exact(
        "call_expression",
        "sortByElementOffset(\n      orientation,\n      inMemoryValues.panels\n    )",
        "sortNativeFlexElements(orientation, inMemoryValues.panels, direction)"
      );
      exact(
        "call_expression",
        "sortByElementOffset(\n      orientation,\n      inMemoryValues.separators\n    )",
        "sortNativeFlexElements(orientation, inMemoryValues.separators, direction)"
      );
      exact(
        "expression_statement",
        "domOrderRef.current = sortByDocumentPosition([\n      ...inMemoryValues.panels.map(({ element }) => element),\n      ...inMemoryValues.separators.map(({ element }) => element)\n    ]);",
        ""
      );
      exact(
        "shorthand_property_identifier",
        "element",
        `element,
      layoutStrategy: createNativeFlexLayoutStrategy(element, orientation, inMemoryValues.panels,
        inMemoryValues.separators, flexChildren.getStaticLayouts)`
      );
      exact(
        "array",
        "[\n    disabled,\n    id,\n    onLayoutChangedStable,\n    onLayoutChangeStable,\n    orientation,\n    panelOrSeparatorChangeSigil,\n    resizePreviewMode,\n    stableProps\n  ]",
        `[
    disabled, id, onLayoutChangedStable, onLayoutChangeStable, orientation,
    panelOrSeparatorChangeSigil, resizePreviewMode, stableProps, childOrder, direction
  ]`
      );
      exact(
        "expression_statement",
        "useIsomorphicLayoutEffect(() => {\n    if (!isInDocumentOrder(domOrderRef.current)) {\n      forceUpdate();\n    }\n  });",
        ""
      );
      const host = findHost("jsx_element", "data-group", "<ResizePreview");
      const render = one(
        host
          .children()
          .filter(
            (node) =>
              node.is("jsx_expression") && node.text().includes("previews.map")
          ),
        "preview rendering"
      );
      edits.push(
        host.replace(`<NativeFlexDirection value={direction}>
          <View
            {...rest}
            {...responder}
            {...{ className, "data-group": true, "data-resizing": isResizing || isLayoutPending || undefined }}
            collapsable={false}
            nativeID={id}
            testID={rest.testID ?? getTestId(rest, idProp)}
            onLayout={(event) => {
              onLayout(event);
              rest.onLayout?.(event);
            }}
            ref={mergedRef}
            style={[
              { height: "100%", width: "100%", overflow: "hidden", position: "relative" },
              style,
              { direction, flexDirection: orientation === "horizontal" ? "row" : "column", flexWrap: "nowrap" }
            ]}
          >
            {flexChildren.children}
            ${render.text()}
          </View>
        </NativeFlexDirection>`)
      );
      break;
    }
    case "lib/flex/components/Panel.tsx": {
      addImports(`import { View } from "react-native";
import { useNativeChildOrder, useNativeLayoutRef } from "../../native/layout";`);
      exact(
        "import_statement",
        'import { useMergedRefs } from "../../shared/hooks/useMergedRefs";',
        ""
      );
      exact(
        "import_statement",
        'import {\n  useCallback,\n  useEffect,\n  useMemo,\n  useRef,\n  useSyncExternalStore,\n  type CSSProperties\n} from "react";',
        'import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";'
      );
      exact(
        "lexical_declaration",
        "const elementRef = useRef<HTMLDivElement | null>(null);",
        "const order = useNativeChildOrder();\n  const { elementRef, ref: mergedRef, onLayout } = useNativeLayoutRef(elementRefProp, undefined, order);"
      );
      exact(
        "lexical_declaration",
        "const mergedRef = useMergedRefs(elementRef, elementRefProp);",
        ""
      );
      exact(
        "shorthand_property_identifier_pattern",
        "orientation",
        "orientation: _orientation"
      );
      exact("lexical_declaration", "let panelStyles: CSSProperties;", "");
      const initialStyles = one(
        find(
          "if_statement",
          (node) =>
            node.text().startsWith("if (flexGrow !== undefined)") &&
            node.text().includes("flexBasis: defaultSize") &&
            node.text().includes("panelStyles = { flexGrow: 1 };")
        ),
        "initial flex-basis fallback"
      );
      edits.push(
        initialStyles.replace(`// Native measures the Group before applying pixel defaults. Keep Yoga's basis
  // at zero throughout that first layout so the default size is not counted twice.
  const panelStyles = { flexGrow: flexGrow ?? 1 };`)
      );
      const host = findHost(
        "jsx_element",
        "data-panel",
        "<ParentPanelContext.Provider"
      );
      const content = one(
        find("jsx_element", (node) =>
          node
            .children()
            .some(
              (child) =>
                child.is("jsx_opening_element") &&
                child.field("name")?.text() === "ParentPanelContext.Provider"
            )
        ),
        "parent panel provider"
      );
      edits.push(
        host.replace(`<View
      {...rest}
      {...{ "data-panel": true, "data-disabled": disabled || undefined }}
      collapsable={false}
      nativeID={id}
      testID={rest.testID ?? getTestId(rest, idProp)}
      onLayout={(event) => {
        onLayout(event);
        rest.onLayout?.(event);
      }}
      ref={mergedRef}
      style={{ flexBasis: 0, flexShrink: 1, minWidth: 0, minHeight: 0, ...panelStyles }}
    >
      <View
        {...{ className }}
        style={[{ flexGrow: 1, maxHeight: "100%", maxWidth: "100%", overflow: "hidden" }, style]}
      >
        ${content.text()}
      </View>
    </View>`)
      );
      const forbidden = one(
        find(
          "lexical_declaration",
          (node) =>
            node.text().startsWith("const PROHIBITED_CSS_PROPERTIES") &&
            node.text().includes('maxWidth: "100%"') &&
            node.text().includes("borderWidth: 0")
        ),
        "prohibited CSS properties"
      );
      edits.push(forbidden.replace(""));
      break;
    }
    case "lib/flex/components/ResizePreview.tsx": {
      addImports('import { View } from "react-native";');
      const host = findHost("jsx_element", "data-resize-preview", "translateX");
      edits.push(
        host.replace(`<View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={{
        direction: "ltr",
        height: rect.height,
        left: rect.left,
        position: "absolute",
        top: rect.top,
        transform: horizontal ? [{ translateX: offset }] : [{ translateY: offset }],
        width: rect.width
      }}
      {...{ "data-resize-preview": true }}
    >
      {rendered}
    </View>`)
      );
      break;
    }
    case "lib/flex/components/SeparatorClone.tsx": {
      exact(
        "import_statement",
        'import { useRef } from "react";',
        'import { View } from "react-native";'
      );
      exact(
        "import_statement",
        'import { useIsomorphicLayoutEffect } from "../../shared/hooks/useIsomorphicLayoutEffect";',
        ""
      );
      const body = one(
        find(
          "function_declaration",
          (node) => node.field("name")?.text() === "SeparatorClone"
        ),
        "SeparatorClone"
      ).field("body");
      if (
        !body?.text().includes("element.cloneNode(true)") ||
        !body.text().includes("clone.remove()")
      ) {
        throw new Error(`Native flex drift in ${file}: clone behavior changed`);
      }
      edits.push(
        body.replace(`{
  return (
    <View pointerEvents="none" style={[
      separator.style,
      { height: "100%", width: "100%", margin: 0, position: "relative", opacity: 0.65 }
    ]}>
      {separator.children}
    </View>
  );
}`)
      );
      break;
    }
    case "lib/flex/components/SeparatorOverlayRenderer.tsx": {
      exact(
        "import_statement",
        'import type { CSSProperties } from "react";',
        'import { View, type ViewStyle } from "react-native";'
      );
      exact("type_identifier", "CSSProperties", "ViewStyle");
      exact("pair", 'minWidth: "1px"', "minWidth: 1");
      exact("pair", 'minHeight: "1px"', "minHeight: 1");
      const host = findHost(
        "jsx_self_closing_element",
        "data-separator-overlay",
        "styleConstraints"
      );
      edits.push(
        host.replace(`<View
      {...rest}
      pointerEvents="none"
      style={[styleConstraints, style, { flexShrink: 0 }]}
      {...{ "data-separator-overlay": active ? "active" : "inactive" }}
    />`)
      );
      break;
    }
    case "lib/flex/hooks/useDefaultLayout.ts":
      addImports(
        'import { defaultLayoutStorage } from "../../native/storage";'
      );
      exact(
        "object_assignment_pattern",
        "storage = localStorage",
        "storage = defaultLayoutStorage"
      );
      exact(
        "nested_type_identifier",
        "NodeJS.Timeout",
        "ReturnType<typeof setTimeout>"
      );
      break;
    case "lib/flex/types.ts":
      addImports(`import type { NativeStyle, NativeViewAttributes, NativeViewRef } from "../native/layout";
import type { SeparatorAttributes } from "../native/separatorAccessibility";`);
      exact(
        "import_statement",
        'import type { CSSProperties, HTMLAttributes, ReactNode, Ref } from "react";',
        'import type { ReactNode, Ref } from "react";'
      );
      exact(
        "type_alias_declaration",
        'type LayoutStorage = Pick<Storage, "getItem" | "setItem">;',
        `type LayoutStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};`
      );
      const panelStyles = one(
        find("property_signature", (node) =>
          node.text().startsWith("getPanelStyles:")
        ),
        "panel style selector"
      );
      if (!panelStyles.text().includes("CSSProperties | undefined"))
        throw new Error(
          `Native flex drift in ${file}: panel style selector type changed`
        );
      edits.push(
        panelStyles.replace(
          panelStyles.text().replace("CSSProperties", "{ flexGrow: number }")
        )
      );
      const htmlAttributes = find(
        "generic_type",
        (node) =>
          node.text() === "HTMLAttributes<HTMLDivElement>" &&
          !node
            .ancestors()
            .some(
              (ancestor) =>
                ancestor
                  .text()
                  .startsWith("export type SeparatorOverlayProps") ||
                ancestor.text().startsWith("type BaseSeparatorAttributes")
            )
      );
      if (htmlAttributes.length !== 2)
        throw new Error(
          `Native flex drift in ${file}: panel and group host attributes changed`
        );
      for (const node of htmlAttributes)
        edits.push(node.replace("NativeViewAttributes"));
      all("generic_type", "Ref<HTMLDivElement | null>", "NativeViewRef", 2);
      exact("generic_type", "Ref<HTMLDivElement>", "NativeViewRef");
      all(
        "property_signature",
        "style?: CSSProperties | undefined",
        "style?: NativeStyle",
        3
      );
      exact(
        "generic_type",
        'Omit<\n  HTMLAttributes<HTMLDivElement>,\n  "role" | "tabIndex"\n>',
        'Omit<SeparatorAttributes, "role" | "tabIndex">'
      );
      exact(
        "type_alias_declaration",
        "type SeparatorOverlayProps = HTMLAttributes<HTMLDivElement>;",
        "type SeparatorOverlayProps = NativeViewAttributes & { id?: string; style?: NativeStyle };"
      );
      break;
    default:
      throw new Error(`No Native flex patch for ${file}`);
  }
  return root.commitEdits(edits);
};

export default transform;
