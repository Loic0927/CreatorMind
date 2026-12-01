import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { connectInstagram, getConnection, getInstagramMedia, getTrackedPosts, trackPost } from "../services/api";
import { InstagramConnection, InstagramMedia, TrackedPost } from "../types";
import { Button } from "../components/ui";
import { colors } from "../theme/colors";

export function HomeScreen({ accessToken, onOpen }: { accessToken: string; onOpen: (post: TrackedPost) => void }) {
  const insets = useSafeAreaInsets();
  const [connection, setConnection] = useState<InstagramConnection | null>(null);
  const [posts, setPosts] = useState<TrackedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selector, setSelector] = useState(false);
  const [media, setMedia] = useState<InstagramMedia[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const load = useCallback(
    () =>
      Promise.all([getConnection(accessToken), getTrackedPosts(accessToken)])
        .then(([nextConnection, tracked]) => {
          setError("");
          setConnection(nextConnection);
          setPosts(tracked.items);
        })
        .catch((e) => setError(e instanceof Error ? e.message : "Could not load tracked posts."))
        .finally(() => setLoading(false)),
    [accessToken],
  );
  useEffect(() => {
    load();
  }, [load]);
  const openSelector = async () => {
    if (!connection?.connected) {
      try {
        await connectInstagram(accessToken);
        await load();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not connect Instagram.");
      }
      return;
    }
    setSelector(true);
    setMediaLoading(true);
    try {
      const result = await getInstagramMedia(accessToken);
      setMedia(result.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load Instagram posts.");
    } finally {
      setMediaLoading(false);
    }
  };
  const trackedIds = new Set(posts.map((post) => post.media.id));
  const availableMedia = media.filter((item) => !trackedIds.has(item.id));
  const orderedPosts = [...posts].sort(
    (left, right) => new Date(right.media.published_at).getTime() - new Date(left.media.published_at).getTime(),
  );
  return (
    <View style={styles.page}>
      <ScrollView
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        contentContainerStyle={styles.content}
      >
        <View style={styles.header}>
          <Text style={styles.title}>Tracked posts</Text>
          {connection?.connected ? (
            <Pressable accessibilityRole="button" onPress={openSelector} style={styles.addButton}>
              <Text style={styles.addButtonText}>Add a post</Text>
            </Pressable>
          ) : null}
        </View>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {loading ? (
          <View style={styles.loadingPanel}>
            <ActivityIndicator color={colors.sky} />
            <Text style={styles.empty}>Loading your account…</Text>
          </View>
        ) : !connection?.connected ? (
          <State message="Connect Instagram" action="Connect Instagram" onPress={openSelector} />
        ) : (
          <View style={styles.platformSection}>
            <Text style={styles.platformTitle}>Instagram</Text>
            {orderedPosts.length ? (
              <View style={styles.postGrid}>
                {orderedPosts.map((post) => {
                  const image = post.media.thumbnail_url || post.media.media_url;
                  return (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={post.media.caption || "Instagram post"}
                      key={post.tracking.id}
                      onPress={() => onOpen(post)}
                      style={styles.postTile}
                    >
                      {image ? (
                        <Image source={{ uri: image }} style={styles.postImage} />
                      ) : (
                        <View style={styles.postImage} />
                      )}
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <View style={styles.emptyPanel}>
                <Text style={styles.empty}>No tracked Instagram posts yet.</Text>
              </View>
            )}
          </View>
        )}
      </ScrollView>
      <Modal visible={selector} animationType="slide" onRequestClose={() => setSelector(false)}>
        <View style={[styles.modal, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Add a post</Text>
            <Pressable onPress={() => setSelector(false)}>
              <Text style={styles.close}>Close</Text>
            </Pressable>
          </View>
          <Text style={styles.platformTab}>Instagram</Text>
          {mediaLoading ? (
            <ActivityIndicator color={colors.sky} />
          ) : availableMedia.length === 0 ? (
            <Text style={styles.empty}>All Instagram posts are already tracked.</Text>
          ) : (
            <ScrollView horizontal contentContainerStyle={styles.mediaGrid}>
              {availableMedia.map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityLabel="Track Instagram post"
                  onPress={async () => {
                    await trackPost(accessToken, item.id);
                    setSelector(false);
                    setLoading(true);
                    await load();
                  }}
                  style={styles.mediaCell}
                >
                  {item.thumbnail_url || item.media_url ? (
                    <Image source={{ uri: item.thumbnail_url || item.media_url }} style={styles.mediaImage} />
                  ) : (
                    <View style={styles.mediaImage} />
                  )}
                  <Text numberOfLines={2} style={styles.mediaCaption}>
                    {item.caption || "Instagram post"}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>
      </Modal>
    </View>
  );
}
function State({ message, action, onPress }: { message: string; action: string; onPress: () => void | Promise<void> }) {
  return (
    <View style={styles.state}>
      <Text style={styles.stateTitle}>{message}</Text>
      <Button label={action} onPress={onPress} />
    </View>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { padding: 20, paddingBottom: 32, gap: 20 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  title: { fontSize: 30, lineHeight: 36, fontWeight: "800", color: colors.ink },
  addButton: {
    minHeight: 40,
    borderRadius: 12,
    paddingHorizontal: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
  },
  addButtonText: { color: colors.white, fontSize: 12, fontWeight: "800" },
  platformSection: { gap: 12 },
  platformTitle: { color: colors.ink, fontSize: 18, fontWeight: "900" },
  postGrid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  postTile: { width: "32%", aspectRatio: 1, backgroundColor: colors.selected, overflow: "hidden" },
  postImage: { width: "100%", height: "100%", backgroundColor: colors.lineStrong },
  emptyPanel: {
    padding: 18,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  loadingPanel: {
    padding: 18,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 12,
  },
  state: {
    padding: 22,
    borderRadius: 18,
    backgroundColor: colors.surface,
    gap: 16,
    borderWidth: 1,
    borderColor: colors.line,
  },
  stateTitle: { color: colors.ink, fontSize: 20, fontWeight: "900" },
  empty: { color: colors.muted, textAlign: "center", fontSize: 13, fontWeight: "700" },
  modal: { flex: 1, backgroundColor: colors.canvas, paddingHorizontal: 20 },
  modalHeader: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  modalTitle: { fontSize: 26, fontWeight: "800", color: colors.ink },
  close: { color: colors.primary, fontWeight: "700" },
  platformTab: {
    minHeight: 44,
    paddingHorizontal: 16,
    paddingTop: 14,
    borderBottomWidth: 2,
    borderBottomColor: colors.primary,
    color: colors.primary,
    fontSize: 14,
    fontWeight: "900",
    alignSelf: "flex-start",
  },
  mediaGrid: { gap: 12, paddingVertical: 16 },
  mediaCell: { width: 132, borderRadius: 16, overflow: "hidden", backgroundColor: colors.selected },
  mediaImage: { width: "100%", aspectRatio: 1, backgroundColor: colors.selected },
  mediaCaption: { minHeight: 48, padding: 8, color: colors.ink, fontSize: 12, fontWeight: "800" },
  error: { color: colors.danger, fontSize: 13 },
});
