/**
 * EMA Kurer evening delivery is for standard dry parcels only (max 11 kg).
 * Chilled, frozen and temperature-controlled goods are refused.
 */

export const MAX_WEIGHT_KG = 11;

export const DEFAULT_BLOCKED_KEYWORDS: readonly string[] = [
  "køl",
  "koel",
  "kølevar",
  "frost",
  "frossen",
  "frozen",
  "chilled",
  "refrigerat",
  "cold chain",
  "kølekæde",
  "temperatur",
  "fresh food",
  "fersk",
];

export function textLooksTemperatureControlled(
  text: unknown,
  keywords: readonly string[] = DEFAULT_BLOCKED_KEYWORDS,
): boolean {
  const value = String(text ?? "").toLowerCase();
  if (!value) return false;
  return keywords.some((kw) => value.includes(kw));
}

export function validateDryParcel(
  description?: unknown,
  extraFields: unknown[] = [],
  keywords: readonly string[] = DEFAULT_BLOCKED_KEYWORDS,
): { allowed: boolean; reason: string } {
  const haystack = [description, ...extraFields];
  for (const item of haystack) {
    if (textLooksTemperatureControlled(item, keywords)) {
      return {
        allowed: false,
        reason:
          "EMA Kurer leverer kun tørpakker. Køle-, frost- og temperaturkontrollerede varer er ikke tilladt.",
      };
    }
  }
  return { allowed: true, reason: "OK (dry parcel)" };
}

export function validateWeightKg(weightKg: unknown): {
  allowed: boolean;
  normalizedWeightKg: number | null;
  reason: string;
} {
  if (weightKg === null || weightKg === undefined || weightKg === "") {
    return { allowed: true, normalizedWeightKg: null, reason: "OK (weight not specified)" };
  }
  const weight = Number(weightKg);
  if (!Number.isFinite(weight) || weight <= 0) {
    return {
      allowed: false,
      normalizedWeightKg: null,
      reason: "weightKg must be a positive number greater than 0.",
    };
  }
  if (weight > MAX_WEIGHT_KG) {
    return {
      allowed: false,
      normalizedWeightKg: null,
      reason: "weightKg (" + weight + " kg) exceeds EMA Kurer maximum of " + MAX_WEIGHT_KG + " kg.",
    };
  }
  return {
    allowed: true,
    normalizedWeightKg: Math.round(weight * 1000) / 1000,
    reason: "OK",
  };
}
