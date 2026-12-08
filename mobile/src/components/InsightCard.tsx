import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import type { InsightFields, InsightPost } from "../types";
import { colors } from "../theme/colors";

export function InsightCard({ data, onOpen, onConsent }: {
  data?: InsightFields | null;
  onOpen: (id: string) => void;
  onConsent: () => void;
}) {
  const insight = data?.insight;
  const legacy = data?.next_post_suggestion;
  const status = data?.insight_status ?? data?.next_post_suggestion_status;
  if (!insight && !legacy && status !== "pending" && status !== "consent_required") return null;

  const thumbnail = (post: InsightPost, label: string) => (
    <Pressable key={post.tracked_post_id} accessibilityRole="button" accessibilityLabel={label}
      onPress={() => onOpen(post.tracked_post_id)} style={styles.thumbnail}>
      {post.thumbnail_url ? <Image source={{ uri: post.thumbnail_url }} style={styles.image} /> : null}
    </Pressable>
  );
  const bullets = (entries: string[]) =>
    entries.map((entry, index) => (
      <View key={index} style={styles.bullet}>
        <Text style={styles.body}>•</Text>
        <Text style={[styles.body, styles.bulletText]}>{entry}</Text>
      </View>
    ));
  const metric = insight?.best_post.headline_metric;
  const value = metric?.value == null ? "–" : metric.label === "Engagement"
    ? `${metric.value.toFixed(1)}%` : metric.value.toLocaleString();

  return (
    <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.title}>Insight</Text>
      {insight ? (
        <>
          <View>
            <Text accessibilityRole="header" style={styles.section}>Outstanding post</Text>
            <View style={styles.thumbnails}>
              {thumbnail(insight.best_post, "Open best post")}
              <View style={styles.metricBox}>
                <Text style={styles.metricValue}>{value}</Text>
                <Text style={styles.muted}>{metric?.label}</Text>
              </View>
            </View>
            {bullets(insight.strengths)}
          </View>
          <View>
            <Text accessibilityRole="header" style={styles.section}>Need improvement</Text>
            <View style={styles.thumbnails}>
              {insight.weakest_posts.map((post, index) => thumbnail(post, `Open weaker post ${index + 1}`))}
            </View>
            {bullets(insight.weaknesses)}
          </View>
          <View>
            <Text accessibilityRole="header" style={styles.section}>Next post recipe</Text>
            {bullets(insight.next_post_plan)}
          </View>
        </>
      ) : legacy ? (
        <Text style={styles.body}>{legacy}</Text>
      ) : status === "pending" ? (
        <Text style={styles.muted}>Your insight is being prepared.</Text>
      ) : (
        <>
          <Text style={styles.muted}>Enable optional AI processing to receive an insight.</Text>
          <Pressable accessibilityRole="button" onPress={onConsent} style={styles.consent}>
            <Text style={styles.consentText}>Review AI data use</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, gap: 12 },
  title: { color: colors.ink, fontSize: 20, fontWeight: "900" },
  section: { color: colors.ink, fontSize: 14, fontWeight: "900", marginBottom: 4 },
  body: { color: colors.ink, lineHeight: 21 },
  muted: { color: colors.muted, fontSize: 13 },
  thumbnail: { width: 48, height: 48, borderRadius: 10, backgroundColor: colors.lineStrong, overflow: "hidden" },
  image: { width: "100%", height: "100%" },
  thumbnails: { flexDirection: "row", alignItems: "center", gap: 8, marginVertical: 6 },
  metricBox: { marginLeft: 4 },
  metricValue: { color: colors.ink, fontSize: 18, fontWeight: "900" },
  bullet: { flexDirection: "row", gap: 8, marginTop: 2 },
  bulletText: { flex: 1 },
  consent: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  consentText: { color: colors.primary, fontWeight: "900" },
});
