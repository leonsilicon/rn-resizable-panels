import { useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  type GestureResponderEvent,
  type ViewProps
} from "react-native";
import { useStableCallback } from "../shared/hooks/useStableCallback";
import type { UpdateModel } from "../workspace/contexts/WorkspaceContext";
import { getModelIndex } from "../workspace/models/getModelIndex";
import { getModelTabsets } from "../workspace/models/getModelTabsets";
import { raiseFloatingTabset } from "../workspace/models/raiseFloatingTabset";
import { updateTabset } from "../workspace/models/updateTabset";
import type {
  DragNode,
  DragOrigin,
  DragPoint,
  DragSource,
  ExternalDragOptions,
  ExternalDragResult,
  FloatingTabsetRect,
  MinimumSize,
  TabDropTarget,
  TabNode,
  WorkspaceDropEdge,
  WorkspaceModel
} from "../workspace/types";
import type { DragStore } from "../workspace/utils/createDragStore";
import type { TabsetElementRegistry } from "../workspace/utils/createTabsetElementRegistry";
import { clampFloatingPosition } from "../workspace/utils/clampFloatingPosition";
import { getDropRegion } from "../workspace/utils/getDropRegion";
import { isTabsetDragDisabled } from "../workspace/utils/isTabsetDragDisabled";
import {
  resizeFloatingRect,
  type FloatingGesture
} from "../workspace/hooks/useFloatingTabsetGesture";
import {
  getNativeLayout,
  getNativeRect,
  type NativeLayoutElement
} from "./layout";
import { containsPoint, getWorkspaceDirection } from "./workspaceLayout";

export type NativeWorkspaceDragEvent = GestureResponderEvent & {
  copy?: boolean;
  subscribe?: (handlers: {
    move: (event: GestureResponderEvent) => void;
    release: (event: GestureResponderEvent) => void;
    cancel: () => void;
  }) => () => void;
};

export type NativeWorkspaceDropData = {
  types: readonly string[];
  getData: (type: string) => string;
};

type ExternalDrop = {
  types: string[];
  createTab: (
    data: NativeWorkspaceDropData,
    target: TabDropTarget
  ) => TabNode | null | undefined;
};

type DragOptions = {
  canCopy: (node: DragNode) => boolean;
  canTearOff: (source: DragSource) => boolean;
  disabled: boolean;
  dragGroup: string | undefined;
  dragStore: DragStore;
  getAcceptExternalDrop: () => ExternalDrop | undefined;
  getDragNode: (source: DragSource) => DragNode | undefined;
  getFloatingMinimumSize: (tabsetId: string) => MinimumSize;
  getDragSourceInfo: () => unknown;
  getLayoutElement: () => NativeLayoutElement | null;
  getModel: () => WorkspaceModel;
  getRootElement: () => NativeLayoutElement | null;
  isDropDisabled: (
    source: DragSource,
    target: TabDropTarget,
    copy: boolean
  ) => boolean;
  isExternalDropDisabled: (
    node: DragNode,
    target: TabDropTarget,
    copy: boolean,
    origin: DragOrigin
  ) => boolean;
  isNewTabDropDisabled: (tab: TabNode, target: TabDropTarget) => boolean;
  onDrop: (
    source: DragSource,
    target: TabDropTarget,
    copy: boolean,
    canMove: boolean
  ) => boolean;
  onNewTabDrop: (tab: TabNode, target: TabDropTarget) => boolean;
  onTearOff: (
    source: DragSource,
    point: { screenX: number; screenY: number }
  ) => void;
  onTransferIn: (
    node: DragNode,
    target: TabDropTarget,
    copy: boolean,
    origin: DragOrigin
  ) => boolean;
  onTransferOut: (source: DragSource) => boolean;
  tabsetElements: TabsetElementRegistry;
  updateModel: UpdateModel;
  workspaceId: string;
};

type Surface = {
  options: DragOptions;
  setIncoming: (value: boolean) => void;
};

const surfaces = new Set<Surface>();

type Gesture = {
  identifier: string;
  start: DragPoint;
  active: boolean;
  copy: boolean;
  copyOnDrop?: boolean;
  tearOff?: boolean;
  stop?: (() => void) | undefined;
} & (
  | { source: DragSource }
  | {
      newTab: ExternalDragOptions;
      resolve: (value: ExternalDragResult) => void;
    }
  | {
      tabsetId: string;
      gesture: FloatingGesture;
      originalRect: FloatingTabsetRect;
      nextRect?: FloatingTabsetRect;
    }
);

function point(event: GestureResponderEvent): DragPoint {
  return { clientX: event.nativeEvent.pageX, clientY: event.nativeEvent.pageY };
}

function getTarget(
  options: DragOptions,
  position: DragPoint,
  source?: DragSource
): TabDropTarget | undefined {
  const { clientX: x, clientY: y } = position;
  const model = options.getModel();
  const index = getModelIndex(model);
  const check = (element: NativeLayoutElement | null | undefined) =>
    element ? containsPoint(getNativeRect(element), x, y) : false;
  const tabsets = [
    ...(model.floating ?? []).slice().reverse(),
    ...getModelTabsets(model).filter(
      (tabset) =>
        !index.floatingTabsetIds.has(tabset.id) &&
        (model.maximizedTabsetId === undefined ||
          tabset.id === model.maximizedTabsetId)
    )
  ];
  for (const tabset of tabsets) {
    const elements = options.tabsetElements.get(tabset.id);
    if (!elements || !check(elements.tabset)) continue;
    if (check(elements?.tabList) || check(elements?.header)) {
      const vertical =
        elements?.tabPlacement === "left" || elements?.tabPlacement === "right";
      const rtl = !vertical && getWorkspaceDirection(elements?.tabList);
      const cursor = vertical ? y : x;
      const index = tabset.tabs.findIndex(({ id }) => {
        const host = elements?.tabs.get(id);
        if (!host) return false;
        const bounds = getNativeLayout(host);
        const list = elements.tabList && getNativeRect(elements.tabList);
        if (!bounds || !list) return false;
        const midpoint =
          (vertical
            ? list.top + bounds.y + bounds.height / 2
            : list.left + bounds.x + bounds.width / 2) -
          elements.tabScrollOffset;
        return rtl ? cursor > midpoint : cursor < midpoint;
      });
      if (source?.type === "tabset" && source.tabsetId === tabset.id) return;
      return {
        index: index < 0 ? tabset.tabs.length : index,
        tabsetId: tabset.id
      };
    }
    if (elements?.panels && check(elements.panels)) {
      if (source?.type === "tabset" && source.tabsetId === tabset.id) return;
      const floating = index.floatingTabsetIds.has(tabset.id);
      const region =
        floating || model.maximizedTabsetId
          ? "center"
          : getDropRegion(getNativeRect(elements.panels), x, y);
      const ownTab =
        source?.type === "tab" &&
        index.tabsetsByTabId.get(source.tabId)?.id === tabset.id;
      if (ownTab && tabset.tabs.length === 1 && !tabset.keepWhenEmpty) return;
      if (region === "center" || floating || model.root.type !== "split") {
        return { region, tabsetId: tabset.id };
      }
      const edge = workspaceEdge(
        options.getLayoutElement(),
        options.getRootElement(),
        x,
        y
      );
      return edge ? { edge } : { region, tabsetId: tabset.id };
    }
    return;
  }
  const edge =
    !model.maximizedTabsetId && model.root.type === "split"
      ? workspaceEdge(
          options.getLayoutElement(),
          options.getRootElement(),
          x,
          y
        )
      : undefined;
  if (edge) return { edge };
}

function workspaceEdge(
  element: NativeLayoutElement | null,
  root: NativeLayoutElement | null,
  x: number,
  y: number
): WorkspaceDropEdge | undefined {
  if (!element || !root || !containsPoint(getNativeRect(root), x, y)) return;
  const rect = getNativeRect(element);
  const candidates: [WorkspaceDropEdge, number][] = [
    ["left", x - rect.left],
    ["right", rect.right - x],
    ["top", y - rect.top],
    ["bottom", rect.bottom - y]
  ];
  const [edge, distance] = candidates.reduce((a, b) => (a[1] <= b[1] ? a : b));
  return distance < 16 ? edge : undefined;
}

export function useNativeWorkspaceGestures(options: DragOptions) {
  const gestureRef = useRef<Gesture | null>(null);
  const targetRef = useRef<{
    surface: Surface;
    target: TabDropTarget;
    canMove: boolean;
  } | null>(null);
  const [previewPoint, setPreviewPoint] = useState<DragPoint>();
  const [dragSource, setDragSource] = useState<DragSource>();
  const [newTabPreview, setNewTabPreview] = useState<ExternalDragOptions>();
  const [floatingPreview, setFloatingPreview] = useState<{
    id: string;
    rect: FloatingTabsetRect;
  }>();
  const [isCopy, setIsCopy] = useState(false);
  const [isTearOff, setIsTearOff] = useState(false);
  const [isNativeDragOver, setIncoming] = useState(false);
  const surface = useMemo(() => ({ options, setIncoming }), []);
  surface.options = options;

  const clearTarget = () => {
    const previous = targetRef.current;
    targetRef.current = null;
    previous?.surface.options.dragStore.setDropTarget(undefined);
    if (previous && previous.surface !== surface)
      previous.surface.setIncoming(false);
  };

  const move = useStableCallback((event: GestureResponderEvent) => {
    const gesture = gestureRef.current;
    if (!gesture || event.nativeEvent.identifier !== gesture.identifier) return;
    const position = point(event);
    const dx = position.clientX - gesture.start.clientX;
    const dy = position.clientY - gesture.start.clientY;
    if (!gesture.active && Math.hypot(dx, dy) < 5) return;
    if (!gesture.active) {
      gesture.active = true;
      if ("source" in gesture) {
        setDragSource(gesture.source);
        options.dragStore.setDragSource(gesture.source);
      } else if ("newTab" in gesture) {
        setNewTabPreview(gesture.newTab);
      }
    }

    const layoutElement = options.getLayoutElement();
    if ("gesture" in gesture) {
      if (!layoutElement) return;
      const layout = getNativeRect(layoutElement);
      const { originalRect: start, tabsetId } = gesture;
      const tabset = options.tabsetElements.get(tabsetId);
      const header = tabset?.header && getNativeRect(tabset.header);
      const frame = tabset?.tabset && getNativeRect(tabset.tabset);
      const bounds =
        header && frame
          ? {
              width: header.width,
              height: header.height,
              left: header.left - frame.left,
              top: header.top - frame.top
            }
          : { width: start.width, height: 24, left: 0, top: 0 };
      const rect =
        gesture.gesture === "move"
          ? {
              ...start,
              ...clampFloatingPosition(
                { x: start.x + dx, y: start.y + dy },
                bounds,
                layout
              )
            }
          : resizeFloatingRect(
              start,
              gesture.gesture,
              dx,
              dy,
              options.getFloatingMinimumSize(tabsetId),
              layout
            );
      gesture.nextRect = rect;
      setFloatingPreview({ id: tabsetId, rect });
      return;
    }

    const source = "source" in gesture ? gesture.source : undefined;
    const node = source ? options.getDragNode(source) : undefined;
    const copy = gesture.copy && !!node && options.canCopy(node);
    const origin = {
      sourceWorkspaceId: options.workspaceId,
      sourceInfo: options.getDragSourceInfo()
    };
    const candidates = Array.from(surfaces)
      .reverse()
      .filter((candidate) => {
        if (
          candidate !== surface &&
          (!options.dragGroup ||
            candidate.options.dragGroup !== options.dragGroup)
        )
          return false;
        const root = candidate.options.getRootElement();
        return (
          root &&
          containsPoint(getNativeRect(root), position.clientX, position.clientY)
        );
      });
    const destination = candidates[0];
    const raw =
      destination &&
      getTarget(
        destination.options,
        position,
        destination === surface && !copy ? source : undefined
      );
    const rejected =
      !raw ||
      !destination ||
      destination.options.disabled ||
      ("newTab" in gesture
        ? gesture.newTab.tab
          ? destination.options.isNewTabDropDisabled(gesture.newTab.tab, raw)
          : !destination.options
              .getAcceptExternalDrop()
              ?.types.some((type) =>
                gesture.newTab.data?.types.some(
                  (incoming) => incoming.toLowerCase() === type.toLowerCase()
                )
              )
        : !node ||
          (destination === surface
            ? options.isDropDisabled(gesture.source, raw, copy)
            : destination.options.isExternalDropDisabled(
                node,
                raw,
                copy,
                origin
              )));
    if (targetRef.current?.surface !== destination || rejected) clearTarget();
    if (!rejected && destination && raw) {
      targetRef.current = {
        surface: destination,
        target: raw,
        canMove: !copy || !!getTarget(destination.options, position, source)
      };
      destination.options.dragStore.setDropTarget(raw);
      if (destination !== surface) destination.setIncoming(true);
    }
    gesture.copyOnDrop = copy;
    gesture.tearOff = !destination && !!source && options.canTearOff(source);
    setIsCopy(copy);
    setIsTearOff(gesture.tearOff);
    setPreviewPoint(position);
  });

  const stop = useStableCallback(
    (event: GestureResponderEvent | undefined, commit: boolean) => {
      const gesture = gestureRef.current;
      if (
        !gesture ||
        (event && event.nativeEvent.identifier !== gesture.identifier)
      )
        return;
      const destination = targetRef.current;
      gestureRef.current = null;
      gesture.stop?.();
      clearTarget();
      options.dragStore.setDragSource(undefined);
      setDragSource(undefined);
      setNewTabPreview(undefined);
      setPreviewPoint(undefined);
      setFloatingPreview(undefined);
      setIsTearOff(false);
      setIsCopy(false);

      if ("newTab" in gesture) {
        let result: ExternalDragResult = null;
        try {
          if (commit && gesture.active && destination) {
            const receiving = destination.surface.options;
            const { target } = destination;
            const tab =
              gesture.newTab.tab ??
              (gesture.newTab.data &&
                receiving
                  .getAcceptExternalDrop()
                  ?.createTab(gesture.newTab.data, target));
            if (
              tab &&
              !receiving.isNewTabDropDisabled(tab, target) &&
              receiving.onNewTabDrop(tab, target)
            ) {
              result = { target };
            }
          }
        } finally {
          gesture.resolve(result);
        }
      } else if (commit && gesture.active) {
        if ("gesture" in gesture) {
          const rect = gesture.nextRect;
          if (rect) {
            options.updateModel(
              gesture.gesture === "move" ? "move" : "resize",
              true,
              (model) => updateTabset(model, gesture.tabsetId, rect)
            );
          }
        } else if (destination?.surface === surface) {
          options.onDrop(
            gesture.source,
            destination.target,
            gesture.copyOnDrop === true,
            destination.canMove
          );
        } else if (destination) {
          const node = options.getDragNode(gesture.source);
          if (
            node &&
            destination.surface.options.onTransferIn(
              node,
              destination.target,
              gesture.copyOnDrop === true,
              {
                sourceInfo: options.getDragSourceInfo(),
                sourceWorkspaceId: options.workspaceId
              }
            )
          )
            options.onTransferOut(gesture.source);
        } else if (event && gesture.tearOff) {
          options.onTearOff(gesture.source, {
            screenX: event.nativeEvent.pageX,
            screenY: event.nativeEvent.pageY
          });
        }
      }
    }
  );

  useEffect(() => {
    surfaces.add(surface);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") stop(undefined, false);
    });
    return () => {
      subscription.remove();
      surfaces.delete(surface);
      stop(undefined, false);
    };
  }, [surface, stop]);

  function begin(event: NativeWorkspaceDragEvent) {
    return {
      identifier: event.nativeEvent.identifier,
      start: point(event),
      active: false,
      copy: event.copy === true
    };
  }

  const startTabDrag = useStableCallback(
    (tabId: string, event: GestureResponderEvent) => {
      const tab = getModelIndex(options.getModel()).tabsById.get(tabId);
      if (!options.disabled && tab && !tab.disableDrag && !gestureRef.current) {
        gestureRef.current = {
          ...begin(event),
          source: { type: "tab", tabId }
        };
      }
    }
  );

  const startTabsetDrag = useStableCallback(
    (tabsetId: string, event: GestureResponderEvent) => {
      const model = options.getModel();
      const tabset = getModelIndex(model).tabsetsById.get(tabsetId);
      if (
        tabset &&
        !isTabsetDragDisabled(
          model,
          tabset,
          options.disabled,
          options.dragGroup
        ) &&
        !gestureRef.current
      ) {
        gestureRef.current = {
          ...begin(event),
          source: { type: "tabset", tabsetId }
        };
      }
    }
  );

  const startFloatingGesture = useStableCallback(
    (
      tabsetId: string,
      gesture: FloatingGesture,
      event: GestureResponderEvent
    ) => {
      if (options.disabled || gestureRef.current) return;
      const floating = options
        .getModel()
        .floating?.find(({ id }) => id === tabsetId);
      if (!floating || floating.disableDrag) return;
      const { height, width, x, y } = floating;
      gestureRef.current = {
        ...begin(event),
        tabsetId,
        gesture,
        originalRect: { height, width, x, y }
      };
      options.updateModel("raise", true, (model) =>
        raiseFloatingTabset(model, tabsetId)
      );
    }
  );

  const startExternalDrag = useStableCallback(
    <TabData>(
      event: NativeWorkspaceDragEvent,
      options: ExternalDragOptions<TabData>
    ): Promise<ExternalDragResult> => {
      stop(undefined, false);
      return new Promise((resolve) => {
        const gesture: Gesture = { ...begin(event), newTab: options, resolve };
        gestureRef.current = gesture;
        gesture.stop = event.subscribe?.({
          move,
          release: (event) => stop(event, true),
          cancel: () => stop(undefined, false)
        });
      });
    }
  );

  const responder: ViewProps = {
    onMoveShouldSetResponderCapture: (event) => {
      const gesture = gestureRef.current;
      if (!gesture || event.nativeEvent.identifier !== gesture.identifier)
        return false;
      const { clientX, clientY } = point(event);
      const dx = Math.abs(clientX - gesture.start.clientX);
      const dy = Math.abs(clientY - gesture.start.clientY);
      if ("source" in gesture && gesture.source.type === "tab") {
        const tabset = getModelIndex(options.getModel()).tabsetsByTabId.get(
          gesture.source.tabId
        );
        const elements = tabset && options.tabsetElements.get(tabset.id);
        if (elements?.tabListOverflowing) {
          const vertical =
            elements.tabPlacement === "left" ||
            elements.tabPlacement === "right";
          if (vertical ? dy > dx : dx > dy) return false;
        }
      }
      return Math.hypot(dx, dy) >= 5;
    },
    onResponderGrant: move,
    onResponderMove: move,
    onResponderRelease: (event) => stop(event, true),
    onResponderTerminate: () => stop(undefined, false),
    onResponderTerminationRequest: () => false,
    onTouchEnd: (event) => {
      if (!gestureRef.current?.active) stop(event, false);
    },
    onTouchCancel: () => stop(undefined, false)
  };

  return {
    dragSource,
    floatingPreview,
    isCopy,
    isNativeDragOver,
    isTearOff,
    newTabPreview,
    previewPoint,
    responder,
    startExternalDrag,
    startFloatingGesture,
    startTabDrag,
    startTabsetDrag
  };
}
