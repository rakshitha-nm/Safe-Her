/**
 * Detects configuration values that were never filled in.
 *
 * Pure and dependency-free so it can be tested directly. It exists to turn an
 * opaque Firebase initialisation failure into a screen naming the exact keys
 * still to be supplied — the difference between a five-minute fix and an hour
 * of hunting.
 *
 * The prefixes cover the placeholders in `.env.example` and the partially filled
 * `.env` that can be generated from `google-services.json`.
 */
const PLACEHOLDER_PREFIXES = ['your-', 'todo', 'xxx', 'replace', '<', 'paste'];

export function isPlaceholder(value: string | undefined | null): boolean {
  const trimmed = value?.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  return PLACEHOLDER_PREFIXES.some((prefix) => lower.startsWith(prefix));
}
