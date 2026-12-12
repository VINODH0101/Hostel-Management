import {
  AlertTriangle,
  BedDouble,
  BookmarkCheck,
  CheckCircle2,
  Sparkles,
  Wrench,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";

export function BedStatusBadge({ status }: { status: string }) {
  switch (status) {
    case "VACANT":
      return (
        <Badge variant="vacant">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          Vacant
        </Badge>
      );
    case "OCCUPIED":
      return (
        <Badge variant="occupied">
          <BedDouble className="h-3 w-3" aria-hidden="true" />
          Occupied
        </Badge>
      );
    case "RESERVED":
      return (
        <Badge variant="reserved">
          <BookmarkCheck className="h-3 w-3" aria-hidden="true" />
          Reserved
        </Badge>
      );
    case "CLEANING":
      return (
        <Badge variant="cleaning">
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          Cleaning
        </Badge>
      );
    case "MAINTENANCE":
      return (
        <Badge variant="maintenance">
          <Wrench className="h-3 w-3" aria-hidden="true" />
          Maintenance
        </Badge>
      );
    default:
      return <Badge variant="secondary">{status}</Badge>;
  }
}

export function PriorityBadge({ priority }: { priority: string }) {
  if (priority === "EMERGENCY") {
    return (
      <Badge variant="maintenance">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        EMERGENCY
      </Badge>
    );
  }
  if (priority === "HIGH") {
    return <Badge variant="reserved">HIGH</Badge>;
  }
  return <Badge variant="secondary">{priority}</Badge>;
}
