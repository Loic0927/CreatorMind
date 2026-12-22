import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import { colors } from "../theme/colors";

type Metric = { label: string; value: string };
type PostCard = {
  id: string;
  caption: string;
  image?: string | null;
  metrics: [Metric, Metric, Metric];
  onPress: () => void;
};

export function AnalyzePostGrid({ cards }: { cards: PostCard[] }) {
  const rows = Array.from({ length: Math.ceil(cards.length / 2) }, (_, index) => cards.slice(index * 2, index * 2 + 2));
  return (
    <View style={styles.grid}>
      {rows.map((row) => (
        <View key={row[0].id} style={styles.row} testID="analyze-post-row">
          {row.map(({ id, caption, image, metrics, onPress }) => (
            <Pressable key={id} accessibilityRole="button" onPress={onPress} style={[styles.column, styles.card]}>
              {image ? <Image source={{ uri: image }} style={styles.image} /> : <View style={styles.image} />}
              <Text numberOfLines={1} ellipsizeMode="tail" style={styles.caption}>
                {caption}
              </Text>
              <View style={styles.metrics}>
                {metrics.map(({ label, value }) => (
                  <View key={label} style={label === "Engagement" ? styles.engagement : styles.column}>
                    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={styles.value}>
                      {value}
                    </Text>
                    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={styles.label}>
                      {label}
                    </Text>
                  </View>
                ))}
              </View>
            </Pressable>
          ))}
          {row.length === 1 ? <View style={styles.column} /> : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { gap: 10 },
  row: { flexDirection: "row", gap: 10 },
  column: { flex: 1, minWidth: 0 },
  card: {
    padding: 9,
    gap: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  image: { width: "100%", aspectRatio: 16 / 9, borderRadius: 9, backgroundColor: colors.selected },
  caption: { fontSize: 12, lineHeight: 17, fontWeight: "800", color: colors.ink },
  metrics: { marginTop: "auto", flexDirection: "row", gap: 4 },
  engagement: { flex: 1.55, minWidth: 0 },
  value: { color: colors.ink, fontSize: 12, fontWeight: "900" },
  label: { color: colors.muted, fontSize: 9 },
});
