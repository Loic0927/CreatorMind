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
import {
  connectInstagram,
  getConnection,
  getInstagramMedia,
  getTikTokConnection,
  getTikTokMedia,
  getTikTokTrackedPosts,
  getTrackedPosts,
  trackPost,
  trackTikTokPost,
} from "../services/api";
import {
  InstagramConnection,
  InstagramMedia,
  TikTokConnection,
  TikTokMedia,
  TikTokTrackedPost,
  TrackedPost,
} from "../types";
import { DashboardPlatform, PlatformNavigator } from "../components/PlatformNavigator";
import { Button } from "../components/ui";
import { colors } from "../theme/colors";

const disconnectedTikTok: TikTokConnection = { connected: false, configured: false, status: "not_connected" };
const metric = (value?: number | null) => (value == null ? "–" : value.toLocaleString());
const publishedTime = (value?: number | string) => {
  if (!value) return 0;
  return typeof value === "number" ? value * 1000 : new Date(value).getTime();
};
const shortDate = (value?: number | string) =>
  value
    ? new Date(publishedTime(value)).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
    : "Date unavailable";

export function HomeScreen({
  accessToken,
  onOpen,
  onOpenTikTok,
}: {
  accessToken: string;
  onOpen: (post: TrackedPost) => void;
  onOpenTikTok: (post: TikTokTrackedPost) => void;
}) {
  const insets = useSafeAreaInsets();
  const [platform, setPlatform] = useState<DashboardPlatform>("Instagram");
  const [connection, setConnection] = useState<InstagramConnection | null>(null);
  const [tikTokConnection, setTikTokConnection] = useState<TikTokConnection>(disconnectedTikTok);
  const [posts, setPosts] = useState<TrackedPost[]>([]);
  const [tikTokPosts, setTikTokPosts] = useState<TikTokTrackedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selector, setSelector] = useState(false);
  const [media, setMedia] = useState<InstagramMedia[]>([]);
  const [tikTokMedia, setTikTokMedia] = useState<TikTokMedia[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);

  const load = useCallback(
    () =>
      Promise.all([
        getConnection(accessToken),
        getTrackedPosts(accessToken),
        getTikTokConnection(accessToken).catch(() => disconnectedTikTok),
        getTikTokTrackedPosts(accessToken).catch(() => ({ items: [] })),
      ])
        .then(([nextConnection, tracked, nextTikTokConnection, trackedTikTok]) => {
          setError("");
          setConnection(nextConnection);
          setPosts(tracked.items);
          setTikTokConnection(nextTikTokConnection);
          setTikTokPosts(trackedTikTok.items);
        })
        .catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load tracked posts."))
        .finally(() => setLoading(false)),
    [accessToken],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const openSelector = async () => {
    if (platform === "Instagram" && !connection?.connected) {
      try {
        await connectInstagram(accessToken);
        await load();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not connect Instagram.");
      }
      return;
    }
    if (platform === "TikTok" && !tikTokConnection.connected) {
      setError("Connect TikTok from web Settings first. The current TikTok callback cannot return to the mobile app.");
      return;
    }
    setSelector(true);
    setMediaLoading(true);
    try {
      if (platform === "Instagram") setMedia((await getInstagramMedia(accessToken)).items);
      else setTikTokMedia((await getTikTokMedia(accessToken)).items);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : `Could not load ${platform} posts.`);
    } finally {
      setMediaLoading(false);
    }
  };

  const trackedIds = new Set(posts.map((post) => post.media.id));
  const availableMedia = media.filter((item) => !trackedIds.has(item.id));
  const trackedTikTokIds = new Set(tikTokPosts.map((post) => post.video_id));
  const availableTikTokMedia = tikTokMedia.filter((item) => !trackedTikTokIds.has(item.id));
  const orderedPosts = [...posts].sort(
    (left, right) => new Date(right.media.published_at).getTime() - new Date(left.media.published_at).getTime(),
  );
  const orderedTikTokPosts = [...tikTokPosts].sort(
    (left, right) =>
      publishedTime(right.published_at ?? right.created_at) - publishedTime(left.published_at ?? left.created_at),
  );
  const connected = platform === "Instagram" ? connection?.connected : tikTokConnection.connected;
  const availablePosts = platform === "Instagram" ? availableMedia : availableTikTokMedia;

  return (
    <View style={styles.page}>
      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => {
              setLoading(true);
              void load();
            }}
          />
        }
        contentContainerStyle={styles.content}
      >
        <View style={styles.header}>
          <Text style={styles.title}>Tracked posts</Text>
          {connected ? (
            <Pressable accessibilityRole="button" onPress={openSelector} style={styles.addButton}>
              <Text style={styles.addButtonText}>Add a post</Text>
            </Pressable>
          ) : null}
        </View>
        <PlatformNavigator
          value={platform}
          onChange={(nextPlatform) => {
            setPlatform(nextPlatform);
            setError("");
          }}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {loading ? (
          <View style={styles.loadingPanel}>
            <ActivityIndicator color={colors.sky} />
            <Text style={styles.empty}>Loading your account…</Text>
          </View>
        ) : platform === "Instagram" ? (
          !connection?.connected ? (
            <State message="Connect Instagram" action="Connect Instagram" onPress={openSelector} />
          ) : (
            <InstagramPosts posts={orderedPosts} onOpen={onOpen} />
          )
        ) : !tikTokConnection.connected ? (
          <View style={styles.state}>
            <Text style={styles.stateTitle}>TikTok is not connected</Text>
            <Text style={styles.helper}>
              Connect TikTok from web Settings first. Mobile OAuth is blocked by the current web-only callback.
            </Text>
          </View>
        ) : (
          <TikTokPosts posts={orderedTikTokPosts} onOpen={onOpenTikTok} />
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
          <Text style={styles.platformTab}>{platform}</Text>
          {mediaLoading ? (
            <ActivityIndicator color={colors.sky} />
          ) : availablePosts.length === 0 ? (
            <Text style={styles.empty}>All {platform} posts are already tracked.</Text>
          ) : (
            <ScrollView horizontal contentContainerStyle={styles.mediaGrid}>
              {platform === "Instagram"
                ? availableMedia.map((item) => (
                    <MediaChoice
                      key={item.id}
                      caption={item.caption || "Instagram post"}
                      image={item.thumbnail_url || item.media_url}
                      onPress={async () => {
                        await trackPost(accessToken, item.id);
                        setSelector(false);
                        await load();
                      }}
                    />
                  ))
                : availableTikTokMedia.map((item) => (
                    <MediaChoice
                      key={item.id}
                      caption={item.caption || "TikTok post"}
                      image={item.thumbnail_url}
                      onPress={async () => {
                        await trackTikTokPost(accessToken, item.id);
                        setSelector(false);
                        await load();
                      }}
                    />
                  ))}
            </ScrollView>
          )}
        </View>
      </Modal>
    </View>
  );
}

function InstagramPosts({ posts, onOpen }: { posts: TrackedPost[]; onOpen: (post: TrackedPost) => void }) {
  return (
    <View style={styles.platformSection}>
      <Text style={styles.platformTitle}>Instagram</Text>
      {posts.length ? (
        <View style={styles.postGrid}>
          {posts.map((post) => {
            const image = post.media.thumbnail_url || post.media.media_url;
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={post.media.caption || "Instagram post"}
                key={post.tracking.id}
                onPress={() => onOpen(post)}
                style={styles.postTile}
              >
                {image ? <Image source={{ uri: image }} style={styles.postImage} /> : <View style={styles.postImage} />}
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
  );
}

function TikTokPosts({ posts, onOpen }: { posts: TikTokTrackedPost[]; onOpen: (post: TikTokTrackedPost) => void }) {
  return (
    <View style={styles.platformSection}>
      <Text style={styles.platformTitle}>TikTok</Text>
      {posts.length ? (
        posts.map((post) => (
          <Pressable key={post.id} onPress={() => onOpen(post)} style={styles.tikTokCard}>
            {post.thumbnail_url ? (
              <Image source={{ uri: post.thumbnail_url }} style={styles.tikTokImage} />
            ) : (
              <View style={styles.tikTokImage} />
            )}
            <View style={styles.tikTokBody}>
              <Text numberOfLines={2} style={styles.tikTokCaption}>
                {post.caption || "TikTok post"}
              </Text>
              <Text style={styles.helper}>{shortDate(post.published_at ?? post.created_at)}</Text>
              <View style={styles.tikTokMetrics}>
                <SmallMetric label="Views" value={metric(post.views)} />
                <SmallMetric label="Likes" value={metric(post.likes)} />
                <SmallMetric label="Comments" value={metric(post.comments)} />
                <SmallMetric label="Shares" value={metric(post.shares)} />
                <SmallMetric label="Saves" value="–" />
              </View>
            </View>
          </Pressable>
        ))
      ) : (
        <View style={styles.emptyPanel}>
          <Text style={styles.empty}>No tracked TikTok posts yet.</Text>
        </View>
      )}
    </View>
  );
}

function SmallMetric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.smallMetric}>
      <Text style={styles.smallMetricValue}>{value}</Text>
      <Text style={styles.smallMetricLabel}>{label}</Text>
    </View>
  );
}

function MediaChoice({ caption, image, onPress }: { caption: string; image?: string; onPress: () => Promise<void> }) {
  return (
    <Pressable accessibilityLabel={`Track ${caption}`} onPress={() => void onPress()} style={styles.mediaCell}>
      {image ? <Image source={{ uri: image }} style={styles.mediaImage} /> : <View style={styles.mediaImage} />}
      <Text numberOfLines={2} style={styles.mediaCaption}>
        {caption}
      </Text>
    </Pressable>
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
  helper: { color: colors.muted, fontSize: 12 },
  empty: { color: colors.muted, textAlign: "center", fontSize: 13, fontWeight: "700" },
  tikTokCard: {
    minHeight: 126,
    flexDirection: "row",
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  tikTokImage: { width: 88, height: 112, borderRadius: 12, backgroundColor: colors.lineStrong },
  tikTokBody: { flex: 1, gap: 7 },
  tikTokCaption: { color: colors.ink, fontWeight: "900", lineHeight: 19 },
  tikTokMetrics: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  smallMetric: { width: "30%" },
  smallMetricValue: { color: colors.ink, fontSize: 13, fontWeight: "900" },
  smallMetricLabel: { color: colors.muted, fontSize: 10 },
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
