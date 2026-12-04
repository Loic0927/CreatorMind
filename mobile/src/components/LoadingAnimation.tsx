import { useEffect, useState } from "react";
import { AccessibilityInfo, Image, StyleSheet, Text, View } from "react-native";
import { colors } from "../theme/colors";

const frames = [
  require("../../assets/loading/fps1.png"),
  require("../../assets/loading/fps2.png"),
  require("../../assets/loading/fps3.png"),
  require("../../assets/loading/fps4.png"),
  require("../../assets/loading/fps5.png"),
  require("../../assets/loading/fps6.png"),
  require("../../assets/loading/fps7.png"),
  require("../../assets/loading/fps8.png"),
  require("../../assets/loading/fps9.png"),
  require("../../assets/loading/fps10.png"),
];

// Match the web's 1s frame loop and 1.2s dot loop, staggered by 150ms.
const tickMs = 50;

export function LoadingAnimation({ label }: { label?: string }) {
  const [elapsed, setElapsed] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(true);

  useEffect(() => {
    let active = true;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduceMotion(enabled);
      })
      .catch(() => {});
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) return;
    const start = Date.now();
    const timer = setInterval(() => setElapsed(Date.now() - start), tickMs);
    return () => clearInterval(timer);
  }, [reduceMotion]);

  const frame = reduceMotion ? 0 : Math.floor(elapsed / 100) % frames.length;
  return (
    <View
      testID="loading-animation"
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label ?? "Loading"}
      accessibilityLiveRegion="polite"
      accessibilityState={{ busy: true }}
      style={styles.container}
    >
      <View style={styles.frames}>
        {frames.map((source, index) => (
          <Image
            key={index}
            testID="loading-frame"
            source={source}
            resizeMode="contain"
            fadeDuration={0}
            style={[styles.frame, { opacity: index === frame ? 1 : 0 }]}
          />
        ))}
      </View>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={styles.dots}>
        {[0, 1, 2].map((index) => {
          const time = Math.max(0, elapsed - index * 150) % 1200;
          const lift = reduceMotion ? 0 : Math.max(0, 1 - Math.abs(time - 360) / 360);
          return (
            <View
              key={index}
              style={[styles.dot, { opacity: 0.45 + lift * 0.55, transform: [{ translateY: -4 * lift }] }]}
            />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: "center", gap: 8 },
  frames: { width: 112, height: 112 },
  frame: { ...StyleSheet.absoluteFill, width: "100%", height: "100%" },
  label: { color: colors.ink, fontSize: 14, fontWeight: "800", textAlign: "center" },
  dots: { flexDirection: "row", gap: 7, paddingVertical: 4 },
  dot: { width: 9, height: 9, borderWidth: 1.5, borderColor: colors.sky, borderRadius: 5 },
});
