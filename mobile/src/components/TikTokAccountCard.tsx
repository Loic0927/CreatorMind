import type { TikTokConnection } from "../types";
import { ConnectionCard, ConnectionHelp } from "./ConnectionCard";

export function TikTokAccountCard({
  connection,
  onConnect,
  onDisconnect,
}: {
  connection: TikTokConnection;
  onConnect: () => void;
  onDisconnect: () => void;
}) {
  return (
    <ConnectionCard
      platform="TikTok"
      handle={connection.connected ? connection.display_name || "TikTok account" : undefined}
      action={connection.connected ? "Log out" : "Connect TikTok"}
      onPress={connection.connected ? onDisconnect : onConnect}
    >
      {!connection.connected ? (
        <>
          <ConnectionHelp>
            Connect TikTok from web Settings. The current TikTok callback returns to the website and cannot reopen this
            app.
          </ConnectionHelp>
          {!connection.configured ? (
            <ConnectionHelp>TikTok Login Kit must also be configured on the server.</ConnectionHelp>
          ) : null}
        </>
      ) : null}
    </ConnectionCard>
  );
}
