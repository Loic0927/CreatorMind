import { useCallback, useEffect, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { LoadingAnimation } from "../components/LoadingAnimation";
import { AnalyzePostGrid } from "../components/AnalyzePostGrid";
import { DashboardPlatform, PlatformNavigator } from "../components/PlatformNavigator";
import { parseSummary, SummarySections } from "../lib/summary";
import { PostSummarySections } from "../components/PostSummarySections";
import { scheduleFeedbackRefresh } from "../lib/instagram-report";
import { getTikTokTrackedPost, getTikTokTrackedPosts, refreshTikTokTrackedPost } from "../services/api";
import { colors } from "../theme/colors";
import { TikTokAnalysisRow, TikTokMetricKey, TikTokTrackedPost } from "../types";

const labels: Record<TikTokMetricKey, string> = {
  views: "Views",
  likes: "Likes",
  engagement_rate: "Engagement",
  shares: "Shares",
  comments: "Comments",
};
const count = (value?: number | null) => (value == null ? "–" : value.toLocaleString());
const rate = (value?: number | null) => (value == null ? "–" : `${value.toFixed(1)}%`);
const display = (key: TikTokMetricKey, value?: number | null) =>
  key === "engagement_rate" ? rate(value) : count(value);
const shortDate = (value?: string) =>
  value
    ? new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
    : "Date unavailable";

export function TikTokTrackingReport({
  accessToken,
  initial,
  onBack,
  onPlatformChange,
}: {
  accessToken: string;
  initial?: TikTokTrackedPost | null;
  onBack?: () => void;
  onPlatformChange: (platform: DashboardPlatform) => void;
}) {
  const [post, setPost] = useState<TikTokTrackedPost | null>(initial ?? null);
  const [posts, setPosts] = useState<TikTokTrackedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cooldown, setCooldown] = useState(false);
  const [error, setError] = useState("");
  const postId = post?.id;

  const load = useCallback(
    () =>
      (postId
        ? getTikTokTrackedPost(accessToken, postId).then(setPost)
        : getTikTokTrackedPosts(accessToken).then(({ items }) => setPosts(items))
      )
        .then(() => setError(""))
        .catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load TikTok posts."))
        .finally(() => setLoading(false)),
    [accessToken, postId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = async () => {
    if (!post || refreshing || cooldown) return;
    setRefreshing(true);
    setError("");
    try {
      setPost(await refreshTikTokTrackedPost(accessToken, post.id));
      setCooldown(true);
      setTimeout(() => setCooldown(false), 60_000);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not refresh TikTok metrics.");
    } finally {
      setRefreshing(false);
    }
  };

  const goBack = () => {
    setPost(null);
    setLoading(true);
    onBack?.();
  };

  const analysis = post?.analysis;
  const summaryPending = analysis?.summary_status === "pending";
  useEffect(() => {
    if (!postId || !summaryPending || refreshing) return;
    return scheduleFeedbackRefresh(
      5_000,
      () => getTikTokTrackedPost(accessToken, postId),
      setPost,
      (updated) => (updated.analysis?.summary_status === "pending" ? 5_000 : null),
      60,
    );
  }, [accessToken, postId, refreshing, summaryPending]);

  if (!post) {
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <PlatformNavigator value="TikTok" onChange={onPlatformChange} />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {loading ? (
          <Card>
            <LoadingAnimation label="Loading tracked TikTok posts…" />
          </Card>
        ) : posts.length ? (
          <AnalyzePostGrid
            cards={posts.map((item) => ({
              id: item.id,
              caption: item.caption || "TikTok post",
              image: item.thumbnail_url,
              metrics: [
                { label: "Views", value: count(item.views) },
                { label: "Likes", value: count(item.likes) },
                { label: "Engagement", value: rate(item.engagement_rate) },
              ],
              onPress: () => {
                setPost(item);
                setLoading(true);
              },
            }))}
          />
        ) : (
          <Card>
            <Text style={styles.muted}>Track a TikTok post first.</Text>
          </Card>
        )}
      </ScrollView>
    );
  }

  const summarySections = !analysis?.summary_sections && analysis?.summary ? parseSummary(analysis.summary) : null;
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <PlatformNavigator value="TikTok" onChange={onPlatformChange} />
      <View style={styles.titleRow}>
        <Pressable onPress={goBack} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text style={styles.title}>TikTok</Text>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? (
        <LoadingAnimation label="Analyzing your post" />
      ) : (
        <>
          <View style={styles.card}>
            <View style={styles.hero}>
              {post.thumbnail_url ? (
                <Image source={{ uri: post.thumbnail_url }} style={styles.cover} />
              ) : (
                <View style={styles.cover} />
              )}
              <View style={styles.heroText}>
                <Text numberOfLines={1} style={styles.caption}>
                  {post.caption || "TikTok post"}
                </Text>
                <Text style={styles.muted}>
                  {shortDate(post.published_at)} · Video · {analysis?.age_days ?? 0} days
                </Text>
                <Pressable disabled={refreshing || cooldown} onPress={() => void refresh()} style={styles.textButton}>
                  <Text style={styles.link}>
                    {refreshing ? "Refreshing…" : cooldown ? "Refreshed" : "Refresh metrics"}
                  </Text>
                </Pressable>
              </View>
            </View>
            <View style={styles.metrics}>
              <Headline label="Views" value={count(post.views)} />
              <Headline label="Likes" value={count(post.likes)} />
              <Headline label="Engagement" value={rate(post.engagement_rate)} />
            </View>
          </View>
          {analysis?.summary_sections || analysis?.summary ? (
            <Card title="Summary">
              {analysis.summary_sections ? (
                <PostSummarySections
                  summary={analysis.summary_sections}
                  pendingLabel={summaryPending ? "Analyzing video content…" : undefined}
                />
              ) : summarySections ? (
                <Summary section={summarySections} />
              ) : (
                <Text style={styles.body}>{analysis.summary}</Text>
              )}
            </Card>
          ) : null}
          {analysis?.comparable ? (
            <>
              <View style={styles.findings}>
                <Finding title="STANDS OUT" rows={analysis.stands_out} empty="Nothing above the usual range" />
                <Finding title="WEAKER" rows={analysis.weaker} empty="Nothing below the usual range" weaker />
              </View>
              <Card title="Usual range">
                {analysis.usual_ranges.map((row) => (
                  <Range key={row.metric} row={row} />
                ))}
              </Card>
            </>
          ) : (
            <Card>
              <Text style={styles.muted}>Track at least two other TikTok posts to compare their usual ranges.</Text>
            </Card>
          )}
          <Card title="Audience comments">
            <Text style={styles.body}>
              {analysis?.audience_comments.message ??
                "TikTok Display API provides the public comment count, but not comment text."}
            </Text>
          </Card>
        </>
      )}
    </ScrollView>
  );
}

function Card({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <View style={styles.card}>
      {title ? <Text style={styles.section}>{title}</Text> : null}
      {children}
    </View>
  );
}

function Headline({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.headline}>
      <Text style={styles.headlineValue}>{value}</Text>
      <Text style={styles.muted}>{label}</Text>
    </View>
  );
}

function Finding({
  title,
  rows,
  empty,
  weaker = false,
}: {
  title: string;
  rows: TikTokAnalysisRow[];
  empty: string;
  weaker?: boolean;
}) {
  return (
    <View style={[styles.card, styles.finding]}>
      <Text style={[styles.summaryLabel, weaker && styles.weaker]}>{title}</Text>
      {rows.length ? (
        rows.map((row) => (
          <View key={row.metric} style={styles.findingRow}>
            <Text style={styles.findingValue}>
              {labels[row.metric]}: {display(row.metric, row.value)}
            </Text>
            <Text style={styles.muted}>
              usual {display(row.metric, row.usual_min)}–{display(row.metric, row.usual_max)}
            </Text>
          </View>
        ))
      ) : (
        <Text style={styles.muted}>{empty}</Text>
      )}
    </View>
  );
}

function Range({ row }: { row: TikTokAnalysisRow }) {
  const markerColor = row.status === "above" ? colors.primary : row.status === "below" ? colors.danger : colors.inkSoft;
  return (
    <View style={styles.range}>
      <Text style={styles.rangeLabel}>{labels[row.metric]}</Text>
      <View style={styles.track}>
        <View
          style={[styles.band, { left: `${row.band_start}%`, width: `${Math.max(2, row.band_end - row.band_start)}%` }]}
        />
        <View style={[styles.marker, { left: `${row.marker}%`, backgroundColor: markerColor }]} />
      </View>
      <Text style={styles.rangeValue}>
        {display(row.metric, row.value)} · {row.status === "inside" ? `#${row.rank}` : row.status}
      </Text>
    </View>
  );
}

function Summary({ section }: { section: SummarySections }) {
  return (
    <View style={styles.summary}>
      <SummaryBlock title="Diagnosis" value={section.diagnosis} diagnosis />
      {section.evidence.length ? (
        <View style={styles.summaryBlock}>
          <Text style={styles.summaryLabel}>Evidence</Text>
          {section.evidence.map((item) => (
            <Text key={item} style={styles.body}>
              • {item}
            </Text>
          ))}
        </View>
      ) : null}
      <SummaryBlock title="Hypothesis" value={section.hypothesis} />
      <SummaryBlock title="Experiment" value={section.experiment} />
      <SummaryBlock title="Measure" value={section.measure} />
      <SummaryBlock title="Do not change" value={section.doNotChange} />
    </View>
  );
}

function SummaryBlock({ title, value, diagnosis = false }: { title: string; value: string; diagnosis?: boolean }) {
  return (
    <View style={[styles.summaryBlock, diagnosis && styles.diagnosisBlock]}>
      <Text style={styles.summaryLabel}>{title}</Text>
      <Text style={styles.body}>{value}</Text>
    </View>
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
    gap: 12,
  },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  title: { fontSize: 30, lineHeight: 40, fontWeight: "900", color: colors.ink },
  back: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.line,
  },
  backText: { fontSize: 30, color: colors.ink },
  hero: { flexDirection: "row", gap: 12 },
  cover: { width: 86, height: 86, borderRadius: 12, backgroundColor: colors.lineStrong },
  heroText: { flex: 1 },
  caption: { color: colors.ink, fontWeight: "900" },
  metrics: { flexDirection: "row", gap: 8 },
  headline: { flex: 1 },
  headlineValue: { color: colors.ink, fontSize: 22, fontWeight: "900" },
  muted: { color: colors.muted, fontSize: 12 },
  body: { color: colors.ink, lineHeight: 21 },
  section: { color: colors.ink, fontSize: 20, fontWeight: "900" },
  textButton: { minHeight: 44, justifyContent: "flex-end", alignSelf: "flex-start" },
  link: { color: colors.primary, fontSize: 13, fontWeight: "700" },
  error: { color: colors.danger },
  findings: { gap: 14 },
  finding: { flex: 1 },
  weaker: { color: colors.danger },
  findingRow: { gap: 3 },
  findingValue: { color: colors.ink, fontWeight: "800", fontSize: 13 },
  range: { flexDirection: "row", alignItems: "center", gap: 8 },
  rangeLabel: { width: 72, color: colors.ink, fontWeight: "700", fontSize: 12 },
  track: { flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.subtle },
  band: { position: "absolute", height: 8, borderRadius: 4, backgroundColor: colors.lineStrong },
  marker: {
    position: "absolute",
    marginLeft: -7,
    top: -3,
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  rangeValue: { width: 82, textAlign: "right", color: colors.muted, fontSize: 11 },
  summary: { gap: 12 },
  summaryBlock: { borderRadius: 12, backgroundColor: colors.subtle, padding: 14, gap: 8 },
  diagnosisBlock: { backgroundColor: colors.selected },
  summaryLabel: {
    color: colors.primary,
    fontSize: 11,
    letterSpacing: 0.7,
    fontWeight: "900",
    textTransform: "uppercase",
  },
});
