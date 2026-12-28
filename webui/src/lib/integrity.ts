export type IntegrityStatus =
  | "verified"
  | "unavailable"
  | "integrity_failure"
  | "verification_pending"
  | "expired";

export function integrityLabel(status: string): string {
  switch (status) {
    case "verified":
      return "Verified";
    case "unavailable":
      return "Unavailable";
    case "integrity_failure":
      return "Integrity failure";
    case "verification_pending":
      return "Verification pending";
    case "expired":
      return "Expired";
    default:
      return status;
  }
}

export function integrityTone(status: string): "green" | "red" | "amber" | "slate" {
  if (status === "verified") return "green";
  if (status === "verification_pending") return "amber";
  if (status === "unavailable") return "amber";
  return "red";
}
