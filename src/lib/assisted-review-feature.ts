/** Review-only workflow: no submission authority. An explicit false (or invalid
 * configuration) keeps the existing operational kill switch closed. */
export function assistedReviewEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const value = env.ASSISTED_OPPORTUNITIES_REVIEW;
  return value === undefined || value === "true";
}
