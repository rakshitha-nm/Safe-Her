/**
 * Firestore write timestamps arrive as a Timestamp, but read back as null on a
 * local snapshot before the server round-trip completes. One converter keeps
 * that quirk from being re-handled at every call site.
 */
export function toMillis(value: unknown, fallback = 0): number {
  if (value && typeof value === 'object' && 'toMillis' in value) {
    return (value as { toMillis(): number }).toMillis();
  }
  if (typeof value === 'number') return value;
  return fallback;
}
