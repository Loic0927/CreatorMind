import type { InstagramConnection } from "../types";
import { ConnectionCard, ConnectionHelp } from "./ConnectionCard";

export function InstagramAccountCard({
  connection,
  onConnect,
  onDisconnect,
}: {
  connection: InstagramConnection;
  onConnect: () => void;
  onDisconnect: () => void;
}) {
  const reconnect = connection.status === "expired" || connection.status === "reconnect_required";
  const connectLabel = reconnect ? "Reconnect Instagram" : "Connect Instagram";
  return (
    <ConnectionCard
      platform="Instagram"
      handle={connection.connected ? connection.username || "Instagram account" : undefined}
      action={connection.connected ? "Log out" : connectLabel}
      onPress={connection.connected ? onDisconnect : onConnect}
    >
      {!connection.connected && reconnect ? <ConnectionHelp>Connection expired or revoked</ConnectionHelp> : null}
    </ConnectionCard>
  );
}
