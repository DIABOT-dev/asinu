import { Ionicons } from "@expo/vector-icons";
import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import { ScaledText as Text } from "../../components/ScaledText";
import { useThemeColors } from "../../hooks/useThemeColors";
import { medicationSetupStyles as s } from "./medication-setup.styles";
import type { MedicationSetupController } from "./useMedicationSetup";
import { MedicationTimeField } from "./MedicationTimeField";

export function MedicationDosePicker({
  setup,
}: {
  setup: MedicationSetupController;
}) {
  const { t } = useTranslation("v21");
  const { colors } = useThemeColors();
  const disabled = setup.busy || !setup.data;
  const selectedTimes = new Set(setup.slots.map((slot) => slot.time_local));
  const savedTimes = (setup.data?.schedules ?? [])
    .filter((row) => row.active && row.consent_state !== "DECLINED")
    .map((row) => row.time_local.slice(0, 5));
  const times = [...new Set([...savedTimes, ...selectedTimes])].sort();
  const notificationTimes = times.filter((time) =>
    selectedTimes.has(time) && (time < "07:00" || time >= "21:00")
  );

  return (
    <View style={s.doseChoices}>
      {times.length > 0 && (
        <View style={s.doseGrid}>
          {times.map((time) => {
            const selected = selectedTimes.has(time);
            return (
              <Pressable
                key={time}
                accessibilityRole="checkbox"
                accessibilityLabel={t("doseSelectTime", { time })}
                accessibilityState={{ checked: selected, disabled }}
                disabled={disabled}
                onPress={() => setup.toggleTime(time)}
                style={({ pressed }) => [
                  s.doseChoice,
                  {
                    backgroundColor: selected ? colors.primaryLight : colors.surface,
                    borderColor: selected ? colors.primaryText : colors.border,
                  },
                  (pressed || disabled) && s.disabled,
                ]}
              >
                <Ionicons
                  name={selected ? "checkbox" : "square-outline"}
                  size={20}
                  color={selected ? colors.primaryText : colors.textSecondary}
                  accessible={false}
                />
                <Text style={[s.doseTime, { color: selected ? colors.primaryText : colors.textPrimary }]}>
                  {time}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {setup.canAddTime && (
        <MedicationTimeField
          label={t("doseOtherTime")}
          value=""
          disabled={disabled}
          onChange={(time) => {
            if (!selectedTimes.has(time)) setup.toggleTime(time);
          }}
        />
      )}
      {notificationTimes.length > 0 && (
        <Text style={[s.caption, { color: colors.textSecondary }]}>
          {t("doseNotificationOnly", { times: notificationTimes.join(", ") })}
        </Text>
      )}
      {setup.timingLimitExceeded && (
        <Text
          accessibilityRole="alert"
          style={[s.error, { color: colors.danger }]}
        >
          {t("setupTooManyTimes")}
        </Text>
      )}
    </View>
  );
}
