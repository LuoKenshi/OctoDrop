/**
 * Temporary Phase 1.6 playtest daily seed provider derived from the current UTC date.
 *
 * NOTE: This is NOT an authoritative backend seed service. The backend developer
 * remains responsible for the production daily seed endpoint, score validation,
 * Redis persistence, and global reef cleanup tracking. Replace this call at mount
 * time once the server daily seed API is ready.
 */
export function getTemporaryUtcDailySeed(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `octo-drop-utc-${year}-${month}-${day}`;
}
