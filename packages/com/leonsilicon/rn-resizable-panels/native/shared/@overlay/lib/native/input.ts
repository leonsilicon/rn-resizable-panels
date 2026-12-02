let coarse = true;

export function recordNativePointerType(pointerType: string) {
  coarse = pointerType === "touch";
}

export function isNativeCoarsePointer() {
  return coarse;
}
