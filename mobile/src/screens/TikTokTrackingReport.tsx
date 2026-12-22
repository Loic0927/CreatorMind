import { useCallback, useEffect, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { LoadingAnimation } from "../components/LoadingAnimation";
import { AnalyzePostGrid } from "../components/AnalyzePostGrid";
import { AnalysisPostMeta } from "../components/AnalysisPostMeta";
import { DashboardPlatform, PlatformNavigator } from "../components/PlatformNavigator";
import { parseSummary, SummarySections } from "../lib/summary";
import { FeedbackBlock, PostComparisonFeedback, PostSummarySections } from "../components/PostSummarySections";
import { PostCaption } from "../components/PostCaption";
import { summaryWaitingMessage, useAnalysisReport } from "../lib/instagram-report";
import { getTikTokTrackedPost, getTikTokTrackedPosts, refreshTikTokTrackedPost } from "../services/api";
import { colors } from "../theme/colors";
import { TikTokAnalysisRow, TikTokMetricKey, TikTokTrackedPost } from "../types";
import { splitPostCaption } from "../../../shared/postCaption";
import { formatAnalysisAge } from "../../../shared/analysisAge";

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
  const [postId, setPostId] = useState(initial?.id);
  const [posts, setPosts] = useState<TikTokTrackedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback((id: string) => getTikTokTrackedPost(accessToken, id), [accessToken]);
  const refreshPost = useCallback((id: string) => refreshTikTokTrackedPost(accessToken, id), [accessToken]);
  const report = useAnalysisReport(postId, load, refreshPost);
  const { post, pending, cooldown } = report;
  const reason = report.error?.reason;

  useEffect(() => {
    if (postId) return;
    let active = true;
    void getTikTokTrackedPosts(accessToken)
      .then(({ items }) => {
        if (active) {
          setPosts(items);
          setError("");
        }
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load TikTok posts.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [accessToken, postId]);

  const goBack = () => {
    setPostId(undefined);
    setError("");
    setLoading(true);
    onBack?.();
  };

  const analysis = post?.analysis;
  const waitingForAnalysis = analysis?.summary_status === "waiting_24h" || analysis?.summary_status === "none";
  if (!postId) {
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
              caption: splitPostCaption(item.caption).caption || "TikTok post",
              image: item.thumbnail_url,
              metrics: [
                { label: "Views", value: count(item.views) },
                { label: "Likes", value: count(item.likes) },
                { label: "Engagement", value: rate(item.engagement_rate) },
              ],
              onPress: () => setPostId(item.id),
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
      {report.error ? (
        <Card>
          <Text accessibilityRole="alert" style={styles.error}>
            {reason instanceof Error ? reason.message : "Could not load this TikTok analysis."}
          </Text>
          <Pressable accessibilityRole="button" onPress={report.retry} style={styles.textButton}>
            <Text style={styles.link}>Retry</Text>
          </Pressable>
        </Card>
      ) : null}
      {!post ? (
        report.error ? null : (
          <LoadingAnimation label="Analyzing your post" />
        )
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
                <PostCaption key={post.id} value={post.caption} fallback="TikTok post" />
                <AnalysisPostMeta
                  description={`${shortDate(post.published_at)} · Video · ${formatAnalysisAge(analysis?.age_days ?? 0)}`}
                  refreshed={cooldown}
                  disabled={pending}
                  onRefresh={waitingForAnalysis ? undefined : report.refresh}
                />
              </View>
            </View>
            {!waitingForAnalysis ? (
              <View style={styles.metrics}>
                <Headline label="Views" value={count(post.views)} />
                <Headline label="Likes" value={count(post.likes)} />
                <Headline label="Engagement" value={rate(post.engagement_rate)} />
              </View>
            ) : null}
          </View>
          {analysis && (waitingForAnalysis || analysis.summary_sections || analysis.summary) ? (
            <Card title="Summary">
              {waitingForAnalysis ? (
                <Text style={styles.muted}>{summaryWaitingMessage(analysis.summary_available_at)}</Text>
              ) : analysis.summary_sections ? (
                <PostSummarySections summary={analysis.summary_sections} />
              ) : summarySections ? (
                <Summary section={summarySections} />
              ) : (
                <Text style={styles.body}>{analysis.summary}</Text>
              )}
            </Card>
          ) : null}
          {!waitingForAnalysis ? (
            <>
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
              {analysis?.comparison_feedback_status === "ready" && analysis.comparison_feedback ? (
                <PostComparisonFeedback comparison={analysis.comparison_feedback} />
              ) : pending && analysis?.comparison_feedback_status === "pending" ? (
                <PostComparisonFeedback message="Your comparison is being prepared." />
              ) : null}
              <Card title="Audience comments">
                <Text style={styles.body}>
                  {analysis?.audience_comments.message ??
                    "TikTok Display API provides the public comment count, but not comment text."}
                </Text>
              </Card>
            </>
          ) : null}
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
      <FeedbackBlock title="Diagnosis" value={section.diagnosis} highlighted />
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
      <FeedbackBlock title="Hypothesis" value={section.hypothesis} />
      <FeedbackBlock title="Experiment" value={section.experiment} />
      <FeedbackBlock title="Measure" value={section.measure} />
      <FeedbackBlock title="Do not change" value={section.doNotChange} />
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
  heroText: { flex: 1, minWidth: 0 },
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
  summaryLabel: {
    color: colors.primary,
    fontSize: 11,
    letterSpacing: 0.7,
    fontWeight: "900",
    textTransform: "uppercase",
  },
});
