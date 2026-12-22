export function formatAnalysisAge(ageDays: number): string {
  return `${ageDays} ${ageDays === 1 ? "day" : "days"}`;
}
