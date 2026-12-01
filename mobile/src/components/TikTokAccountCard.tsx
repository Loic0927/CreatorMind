import { StyleSheet, Text, View } from "react-native";
import { TikTokConnection } from "../types";
import { Button } from "./ui";
import { colors } from "../theme/colors";

export function TikTokAccountCard({
  connection,
  onConnect,
  onDisconnect,
}: {
  connection: TikTokConnection;
  onConnect: () => void;
  onDisconnect: () => void;
}) {
  if (!connection.connected) {
    return (
      <View style={styles.card}>
        <Text style={styles.eyebrow}>TikTok connection</Text>
        <Text style={styles.name}>TikTok is not connected</Text>
        <Button label="Connect TikTok" onPress={onConnect} />
        <Text style={styles.helper}>
          Connect TikTok from web Settings. The current TikTok callback returns to the website and cannot reopen this
          app.
        </Text>
        {!connection.configured ? (
          <Text style={styles.helper}>TikTok Login Kit must also be configured on the server.</Text>
        ) : null}
      </View>
    );
  }
  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>TikTok connection</Text>
      <Text numberOfLines={1} style={styles.name}>
        @{connection.display_name || "TikTok account"}
      </Text>
      {connection.updated_at ? (
        <Text style={styles.helper}>Last synced {new Date(connection.updated_at).toLocaleString()}</Text>
      ) : null}
      <Button label="Log out" onPress={onDisconnect} secondary />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 18,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 12,
  },
  eyebrow: { color: colors.muted, fontSize: 12, fontWeight: "800", letterSpacing: 0.8, textTransform: "uppercase" },
  name: { fontWeight: "900", color: colors.ink, fontSize: 18 },
  helper: { color: colors.muted, fontSize: 12, lineHeight: 18 },
});
