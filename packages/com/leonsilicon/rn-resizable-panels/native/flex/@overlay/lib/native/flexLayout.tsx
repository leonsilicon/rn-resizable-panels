import {
  Children,
  Fragment,
  cloneElement,
  createContext,
  isValidElement,
  useContext,
  useRef,
  type ReactElement,
  type ReactNode
} from "react";
import {
  I18nManager,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutRectangle,
  type ViewProps,
  type ViewStyle
} from "react-native";
import type {
  HitRegion,
  Orientation,
  RegisteredResizeAxis,
  ResizeAxisLayoutStrategy
} from "../global/types";
import { getClientScale } from "../global/dom/getClientScale";
import { expandHitTarget } from "../global/utils/expandHitTarget";
import { useStableCallback } from "../shared/hooks/useStableCallback";
import {
  NativeChildOrder,
  createNativeRect,
  getNativeLayout,
  getNativeOrder,
  getNativeRect,
  getNativeStyle,
  invalidateNativeLayout,
  type NativeLayoutElement,
  type NativeRect,
  type NativeStyle
} from "./layout";

const Direction = createContext<"ltr" | "rtl" | undefined>(undefined);
export const NativeFlexDirection = Direction.Provider;

type NativeChild = { key: string; node: ReactNode };

function collectChildren(children: ReactNode, prefix = ""): NativeChild[] {
  return Children.toArray(children).flatMap((child, index) => {
    if (isValidElement<{ children?: ReactNode }>(child)) {
      const key = `${prefix}${child.key ?? index}`;
      if (child.type === Fragment)
        return collectChildren(child.props.children, `${key}/`);
      return [{ key, node: child }];
    }
    return [{ key: `${prefix}${index}`, node: child }];
  });
}

function isMeasurableChild(node: ReactNode): node is ReactElement<ViewProps> {
  return (
    isValidElement<ViewProps>(node) &&
    (node.type === View ||
      node.type === Text ||
      node.type === Image ||
      node.type === Pressable ||
      node.type === ScrollView)
  );
}

export function useNativeFlexChildren(
  children: ReactNode,
  style: NativeStyle,
  groupRef: { current: NativeLayoutElement | null }
) {
  const measured = useRef(new Map<string, LayoutRectangle>());
  const inherited = useContext(Direction);
  const direction = StyleSheet.flatten(style)?.direction;
  const resolved =
    direction === "rtl" || direction === "ltr"
      ? direction
      : (inherited ?? (I18nManager.isRTL ? "rtl" : "ltr"));
  const childrenInfo = collectChildren(children);
  const staticChildren = childrenInfo.flatMap(({ key, node }, order) =>
    isMeasurableChild(node) ? [{ key, node, order }] : []
  );
  const getStaticLayouts = useStableCallback(() =>
    staticChildren.map(({ key, node, order }) => ({
      layout: measured.current.get(key),
      order,
      style: StyleSheet.flatten(node.props.style)
    }))
  );
  const signature = JSON.stringify(childrenInfo.map(({ key }) => key));

  return {
    direction: resolved,
    signature,
    children: childrenInfo.map(({ key, node }, order) => (
      <NativeChildOrder key={key} value={order}>
        {isMeasurableChild(node)
          ? cloneElement(node, {
              onLayout(event) {
                const next = event.nativeEvent.layout;
                const prev = measured.current.get(key);
                measured.current.set(key, next);
                if (
                  groupRef.current &&
                  (prev?.width !== next.width ||
                    prev?.height !== next.height ||
                    prev?.x !== next.x ||
                    prev?.y !== next.y)
                ) {
                  invalidateNativeLayout(groupRef.current);
                }
                node.props.onLayout?.(event);
              }
            })
          : node}
      </NativeChildOrder>
    )),
    getStaticLayouts
  };
}

export function sortNativeFlexElements<T extends { element: object }>(
  orientation: Orientation,
  elements: T[],
  direction: "ltr" | "rtl"
) {
  const axis = orientation === "horizontal" ? "x" : "y";
  const directionFactor = axis === "x" && direction === "rtl" ? -1 : 1;
  return [...elements].sort((a, b) => {
    const aOrder = getNativeOrder(a.element);
    const bOrder = getNativeOrder(b.element);
    if (aOrder !== undefined && bOrder !== undefined)
      return (aOrder - bOrder) * directionFactor;
    return (
      (getNativeLayout(a.element)?.[axis] ?? 0) -
      (getNativeLayout(b.element)?.[axis] ?? 0)
    );
  });
}

function pixels(value: unknown, size = 0): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.endsWith("%"))
    return (Number.parseFloat(value) / 100) * size;
  return 0;
}

function margins(
  style: ViewStyle | undefined,
  horizontal: boolean,
  groupWidth: number
) {
  return horizontal
    ? pixels(
        style?.marginStart ??
          style?.marginLeft ??
          style?.marginHorizontal ??
          style?.margin,
        groupWidth
      ) +
        pixels(
          style?.marginEnd ??
            style?.marginRight ??
            style?.marginHorizontal ??
            style?.margin,
          groupWidth
        )
    : pixels(
        style?.marginTop ?? style?.marginVertical ?? style?.margin,
        groupWidth
      ) +
        pixels(
          style?.marginBottom ?? style?.marginVertical ?? style?.margin,
          groupWidth
        );
}

export function createNativeFlexLayoutStrategy(
  element: NativeLayoutElement,
  orientation: Orientation,
  items: RegisteredResizeAxis["items"],
  separators: RegisteredResizeAxis["separators"],
  getStaticLayouts: ReturnType<typeof useNativeFlexChildren>["getStaticLayouts"]
): ResizeAxisLayoutStrategy {
  const horizontal = orientation === "horizontal";
  const size = horizontal ? "width" : "height";

  function calculateAvailableSize() {
    const group = getNativeLayout(element);
    if (!group || items.length === 0) return 0;
    const style = getNativeStyle(element);
    const groupWidth = group.width;
    const padding = horizontal
      ? pixels(
          style?.paddingStart ??
            style?.paddingLeft ??
            style?.paddingHorizontal ??
            style?.padding,
          groupWidth
        ) +
        pixels(
          style?.paddingEnd ??
            style?.paddingRight ??
            style?.paddingHorizontal ??
            style?.padding,
          groupWidth
        ) +
        pixels(
          style?.borderStartWidth ??
            style?.borderLeftWidth ??
            style?.borderWidth
        ) +
        pixels(
          style?.borderEndWidth ?? style?.borderRightWidth ?? style?.borderWidth
        )
      : pixels(
          style?.paddingTop ?? style?.paddingVertical ?? style?.padding,
          groupWidth
        ) +
        pixels(
          style?.paddingBottom ?? style?.paddingVertical ?? style?.padding,
          groupWidth
        ) +
        pixels(style?.borderTopWidth ?? style?.borderWidth) +
        pixels(style?.borderBottomWidth ?? style?.borderWidth);

    const staticLayouts = [
      ...getStaticLayouts(),
      ...separators.map((separator) => ({
        layout: getNativeLayout(separator.element),
        style: getNativeStyle(separator.element)
      }))
    ].filter(
      ({ style }) => style?.position !== "absolute" && style?.display !== "none"
    );
    if (staticLayouts.some(({ layout }) => !layout)) return 0;
    const occupied = staticLayouts.reduce(
      (total, { layout, style }) =>
        total + (layout?.[size] ?? 0) + margins(style, horizontal, groupWidth),
      0
    );
    const gap = pixels(
      (horizontal ? style?.columnGap : style?.rowGap) ?? style?.gap,
      group[size]
    );
    return Math.max(
      0,
      group[size] -
        padding -
        occupied -
        gap * Math.max(0, items.length + staticLayouts.length - 1)
    );
  }

  return {
    calculateAvailableSize,
    getItemSizeInPixels(id) {
      const item = items.find((item) => item.id === id);
      if (!item) return 0;
      const measured = getNativeLayout(item.element);
      return Math.round(measured?.[size] ?? 0);
    },
    calculateHitRegions({ axis, expandHitTargets, includeDisabled }) {
      const axisSize =
        calculateAvailableSize() * getClientScale(element, orientation);
      const group = getNativeRect(element);
      const scaleX = getClientScale(element, "horizontal");
      const scaleY = getClientScale(element, "vertical");
      const hits: HitRegion[] = [];
      if (axisSize === 0 && !includeDisabled) return hits;
      const firstEnabled = items.findIndex(
        (item) => !item.constraintProps.disabled
      );
      let lastEnabled = items.length - 1;
      while (lastEnabled >= 0 && items[lastEnabled].constraintProps.disabled)
        lastEnabled--;

      function childRect(child: object) {
        const layout = getNativeLayout(child);
        return (
          layout &&
          createNativeRect(
            group.left + layout.x * scaleX,
            group.top + layout.y * scaleY,
            layout.width * scaleX,
            layout.height * scaleY
          )
        );
      }

      for (let index = 1; index < items.length; index++) {
        const previous = items[index - 1];
        const next = items[index];
        if (!includeDisabled && (index <= firstEnabled || index > lastEnabled))
          continue;
        const previousRect = childRect(previous.element);
        const nextRect = childRect(next.element);
        const previousOrder = getNativeOrder(previous.element);
        const nextOrder = getNativeOrder(next.element);
        // Panel edges are still laid out asynchronously, but keyboard and
        // accessibility mapping can use declarative order immediately.
        const betweenOrders = (order: number) =>
          previousOrder !== undefined &&
          nextOrder !== undefined &&
          order > Math.min(previousOrder, nextOrder) &&
          order < Math.max(previousOrder, nextOrder);
        const explicit = separators.filter((separator) => {
          const order = getNativeOrder(separator.element);
          if (
            order !== undefined &&
            previousOrder !== undefined &&
            nextOrder !== undefined
          )
            return betweenOrders(order);
          const rect = childRect(separator.element);
          if (!previousRect || !nextRect || !rect) return false;
          return horizontal
            ? rect.left >= previousRect.right && rect.right <= nextRect.left
            : rect.top >= previousRect.bottom && rect.bottom <= nextRect.top;
        });
        for (const separator of explicit) {
          if (!includeDisabled && separator.disabled) continue;
          const rect = childRect(separator.element);
          if (!rect && !includeDisabled) continue;
          const bounds = rect ?? createNativeRect(0, 0, 0, 0);
          hits.push({
            axis,
            axisSize,
            items: [previous, next],
            separator,
            rect: expandHitTarget({ axis, expandHitTargets, rect: bounds })
          });
        }
        if (!previousRect || !nextRect) continue;
        const hasStaticChildren = getStaticLayouts().some(
          ({ order, style }) =>
            betweenOrders(order) &&
            style?.position !== "absolute" &&
            style?.display !== "none"
        );
        let rects: NativeRect[] = [];
        if (hasStaticChildren) {
          const edges = horizontal
            ? [
                createNativeRect(
                  previousRect.right,
                  previousRect.top,
                  0,
                  previousRect.height
                ),
                createNativeRect(
                  nextRect.left,
                  nextRect.top,
                  0,
                  nextRect.height
                )
              ]
            : [
                createNativeRect(
                  previousRect.left,
                  previousRect.bottom,
                  previousRect.width,
                  0
                ),
                createNativeRect(nextRect.left, nextRect.top, nextRect.width, 0)
              ];
          const separator =
            explicit.length === 1 && childRect(explicit[0].element);
          if (separator) {
            const coordinate = horizontal
              ? separator.left + separator.width / 2
              : separator.top + separator.height / 2;
            const distance = (rect: NativeRect) =>
              Math.abs(coordinate - (horizontal ? rect.left : rect.top));
            rects = [
              distance(edges[0]) <= distance(edges[1]) ? edges[1] : edges[0]
            ];
          } else if (explicit.length === 0) rects = edges;
        } else if (explicit.length === 0) {
          rects = [
            horizontal
              ? createNativeRect(
                  previousRect.right,
                  nextRect.top,
                  Math.max(0, nextRect.left - previousRect.right),
                  nextRect.height
                )
              : createNativeRect(
                  nextRect.left,
                  previousRect.bottom,
                  nextRect.width,
                  Math.max(0, nextRect.top - previousRect.bottom)
                )
          ];
        }
        for (const rect of rects) {
          hits.push({
            axis,
            axisSize,
            items: [previous, next],
            rect: expandHitTarget({ axis, expandHitTargets, rect })
          });
        }
      }

      return hits;
    }
  };
}
