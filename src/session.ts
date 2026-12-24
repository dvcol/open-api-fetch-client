export interface Session {
  /** Return the current credential. Storage and rotation belong to the caller. */
  getToken: () => string | undefined;
  /** A signal for the current sign-in. Abort it on logout or account replacement, not on token renewal. */
  getSignal?: () => AbortSignal;
  /** Install a new credential before resolving. Never couple it to one request's signal. */
  refresh?: () => Promise<void>;
}

interface Rotation {
  token: string;
  lifetime: AbortSignal | undefined;
  promise: Promise<void>;
}

/** Share only a pending refresh for one session and one rejected credential. */
export function createRefresh(session: Session): (token: string) => Promise<void> {
  let pending: Rotation | undefined;

  async function rotate(lifetime: AbortSignal | undefined): Promise<void> {
    // Register the rotation before invoking a potentially reentrant refresh callback.
    await Promise.resolve();
    lifetime?.throwIfAborted();
    await session.refresh?.();
  }

  return async (token: string): Promise<void> => {
    if (session.getToken() !== token) return;
    const lifetime = session.getSignal?.();
    if (pending?.token === token && pending.lifetime === lifetime) {
      await pending.promise;
      return;
    }
    const rotation = { token, lifetime, promise: rotate(lifetime) };
    pending = rotation;
    try {
      await rotation.promise;
    } finally {
      if (pending === rotation) pending = undefined;
    }
  };
}
