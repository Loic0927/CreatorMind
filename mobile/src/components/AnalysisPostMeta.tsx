import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors } from "../theme/colors";

export function AnalysisPostMeta({
  description,
  refreshed,
  disabled = false,
  onRefresh,
}: {
  description: string;
  refreshed: boolean;
  disabled?: boolean;
  onRefresh?: () => void;
}) {
  const isDisabled = refreshed || disabled;
  return (
    <View style={styles.row}>
      <Text style={styles.description}>{description}</Text>
      {onRefresh ? (
        <Pressable accessibilityRole="button" disabled={isDisabled} onPress={onRefresh} hitSlop={8}>
          <Text style={[styles.refresh, isDisabled && styles.disabled]}>
            {refreshed ? "Refreshed" : "Refresh metrics"}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    marginTop: "auto",
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 8,
    paddingTop: 8,
  },
  description: { flex: 1, minWidth: 0, color: colors.muted, fontSize: 12 },
  refresh: { color: colors.primary, fontSize: 12, fontWeight: "700" },
  disabled: { opacity: 0.5 },
});
