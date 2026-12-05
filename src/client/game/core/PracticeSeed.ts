/**
 * Generates an isolated seed namespace for tutorial and free-practice sessions
 * so practice runs never expose or alter the official daily challenge schedule.
 */
export function createPracticeSeed(sequence = 1): string {
  const timestamp = Date.now();
  return `octo-drop-practice-${timestamp}-${sequence}`;
}
