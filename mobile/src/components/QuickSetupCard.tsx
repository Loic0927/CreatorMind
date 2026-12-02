import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { getAccountContext, updateAccountContext } from "../services/api";
import { colors } from "../theme/colors";
import type { AccountContext } from "../types";
import { UnifiedPicker } from "./UnifiedPicker";
import { Button } from "./ui";

const options = (items: [string, string][]) => items.map(([value, label]) => ({ value, label }));
const tones = options([
  ["warm", "Warm"],
  ["direct", "Direct"],
  ["playful", "Playful"],
  ["educational", "Educational"],
  ["professional", "Professional"],
  ["conversational", "Conversational"],
  ["calm", "Calm"],
  ["bold", "Bold"],
]);
const formats = options([
  ["image", "Image"],
  ["carousel", "Carousel"],
  ["reel_video", "Reel / video"],
  ["story", "Story"],
  ["text", "Text"],
]);
const languages = options([
  ["auto", "Auto"],
  ["english", "English"],
  ["traditional_chinese", "Traditional Chinese"],
  ["simplified_chinese", "Simplified Chinese"],
  ["japanese", "Japanese"],
  ["korean", "Korean"],
  ["spanish", "Spanish"],
  ["other", "Other"],
]);
const categories = options([
  ["", "Not set"],
  ["education", "Education"],
  ["entertainment", "Entertainment"],
  ["inspiration", "Inspiration"],
  ["personal", "Personal"],
  ["product_service", "Product / service"],
  ["news_commentary", "News / commentary"],
  ["community", "Community"],
  ["other", "Other"],
]);
const ages = options([
  ["under_18", "Under 18"],
  ["18_24", "18–24"],
  ["25_34", "25–34"],
  ["35_44", "35–44"],
  ["45_54", "45–54"],
  ["55_64", "55–64"],
  ["65_plus", "65+"],
]);

type QuickSetup = Pick<
  AccountContext,
  | "tone_keys"
  | "content_formats"
  | "caption_language"
  | "primary_category"
  | "primary_category_other"
  | "audience_age_ranges"
>;

export function QuickSetupCard({ accessToken }: { accessToken: string }) {
  const [context, setContext] = useState<AccountContext | null>(null);
  const [changes, setChanges] = useState<Partial<QuickSetup>>({});
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void getAccountContext(accessToken)
      .then((result) => {
        if (active) setContext(result);
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load Quick setup.");
      });
    return () => {
      active = false;
    };
  }, [accessToken, retry]);

  const edit = (next: Partial<QuickSetup>) => {
    setChanges((current) => ({ ...current, ...next }));
    setSaved(false);
    setError("");
  };

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      // PATCH replaces the context. Read the latest copy so fields edited on web are preserved.
      const latest = await getAccountContext(accessToken);
      setContext(await updateAccountContext(accessToken, { ...latest, ...changes }));
      setChanges({});
      setSaved(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save Quick setup.");
    } finally {
      setSaving(false);
    }
  };

  const values = context && { ...context, ...changes };
  return (
    <View style={styles.card} testID="quick-setup">
      <Text accessibilityRole="header" style={styles.heading}>
        Quick setup
      </Text>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {values ? (
        <>
          <UnifiedPicker
            label="Tone"
            helper="(choose up to 3)"
            options={tones}
            values={values.tone_keys}
            onValuesChange={(tone_keys) => edit({ tone_keys })}
            multiple
            max={3}
            placeholder="Choose tone"
            disabled={saving}
          />
          <UnifiedPicker
            label="Content format"
            options={formats}
            values={values.content_formats}
            onValuesChange={(content_formats) => edit({ content_formats })}
            multiple
            placeholder="Choose content format"
            disabled={saving}
          />
          <UnifiedPicker
            label="Caption language"
            options={languages}
            value={values.caption_language}
            onChange={(caption_language) => edit({ caption_language })}
            disabled={saving}
          />
          <UnifiedPicker
            label="Primary category"
            options={categories}
            value={values.primary_category}
            onChange={(primary_category) =>
              edit({
                primary_category,
                primary_category_other: primary_category === "other" ? values.primary_category_other : "",
              })
            }
            placeholder="Not set"
            otherOptionValue="other"
            otherValue={values.primary_category_other}
            onOtherValueChange={(primary_category_other) => edit({ primary_category_other })}
            otherPlaceholder="Write your category"
            otherMaxLength={120}
            disabled={saving}
          />
          <UnifiedPicker
            label="Audience age range"
            options={ages}
            values={values.audience_age_ranges}
            onValuesChange={(audience_age_ranges) => edit({ audience_age_ranges })}
            multiple
            placeholder="Choose audience age range"
            disabled={saving}
          />
          <Button
            label={saving ? "Saving…" : saved ? "Saved" : "Save settings"}
            onPress={save}
            disabled={saving || !Object.keys(changes).length}
          />
        </>
      ) : error ? (
        <Button
          label="Retry Quick setup"
          onPress={() => {
            setError("");
            setRetry((count) => count + 1);
          }}
          secondary
        />
      ) : (
        <Text style={styles.loading}>Loading Quick setup…</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 18,
    borderRadius: 18,
    backgroundColor: colors.surface,
    gap: 14,
    borderWidth: 1,
    borderColor: colors.line,
  },
  heading: { color: colors.ink, fontSize: 18, fontWeight: "900" },
  loading: { color: colors.muted },
  error: { color: colors.danger },
});
