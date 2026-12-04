// The live connection's state, always on screen. Quiet while connected.
import { cn } from "cn";
import { absurd } from "effect/Function";

import type { SessionConnection } from "../../lib/session-client";

const connectionText = (connection: SessionConnection) => {
  switch (connection._tag) {
    case "Connecting": {
      return "Connecting…";
    }

    case "Connected": {
      return "Live";
    }

    case "Reconnecting": {
      return connection.offline
        ? "Offline. Waiting for a network…"
        : "Reconnecting…";
    }

    case "Closed": {
      return "Disconnected";
    }

    default: {
      return absurd<string>(connection);
    }
  }
};

export const ConnectionStatus = ({
  connection,
}: {
  connection: SessionConnection;
}) => (
  <output
    aria-live="polite"
    className={cn(
      "flex items-center gap-1.5 text-sm",
      connection._tag === "Connected"
        ? "text-muted-foreground"
        : "text-destructive font-medium"
    )}
    data-connection={connection._tag}
  >
    <span
      aria-hidden
      className={cn(
        "size-2 rounded-full",
        connection._tag === "Connected"
          ? "bg-muted-foreground"
          : "bg-destructive"
      )}
    />
    {connectionText(connection)}
  </output>
);
