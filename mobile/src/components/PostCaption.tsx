import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { layoutHashtags, splitPostCaption } from "../../../shared/postCaption";
import { colors } from "../theme/colors";

const chipGap = 6;

export function PostCaption({ value, fallback }: { value?: string | null; fallback: string }) {
  const { caption, hashtags } = splitPostCaption(value);
  const [expanded, setExpanded] = useState(false);

  return (
    <View>
      {caption ? (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)}>
          <Text numberOfLines={expanded ? undefined : 1} ellipsizeMode="tail" style={styles.caption}>
            {caption}
          </Text>
        </Pressable>
      ) : (
        <Text numberOfLines={1} style={styles.caption}>
          {fallback}
        </Text>
      )}
      {hashtags.length > 0 && <HashtagChips key={hashtags.join(" ")} hashtags={hashtags} />}
    </View>
  );
}

function HashtagChips({ hashtags }: { hashtags: string[] }) {
  const [width, setWidth] = useState(0);
  const [measurements, setMeasurements] = useState<Record<string, number>>({});
  const [expanded, setExpanded] = useState(false);
  const measure = (label: string, measuredWidth: number) => {
    setMeasurements((current) => (current[label] === measuredWidth ? current : { ...current, [label]: measuredWidth }));
  };
  const widths = hashtags.map((tag) => measurements[tag]);
  const { count, hasMore } =
    width && measurements.More && widths.every((chipWidth) => chipWidth > 0)
      ? layoutHashtags(width, widths, measurements.More, chipGap)
      : { count: 1, hasMore: hashtags.length > 1 };

  return (
    <View style={styles.hashtags} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.measurements}
      >
        {[...hashtags, "More"].map((label, index) => (
          <View
            key={`${index}-${label}`}
            style={styles.chip}
            onLayout={(event) => measure(label, event.nativeEvent.layout.width)}
          >
            <Text numberOfLines={1} style={styles.chipText}>
              {label}
            </Text>
          </View>
        ))}
      </View>
      <View style={styles.chips}>
        {(expanded ? hashtags : hashtags.slice(0, count)).map((tag, index) => (
          <View key={`${index}-${tag}`} style={[styles.chip, styles.visibleChip]}>
            <Text numberOfLines={expanded ? undefined : 1} style={styles.chipText}>
              {tag}
            </Text>
          </View>
        ))}
        {(hasMore || expanded) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={expanded ? "Show fewer hashtags" : "Show all hashtags"}
            accessibilityState={{ expanded }}
            onPress={() => setExpanded(!expanded)}
            style={[styles.chip, styles.visibleChip]}
          >
            <Text style={styles.chipText}>{expanded ? "Less" : "More"}</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  caption: { fontWeight: "900", color: colors.ink },
  hashtags: { marginTop: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: chipGap },
  measurements: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    opacity: 0,
    overflow: "hidden",
  },
  chip: { flexShrink: 0, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 99, backgroundColor: colors.selected },
  visibleChip: { maxWidth: "100%" },
  chipText: { color: colors.selectedInk, fontSize: 11, fontWeight: "700" },
});
