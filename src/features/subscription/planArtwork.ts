import type { PlanCode } from "./subscription.types";

type ArtworkCode = PlanCode | "antam";

const artwork: Record<ArtworkCode, number> = {
  free: require("../../../assets/images/subscription/plan_free.png"),
  antam: require("../../../assets/images/subscription/plan_antam.png"),
  antam_2: require("../../../assets/images/subscription/plan_antam_2.png"),
  antam_4: require("../../../assets/images/subscription/plan_antam_4.png"),
  antam_8: require("../../../assets/images/subscription/plan_antam_8.png"),
};

export function getPlanArtwork(code?: ArtworkCode, fallback: ArtworkCode = "free"): number {
  return code && Object.hasOwn(artwork, code) ? artwork[code] : artwork[fallback];
}
