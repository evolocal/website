export function formatIssueNumber(issueNumber: number): string {
  return `NO.${String(issueNumber).padStart(2, "0")}`;
}
