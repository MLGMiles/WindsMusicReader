/**
 * Small key-value storage that survives restarts (sign-in, sync limits). On the web this is
 * the browser's own localStorage. While a page is rendered on the server (where there is no
 * localStorage), an in-memory stand-in is used.
 */
function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value)),
  };
}

export const kvStorage: Storage =
  typeof window !== "undefined" && typeof window.localStorage !== "undefined"
    ? window.localStorage
    : memoryStorage();
