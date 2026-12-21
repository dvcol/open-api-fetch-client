export interface Session {
  /** Return the current credential. Storage and rotation belong to the caller. */
  getToken: () => string | undefined;
  /** Install a new credential before resolving. Never couple it to one request's signal. */
  refresh?: () => Promise<void>;
}

/** Stop waiting without cancelling the other subscribers to a credential refresh. */
async function waitForRefresh(pending: Promise<void>, signal?: AbortSignal | null): Promise<void> {
  if (!signal) {
    await pending;
    return;
  }
  signal.throwIfAborted();
  const cancelled = Promise.withResolvers<never>();
  const onAbort = (): void => {
    cancelled.reject(signal.reason);
  };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    await Promise.race([pending, cancelled.promise]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

/** Share only a pending refresh for one session and one rejected credential. */
export function createRefresh(session: Session): (token: string, signal?: AbortSignal | null) => Promise<void> {
  let pending: { token: string; promise: Promise<void> } | undefined;

  async function rotate(token: string): Promise<void> {
    try {
      // Register the in-flight promise before a synchronous refresh failure can clear it.
      await Promise.resolve();
      await session.refresh?.();
    } finally {
      if (pending?.token === token) pending = undefined;
    }
  }

  return async (token: string, signal?: AbortSignal | null): Promise<void> => {
    signal?.throwIfAborted();
    if (session.getToken() !== token) return;
    if (pending?.token !== token) pending = { token, promise: rotate(token) };
    await waitForRefresh(pending.promise, signal);
  };
}
