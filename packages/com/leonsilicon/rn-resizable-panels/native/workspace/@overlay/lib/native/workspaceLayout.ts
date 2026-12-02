import { useCallback } from "react";
import { I18nManager, type View } from "react-native";
import {
  getNativeLayout,
  getNativeRect,
  getNativeStyle,
  useNativeLayoutRef,
  type NativeStyle,
  type NativeLayoutElement,
  type NativeRect
} from "./layout";

export function useWorkspaceLayout(
  setElement?: (element: NativeLayoutElement | null) => void,
  style?: NativeStyle
) {
  const externalRef = useCallback(
    (view: View | null) => setElement?.(view),
    [setElement]
  );
  return useNativeLayoutRef(externalRef, style);
}

export function getWorkspaceDirection(
  element: NativeLayoutElement | null | undefined
) {
  const direction = element ? getNativeStyle(element)?.direction : undefined;
  return direction === "rtl" || (direction !== "ltr" && I18nManager.isRTL);
}

export function containsPoint(rect: NativeRect, x: number, y: number) {
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    x >= rect.left &&
    x <= rect.right &&
    y >= rect.top &&
    y <= rect.bottom
  );
}

export function getHostSize(
  element: object | null,
  orientation: "horizontal" | "vertical"
) {
  const layout = element ? getNativeLayout(element) : undefined;
  return (orientation === "horizontal" ? layout?.width : layout?.height) ?? 0;
}

export function getNativeChromeSize(
  tabset: NativeLayoutElement,
  panels: NativeLayoutElement
) {
  const outer = getNativeRect(tabset);
  const inner = getNativeRect(panels);
  return {
    width: Math.max(0, outer.width - inner.width),
    height: Math.max(0, outer.height - inner.height)
  };
}

const collapsed = new WeakSet<object>();
export function setNativeCollapsed(element: object, value: boolean) {
  if (value) collapsed.add(element);
  else collapsed.delete(element);
}
export function getNativeCollapsed(element: object) {
  return collapsed.has(element);
}

export type TabListOverflowState = {
  hidden: string[];
  hiddenOrClipped: string[];
};

let nextId = 0;

export function getNativeWorkspaceIdBytes() {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    return globalThis.crypto.getRandomValues(bytes);
  }

  // Workspace node ids identify layout entries and do not carry authority.
  // Preserve their hex encoding on React Native runtimes without Web Crypto.
  for (let index = 0; index < 12; index++) {
    bytes[index] = Math.floor(Math.random() * 256);
  }
  new DataView(bytes.buffer).setUint32(12, nextId++);
  return bytes;
}
