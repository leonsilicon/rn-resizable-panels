import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef
} from "react";
import {
  Dimensions,
  StyleSheet,
  type LayoutRectangle,
  type StyleProp,
  type View,
  type ViewProps,
  type ViewStyle
} from "react-native";
import type { Ref } from "react";

export type NativeLayoutElement = View;
export type NativeViewRef = Ref<NativeLayoutElement | null> | undefined;
export type NativeStyle = StyleProp<ViewStyle>;
export type NativeViewAttributes = Omit<ViewProps, "id" | "style"> & {
  "data-testid"?: string | undefined;
  className?: string | undefined;
};

const ChildOrder = createContext<number | undefined>(undefined);
export const NativeChildOrder = ChildOrder.Provider;

export function useNativeChildOrder() {
  return useContext(ChildOrder);
}

type LayoutRecord = {
  host: View;
  layout: LayoutRectangle | undefined;
  page: { x: number; y: number } | undefined;
  style: ViewStyle | undefined;
  order: number | undefined;
  observers: Set<(force?: boolean) => void>;
};

// The existing resize engine uses host identity as its registration key.
// Keep the measurements separate from the real View and do not install DOM methods on it.
const records = new WeakMap<object, LayoutRecord>();

export function getNativeLayout(element: object) {
  return records.get(element)?.layout;
}

export function getNativeStyle(element: object) {
  return records.get(element)?.style;
}

export function getNativeOrder(element: object) {
  return records.get(element)?.order;
}

export function invalidateNativeLayout(element: object) {
  records.get(element)?.observers.forEach((notify) => notify(true));
}

export type NativeRect = {
  x: number;
  y: number;
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
};

export function createNativeRect(
  x: number,
  y: number,
  width: number,
  height: number
): NativeRect {
  const bounds = {
    x,
    y,
    width,
    height,
    left: Math.min(x, x + width),
    right: Math.max(x, x + width),
    top: Math.min(y, y + height),
    bottom: Math.max(y, y + height)
  };
  return bounds;
}

export function getNativeRect(element: object) {
  const record = records.get(element);
  // Fabric can sample current coordinates after an ancestor scrolls or moves,
  // even when the View's local onLayout rectangle has stayed the same.
  const live = record?.host.getBoundingClientRect?.();
  if (live && (live.width || live.height)) {
    return createNativeRect(live.x, live.y, live.width, live.height);
  }
  const { x, y } = record?.page ?? record?.layout ?? { x: 0, y: 0 };
  return createNativeRect(
    x,
    y,
    record?.layout?.width ?? 0,
    record?.layout?.height ?? 0
  );
}

export function getNativeWindowSize() {
  return Dimensions.get("window");
}

function layoutStyleChanged(
  before: ViewStyle | undefined,
  after: ViewStyle | undefined
) {
  const previous = before as Record<string, unknown> | undefined;
  const next = after as Record<string, unknown> | undefined;
  const names = new Set([
    ...Object.keys(previous ?? {}),
    ...Object.keys(next ?? {})
  ]);
  return [...names].some(
    (key) =>
      /^(margin|padding)|^border.*Width$|^(gap|columnGap|rowGap|display|position)$/.test(
        key
      ) && previous?.[key] !== next?.[key]
  );
}

export function useNativeLayoutRef(
  externalRef?: NativeViewRef,
  style?: NativeStyle,
  order?: number
) {
  const elementRef = useRef<NativeLayoutElement | null>(null);
  const recordRef = useRef<LayoutRecord | null>(null);

  const ref = useMemo(
    () => (host: View | null) => {
      const previous = recordRef.current;
      if (host === null) {
        recordRef.current = null;
        elementRef.current = null;
        if (typeof externalRef === "function") externalRef(null);
        else if (externalRef) externalRef.current = null;
        return;
      }

      const record = records.get(host) ?? {
        host,
        layout: undefined,
        page: undefined,
        style: undefined,
        order: undefined,
        observers: new Set<(force?: boolean) => void>()
      };
      records.set(host, record);
      recordRef.current = record;
      elementRef.current = host;
      const cleanup =
        typeof externalRef === "function" ? externalRef(host) : undefined;
      if (externalRef && typeof externalRef !== "function")
        externalRef.current = host;

      if (typeof cleanup === "function") {
        return () => {
          if (recordRef.current === record) {
            recordRef.current = null;
            elementRef.current = null;
          }
          cleanup();
        };
      }

      if (previous !== record) refreshPage(record);
    },
    [externalRef]
  );

  useLayoutEffect(() => {
    const record = recordRef.current;
    if (record) {
      const previous = record.style;
      record.style = StyleSheet.flatten(style);
      record.order = order;
      if (layoutStyleChanged(previous, record.style))
        invalidateNativeLayout(record.host);
    }
  });

  const onLayout = useMemo<NonNullable<ViewProps["onLayout"]>>(
    () => (event) => {
      const record = recordRef.current;
      if (record === null) return;
      const previous = record.layout;
      const layout = event.nativeEvent.layout;
      record.layout = layout;
      refreshPage(record);
      if (
        !previous ||
        previous.width !== layout.width ||
        previous.height !== layout.height ||
        previous.x !== layout.x ||
        previous.y !== layout.y
      ) {
        record.observers.forEach((notify) => notify());
      }
    },
    []
  );

  return { elementRef, ref, onLayout };
}

function refreshPage(record: LayoutRecord) {
  record.host.measure?.((_x, _y, _width, _height, x, y) => {
    if (Number.isFinite(x) && Number.isFinite(y)) record.page = { x, y };
  });
}

export type NativeLayoutSize = { inlineSize: number; blockSize: number };

type LayoutEntry = {
  target: NativeLayoutElement;
  borderBoxSize: readonly NativeLayoutSize[];
};

// onLayout is delivered per View. Batch all changes delivered in one turn so
// the engine reads the new group and child sizes together.
export function createNativeLayoutObserver(
  callback: (entries: LayoutEntry[]) => void
) {
  const subscriptions = new Map<LayoutRecord, (force?: boolean) => void>();
  const pending = new Map<NativeLayoutElement, LayoutEntry>();
  let scheduled = false;
  let windowSubscription:
    | ReturnType<typeof Dimensions.addEventListener>
    | undefined;

  return {
    observe(target: NativeLayoutElement, reportAs = target) {
      const record = records.get(target);
      if (!record || subscriptions.has(record)) return;
      let lastWidth: number | undefined;
      let lastHeight: number | undefined;
      const notify = (force = false) => {
        const { layout } = record;
        if (!layout) return;
        const { width, height } = layout;
        if (!force && lastWidth === width && lastHeight === height) return;
        lastWidth = width;
        lastHeight = height;
        pending.set(reportAs, {
          target: reportAs,
          borderBoxSize: [{ inlineSize: width, blockSize: height }]
        });
        if (!scheduled) {
          scheduled = true;
          queueMicrotask(() => {
            scheduled = false;
            const entries = [...pending.values()];
            pending.clear();
            if (entries.length) callback(entries);
          });
        }
      };
      record.observers.add(notify);
      subscriptions.set(record, notify);
      windowSubscription ??= Dimensions.addEventListener?.("change", () => {
        subscriptions.values().next().value?.(true);
      });
      notify();
    },
    disconnect() {
      subscriptions.forEach((notify, record) =>
        record.observers.delete(notify)
      );
      subscriptions.clear();
      pending.clear();
      windowSubscription?.remove();
      windowSubscription = undefined;
    }
  };
}
