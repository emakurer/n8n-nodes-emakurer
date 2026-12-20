import { validateDryParcel, validateWeightKg } from "./goods";

/**
 * Official Sjælland postal-code coverage rules for EMA Kurer ApS.
 *
 * Accepted: Danish postcodes 1000-3699 and 4000-4799 (road-connected Sjælland, Møn, Bogø).
 * Refused: Bornholm (3700-3799), ferry islands without a bridge (4244, 4245, 4305, 4592),
 * Lolland-Falster (4800-4999), Fyn (5000-5999), Jylland (6000-9999), Greenland, non-DK.
 */

export const FERRY_ISLANDS = new Set<number>([4244, 4245, 4305, 4592]);
export const DEFAULT_CUTOFF = "16:00";
export const DELIVERY_WINDOW = "18:15-22:30";

const WEEKDAY_DA = ["søndag", "mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag"];
const WEEKDAY_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const CPH_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Copenhagen",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  weekday: "short",
  hour12: false,
});

const SHORT_TO_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function normalizePostcode(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const input = String(raw)
    .trim()
    .toUpperCase()
    .replace(/^DK[-\s]?/i, "")
    .replace(/\s+/g, "");
  const match = input.match(/^(\d{4})$/);
  if (!match) return null;
  return Number.parseInt(match[1], 10);
}

export function isDenmark(country: unknown): boolean {
  const code = String(country ?? "").trim().toUpperCase();
  return code === "" || code === "DK" || code === "DNK" || code === "DENMARK" || code === "DANMARK";
}

export function isSjaelland(postcode: number): boolean {
  if (postcode >= 3700 && postcode <= 3799) return false;
  if (FERRY_ISLANDS.has(postcode)) return false;
  if (postcode >= 1000 && postcode <= 3699) return true;
  if (postcode >= 4000 && postcode <= 4799) return true;
  return false;
}

export function normalizeCutoff(raw: unknown): string {
  const match = String(raw ?? "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return DEFAULT_CUTOFF;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return DEFAULT_CUTOFF;
  return String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0");
}

export function copenhagenParts(date: Date): {
  year: string;
  month: string;
  day: string;
  hour: number;
  minute: number;
  weekday: number;
} {
  const parts = CPH_FORMATTER.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: Number(get("hour")) % 24,
    minute: Number(get("minute")),
    weekday: SHORT_TO_INDEX[get("weekday")] ?? 1,
  };
}

export function isWeekday(now: Date): boolean {
  const wd = copenhagenParts(now).weekday;
  return wd >= 1 && wd <= 5;
}

export function isBeforeCutoff(cutoff: unknown, now: Date): boolean {
  const limit = normalizeCutoff(cutoff);
  const [hour, minute] = limit.split(":").map(Number);
  const local = copenhagenParts(now);
  return local.hour * 60 + local.minute < hour * 60 + minute;
}

export function calculateDeliveryDay(cutoff: unknown, now: Date): {
  date: string;
  weekday: number;
  sameDay: boolean;
} {
  const local = copenhagenParts(now);
  let cursor = new Date(
    Date.UTC(Number(local.year), Number(local.month) - 1, Number(local.day), 12, 0, 0),
  );
  const sameDay = isWeekday(now) && isBeforeCutoff(cutoff, now);
  if (!sameDay) {
    cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000);
    while (!isWeekday(cursor)) {
      cursor = new Date(cursor.getTime() + 24 * 60 * 60 * 1000);
    }
  }
  const promised = copenhagenParts(cursor);
  return {
    date: promised.year + "-" + promised.month + "-" + promised.day,
    weekday: promised.weekday,
    sameDay,
  };
}

export interface CoverageEvaluationInput {
  postalCode: string | number;
  country?: string;
  cutoff?: string;
  now?: Date;
  weightKg?: number | null;
  goodsDescription?: string;
}

export interface CoverageEvaluationResult {
  eligible: boolean;
  postalEligible: boolean;
  normalizedPostal: string | null;
  weightAllowed: boolean;
  dryParcelAllowed: boolean;
  cutoff: string;
  isBeforeCutoff: boolean;
  sameDayEligible: boolean;
  promisedDeliveryDate: string | null;
  deliveryWindow: string | null;
  deliverySentenceDa: string | null;
  deliverySentenceEn: string | null;
  reason: string;
}

export function evaluateCoverage(input: CoverageEvaluationInput): CoverageEvaluationResult {
  const cutoff = normalizeCutoff(input.cutoff);
  const now = input.now ?? new Date();
  const beforeCutoff = isBeforeCutoff(cutoff, now);

  const weightCheck = validateWeightKg(input.weightKg);
  const dryCheck = validateDryParcel(input.goodsDescription);

  if (!isDenmark(input.country)) {
    return {
      eligible: false,
      postalEligible: false,
      normalizedPostal: null,
      weightAllowed: weightCheck.allowed,
      dryParcelAllowed: dryCheck.allowed,
      cutoff,
      isBeforeCutoff: beforeCutoff,
      sameDayEligible: false,
      promisedDeliveryDate: null,
      deliveryWindow: null,
      deliverySentenceDa: null,
      deliverySentenceEn: null,
      reason: "Country '" + String(input.country) + "' is outside EMA Kurer's Danish Sjælland coverage.",
    };
  }

  const zip = normalizePostcode(input.postalCode);
  if (zip === null) {
    return {
      eligible: false,
      postalEligible: false,
      normalizedPostal: null,
      weightAllowed: weightCheck.allowed,
      dryParcelAllowed: dryCheck.allowed,
      cutoff,
      isBeforeCutoff: beforeCutoff,
      sameDayEligible: false,
      promisedDeliveryDate: null,
      deliveryWindow: null,
      deliverySentenceDa: null,
      deliverySentenceEn: null,
      reason: "Invalid Danish 4-digit postal code: '" + String(input.postalCode) + "'.",
    };
  }

  const normalizedPostal = String(zip).padStart(4, "0");
  const postalEligible = isSjaelland(zip);

  if (!postalEligible) {
    let reason = "Postal code " + normalizedPostal + " is outside EMA Kurer's Sjælland coverage (1000-3699, 4000-4799).";
    if (zip >= 3700 && zip <= 3799) {
      reason = "Postal code " + normalizedPostal + " (Bornholm) is not covered by EMA Kurer.";
    } else if (FERRY_ISLANDS.has(zip)) {
      reason = "Postal code " + normalizedPostal + " is a non-bridged ferry island and is not covered by EMA Kurer.";
    }
    return {
      eligible: false,
      postalEligible: false,
      normalizedPostal,
      weightAllowed: weightCheck.allowed,
      dryParcelAllowed: dryCheck.allowed,
      cutoff,
      isBeforeCutoff: beforeCutoff,
      sameDayEligible: false,
      promisedDeliveryDate: null,
      deliveryWindow: null,
      deliverySentenceDa: null,
      deliverySentenceEn: null,
      reason,
    };
  }

  const day = calculateDeliveryDay(cutoff, now);
  const deliverySentenceDa = day.sameDay
    ? "Levering i aften kl. 18:15–22:30."
    : "Levering " + WEEKDAY_DA[day.weekday] + " aften kl. 18:15–22:30.";
  const deliverySentenceEn = day.sameDay
    ? "Evening delivery 18:15–22:30."
    : "Delivery " + WEEKDAY_EN[day.weekday] + " evening 18:15–22:30.";

  if (!weightCheck.allowed) {
    return {
      eligible: false,
      postalEligible: true,
      normalizedPostal,
      weightAllowed: false,
      dryParcelAllowed: dryCheck.allowed,
      cutoff,
      isBeforeCutoff: beforeCutoff,
      sameDayEligible: day.sameDay,
      promisedDeliveryDate: day.date,
      deliveryWindow: DELIVERY_WINDOW,
      deliverySentenceDa,
      deliverySentenceEn,
      reason: weightCheck.reason,
    };
  }

  if (!dryCheck.allowed) {
    return {
      eligible: false,
      postalEligible: true,
      normalizedPostal,
      weightAllowed: true,
      dryParcelAllowed: false,
      cutoff,
      isBeforeCutoff: beforeCutoff,
      sameDayEligible: day.sameDay,
      promisedDeliveryDate: day.date,
      deliveryWindow: DELIVERY_WINDOW,
      deliverySentenceDa,
      deliverySentenceEn,
      reason: dryCheck.reason,
    };
  }

  return {
    eligible: true,
    postalEligible: true,
    normalizedPostal,
    weightAllowed: true,
    dryParcelAllowed: true,
    cutoff,
    isBeforeCutoff: beforeCutoff,
    sameDayEligible: day.sameDay,
    promisedDeliveryDate: day.date,
    deliveryWindow: DELIVERY_WINDOW,
    deliverySentenceDa,
    deliverySentenceEn,
    reason: "Postal code " + normalizedPostal + " is covered for EMA Kurer evening delivery on Sjælland.",
  };
}
