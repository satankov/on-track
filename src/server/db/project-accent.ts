import {
  NEUTRAL_ACCENTS,
  type Accent,
  type AccentFamily,
  type NeutralAccent,
} from "../../domain/validation.js";

export type AccentStyle = "plain" | "gradient";

export type StoredNeutral = NeutralAccent | "none";
export function isNeutralAccent(value: unknown): value is NeutralAccent {
  return NEUTRAL_ACCENTS.some((name) => name === value);
}

export function storedAccent(value: Accent): {
  accent: AccentFamily;
  accent_style: AccentStyle;
  accent_neutral: StoredNeutral;
} {
  if (isNeutralAccent(value))
    return { accent: "slate", accent_style: "plain", accent_neutral: value };
  const gradient = value.endsWith("-gradient");
  const family = gradient ? value.slice(0, -"-gradient".length) : value;
  return {
    accent: family as AccentFamily,
    accent_neutral: "none",
    accent_style: gradient ? "gradient" : "plain",
  };
}
