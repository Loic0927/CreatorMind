import { Image, StyleSheet, Text, View } from "react-native";
import { TikTokConnection } from "../types";
import { Button } from "./ui";
import { colors } from "../theme/colors";

export function TikTokAccountCard({
  connection,
  onConnect,
  onRefresh,
  onDisconnect,
}: {
  connection: TikTokConnection;
  onConnect: () => void;
  onRefresh: () => void;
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
      <View style={styles.row}>
        {connection.avatar_url ? <Image source={{ uri: connection.avatar_url }} style={styles.avatar} /> : null}
        <View style={styles.accountText}>
          <Text numberOfLines={1} style={styles.name}>
            @{connection.display_name || "TikTok account"}
          </Text>
          <Text style={styles.helper}>{connection.status || "Connected"}</Text>
        </View>
      </View>
      <Button label="Refresh connection" onPress={onRefresh} secondary />
      <Button label="Disconnect" onPress={onDisconnect} secondary />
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
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  accountText: { flex: 1 },
  eyebrow: { color: colors.muted, fontSize: 12, fontWeight: "800", letterSpacing: 0.8, textTransform: "uppercase" },
  avatar: { width: 42, height: 42, borderRadius: 21 },
  name: { fontWeight: "900", color: colors.ink, fontSize: 18 },
  helper: { color: colors.muted, fontSize: 12, lineHeight: 18 },
});
