export function statusTone(s: string): "slate" | "teal" | "amber" | "red" | "green" {
  if (s === "confirmed" || s === "approved" || s === "completed" || s === "included" || s === "verified" || s === "publishable" || s === "complete") return "green";
  if (s === "rejected" || s === "revoked" || s === "failed" || s === "excluded" || s === "failed_or_missing" || s === "blocked_withheld_findings") return "red";
  if (s === "authorized" || s === "assessed" || s === "available") return "teal";
  if (s === "not_assessed") return "slate";
  return "amber";
}
