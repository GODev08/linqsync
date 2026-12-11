/**
 * Supabase holds an auth lock while onAuthStateChange runs. Any awaited
 * supabase.* call inside that callback (or before sign-in finishes notifying
 * subscribers) can deadlock. Defer work until the next task.
 */
export function afterAuthLock<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      fn().then(resolve).catch(reject);
    }, 0);
  });
}

export function deferAuthSideEffect(fn: () => void | Promise<void>): void {
  setTimeout(() => {
    void fn();
  }, 0);
}
