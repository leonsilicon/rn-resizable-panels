// Native apps can supply a durable synchronous adapter (for example MMKV).
// Default storage is scoped to this JS runtime, matching a session lifetime.
const values = new Map<string, string>();

export const defaultLayoutStorage = {
  getItem(key: string): string | null {
    return values.get(key) ?? null;
  },
  setItem(key: string, value: string) {
    values.set(key, value);
  }
};
