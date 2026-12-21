import { kvStorage } from "@/lib/kv-storage";
import { clearUserFiles } from "@/lib/storage";

/**
 * Remembers which account this device's data belongs to. Signing out keeps the data; when a
 * *different* account signs in, the previous account's scores, practice log and recordings are
 * removed first, so they are never uploaded to the new account.
 */

const KEY = "account.userId";

type Listener = (switched: boolean) => void;
const listeners = new Set<Listener>();

/** Called after an account is claimed; `switched` is true when the previous data was removed. */
export function subscribeAccount(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True once this device's data is known to belong to this user (so it may be synced). */
export function accountClaimed(userId: string) {
  try {
    return kvStorage.getItem(KEY) === userId;
  } catch {
    return true;
  }
}

/** Forget which account the data belongs to (the account was deleted); the next sign-in keeps it. */
export function releaseAccount() {
  try {
    kvStorage.removeItem(KEY);
  } catch {
    // Nothing to forget.
  }
}

/**
 * Call when a user is signed in, before anything is synced. Returns true if a different
 * account's data was removed from this device.
 */
export function claimAccount(userId: string) {
  let switched = false;
  try {
    const last = kvStorage.getItem(KEY);
    if (last === userId) return false;
    switched = !!last;
    if (switched) clearUserFiles();
    kvStorage.setItem(KEY, userId);
  } catch (error) {
    console.warn("Switching accounts failed", error);
  }
  for (const listener of listeners) listener(switched);
  return switched;
}
