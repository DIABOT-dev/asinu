import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";
import { ScaledText as Text } from "../../components/ScaledText";
import {
  hasNarrativeCheckinConclusion,
  hasStructuredCheckinConclusion,
  parseCheckinNarrative,
} from "./checkin-conclusion";
import type { DisplayCheckinConclusion } from "./checkin-conclusion";
import { GuideTarget } from "../guidance/GuidanceProvider";

// DoneScreen places this content inside its existing white result card in both
// themes. Match that card's ink and border palette instead of applying dark
// surface text to a light surface.
const resultPalette = {
  heading: "#0F172A",
  body: "#334155",
  muted: "#475569",
  accent: "#08b8a2",
  action: "#0F766E",
  onAction: "#F5FFFC",
  border: "#E2E8F0",
  disclaimer: "#F2F5F4",
};

export function CheckinConclusion({
  result,
  onConnectExpert,
  expertAvailable,
  readOnly = false,
  practice = false,
}: {
  result: DisplayCheckinConclusion;
  onConnectExpert: () => void;
  expertAvailable: boolean;
  readOnly?: boolean;
  practice?: boolean;
}) {
  const { t } = useTranslation("home");
  const [expanded, setExpanded] = useState(false);
  const showFullResult = expanded || practice;
  if (result.severity === "emergency") {
    return null;
  }
  const narrative = hasNarrativeCheckinConclusion(result)
    ? parseCheckinNarrative(result.narrative)
    : null;
  const structured = hasStructuredCheckinConclusion(result) ? result : null;
  const preview = (narrative?.find((part) => part.type === "paragraph") || narrative?.[0])?.text ||
    [structured?.personalMessage, structured?.explanation].filter(Boolean).join(" ");
  const warnings = Array.isArray(result.seeDoctorWhen)
    ? result.seeDoctorWhen.filter(
        (warning) => typeof warning === "string" && warning.trim() &&
          !narrative?.some((part) => part.text === warning.trim()),
      )
    : [];
  const adviceIndex = narrative?.findIndex((item) => item.type === "bullet") ?? -1;
  const section = (title: string, content: string | string[]) => (
    <View style={styles.section}>
      <Text
        accessibilityRole="header"
        style={[styles.title, { color: resultPalette.heading }]}
      >
        {title}
      </Text>
      {Array.isArray(content) ? (
        content.map((line, index) => (
          <View key={`${index}-${line}`} style={styles.item}>
            <Text
              accessible={false}
              style={[styles.bullet, { color: resultPalette.accent }]}
            >
              •
            </Text>
            <Text
              style={[styles.body, styles.grow, { color: resultPalette.body }]}
            >
              {line}
            </Text>
          </View>
        ))
      ) : (
        <Text style={[styles.body, { color: resultPalette.body }]}>
          {content}
        </Text>
      )}
    </View>
  );
  const linkText = t("checkinConclusionExpertLink");
  const linkAt = result.disclaimer.indexOf(linkText);
  return (
    <View style={styles.content} testID="checkin-structured-conclusion">
      {!showFullResult ? (
        <Text
          testID="checkin-conclusion-preview"
          numberOfLines={3}
          style={[styles.body, { color: resultPalette.body }]}
        >
          {preview}
        </Text>
      ) : narrative ? (
        <View style={styles.narrative} testID="checkin-narrative-conclusion">
          {narrative.map((part, index) => {
            const content =
              part.type === "bullet" ? (
                <View key={index} style={styles.item}>
                  <Text
                    accessible={false}
                    style={[styles.bullet, { color: resultPalette.accent }]}
                  >
                    •
                  </Text>
                  <Text
                    style={[
                      styles.body,
                      styles.grow,
                      { color: resultPalette.body },
                    ]}
                  >
                    {part.text}
                  </Text>
                </View>
              ) : (
                <Text
                  key={index}
                  accessibilityRole={
                    part.type === "heading" ? "header" : undefined
                  }
                  style={[
                    part.type === "heading" ? styles.title : styles.body,
                    {
                      color:
                        part.type === "heading"
                          ? resultPalette.heading
                          : resultPalette.body,
                    },
                  ]}
                >
                  {part.text}
                </Text>
              );
            const step =
              index === 0
                ? "checkin.result_symptoms"
                : index === adviceIndex
                ? "checkin.result_advice"
                : null;
            return practice && step ? (
              <GuideTarget key={index} step={step}>
                {content}
              </GuideTarget>
            ) : (
              content
            );
          })}
        </View>
      ) : (
        structured && (
          <>
            {section(t("checkinConclusionMessage"), structured.personalMessage)}
            {section(t("checkinConclusionExplanation"), structured.explanation)}
            {section(t("checkinConclusionTodo"), structured.todo)}
          </>
        )
      )}
      {showFullResult && warnings.length > 0
        ? section(t("checkinConclusionWarning"), warnings)
        : null}
      {!practice && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          testID="checkin-conclusion-expand"
          onPress={() => setExpanded((value) => !value)}
          style={({ pressed }) => [styles.expand, pressed && styles.pressed]}
        >
          <Text style={styles.expandText}>
            {t(expanded ? "checkinConclusionCollapse" : "viewAll")}
          </Text>
        </Pressable>
      )}
      <View
        style={[
          styles.disclaimer,
          { backgroundColor: resultPalette.disclaimer },
        ]}
        testID="checkin-conclusion-disclaimer"
      >
        <Text style={[styles.disclaimerText, { color: resultPalette.muted }]}>
          {linkAt >= 0 ? (
            <>
              {result.disclaimer.slice(0, linkAt)}
              <Text
                accessibilityRole={expertAvailable ? "link" : undefined}
                accessibilityState={{ disabled: readOnly || !expertAvailable }}
                onPress={
                  readOnly || !expertAvailable ? undefined : onConnectExpert
                }
                style={[
                  styles.disclaimerText,
                  expertAvailable && styles.link,
                  { color: resultPalette.action },
                ]}
              >
                {linkText}
              </Text>
              {result.disclaimer.slice(linkAt + linkText.length)}
            </>
          ) : (
            result.disclaimer
          )}
        </Text>
      </View>
      <View style={[styles.followup, { borderColor: resultPalette.border }]}>
        {!narrative && (
          <Text
            accessibilityRole="header"
            style={[styles.title, { color: resultPalette.heading }]}
          >
            {t("checkinConclusionFollowup")}
          </Text>
        )}
        <Text style={[styles.body, { color: resultPalette.body }]}>
          {result.closeMessage}
        </Text>
      </View>
      {expertAvailable && (
        <GuideTarget step="checkin.result_doctor" enabled={practice}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: readOnly }}
            disabled={readOnly}
            onPress={onConnectExpert}
            style={({ pressed }) => [
              styles.button,
              {
                backgroundColor: resultPalette.action,
                opacity: pressed || readOnly ? 0.6 : 1,
              },
            ]}
          >
            <Text
              style={[styles.buttonText, { color: resultPalette.onAction }]}
            >
              {t("doctorConsultationHeaderTitle")}
            </Text>
          </Pressable>
        </GuideTarget>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: 16 },
  narrative: { gap: 14 },
  section: { gap: 8 },
  title: { fontSize: 20, lineHeight: 28, fontWeight: "700" },
  body: { fontSize: 20, lineHeight: 30 },
  item: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  bullet: { fontSize: 22, lineHeight: 30 },
  grow: { flex: 1, flexShrink: 1 },
  disclaimer: { padding: 14, borderRadius: 14 },
  disclaimerText: { fontSize: 15, lineHeight: 23 },
  link: { textDecorationLine: "underline" },
  expand: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center" },
  expandText: { color: resultPalette.action, fontSize: 16, lineHeight: 22, fontWeight: "700" },
  pressed: { opacity: 0.7 },
  followup: { borderTopWidth: 1, paddingTop: 16, gap: 8 },
  button: {
    minHeight: 56,
    borderRadius: 16,
    padding: 16,
    justifyContent: "center",
    alignItems: "center",
  },
  buttonText: {
    color: resultPalette.onAction,
    fontSize: 18,
    lineHeight: 26,
    fontWeight: "700",
    textAlign: "center",
  },
});
