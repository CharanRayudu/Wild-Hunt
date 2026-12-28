import { ShieldAlert, ShieldCheck, ShieldQuestion } from "lucide-react";
import { Badge } from "./ui/primitives";
import { integrityLabel, integrityTone } from "../lib/integrity";

export function IntegrityBadge({ status }: { status: string }) {
  const label = integrityLabel(status);
  const tone = integrityTone(status);
  const Icon = status === "verified" ? ShieldCheck : status === "verification_pending" ? ShieldQuestion : ShieldAlert;
  return (
    <Badge tone={tone}>
      <span className="inline-flex items-center gap-1">
        <Icon size={12} /> {label}
      </span>
    </Badge>
  );
}
