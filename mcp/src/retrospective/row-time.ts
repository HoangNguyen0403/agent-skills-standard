const MAX_EPOCH_MILLIS = 8_640_000_000_000_000;
// Values below this are treated as epoch seconds, at or above as epoch millis.
const EPOCH_MILLIS_THRESHOLD = 1e11;

export function toEpochMillis(value: unknown): number | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) return null;
    const millis =
      value >= EPOCH_MILLIS_THRESHOLD ? value : Math.round(value * 1000);
    if (!Number.isFinite(millis) || millis > MAX_EPOCH_MILLIS) return null;
    return millis;
  }
  if (typeof value === "string" && value) {
    const parsed = Date.parse(value);
    if (!Number.isFinite(parsed)) return null;
    if (parsed < 0 || parsed > MAX_EPOCH_MILLIS) return null;
    return parsed;
  }
  return null;
}
