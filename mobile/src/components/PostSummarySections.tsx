import { StyleSheet, Text, View } from "react-native";
import type { CitedStatement, InstagramSummarySections } from "../../../shared/api";
import { colors } from "../theme/colors";

export function FeedbackBlock({
  title,
  value,
  highlighted = false,
}: {
  title?: string;
  value: string | CitedStatement[];
  highlighted?: boolean;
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
              <Text style={styles.bullet}>{"\u2022"}</Text>
              <Text style={[styles.body, styles.evidenceText]}>{statement}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

export function PostSummarySections({ summary }: { summary: InstagramSummarySections }) {
  return (
    <>
      <FeedbackBlock value={summary.headline} highlighted />
      <FeedbackBlock title="Content" value={summary.content} />
      <FeedbackBlock title="Performance" value={summary.performance} />
      <FeedbackBlock title="Caption & hashtags" value={summary.caption_hashtags} />
      {summary.audience_fit ? <FeedbackBlock title="Audience fit" value={summary.audience_fit} /> : null}
      <FeedbackBlock title="Comments" value={summary.comments} />
    </>
  );
}

const styles = StyleSheet.create({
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
  bullet: { color: colors.ink, lineHeight: 21 },
  evidenceText: { flex: 1 },
});
