import "expo-sqlite/localStorage/install";

/** Small key-value storage that survives restarts (sign-in, sync limits). Backed by SQLite on iOS and Android. */
export const kvStorage: Storage = globalThis.localStorage;
