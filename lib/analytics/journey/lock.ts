type LockManagerLike = {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
};

/**
 * Tabs share one origin lock so the first page views do not each create a session.
 * The cookie is HttpOnly, so the browser lock is what orders those requests.
 */
export async function withVisitLock<T>(
  task: () => Promise<T>,
  locks?: LockManagerLike | null
): Promise<T> {
  const api =
    locks === undefined
      ? typeof navigator === "undefined"
        ? null
        : (navigator.locks as LockManagerLike | undefined)
      : locks;
  if (!api?.request) return task();
  return api.request("aga-visit", task);
}
