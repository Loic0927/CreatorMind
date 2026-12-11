import { useCallback, useEffect, useMemo, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { LoadingAnimation } from "../components/LoadingAnimation";
import { DashboardPlatform, PlatformNavigator } from "../components/PlatformNavigator";
import { UnifiedPicker } from "../components/UnifiedPicker";
import { getTikTokTrackedPosts, grantAIProcessingConsent, refreshTikTokTrackedPost } from "../services/api";
import { AiConsentModal } from "../components/AiConsentModal";
import { InsightCard } from "../components/InsightCard";
import { colors } from "../theme/colors";
import { TikTokMetricKey, TikTokTrackedList, TikTokTrackedPost } from "../types";

type SortKey = TikTokMetricKey | "newest";
const sortKeys: SortKey[] = ["newest", "views", "likes", "engagement_rate", "shares", "comments"];
const sortLabels: Record<SortKey, string> = {
  newest: "Newest",
  views: "Views",
  likes: "Likes",
  engagement_rate: "Engagement",
  shares: "Shares",
  comments: "Comments",
};
const sortOptions = sortKeys.map((value) => ({ value, label: sortLabels[value] }));
const number = (value?: number | null) => (value == null ? "–" : value.toLocaleString());
const rate = (value?: number | null) => (value == null ? "–" : `${value.toFixed(1)}%`);
const shortDate = (value?: string) =>
  value ? new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "–";
const valueFor = (post: TikTokTrackedPost, sort: SortKey) => {
  if (sort === "newest") return shortDate(post.published_at ?? post.created_at);
  return sort === "engagement_rate" ? rate(post.engagement_rate) : number(post[sort]);
};

export function TikTokInsightsScreen({
  accessToken,
  onOpen,
  onPlatformChange,
}: {
  accessToken: string;
  onOpen: (post: TikTokTrackedPost) => void;
  onPlatformChange: (platform: DashboardPlatform) => void;
}) {
  const [data, setData] = useState<TikTokTrackedList>({ items: [] });
  const { items } = data;
  const [consentOpen, setConsentOpen] = useState(false);
  const [savingConsent, setSavingConsent] = useState(false);
  const [sort, setSort] = useState<SortKey>("newest");
  const [showAll, setShowAll] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(
    () =>
      getTikTokTrackedPosts(accessToken)
        .then((next) => {
          setData(next);
          setError("");
        })
        .catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load TikTok insights."))
        .finally(() => setLoading(false)),
    [accessToken],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (data.insight_status !== "pending") return;
    const timer = setInterval(() => void load(), 4000);
    const stop = setTimeout(() => clearInterval(timer), 60000);
    return () => {
      clearInterval(timer);
      clearTimeout(stop);
    };
  }, [data.insight_status, load]);

  const sorted = useMemo(() => {
    const result = [...items].sort((left, right) => {
      if (sort === "newest") {
        return (
          new Date(right.published_at ?? right.created_at).getTime() -
          new Date(left.published_at ?? left.created_at).getTime()
        );
      }
      return (right[sort] ?? -1) - (left[sort] ?? -1);
    });
    return showAll ? result : result.slice(0, 5);
  }, [items, showAll, sort]);

  const highlights = useMemo(() => {
    const views = items.filter((item) => item.views != null);
    const engagement = items.filter((item) => item.engagement_rate != null);
    if (!views.length || !engagement.length) return [];
    return [
      {
        label: "Highest views",
        post: views.reduce((a, b) => ((a.views ?? 0) >= (b.views ?? 0) ? a : b)),
        metric: "views" as const,
      },
      {
        label: "Lowest views",
        post: views.reduce((a, b) => ((a.views ?? 0) <= (b.views ?? 0) ? a : b)),
        metric: "views" as const,
      },
      {
        label: "Highest engagement",
        post: engagement.reduce((a, b) => ((a.engagement_rate ?? 0) >= (b.engagement_rate ?? 0) ? a : b)),
        metric: "engagement_rate" as const,
      },
      {
        label: "Lowest engagement",
        post: engagement.reduce((a, b) => ((a.engagement_rate ?? 0) <= (b.engagement_rate ?? 0) ? a : b)),
        metric: "engagement_rate" as const,
      },
    ];
  }, [items]);

  const refresh = async (post: TikTokTrackedPost) => {
    if (refreshing) return;
    setRefreshing(post.id);
    try {
      await refreshTikTokTrackedPost(accessToken, post.id);
      setData(await getTikTokTrackedPosts(accessToken));
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not refresh TikTok metrics.");
    } finally {
      setRefreshing(null);
    }
  };

  const acceptConsent = async () => {
    setSavingConsent(true);
    try {
      await grantAIProcessingConsent(accessToken);
      setConsentOpen(false);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save AI processing consent.");
    } finally {
      setSavingConsent(false);
    }
  };
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <PlatformNavigator value="TikTok" onChange={onPlatformChange} />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? (
        <View style={styles.card}>
          <LoadingAnimation label="Preparing your TikTok insights" />
        </View>
      ) : !items.length ? (
        <View style={styles.card}>
          <Text style={styles.muted}>Track a TikTok post first.</Text>
        </View>
      ) : (
        <>
          {highlights.length === 4 ? (
            <View style={styles.highlights}>
              {highlights.map(({ label, post, metric }) => (
                <Pressable key={label} onPress={() => onOpen(post)} style={styles.highlight}>
                  <Text style={styles.eyebrow}>{label}</Text>
                  <View style={styles.highlightBody}>
                    {post.thumbnail_url ? (
                      <Image source={{ uri: post.thumbnail_url }} style={styles.highlightImage} />
                    ) : (
                      <View style={styles.highlightImage} />
                    )}
                    <View>
                      <Text style={styles.highlightValue}>
                        {metric === "engagement_rate" ? rate(post.engagement_rate) : number(post.views)}
                      </Text>
                      <Text style={styles.muted}>{shortDate(post.published_at ?? post.created_at)}</Text>
                    </View>
                  </View>
                </Pressable>
              ))}
            </View>
          ) : null}
          <InsightCard
            data={data}
            onConsent={() => setConsentOpen(true)}
            onOpen={(id) => {
              const post = items.find((item) => item.id === id);
              if (post) onOpen(post);
            }}
          />
          <AiConsentModal
            visible={consentOpen}
            busy={savingConsent}
            onAccept={acceptConsent}
            onNotNow={() => setConsentOpen(false)}
          />
          <View style={styles.card}>
            <View style={styles.postsHeader}>
              <Text style={styles.section}>Posts</Text>
              <UnifiedPicker
                label="Sort"
                title="Sort TikTok posts"
                options={sortOptions}
                value={sort}
                onChange={(next) => setSort(next as SortKey)}
                compact
              />
            </View>
            {sorted.map((post) => (
              <Pressable key={post.id} onPress={() => onOpen(post)} style={styles.postRow}>
                <Text style={styles.rank}>{post.rank ? `#${post.rank}` : "–"}</Text>
                <View style={styles.postMain}>
                  {post.thumbnail_url ? (
                    <Image source={{ uri: post.thumbnail_url }} style={styles.postImage} />
                  ) : (
                    <View style={styles.postImage} />
                  )}
                  <Pressable
                    disabled={refreshing !== null}
                    onPress={(event) => {
                      event.stopPropagation();
                      void refresh(post);
                    }}
                    style={styles.refresh}
                  >
                    <Text style={styles.link}>{refreshing === post.id ? "Refreshing…" : "Refresh"}</Text>
                  </Pressable>
                </View>
                <Text style={styles.metricValue}>{valueFor(post, sort)}</Text>
              </Pressable>
            ))}
            {!showAll && items.length > 5 ? (
              <Pressable onPress={() => setShowAll(true)} style={styles.showAll}>
                <Text style={styles.link}>Show all {items.length}</Text>
              </Pressable>
            ) : null}
          </View>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32, gap: 14, backgroundColor: colors.canvas },
  card: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    gap: 14,
  },
  highlights: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  highlight: {
    width: "48%",
    minHeight: 128,
    padding: 13,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  eyebrow: {
    minHeight: 28,
    color: colors.muted,
    fontSize: 11,
    letterSpacing: 0.7,
    fontWeight: "900",
    textTransform: "uppercase",
  },
  highlightBody: { flexDirection: "row", alignItems: "center", gap: 8 },
  highlightImage: { width: 48, height: 48, borderRadius: 10, backgroundColor: colors.lineStrong },
  highlightValue: { color: colors.ink, fontSize: 19, fontWeight: "900" },
  muted: { color: colors.muted, fontSize: 12 },
  section: { color: colors.ink, fontSize: 20, fontWeight: "900" },
  body: { color: colors.ink, lineHeight: 21 },
  postsHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  postRow: {
    minHeight: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  rank: { width: 28, fontWeight: "900", color: colors.ink },
  postMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8 },
  postImage: { width: 56, height: 56, borderRadius: 12, backgroundColor: colors.lineStrong },
  refresh: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  link: { color: colors.primary, fontSize: 13, fontWeight: "700" },
  metricValue: { width: 72, color: colors.ink, fontWeight: "900", textAlign: "right" },
  showAll: { minHeight: 44, justifyContent: "center" },
  error: { color: colors.muted, fontSize: 13 },
});
