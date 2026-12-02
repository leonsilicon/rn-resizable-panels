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
    throw new Error(`Native shared patch cannot resolve ${source.filename()}`);
  }
  const root = source.root();
  const edits: Edit[] = [];

  function one(nodes: Node[], description: string) {
    if (nodes.length !== 1) {
      throw new Error(
        `Native shared drift in ${file}: expected one ${description}, found ${nodes.length}`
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

  function replaceTypes(before: string, after: string, count: number) {
    const nodes = find("type_identifier", (node) => node.text() === before);
    if (nodes.length !== count) {
      throw new Error(
        `Native shared drift in ${file}: expected ${count} ${before} types, found ${nodes.length}`
      );
    }
    for (const node of nodes) edits.push(node.replace(after));
  }

  function removeImports(
    predicate: (moduleName: string) => boolean,
    expected: number
  ) {
    const matches = find("import_statement", (node) =>
      predicate(node.field("source")?.text().slice(1, -1) ?? "")
    );
    if (matches.length !== expected) {
      throw new Error(
        `Native shared drift in ${file}: expected ${expected} DOM imports, found ${matches.length}`
      );
    }
    for (const node of matches) edits.push(node.replace(""));
  }

  function addImports(code: string) {
    const first = find("import_statement", () => true)[0];
    if (!first)
      throw new Error(`Native shared drift in ${file}: no import statements`);
    const position = first.range().start.index;
    edits.push({
      startPos: position,
      endPos: position,
      insertedText: code + "\n"
    });
  }

  function replaceBody(name: string, guard: string, body: string) {
    const fn = one(
      find(
        "function_declaration",
        (node) => node.field("name")?.text() === name
      ),
      name
    );
    const current = fn.field("body");
    if (!current?.text().includes(guard)) {
      throw new Error(
        `Native shared drift in ${file}: ${name} no longer contains ${guard}`
      );
    }
    edits.push(current.replace(body));
  }

  switch (file) {
    case "lib/global/dom/calculateAvailableAxisSize.ts": {
      addImports('import { getNativeLayout } from "../../native/layout";');
      removeImports((moduleName) => moduleName === "./getClientScale", 1);
      replaceBody(
        "calculateAvailableAxisSize",
        "getFlexGrowSum(items)",
        `{
  const { layoutStrategy, orientation, items } = axis;
  if (layoutStrategy) return layoutStrategy.calculateAvailableSize();
  const dimension = orientation === "horizontal" ? "width" : "height";
  return items.reduce((total, item) => total + (getNativeLayout(item.element)?.[dimension] ?? 0), 0);
}`
      );
      const fill = one(
        find(
          "function_declaration",
          (node) =>
            node.field("name")?.text() === "getFlexGrowSum" &&
            node.text().includes("flexBasis")
        ),
        "computed flex growth"
      );
      edits.push(fill.replace(""));
      break;
    }
    case "lib/global/dom/calculateHitRegions.ts":
      removeImports((moduleName) => moduleName !== "../types", 6);
      exact(
        "import_statement",
        'import type {\n  HitRegion,\n  RegisteredResizeAxis,\n  RegisteredResizeItem,\n  RegisteredSeparator\n} from "../types";',
        'import type { RegisteredResizeAxis } from "../types";'
      );
      replaceBody(
        "calculateHitRegions",
        "axis.layoutStrategy.calculateHitRegions",
        `{
  return axis.layoutStrategy?.calculateHitRegions({ axis, expandHitTargets, includeDisabled }) ?? [];
}`
      );
      break;
    case "lib/global/mountAxis.ts": {
      addImports(
        'import { createNativeLayoutObserver } from "../native/layout";'
      );
      removeImports(
        (moduleName) =>
          moduleName === "./cursor/updateCursorStyles" ||
          moduleName.startsWith("./event-handlers/"),
        13
      );
      exact(
        "import_statement",
        'import {\n  removeAxisFromInteraction,\n  subscribeToInteractionState\n} from "./mutable-state/interactions";',
        'import { removeAxisFromInteraction } from "./mutable-state/interactions";'
      );
      exact(
        "lexical_declaration",
        "const ownerDocumentReferenceCounts = new Map<Document, number>();",
        ""
      );
      exact(
        "lexical_declaration",
        "let didSubscribeToInteractionState = false;",
        ""
      );
      exact(
        "expression_statement",
        'assert(\n    axis.element.ownerDocument.defaultView,\n    "Cannot register an unmounted Group"\n  );',
        ""
      );
      exact(
        "lexical_declaration",
        "const ResizeObserver = axis.element.ownerDocument.defaultView.ResizeObserver;",
        ""
      );
      const observer = one(
        find(
          "new_expression",
          (node) => node.field("constructor")?.text() === "ResizeObserver"
        ),
        "ResizeObserver"
      );
      const observerArguments = observer.field("arguments");
      const target = one(
        find(
          "as_expression",
          (node) => node.text() === "target as HTMLElement"
        ),
        "observer target"
      );
      if (!observerArguments?.text().includes("notifyItemOnResize"))
        throw new Error("Native observer drift");
      edits.push(
        observer.replace(
          "createNativeLayoutObserver" +
            observerArguments.commitEdits([target.replace("target")])
        )
      );
      exact(
        "lexical_declaration",
        "const ownerDocument = axis.element.ownerDocument;",
        ""
      );
      exact(
        "lexical_declaration",
        "const ownerWindow = ownerDocument.defaultView;",
        ""
      );
      exact(
        "expression_statement",
        "ownerDocumentReferenceCounts.set(\n    ownerDocument,\n    (ownerDocumentReferenceCounts.get(ownerDocument) ?? 0) + 1\n  );",
        ""
      );
      exact(
        "expression_statement",
        'separator.element.addEventListener("keydown", onDocumentKeyDown);',
        "resizeObserver.observe(separator.element, axis.element);"
      );
      exact(
        "expression_statement",
        "ownerDocumentReferenceCounts.set(\n      ownerDocument,\n      Math.max(0, (ownerDocumentReferenceCounts.get(ownerDocument) ?? 0) - 1)\n    );",
        ""
      );

      const browserBlocks = [
        [
          "if_statement",
          "if (!didSubscribeToInteractionState)",
          "subscribeToInteractionState(updateCursorStyles)"
        ],
        [
          "if_statement",
          "if (ownerDocumentReferenceCounts.get",
          'ownerDocument.addEventListener("pointermove"'
        ],
        [
          "if_statement",
          "if (!ownerDocumentReferenceCounts.get",
          'ownerDocument.removeEventListener("pointermove"'
        ],
        [
          "expression_statement",
          "axis.separators.forEach",
          'separator.element.removeEventListener("keydown"'
        ]
      ];
      for (const [kind, start, anchor] of browserBlocks) {
        const block = one(
          find(
            kind,
            (node) =>
              node.text().startsWith(start) && node.text().includes(anchor)
          ),
          anchor
        );
        edits.push(block.replace(""));
      }
      for (const comment of find("comment", (node) =>
        [
          "// Cursor styles follow",
          "// Subscribe lazily",
          "// If this was the last",
          "// If this is the first"
        ].some((prefix) => node.text().startsWith(prefix))
      )) {
        edits.push(comment.replace(""));
      }
      break;
    }
    case "lib/global/dom/getClientScale.ts":
      addImports(
        'import { getNativeLayout, getNativeRect, type NativeLayoutElement } from "../../native/layout";'
      );
      exact(
        "required_parameter",
        "element: HTMLElement",
        "element: NativeLayoutElement"
      );
      exact(
        "ternary_expression",
        'orientation === "horizontal" ? element.offsetWidth : element.offsetHeight',
        'getNativeLayout(element)?.[orientation === "horizontal" ? "width" : "height"] ?? 0'
      );
      exact(
        "call_expression",
        "element.getBoundingClientRect()",
        "getNativeRect(element)"
      );
      break;
    case "lib/global/event-handlers/onDocumentKeyDown.ts":
      addImports(
        'import type { NativeLayoutElement } from "../../native/layout";'
      );
      exact(
        "type_identifier",
        "KeyboardEvent",
        "{ currentTarget: NativeLayoutElement; defaultPrevented: boolean; key: string; shiftKey: boolean; preventDefault(): void }"
      );
      exact(
        "as_expression",
        "event.currentTarget as HTMLElement",
        "event.currentTarget"
      );
      exact(
        "as_expression",
        "separatorElements[nextIndex] as HTMLElement",
        "separatorElements[nextIndex]"
      );
      exact(
        "expression_statement",
        "nextSeparatorElement.focus({\n        preventScroll: true\n      });",
        "nextSeparatorElement.focus?.();"
      );
      break;
    case "lib/global/mutable-state/interactions.ts": {
      removeImports(
        (moduleName) => moduleName === "../utils/suppressNextClick",
        1
      );
      const mouseEffects = one(
        find(
          "if_statement",
          (node) =>
            node.text().includes("suppressNextClick(prev.ownerDocument)") &&
            node.text().includes("prev.didPointerMove")
        ),
        "browser click and focus handling"
      );
      edits.push(mouseEffects.replace(""));
      for (const comment of find(
        "comment",
        (node) =>
          node.text().startsWith("// Keep click-to-focus") ||
          node.text().startsWith("// This also handles interactions")
      )) {
        edits.push(comment.replace(""));
      }
      break;
    }
    case "lib/global/mutable-state/types.ts":
      addImports('import type { NativeRect } from "../../native/layout";');
      replaceTypes("DOMRect", "NativeRect", 1);
      replaceTypes("Document", "object", 2);
      break;
    case "lib/global/styles/sizeStyleToPixels.ts":
      addImports(
        'import { getNativeWindowSize, type NativeLayoutElement } from "../../native/layout";'
      );
      removeImports((moduleName) => moduleName.startsWith("./convert"), 4);
      replaceTypes("HTMLElement", "NativeLayoutElement", 1);
      exact(
        "shorthand_property_identifier_pattern",
        "itemElement",
        "itemElement: _itemElement"
      );
      exact(
        "call_expression",
        "convertEmToPixels(itemElement, size)",
        "size * 14"
      );
      exact(
        "call_expression",
        "convertRemToPixels(itemElement, size)",
        "size * 16"
      );
      exact(
        "call_expression",
        "convertVhToPixels(itemElement, size)",
        "size / 100 * getNativeWindowSize().height"
      );
      exact(
        "call_expression",
        "convertVwToPixels(itemElement, size)",
        "size / 100 * getNativeWindowSize().width"
      );
      break;
    case "lib/global/types.ts":
      addImports(
        'import type { NativeLayoutElement, NativeRect, NativeStyle } from "../native/layout";'
      );
      exact(
        "import_statement",
        'import type { CSSProperties, ReactNode } from "react";',
        'import type { ReactNode } from "react";'
      );
      exact(
        "property_signature",
        "style?: CSSProperties | undefined",
        "style?: NativeStyle"
      );
      replaceTypes("HTMLElement", "NativeLayoutElement", 2);
      replaceTypes("HTMLDivElement", "NativeLayoutElement", 1);
      replaceTypes("DOMRect", "NativeRect", 1);
      break;
    case "lib/global/utils/abortActivePointerResize.ts":
    case "lib/global/utils/completeActivePointerResize.ts":
    case "lib/global/utils/isActivePointerEvent.ts":
      replaceTypes("Document", "object", 1);
      break;
    case "lib/global/utils/isCoarsePointer.ts": {
      const cached = one(
        find(
          "lexical_declaration",
          (node) =>
            node.text() === "let cached: boolean | undefined = undefined;"
        ),
        "browser pointer cache"
      );
      edits.push(
        cached.replace(
          'import { isNativeCoarsePointer } from "../../native/input";'
        )
      );
      replaceBody(
        "isCoarsePointer",
        'matchMedia("(pointer:coarse)")',
        "{ return isNativeCoarsePointer(); }"
      );
      exact(
        "comment",
        '/**\n * Caches and returns matchMedia()\'s computed value for "pointer:coarse"\n */',
        "/** Whether the current React Native pointer is coarse (touch by default). */"
      );
      break;
    }
    case "lib/global/utils/calculateResizePreviews.ts":
      addImports(`import { createNativeRect, getNativeRect } from "../../native/layout";
import { getClientScale } from "../dom/getClientScale";`);
      exact(
        "lexical_declaration",
        "const axisRect = element.getBoundingClientRect();",
        `const axisRect = getNativeRect(element);
  const scaleX = getClientScale(element, "horizontal");
  const scaleY = getClientScale(element, "vertical");`
      );
      const constructor = one(
        find(
          "new_expression",
          (node) => node.field("constructor")?.text() === "DOMRect"
        ),
        "preview rect"
      );
      if (
        !constructor.text().includes("element.scrollTop") ||
        !constructor.text().includes("element.clientLeft")
      ) {
        throw new Error(
          `Native shared drift in ${file}: preview coordinate calculation changed`
        );
      }
      edits.push(
        constructor.replace(`createNativeRect(
        ((horizontal && !separator ? center : rect.left) - axisRect.left) / scaleX,
        ((!horizontal && !separator ? center : rect.top) - axisRect.top) / scaleY,
        horizontal && !separator ? 0 : rect.width / scaleX,
        !horizontal && !separator ? 0 : rect.height / scaleY
      )`)
      );
      break;
    case "lib/global/utils/expandHitTarget.ts": {
      addImports(
        'import { createNativeRect, type NativeRect } from "../../native/layout";'
      );
      replaceTypes("DOMRect", "NativeRect", 2);
      const calls = find(
        "new_expression",
        (node) => node.field("constructor")?.text() === "DOMRect"
      );
      if (calls.length !== 2)
        throw new Error(
          `Native shared drift in ${file}: expected two expanded DOMRects`
        );
      for (const call of calls)
        edits.push(
          call.replace("createNativeRect" + call.field("arguments")?.text())
        );
      break;
    }
    case "lib/global/utils/findSeparatorAxis.ts":
      addImports(
        'import type { NativeLayoutElement } from "../../native/layout";'
      );
      replaceTypes("HTMLElement", "NativeLayoutElement", 1);
      break;
    case "lib/global/utils/getDistanceBetweenPointAndRect.ts":
      addImports('import type { NativeRect } from "../../native/layout";');
      replaceTypes(
        "DOMRectReadOnly",
        'Pick<NativeRect, "left" | "right" | "top" | "bottom">',
        1
      );
      break;
    case "lib/global/utils/getImperativeItemMethods.ts":
      addImports('import { getNativeLayout } from "../../native/layout";');
      exact(
        "ternary_expression",
        'axis.orientation === "horizontal"\n          ? element.offsetWidth\n          : element.offsetHeight',
        'Math.round(getNativeLayout(element)?.[axis.orientation === "horizontal" ? "width" : "height"] ?? 0)'
      );
      break;
    case "lib/global/utils/notifyItemOnResize.ts":
      addImports(
        'import type { NativeLayoutElement, NativeLayoutSize } from "../../native/layout";'
      );
      replaceTypes("HTMLElement", "NativeLayoutElement", 1);
      replaceTypes("ResizeObserverSize", "NativeLayoutSize", 1);
      exact(
        "ternary_expression",
        'axis.orientation === "horizontal"\n      ? item.element.offsetWidth\n      : item.element.offsetHeight',
        'Math.round(axis.orientation === "horizontal" ? resizeObserverSize.inlineSize : resizeObserverSize.blockSize)'
      );
      exact(
        "lexical_declaration",
        "const axisSize = calculateAvailableAxisSize({ axis });",
        "const axisSize = calculateAvailableAxisSize({ axis });\n  if (axisSize === 0) return;"
      );
      break;
    case "lib/global/utils/updateActiveHitRegion.ts":
      addImports('import { getClientScale } from "../dom/getClientScale";');
      exact(
        "lexical_declaration",
        "let total = 0;",
        "const layoutAxisSize = axisSize / getClientScale(axis.element, orientation);\n        let total = 0;"
      );
      exact(
        "return_statement",
        "return total * (axisSize / 100);",
        "return total * (layoutAxisSize / 100);"
      );
      break;
    case "lib/shared/hooks/useIsomorphicLayoutEffect.ts":
      exact(
        "import_statement",
        'import { useEffect, useLayoutEffect } from "react";',
        'import { useLayoutEffect } from "react";'
      );
      exact(
        "ternary_expression",
        'typeof window !== "undefined" ? useLayoutEffect : useEffect',
        "useLayoutEffect"
      );
      break;
    case "lib/shared/hooks/useIsLayoutPending.ts":
      exact(
        "import_statement",
        'import {\n  getMountedAxisState,\n  getRegisteredAxis,\n  subscribeToMountedAxis\n} from "../../global/mutable-state/axes";',
        'import { getMountedAxisState, subscribeToMountedAxis } from "../../global/mutable-state/axes";'
      );
      exact("required_parameter", "axisId: string", "_axisId: string");
      exact(
        "lexical_declaration",
        "const view = getRegisteredAxis(axisId)?.element.ownerDocument.defaultView;",
        ""
      );
      exact(
        "lexical_declaration",
        'const win =\n    typeof view?.requestAnimationFrame === "function" ? view : globalThis;',
        "const win = globalThis;"
      );
      exact(
        "comment",
        "// Frames are requested from the axis' own window (e.g. a popout's), because the opener's frames pause when it's in the background",
        ""
      );
      break;
    case "lib/shared/components/ResizeSeparator.tsx": {
      addImports(`import { View } from "react-native";
import { useNativeChildOrder, useNativeLayoutRef, type NativeStyle, type NativeViewRef } from "../../native/layout";
import { getNativeSeparatorProps, type SeparatorAttributes } from "../../native/separatorAccessibility";`);
      removeImports(
        (moduleName) =>
          moduleName === "csstype" || moduleName === "../hooks/useMergedRefs",
        2
      );
      exact(
        "import_statement",
        'import {\n  useEffect,\n  useRef,\n  useState,\n  type CSSProperties,\n  type HTMLAttributes,\n  type ReactNode,\n  type Ref\n} from "react";',
        'import { useEffect, useRef, useState, type ReactNode } from "react";'
      );
      exact(
        "property_signature",
        "attributes?: HTMLAttributes<HTMLDivElement> | undefined",
        "attributes?: SeparatorAttributes | undefined"
      );
      exact(
        "property_signature",
        "elementRef: Ref<HTMLDivElement> | undefined",
        "elementRef: NativeViewRef"
      );
      exact(
        "property_signature",
        "requiredStyle?: CSSProperties | undefined",
        "requiredStyle?: NativeStyle"
      );
      exact(
        "property_signature",
        "styleDefaults?: CSSProperties | undefined",
        "styleDefaults?: NativeStyle"
      );
      exact(
        "property_signature",
        "style: CSSProperties | undefined",
        "style: NativeStyle"
      );
      exact(
        "shorthand_property_identifier_pattern",
        "disableCursor",
        "disableCursor: _disableCursor"
      );
      exact(
        "lexical_declaration",
        "const elementRef = useRef<HTMLDivElement | null>(null);",
        `const order = useNativeChildOrder();
  const nativeStyle: NativeStyle = [
    axisOrientation === "horizontal" ? { minWidth: 1 } : { minHeight: 1 },
    styleDefaults,
    style,
    requiredStyle
  ];
  const { elementRef, ref: mergedRef, onLayout } = useNativeLayoutRef(elementRefProp, nativeStyle, order);`
      );
      exact(
        "lexical_declaration",
        "const mergedRef = useMergedRefs(elementRef, elementRefProp);",
        ""
      );
      exact(
        "lexical_declaration",
        'const orientation =\n    axisOrientation === "horizontal" ? "vertical" : "horizontal";',
        ""
      );
      exact(
        "lexical_declaration",
        'let cursor: Properties["cursor"] = undefined;',
        ""
      );
      const cursor = one(
        find(
          "if_statement",
          (node) =>
            node.text() ===
            'if (disabled && !disableCursor) {\n    cursor = "not-allowed";\n  }'
        ),
        "disabled cursor"
      );
      edits.push(cursor.replace(""));
      const jsx = one(
        find(
          "jsx_self_closing_element",
          (node) =>
            node.field("name")?.text() === "div" &&
            node.text().includes('role="separator"') &&
            node.text().includes("aria-valuenow")
        ),
        "separator host"
      );
      edits.push(
        jsx.replace(`<View
      {...getNativeSeparatorProps({
        attributes,
        axisId,
        element: () => elementRef.current,
        disabled,
        focusable: !disabled && tabIndex >= 0,
        values: aria
      })}
      collapsable={false}
      nativeID={id}
      testID={attributes?.testID ?? dataTestId}
      onBlur={(event) => {
        setIsFocused(false);
        attributes?.onBlur?.(event);
      }}
      onFocus={(event) => {
        setIsFocused(true);
        attributes?.onFocus?.(event);
      }}
      onLayout={(event) => {
        onLayout(event);
        attributes?.onLayout?.(event);
      }}
      ref={mergedRef}
      style={nativeStyle}
      {...{ className, "data-separator": dataSeparator }}
    >
      {children}
    </View>`)
      );
      break;
    }
    default:
      throw new Error(`No Native shared patch for ${file}`);
  }

  return root.commitEdits(edits);
};

export default transform;
