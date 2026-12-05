// What of an Auth request may go on a wide event. Better Auth's
// `/reset-password/<token>` route carries a reset token in the path, so that
// segment is replaced. The query never gets here: the caller drops it, since
// it can carry OAuth codes and state.
export const loggablePath = (path: string) =>
  path.replace(/\/reset-password\/[^/]+/u, "/reset-password/:token");
