import { Image, StyleSheet, Text, View } from "react-native";
import { InstagramConnection } from "../types";
import { Button } from "./ui";
import { colors } from "../theme/colors";

export function InstagramAccountCard({
  connection,
  onConnect,
  onRefresh,
  onDisconnect,
}: {
  connection: InstagramConnection;
  onConnect: () => void;
  onRefresh: () => void;
  onDisconnect: () => void;
}) {
  if (!connection.connected) {
    const reconnect = connection.status === "expired" || connection.status === "reconnect_required";
    return (
      <View style={styles.card}>
        <Text style={styles.eyebrow}>Instagram connection</Text>
        <Text style={styles.name}>Instagram is not connected</Text>
        {reconnect ? <Text style={styles.status}>Connection expired or revoked</Text> : null}
        <Button label={reconnect ? "Reconnect Instagram" : "Connect Instagram"} onPress={onConnect} />
      </View>
    );
  }
  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>Instagram connection</Text>
      <View style={styles.row}>
        {connection.profile_picture_url ? (
          <Image source={{ uri: connection.profile_picture_url }} style={styles.avatar} />
        ) : null}
        <View>
          <Text style={styles.name}>@{connection.username || "Instagram account"}</Text>
          <Text style={styles.status}>{connection.account_type || "Professional account"} · Connected</Text>
        </View>
      </View>
      <Text style={styles.status}>
        Last synced {connection.last_synced_at ? new Date(connection.last_synced_at).toLocaleString() : "–"}
      </Text>
      <Button label="Reauthorize Instagram" onPress={onConnect} />
      <Button label="Refresh connection" onPress={onRefresh} secondary />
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
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  eyebrow: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  avatar: { width: 42, height: 42, borderRadius: 21 },
  name: { fontWeight: "900", color: colors.ink, fontSize: 18 },
  status: { color: colors.muted },
});
