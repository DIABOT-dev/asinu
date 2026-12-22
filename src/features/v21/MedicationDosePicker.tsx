import { Feather, Ionicons } from "@expo/vector-icons";
import { Pressable, useWindowDimensions, View } from "react-native";
import { useTranslation } from "react-i18next";
import { ScaledText as Text } from "../../components/ScaledText";
import { useScaledFontSize } from "../../hooks/useScaledTypography";
import { useThemeColors } from "../../hooks/useThemeColors";
import {
  MEDICATION_DOSE_CARD_GAP,
  MEDICATION_SETUP_GUTTER,
  MEDICATION_SETUP_MAX_WIDTH,
  medicationSetupStyles as s,
} from "./medication-setup.styles";
import type { MedicationSetupController } from "./useMedicationSetup";
import { MedicationTimeField } from "./MedicationTimeField";

const dosePeriods = [
  { before: "05:00", icon: "moon", labelKey: "dosePeriodMidnight" },
  { before: "11:00", icon: "sunrise", labelKey: "dosePeriodMorning" },
  { before: "14:00", icon: "sun", labelKey: "dosePeriodNoon" },
  { before: "17:00", icon: "sun", labelKey: "dosePeriodAfternoon" },
  { before: "21:00", icon: "sunset", labelKey: "dosePeriodEvening" },
] as const;
const nightPeriod = { icon: "moon", labelKey: "dosePeriodNight" } as const;

export function MedicationDosePicker({
  setup,
}: {
  setup: MedicationSetupController;
}) {
  const { t } = useTranslation("v21");
  const { colors } = useThemeColors();
  const { width } = useWindowDimensions();
  const gridWidth = Math.min(width, MEDICATION_SETUP_MAX_WIDTH) - MEDICATION_SETUP_GUTTER * 2;
  const halfWidth = (gridWidth - MEDICATION_DOSE_CARD_GAP) / 2;
  const minCardWidth = 86 + useScaledFontSize(68);
  const cardWidth = halfWidth >= minCardWidth ? halfWidth : gridWidth;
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
            const period = dosePeriods.find(({ before }) => time < before) ?? nightPeriod;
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
                    width: cardWidth,
                    backgroundColor: selected ? colors.primaryLight : colors.surface,
                    borderColor: selected ? colors.primaryText : "transparent",
                  },
                  (pressed || disabled) && s.disabled,
                ]}
              >
                <Feather name={period.icon} size={28} color={colors.primaryText} accessible={false} />
                <View style={s.flex}>
                  <Text style={[s.doseTime, { color: selected ? colors.primaryText : colors.textPrimary }]}>
                    {time}
                  </Text>
                  <Text style={[s.dosePeriod, { color: colors.textSecondary }]}>
                    {t(period.labelKey)}
                  </Text>
                </View>
                <Ionicons
                  name={selected ? "checkbox" : "square-outline"}
                  size={20}
                  color={selected ? colors.primaryText : colors.textSecondary}
                  accessible={false}
                />
              </Pressable>
            );
          })}
        </View>
      )}
      <MedicationTimeField
        variant="add"
        label={t("doseOtherTime")}
        value=""
        disabled={disabled}
        onChange={(time) => {
          if (!selectedTimes.has(time)) setup.toggleTime(time);
        }}
      />
      {notificationTimes.length > 0 && (
        <Text style={[s.caption, { color: colors.textSecondary }]}>
          {t("doseNotificationOnly", { times: notificationTimes.join(", ") })}
        </Text>
      )}
    </View>
  );
}
