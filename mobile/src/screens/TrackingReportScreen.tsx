import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { AiConsentModal } from "../components/AiConsentModal";
import {
  ApiError,
  getTrackedPost,
  getTrackedPosts,
  grantAIProcessingConsent,
  refreshTrackedPost,
} from "../services/api";
import { MetricKey, NotComparableReason, RangeRow, TikTokTrackedPost, TrackedPost } from "../types";
import { colors } from "../theme/colors";
import { parseSummary, SummarySections } from "../lib/summary";
import { DashboardPlatform, PlatformNavigator } from "../components/PlatformNavigator";
import { TikTokTrackingReport } from "./TikTokTrackingReport";

const labels: Record<MetricKey, string> = {
  views: "Views",
  reach: "Reach",
  engagement_rate: "Engagement",
  shares: "Shares",
  saves: "Saves",
  comments: "Comments",
};
const count = (value?: number | null) => (value == null ? "–" : value.toLocaleString());
const rate = (value?: number | null) => (value == null ? "–" : `${value.toFixed(1)}%`);
const display = (key: MetricKey, value?: number | null) => (key === "engagement_rate" ? rate(value) : count(value));
const comparisonUnavailableMessage = (reason?: NotComparableReason | null) => {
  if (reason === "too_early") return "Too early to compare — check back later.";
  if (reason === "too_few_posts") return "Track more posts in this format to compare.";
  return "Not enough comparable posts yet.";
};

export function TrackingReportScreen({
  accessToken,
  initial,
  initialTikTok,
  initialPlatform = "Instagram",
  onBack,
}: {
  accessToken: string;
  initial?: TrackedPost | null;
  initialTikTok?: TikTokTrackedPost | null;
  initialPlatform?: DashboardPlatform;
  onBack?: () => void;
}) {
  const [platform, setPlatform] = useState<DashboardPlatform>(initialPlatform);
  if (platform === "TikTok") {
    return (
      <TikTokTrackingReport
        accessToken={accessToken}
        initial={initialTikTok}
        onBack={onBack}
        onPlatformChange={setPlatform}
      />
    );
  }
  return (
    <InstagramTrackingReport
      accessToken={accessToken}
      initial={initial}
      onBack={onBack}
      onPlatformChange={setPlatform}
    />
  );
}

function InstagramTrackingReport({
  accessToken,
  initial,
  onBack,
  onPlatformChange,
}: {
  accessToken: string;
  initial?: TrackedPost | null;
  onBack?: () => void;
  onPlatformChange: (platform: DashboardPlatform) => void;
}) {
  const [post, setPost] = useState<TrackedPost | null>(initial ?? null);
  const [posts, setPosts] = useState<TrackedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cooldown, setCooldown] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [consentModalVisible, setConsentModalVisible] = useState(false);
  const [savingConsent, setSavingConsent] = useState(false);
  const [error, setError] = useState("");
  const postId = post?.tracking.id;
  const load = useCallback(
    () =>
      (postId
        ? getTrackedPost(accessToken, postId).then(setPost)
        : getTrackedPosts(accessToken).then(({ items }) => setPosts(items))
      )
        .then(() => setError(""))
        .catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load this post."))
        .finally(() => setLoading(false)),
    [postId, accessToken],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const refreshMetrics = async () => {
    if (!post || cooldown) return;
    setRefreshing(true);
    setError("");
    try {
      setPost(await refreshTrackedPost(accessToken, post.tracking.id));
      setCooldown(true);
      setTimeout(() => setCooldown(false), 60000);
    } catch (reason) {
      if (reason instanceof ApiError && reason.code === "consent_required") setConsentModalVisible(true);
      else setError(reason instanceof Error ? reason.message : "Could not refresh this post.");
    } finally {
      setRefreshing(false);
    }
  };
  const acceptConsent = async () => {
    setSavingConsent(true);
    try {
      await grantAIProcessingConsent(accessToken);
      setConsentModalVisible(false);
      await refreshMetrics();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save AI processing consent.");
    } finally {
      setSavingConsent(false);
    }
  };
  const goBack = () => {
    setPost(null);
    setLoading(true);
    onBack?.();
  };
  if (!post)
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <PlatformNavigator value="Instagram" onChange={onPlatformChange} />
        {loading ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator color={colors.sky} />
            <Text style={styles.muted}>Loading tracked posts…</Text>
          </View>
        ) : posts.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.muted}>Track an Instagram post first.</Text>
          </View>
        ) : (
          posts.map((item) => (
            <Pressable
              key={item.tracking.id}
              onPress={() => {
                setPost(item);
                setLoading(true);
              }}
              style={styles.card}
            >
              {item.media.thumbnail_url || item.media.media_url ? (
                <Image source={{ uri: item.media.thumbnail_url || item.media.media_url }} style={styles.choiceImage} />
              ) : (
                <View style={styles.choiceImage} />
              )}
              <Text numberOfLines={2} style={styles.choiceText}>
                {item.media.caption || "Instagram post"}
              </Text>
              <View style={styles.choiceMetrics}>
                <ChoiceMetric label="Likes" value={count(item.latest?.likes)} />
                <ChoiceMetric label="Reach" value={count(item.latest?.reach)} />
                <ChoiceMetric label="Engagement" value={rate(item.latest?.engagement_rate)} />
              </View>
            </Pressable>
          ))
        )}
      </ScrollView>
    );
  const analysis = post.analysis;
  const summarySections = analysis?.summary ? parseSummary(analysis.summary) : null;
  return (
    <>
      <ScrollView contentContainerStyle={styles.content}>
        <PlatformNavigator value="Instagram" onChange={onPlatformChange} />
        <View style={styles.titleRow}>
          <Pressable onPress={goBack} style={styles.back}>
            <Text style={styles.backText}>‹</Text>
          </Pressable>
          <Text style={styles.title}>Analyze</Text>
        </View>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {loading ? (
          <ActivityIndicator color={colors.sky} />
        ) : (
          <>
            <View style={styles.card}>
              <View style={styles.hero}>
                {post.media.thumbnail_url || post.media.media_url ? (
                  <Image source={{ uri: post.media.thumbnail_url || post.media.media_url }} style={styles.cover} />
                ) : (
                  <View style={styles.cover} />
                )}
                <View style={styles.heroText}>
                  <Text numberOfLines={1} style={styles.caption}>
                    {post.media.caption || "Instagram post"}
                  </Text>
                  <Text style={styles.muted}>
                    {new Date(post.media.published_at).toLocaleDateString()} · {analysis?.media_format ?? "Post"} ·{" "}
                    {analysis?.age_days ?? 0} days
                  </Text>
                  <Pressable disabled={refreshing || cooldown} onPress={refreshMetrics} style={styles.textButton}>
                    <Text style={styles.link}>
                      {refreshing ? "Refreshing…" : cooldown ? "Refreshed" : "Refresh metrics"}
                    </Text>
                  </Pressable>
                </View>
              </View>
              <View style={styles.metrics}>
                <Headline label="Reach" value={count(post.latest?.reach)} />
                <Headline label="Views" value={count(post.latest?.views)} />
                <Headline label="Engagement rate" value={rate(post.latest?.engagement_rate)} />
              </View>
            </View>
            {analysis?.summary ? (
              <Card title="Summary">
                {summarySections ? (
                  <Summary section={summarySections} />
                ) : (
                  <Text style={styles.body}>{analysis.summary}</Text>
                )}
              </Card>
            ) : analysis?.summary_status === "pending" ? (
              <Card title="Summary">
                <Text style={styles.muted}>Your summary is being prepared.</Text>
              </Card>
            ) : null}
            {analysis?.comparable ? (
              <>
                <View style={styles.findings}>
                  <Finding
                    title="STANDS OUT"
                    tone="positive"
                    rows={analysis.stands_out}
                    empty="Nothing above the usual range"
                  />
                  <Finding title="WEAKER" tone="weaker" rows={analysis.weaker} empty="Nothing below the usual range" />
                </View>
                <Card title="Usual range">
                  {analysis.usual_ranges.map((row) => (
                    <Range key={row.metric} row={row} />
                  ))}
                </Card>
              </>
            ) : (
              <View style={styles.card}>
                <Text style={styles.muted}>{comparisonUnavailableMessage(analysis?.not_comparable_reason)}</Text>
              </View>
            )}
            {analysis ? (
              <Card title="Audience comments">
                <Text style={styles.body}>
                  {analysis.audience_comments.description ??
                    analysis.audience_comments.message ??
                    "Audience comments are not available yet."}
                </Text>
                {analysis.audience_comments.state === "consent_required" ? (
                  <Pressable onPress={() => setConsentModalVisible(true)} style={styles.aiButton}>
                    <Text style={styles.aiButtonText}>Review AI data use</Text>
                  </Pressable>
                ) : null}
                {analysis.audience_comments.items?.length ? (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: showComments }}
                      onPress={() => setShowComments((current) => !current)}
                      style={styles.commentsToggle}
                    >
                      <Text style={styles.link}>
                        {showComments ? "Hide comments" : `Show comments (${analysis.audience_comments.items.length})`}
                      </Text>
                    </Pressable>
                    {showComments ? (
                      <View style={styles.commentsList}>
                        {analysis.audience_comments.items.map((comment) => (
                          <View key={`${comment.timestamp}-${comment.text}`} style={styles.comment}>
                            <Text style={styles.body}>{comment.text}</Text>
                            <Text style={styles.muted}>
                              {new Date(comment.timestamp).toLocaleDateString()} · {comment.like_count}{" "}
                              {comment.like_count === 1 ? "like" : "likes"}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </>
                ) : null}
              </Card>
            ) : null}
          </>
        )}
      </ScrollView>
      <AiConsentModal
        visible={consentModalVisible}
        busy={savingConsent}
        onAccept={acceptConsent}
        onNotNow={() => setConsentModalVisible(false)}
      />
    </>
  );
}
function ChoiceMetric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.choiceMetric}>
      <Text style={styles.choiceMetricValue}>{value}</Text>
      <Text style={styles.muted}>{label}</Text>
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
          <View style={styles.evidenceList}>
            {section.evidence.map((item) => (
              <View key={item} style={styles.evidenceRow}>
                <Text style={styles.bullet}>•</Text>
                <Text style={[styles.body, styles.evidenceText]}>{item}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
      <View style={styles.summaryRow}>
        <SummaryBlock title="Hypothesis" value={section.hypothesis} />
        <SummaryBlock title="Experiment" value={section.experiment} />
      </View>
      <View style={styles.summaryRow}>
        <SummaryBlock title="Measure" value={section.measure} />
        <SummaryBlock title="Do not change" value={section.doNotChange} />
      </View>
    </View>
  );
}
function SummaryBlock({ title, value, diagnosis = false }: { title: string; value: string; diagnosis?: boolean }) {
  return (
    <View style={[styles.summaryBlock, !diagnosis && styles.summaryColumn, diagnosis && styles.diagnosisBlock]}>
      <Text style={styles.summaryLabel}>{title}</Text>
      <Text style={styles.body}>{value}</Text>
    </View>
  );
}
function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={styles.section}>{title}</Text>
      <View style={styles.cardBody}>{children}</View>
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
  tone,
  rows,
  empty,
}: {
  title: string;
  tone: "positive" | "weaker";
  rows: RangeRow[];
  empty: string;
}) {
  return (
    <View style={[styles.card, styles.finding]}>
      <Text style={[styles.eyebrow, tone === "positive" ? styles.positive : styles.weaker]}>{title}</Text>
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
function Range({ row }: { row: RangeRow }) {
  const color = row.status === "above" ? "#15803D" : row.status === "below" ? "#92400E" : colors.primary;
  return (
    <View style={styles.range}>
      <Text style={styles.rangeLabel}>{row.metric === "engagement_rate" ? "Engage." : labels[row.metric]}</Text>
      <View style={styles.track}>
        <View
          style={[styles.band, { left: `${row.band_start}%`, width: `${Math.max(2, row.band_end - row.band_start)}%` }]}
        />
        <View style={[styles.marker, { left: `${row.marker}%`, backgroundColor: color }]} />
      </View>
      <Text style={styles.rangeValue}>
        {display(row.metric, row.value)} · {row.status === "inside" ? `#${row.rank}` : row.status}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32, gap: 14, backgroundColor: colors.canvas },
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
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    padding: 16,
    gap: 12,
  },
  loadingCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    padding: 16,
    gap: 12,
    alignItems: "center",
  },
  hero: { flexDirection: "row", gap: 12 },
  cover: { width: 86, height: 86, borderRadius: 12, backgroundColor: colors.lineStrong },
  heroText: { flex: 1 },
  caption: { fontWeight: "800", color: colors.ink },
  muted: { color: colors.muted, fontSize: 12 },
  textButton: { minHeight: 44, justifyContent: "flex-end", alignSelf: "flex-start" },
  link: { color: colors.primary, fontSize: 13, fontWeight: "700" },
  metrics: { flexDirection: "row", borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 16 },
  headline: { flex: 1 },
  headlineValue: { fontSize: 24, fontWeight: "900", color: colors.ink },
  section: { fontSize: 20, fontWeight: "900", color: colors.ink },
  cardBody: { gap: 12 },
  body: { color: colors.ink, lineHeight: 21 },
  summary: { gap: 12 },
  summaryRow: { flexDirection: "row", gap: 12, alignItems: "stretch" },
  summaryColumn: { flex: 1 },
  summaryBlock: { borderRadius: 12, backgroundColor: colors.subtle, padding: 14, gap: 8 },
  diagnosisBlock: { backgroundColor: colors.selected },
  summaryLabel: {
    color: colors.primary,
    fontSize: 11,
    letterSpacing: 0.7,
    fontWeight: "900",
    textTransform: "uppercase",
  },
  evidenceList: { gap: 4 },
  evidenceRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  bullet: { color: colors.ink, lineHeight: 21 },
  evidenceText: { flex: 1 },
  findings: { gap: 14 },
  finding: { flex: 1 },
  eyebrow: { fontSize: 11, letterSpacing: 0.7, fontWeight: "900" },
  positive: { color: "#166534" },
  weaker: { color: "#92400E" },
  findingRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  findingValue: { color: colors.ink, fontWeight: "800", fontSize: 13 },
  range: { flexDirection: "row", alignItems: "center", gap: 8 },
  rangeLabel: { width: 60, fontWeight: "700", color: colors.ink },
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
  rangeValue: { width: 88, textAlign: "right", color: colors.muted, fontSize: 12 },
  error: { color: colors.danger },
  choiceImage: { width: "100%", aspectRatio: 16 / 9, borderRadius: 14, backgroundColor: colors.selected },
  choiceText: { fontWeight: "800", color: colors.ink },
  choiceMetrics: { flexDirection: "row", gap: 8, paddingTop: 4 },
  choiceMetric: { flex: 1 },
  choiceMetricValue: { color: colors.ink, fontWeight: "900", fontSize: 15 },
  aiButton: {
    alignSelf: "flex-start",
    minHeight: 42,
    justifyContent: "center",
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: colors.primary,
  },
  aiButtonText: { color: colors.white, fontSize: 13, fontWeight: "800" },
  commentsToggle: { alignSelf: "flex-start", minHeight: 42, justifyContent: "center" },
  commentsList: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  comment: { gap: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, paddingVertical: 12 },
});
