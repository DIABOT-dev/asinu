import { StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useThemeColors } from "../../hooks/useThemeColors";

export function MedicationBackground() {
  const { isDark } = useThemeColors();
  return (
    <LinearGradient
      pointerEvents="none"
      accessible={false}
      colors={isDark ? ["#122D29", "#0F1117"] : ["#EAF8F2", "#F7FBF9"]}
      style={StyleSheet.absoluteFill}
    />
  );
}
