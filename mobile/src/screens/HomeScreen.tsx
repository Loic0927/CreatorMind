import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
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
  deleteTikTokTrackedPost,
  deleteTrackedPost,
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
const publishedTime = (value?: number | string) => {
  if (!value) return 0;
  return typeof value === "number" ? value * 1000 : new Date(value).getTime();
};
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
  const [selectionPlatform, setSelectionPlatform] = useState<DashboardPlatform>("Instagram");
  const [selectorError, setSelectorError] = useState("");
  const [media, setMedia] = useState<InstagramMedia[]>([]);
  const [tikTokMedia, setTikTokMedia] = useState<TikTokMedia[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [deletingId, setDeletingId] = useState("");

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

  const connectInstagramAccount = async () => {
    try {
      await connectInstagram(accessToken);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not connect Instagram.");
    }
  };

  const loadSelectionMedia = async (nextPlatform: DashboardPlatform) => {
    setSelectorError("");
    if (nextPlatform === "Instagram" && !connection?.connected) return;
    if (nextPlatform === "TikTok" && !tikTokConnection.connected) return;
    setMediaLoading(true);
    try {
      if (nextPlatform === "Instagram") setMedia((await getInstagramMedia(accessToken)).items);
      else setTikTokMedia((await getTikTokMedia(accessToken)).items);
    } catch (reason) {
      setSelectorError(reason instanceof Error ? reason.message : `Could not load ${nextPlatform} posts.`);
    } finally {
      setMediaLoading(false);
    }
  };

  const openSelector = () => {
    setSelectionPlatform(platform);
    setSelectorError("");
    setSelector(true);
    void loadSelectionMedia(platform);
  };

  const removeInstagramPost = (post: TrackedPost) =>
    Alert.alert("Remove tracked post?", "Remove this post from your tracked posts?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: async () => {
          setDeletingId(post.tracking.id);
          try {
            await deleteTrackedPost(accessToken, post.tracking.id);
            setPosts((current) => current.filter((item) => item.tracking.id !== post.tracking.id));
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Could not remove this post.");
          } finally {
            setDeletingId("");
          }
        },
      },
    ]);

  const removeTikTokPost = (post: TikTokTrackedPost) =>
    Alert.alert("Remove tracked post?", "Remove this post from your tracked posts?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: async () => {
          setDeletingId(post.id);
          try {
            await deleteTikTokTrackedPost(accessToken, post.id);
            setTikTokPosts((current) => current.filter((item) => item.id !== post.id));
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Could not remove this post.");
          } finally {
            setDeletingId("");
          }
        },
      },
    ]);

  const trackSelection = async (nextPlatform: DashboardPlatform, id: string) => {
    setMediaLoading(true);
    setSelectorError("");
    try {
      if (nextPlatform === "Instagram") await trackPost(accessToken, id);
      else await trackTikTokPost(accessToken, id);
      setSelector(false);
      await load();
    } catch (reason) {
      setSelectorError(reason instanceof Error ? reason.message : `Could not track this ${nextPlatform} post.`);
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
  const canAddPost = Boolean(connection?.connected || tikTokConnection.connected);
  const availablePosts = selectionPlatform === "Instagram" ? availableMedia : availableTikTokMedia;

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
          {canAddPost ? (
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
            <State message="Connect Instagram" action="Connect Instagram" onPress={connectInstagramAccount} />
          ) : (
            <InstagramPosts
              posts={orderedPosts}
              deletingId={deletingId}
              onOpen={onOpen}
              onRemove={removeInstagramPost}
            />
          )
        ) : !tikTokConnection.connected ? (
          <View style={styles.state}>
            <Text style={styles.stateTitle}>TikTok is not connected</Text>
            <Text style={styles.helper}>
              Connect TikTok from web Settings first. Mobile OAuth is blocked by the current web-only callback.
            </Text>
          </View>
        ) : (
          <TikTokPosts
            posts={orderedTikTokPosts}
            deletingId={deletingId}
            onOpen={onOpenTikTok}
            onRemove={removeTikTokPost}
          />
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
          <PlatformNavigator
            value={selectionPlatform}
            onChange={(nextPlatform) => {
              setSelectionPlatform(nextPlatform);
              void loadSelectionMedia(nextPlatform);
            }}
          />
          {selectorError ? <Text style={styles.error}>{selectorError}</Text> : null}
          {selectionPlatform === "TikTok" && !tikTokConnection.connected ? (
            <View style={styles.state}>
              <Text style={styles.stateTitle}>TikTok is not connected</Text>
              <Text style={styles.helper}>
                Connect TikTok from web Settings first. Mobile OAuth is blocked by the current web-only callback.
              </Text>
            </View>
          ) : selectionPlatform === "Instagram" && !connection?.connected ? (
            <State
              message="Connect Instagram"
              action="Connect Instagram"
              onPress={() => {
                setSelector(false);
                void connectInstagramAccount();
              }}
            />
          ) : mediaLoading ? (
            <ActivityIndicator color={colors.sky} />
          ) : availablePosts.length === 0 ? (
            <Text style={styles.empty}>
              {selectionPlatform === "TikTok" && !tikTokMedia.length
                ? "No public TikTok posts were found."
                : `All ${selectionPlatform} posts are already tracked.`}
            </Text>
          ) : (
            <ScrollView horizontal style={styles.mediaScroller} contentContainerStyle={styles.mediaGrid}>
              {selectionPlatform === "Instagram"
                ? availableMedia.map((item) => (
                    <MediaChoice
                      key={item.id}
                      caption={item.caption || "Instagram post"}
                      image={item.thumbnail_url || item.media_url}
                      onPress={() => trackSelection("Instagram", item.id)}
                    />
                  ))
                : availableTikTokMedia.map((item) => (
                    <MediaChoice
                      key={item.id}
                      caption={item.caption || "TikTok post"}
                      image={item.thumbnail_url}
                      onPress={() => trackSelection("TikTok", item.id)}
                    />
                  ))}
            </ScrollView>
          )}
        </View>
      </Modal>
    </View>
  );
}

function openSocialPost(permalink: string | null | undefined, openAnalyze: () => void) {
  const url = permalink?.trim();
  if (!url) {
    openAnalyze();
    return;
  }
  void Linking.openURL(url).catch(() => Alert.alert("Could not open post", "Try again, or view the post in Analyze."));
}

function InstagramPosts({
  posts,
  deletingId,
  onOpen,
  onRemove,
}: {
  posts: TrackedPost[];
  deletingId: string;
  onOpen: (post: TrackedPost) => void;
  onRemove: (post: TrackedPost) => void;
}) {
  return (
    <TrackedPostGrid
      platform="Instagram"
      deleting={Boolean(deletingId)}
      tiles={posts.map((post) => ({
        id: post.tracking.id,
        caption: post.media.caption,
        image: post.media.thumbnail_url || (post.media.media_type !== "VIDEO" ? post.media.media_url : undefined),
        onOpen: () => openSocialPost(post.media.permalink, () => onOpen(post)),
        onRemove: () => onRemove(post),
      }))}
    />
  );
}

function TikTokPosts({
  posts,
  deletingId,
  onOpen,
  onRemove,
}: {
  posts: TikTokTrackedPost[];
  deletingId: string;
  onOpen: (post: TikTokTrackedPost) => void;
  onRemove: (post: TikTokTrackedPost) => void;
}) {
  return (
    <TrackedPostGrid
      platform="TikTok"
      deleting={Boolean(deletingId)}
      tiles={posts.map((post) => ({
        id: post.id,
        caption: post.caption,
        image: post.thumbnail_url,
        onOpen: () => openSocialPost(post.permalink, () => onOpen(post)),
        onRemove: () => onRemove(post),
      }))}
    />
  );
}

type PostTile = {
  id: string;
  caption?: string | null;
  image?: string | null;
  onOpen: () => void;
  onRemove: () => void;
};

const postColumns = 3;
const postGap = 6;

function TrackedPostGrid({
  platform,
  tiles,
  deleting,
}: {
  platform: DashboardPlatform;
  tiles: PostTile[];
  deleting: boolean;
}) {
  const rows = Array.from({ length: Math.ceil(tiles.length / postColumns) }, (_, index) =>
    tiles.slice(index * postColumns, (index + 1) * postColumns),
  );
  return (
    <View style={styles.platformSection}>
      <Text style={styles.platformTitle}>{platform}</Text>
      {rows.length ? (
        <View style={styles.postGrid}>
          {rows.map((row) => (
            <View key={row[0].id} style={styles.postRow} testID="tracked-post-row">
              {row.map((tile) => (
                <View key={tile.id} style={styles.postTile}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={tile.caption || `${platform} post`}
                    onPress={tile.onOpen}
                    style={styles.postContent}
                  >
                    <PostThumbnail key={tile.image} image={tile.image} label={tile.caption || `${platform} post`} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove tracked ${platform} post`}
                    disabled={deleting}
                    hitSlop={9}
                    onPress={tile.onRemove}
                    style={styles.removeButton}
                  >
                    <Text style={styles.removeText}>×</Text>
                  </Pressable>
                </View>
              ))}
              {Array.from({ length: postColumns - row.length }, (_, index) => (
                <View key={`spacer-${index}`} style={styles.postColumn} />
              ))}
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.emptyPanel}>
          <Text style={styles.empty}>No tracked {platform} posts yet.</Text>
        </View>
      )}
    </View>
  );
}

function PostThumbnail({ image, label }: { image?: string | null; label: string }) {
  const [failed, setFailed] = useState(false);
  return image && !failed ? (
    <Image
      testID="tracked-post-thumbnail"
      source={{ uri: image }}
      style={styles.postImage}
      onError={() => setFailed(true)}
    />
  ) : (
    <View style={styles.postFallback}>
      <Text numberOfLines={2} style={styles.postFallbackText}>
        {label}
      </Text>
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
  postGrid: { gap: postGap },
  postRow: { flexDirection: "row", gap: postGap },
  postColumn: { flex: 1 },
  postTile: {
    flex: 1,
    minWidth: 0,
    aspectRatio: 1,
    borderWidth: 1,
    borderColor: colors.checkboxBorder,
    backgroundColor: colors.lineStrong,
    overflow: "hidden",
  },
  postContent: { flex: 1 },
  postImage: { width: "100%", height: "100%" },
  postFallback: { flex: 1, justifyContent: "flex-end", padding: 8 },
  postFallbackText: { color: colors.ink, fontSize: 11, fontWeight: "700" },
  removeButton: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
    backgroundColor: "rgba(255, 255, 255, 0.72)",
  },
  removeText: { color: colors.primary, fontSize: 15, lineHeight: 17, fontWeight: "700" },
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
  modal: { flex: 1, backgroundColor: colors.canvas, paddingHorizontal: 20 },
  modalHeader: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  modalTitle: { fontSize: 26, fontWeight: "800", color: colors.ink },
  close: { color: colors.primary, fontWeight: "700" },
  mediaScroller: { flexGrow: 0 },
  mediaGrid: { alignItems: "flex-start", gap: 12, paddingVertical: 16 },
  mediaCell: {
    width: 132,
    alignSelf: "flex-start",
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: colors.selected,
  },
  mediaImage: { width: 132, height: 132, backgroundColor: colors.selected },
  mediaCaption: { height: 48, padding: 8, color: colors.ink, fontSize: 12, lineHeight: 16, fontWeight: "800" },
  error: { color: colors.danger, fontSize: 13 },
});
