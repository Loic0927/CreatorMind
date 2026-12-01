import { useCallback, useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { InstagramAccountCard } from "../components/InstagramAccountCard";
import { TikTokAccountCard } from "../components/TikTokAccountCard";
import { Button } from "../components/ui";
import {
  connectInstagram,
  deleteAccount,
  disconnectInstagram,
  disconnectTikTok,
  getConnection,
  getTikTokConnection,
} from "../services/api";
import { clearSession } from "../services/auth";
import { legalUrl } from "../config/environment";
import { InstagramConnection, TikTokConnection } from "../types";
import { colors } from "../theme/colors";

export function SettingsScreen({
  email,
  accessToken,
  onLogout,
  onAccountDeleted,
}: {
  email: string;
  accessToken: string;
  onLogout: () => Promise<void>;
  onAccountDeleted: () => void;
}) {
  const [connection, setConnection] = useState<InstagramConnection>({
    connected: false,
    configured: false,
    status: "not_connected",
  });
  const [tikTokConnection, setTikTokConnection] = useState<TikTokConnection>({
    connected: false,
    configured: false,
    status: "not_connected",
  });
  const [error, setError] = useState("");
  const load = useCallback(
    () =>
      Promise.all([getConnection(accessToken), getTikTokConnection(accessToken)])
        .then(([nextConnection, nextTikTokConnection]) => {
          setConnection(nextConnection);
          setTikTokConnection(nextTikTokConnection);
          setError("");
        })
        .catch((e) => setError(e instanceof Error ? e.message : "Could not load connection.")),
    [accessToken],
  );
  useEffect(() => {
    load();
  }, [load]);
  const connect = async () => {
    try {
      await connectInstagram(accessToken);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not connect Instagram.");
    }
  };
  const confirmDisconnect = () =>
    Alert.alert("Log out of Instagram?", "PostBridge will stop tracking this connection until you connect it again.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Log out",
        style: "destructive",
        onPress: async () => {
          await disconnectInstagram(accessToken);
          await load();
        },
      },
    ]);
  const explainTikTokConnect = () =>
    Alert.alert(
      "Connect TikTok on the web",
      "The TikTok callback currently returns to PostBridge web Settings, so it cannot complete inside the mobile app.",
    );
  const refreshTikTokConnection = async () => {
    try {
      setTikTokConnection(await getTikTokConnection(accessToken));
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not refresh TikTok connection.");
    }
  };
  const confirmTikTokDisconnect = () =>
    Alert.alert("Disconnect TikTok?", "PostBridge will stop using this connection until you connect it again.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Disconnect",
        style: "destructive",
        onPress: async () => {
          await disconnectTikTok(accessToken);
          await refreshTikTokConnection();
        },
      },
    ]);
  const confirmDelete = () =>
    Alert.alert(
      "Delete PostBridge account?",
      "This permanently deletes your account, connected Instagram data, tracking history and analyses.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete account",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteAccount(accessToken);
              await clearSession();
              onAccountDeleted();
            } catch (e) {
              setError(e instanceof Error ? e.message : "Account deletion failed.");
            }
          },
        },
      ],
    );
  const openLegal = (path: "/privacy" | "/terms") => {
    void WebBrowser.openBrowserAsync(legalUrl(path)).catch(() => setError("Could not open this page."));
  };
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.title}>Settings</Text>
      <View style={styles.card}>
        <Text style={styles.eyebrow}>Signed in as</Text>
        <Text style={styles.email}>{email}</Text>
        <View style={styles.accountActions}>
          <View style={styles.accountAction}>
            <Button label="Log out" onPress={onLogout} secondary />
          </View>
          <View style={styles.accountAction}>
            <Button label="Delete account" onPress={confirmDelete} secondary />
          </View>
        </View>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <InstagramAccountCard
        connection={connection}
        onConnect={connect}
        onRefresh={load}
        onDisconnect={confirmDisconnect}
      />
      <TikTokAccountCard
        connection={tikTokConnection}
        onConnect={explainTikTokConnect}
        onRefresh={() => void refreshTikTokConnection()}
        onDisconnect={confirmTikTokDisconnect}
      />
      <View style={styles.legalLinks}>
        <Pressable accessibilityRole="link" onPress={() => openLegal("/privacy")}>
          <Text style={styles.link}>Privacy</Text>
        </Pressable>
        <Text style={styles.legalSeparator}>·</Text>
        <Pressable accessibilityRole="link" onPress={() => openLegal("/terms")}>
          <Text style={styles.link}>Terms</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 32, gap: 14 },
  title: { fontSize: 30, lineHeight: 36, fontWeight: "800", color: colors.ink },
  card: {
    padding: 18,
    borderRadius: 18,
    backgroundColor: colors.surface,
    gap: 14,
    borderWidth: 1,
    borderColor: colors.line,
  },
  eyebrow: { color: colors.muted, fontSize: 12, fontWeight: "800", letterSpacing: 0.8, textTransform: "uppercase" },
  email: { fontWeight: "900", color: colors.ink, fontSize: 17 },
  accountActions: { flexDirection: "row", gap: 12, marginTop: 8 },
  accountAction: { flex: 1 },
  error: { color: colors.danger },
  legalLinks: { flexDirection: "row", justifyContent: "center", gap: 9, paddingTop: 8 },
  link: { color: colors.primary, fontSize: 13, fontWeight: "800", textDecorationLine: "underline" },
  legalSeparator: { color: colors.muted, fontSize: 13 },
});
