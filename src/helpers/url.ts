export const DEFAULT_BASE_URL = "https://api.emakurer.dk/api/v1";

/**
 * Normalizes a configured EMA Kurer API base URL so that endpoints like
 * "/health" or "/parcels" always resolve to ".../api/v1/...".
 * Accepts both "https://api.emakurer.dk" and "https://api.emakurer.dk/api/v1".
 */
export function normalizeApiV1BaseUrl(raw?: string | null): string {
  const trimmed = String(raw ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) return DEFAULT_BASE_URL;
  if (trimmed.endsWith("/api/v1")) return trimmed;
  return trimmed + "/api/v1";
}

export function redactSecret(text: string, secret: string): string {
  if (!secret) return text;
  return text.split(secret).join("***");
}
