import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors } from "../theme/colors";

export type DashboardPlatform = "Instagram" | "TikTok";

const platforms: DashboardPlatform[] = ["Instagram", "TikTok"];

export function PlatformNavigator({
  value,
  onChange,
}: {
  value: DashboardPlatform;
  onChange: (platform: DashboardPlatform) => void;
}) {
  return (
    <View accessibilityRole="tablist" style={styles.navigator}>
      {platforms.map((platform) => {
        const selected = value === platform;
        return (
          <Pressable
            key={platform}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(platform)}
            style={styles.tab}
          >
            <Text style={[styles.label, selected && styles.selectedLabel]}>{platform}</Text>
            {selected ? <View style={styles.indicator} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  navigator: { minHeight: 44, flexDirection: "row", borderBottomWidth: 1, borderBottomColor: colors.line },
  tab: { minHeight: 44, paddingHorizontal: 16, alignItems: "center", justifyContent: "center" },
  label: { color: colors.muted, fontSize: 14, fontWeight: "900" },
  selectedLabel: { color: colors.primary },
  indicator: {
    position: "absolute",
    right: 16,
    bottom: -1,
    left: 16,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.primary,
  },
});
