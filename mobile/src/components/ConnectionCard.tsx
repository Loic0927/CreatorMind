import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { colors } from "../theme/colors";
import { Button } from "./ui";

export function ConnectionCard({
  platform,
  handle,
  action,
  onPress,
  children,
}: {
  platform: "Instagram" | "TikTok";
  handle?: string;
  action: string;
  onPress: () => void;
  children?: ReactNode;
}) {
  return (
    <View style={styles.card} testID={`${platform.toLowerCase()}-connection`}>
      <Text style={styles.eyebrow}>{platform} connection</Text>
      <Text numberOfLines={1} style={styles.name}>
        {handle ? `@${handle}` : `${platform} is not connected`}
      </Text>
      <Button label={action} onPress={onPress} secondary={Boolean(handle)} />
      {children}
    </View>
  );
}

export function ConnectionHelp({ children }: { children: ReactNode }) {
  return <Text style={styles.helper}>{children}</Text>;
}

const styles = StyleSheet.create({
  card: {
    padding: 18,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 12,
  },
  eyebrow: { color: colors.muted, fontSize: 12, fontWeight: "800", letterSpacing: 0.8, textTransform: "uppercase" },
  name: { fontWeight: "900", color: colors.ink, fontSize: 18 },
  helper: { color: colors.muted, fontSize: 12, lineHeight: 18 },
});
