import { StyleSheet, Text, View } from "react-native";
import type { CitedStatement, InstagramComparisonFeedback, InstagramSummarySections } from "../../../shared/api";
import { truncateQuotedAnchors, verdictLabels } from "../lib/instagram-report";
import { colors } from "../theme/colors";

export function PostComparisonFeedback({
  comparison,
  message,
}: {
  comparison?: InstagramComparisonFeedback | null;
  message?: string;
}) {
  return (
    <View style={styles.comparisonCard}>
      <View style={styles.comparisonHeading}>
        <Text style={styles.comparisonTitle}>How this post compares</Text>
        {comparison ? <Text style={styles.comparisonBadge}>{verdictLabels[comparison.verdict]}</Text> : null}
      </View>
      {comparison ? (
        <>
          <FeedbackBlock value={comparison.overview} highlighted />
          <FeedbackBlock
            title="Strengths"
            value={comparison.strengths.length ? comparison.strengths : "No strengths identified."}
          />
          <FeedbackBlock
            title="Needs work"
            value={comparison.weaknesses.length ? comparison.weaknesses : "No weaknesses identified."}
          />
          <FeedbackBlock title="Audience reaction" value={comparison.audience_reaction} />
          <FeedbackBlock title="What to improve" value={comparison.improvements} />
          <FeedbackBlock title="Next test" value={comparison.next_test} />
        </>
      ) : (
        <Text style={styles.muted}>{message}</Text>
      )}
    </View>
  );
}

export function FeedbackBlock({
  title,
  value,
  highlighted = false,
  shortenQuotes = false,
}: {
  title?: string;
  value: string | CitedStatement[];
  highlighted?: boolean;
  shortenQuotes?: boolean;
}) {
  return (
    <View style={[styles.summaryBlock, highlighted && styles.diagnosisBlock]}>
      {title ? <Text style={styles.summaryLabel}>{title}</Text> : null}
      {typeof value === "string" ? (
        <Text style={styles.body}>{value}</Text>
      ) : (
        <View style={styles.evidenceList}>
          {value.map(({ fact_id, statement }) => (
            <View key={`${fact_id}-${statement}`} style={styles.evidenceRow}>
              <Text style={styles.body}>{"\u2022"}</Text>
              <Text style={[styles.body, styles.evidenceText]}>
                {shortenQuotes ? truncateQuotedAnchors(statement) : statement}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const postTypeLabels = {
  share_driven: "Share-driven",
  save_driven: "Save-driven",
  conversation: "Conversation",
  like_driven: "Like-driven",
  unknown: null,
} satisfies Record<InstagramSummarySections["post_type"], string | null>;

export function PostSummarySections({ summary }: { summary: InstagramSummarySections }) {
  const content = summary.insights[0];
  if (content?.fact_id === "summary_signals") {
    return (
      <>
        <FeedbackBlock value={summary.verdict} highlighted />
        <FeedbackBlock value={`${content.observation} ${content.meaning}`} />
        <FeedbackBlock value={summary.next_test} />
      </>
    );
  }

  const postType = postTypeLabels[summary.post_type];
  return (
    <>
      <View style={[styles.summaryBlock, styles.diagnosisBlock, styles.verdictRow]}>
        <Text style={[styles.body, styles.verdict]}>{summary.verdict}</Text>
        {postType ? <Text style={styles.chip}>{postType}</Text> : null}
      </View>
      <View style={styles.summaryBlock}>
        <Text style={styles.summaryLabel}>Key insights</Text>
        {summary.insights.map(({ fact_id, observation, meaning }) => (
          <View key={`${fact_id}-${observation}`} style={styles.insight}>
            <Text style={[styles.body, styles.observation]}>{observation}</Text>
            <Text style={styles.body}>{meaning}</Text>
          </View>
        ))}
      </View>
      <View style={styles.twoColumns}>
        <View style={styles.column}>
          <FeedbackBlock title="Worked" value={summary.worked} shortenQuotes />
        </View>
        <View style={styles.column}>
          <FeedbackBlock title="Improve" value={summary.improve} shortenQuotes />
        </View>
      </View>
      <FeedbackBlock title="Next test" value={summary.next_test} />
    </>
  );
}

const styles = StyleSheet.create({
  comparisonCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    padding: 16,
    gap: 12,
  },
  comparisonHeading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  comparisonTitle: { color: colors.ink, fontSize: 20, fontWeight: "900" },
  comparisonBadge: {
    backgroundColor: colors.selected,
    color: colors.primary,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    fontSize: 12,
    fontWeight: "900",
  },
  muted: { color: colors.muted, fontSize: 12 },
  verdictRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start" },
  verdict: { flexGrow: 1, flexBasis: 180, fontWeight: "700" },
  chip: {
    borderRadius: 12,
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 4,
    color: colors.primary,
    fontSize: 12,
    fontWeight: "700",
  },
  insight: { gap: 3 },
  observation: { fontWeight: "700" },
  twoColumns: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
  column: { flex: 1, minWidth: 0 },
  body: { color: colors.ink, lineHeight: 21 },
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
  evidenceText: { flex: 1 },
});
