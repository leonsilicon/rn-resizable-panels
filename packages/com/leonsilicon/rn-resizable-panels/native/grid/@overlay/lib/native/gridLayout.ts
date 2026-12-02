import { createContext, useContext } from "react";
import type { ViewStyle } from "react-native";
import type { GridAxis } from "../grid/types";
import {
  getNativeLayout,
  getNativeStyle,
  type NativeLayoutElement
} from "./layout";

type Track = { start: number; size: number };

function length(value: unknown, basis: number) {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.endsWith("%")) {
    return (Number.parseFloat(value) / 100) * basis;
  }
  return 0;
}

export function getNativeGridAxis(
  axis: GridAxis,
  element: NativeLayoutElement | null,
  gutterSizes: number[],
  hasGutters: boolean,
  weights: number[]
) {
  const box = element ? getNativeLayout(element) : undefined;
  const style = element ? getNativeStyle(element) : undefined;
  const basis = box?.width ?? 0;
  const horizontal = axis === "column";
  const start = horizontal
    ? length(
        style?.paddingLeft ?? style?.paddingHorizontal ?? style?.padding,
        basis
      ) + (style?.borderLeftWidth ?? style?.borderWidth ?? 0)
    : length(
        style?.paddingTop ?? style?.paddingVertical ?? style?.padding,
        basis
      ) + (style?.borderTopWidth ?? style?.borderWidth ?? 0);
  const end = horizontal
    ? length(
        style?.paddingRight ?? style?.paddingHorizontal ?? style?.padding,
        basis
      ) + (style?.borderRightWidth ?? style?.borderWidth ?? 0)
    : length(
        style?.paddingBottom ?? style?.paddingVertical ?? style?.padding,
        basis
      ) + (style?.borderBottomWidth ?? style?.borderWidth ?? 0);
  const outerSize = (horizontal ? box?.width : box?.height) ?? 0;
  const gap = length(
    (horizontal ? style?.columnGap : style?.rowGap) ?? style?.gap,
    outerSize
  );
  const gapCount = Math.max(0, weights.length - 1) * (hasGutters ? 2 : 1);
  const availableSize = Math.max(
    0,
    outerSize -
      start -
      end -
      gap * gapCount -
      gutterSizes.reduce((sum, size) => sum + size, 0)
  );
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0) || 1;
  const gutters: Track[] = [];
  let offset = start;
  const tracks = weights.map((weight, index) => {
    if (index > 0) {
      offset += gap;
      if (hasGutters) {
        const size = gutterSizes[index] ?? 0;
        gutters[index] = { start: offset, size };
        offset += size + gap;
      }
    }
    const size = (weight / totalWeight) * availableSize;
    const track = { start: offset, size };
    offset += size;
    return track;
  });
  return { availableSize, gutters, tracks };
}

export type GridGeometry = Record<
  GridAxis,
  ReturnType<typeof getNativeGridAxis>
>;

export const NativeGridGeometryContext = createContext<GridGeometry | null>(
  null
);

function range(
  tracks: Track[],
  index: number,
  span?: number
): Track | undefined {
  const first = tracks[index];
  const last =
    tracks[span === undefined ? tracks.length - 1 : index + span - 1];
  return first && last
    ? { start: first.start, size: last.start + last.size - first.start }
    : undefined;
}

function absolute(
  column: Track | undefined,
  row: Track | undefined
): ViewStyle {
  return column && row
    ? {
        position: "absolute",
        left: column.start,
        top: row.start,
        width: column.size,
        height: row.size
      }
    : { display: "none" };
}

export function useNativeCellStyle(
  column: number,
  columnSpan: number,
  row: number,
  rowSpan: number
) {
  const geometry = useContext(NativeGridGeometryContext);
  return absolute(
    geometry ? range(geometry.column.tracks, column, columnSpan) : undefined,
    geometry ? range(geometry.row.tracks, row, rowSpan) : undefined
  );
}

export function useNativeGridlineStyle(
  axis: GridAxis,
  index: number,
  crossStart: number,
  crossSpan: number | undefined
): ViewStyle {
  const geometry = useContext(NativeGridGeometryContext);
  if (!geometry) return { display: "none" };

  const primary = geometry[axis].gutters[index];
  const { tracks, gutters } = geometry[axis === "column" ? "row" : "column"];
  const cross = range(tracks, crossStart, crossSpan);
  if (!primary || !cross) return { display: "none" };
  const before = gutters[crossStart];
  const after =
    gutters[crossSpan === undefined ? tracks.length : crossStart + crossSpan];
  const crossPosition = before?.start ?? cross.start;
  const crossEnd = after ? after.start + after.size : cross.start + cross.size;

  // Leave the gutter dimension to the gridline's own style and intrinsic
  // content. The measured maximum of all gridlines defines the shared gutter.
  return axis === "column"
    ? {
        position: "absolute",
        left: primary.start,
        top: crossPosition,
        height: crossEnd - crossPosition
      }
    : {
        position: "absolute",
        left: crossPosition,
        top: primary.start,
        width: crossEnd - crossPosition
      };
}
