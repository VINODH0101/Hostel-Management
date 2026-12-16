import type { EnabledModules } from "@/db/schema";

export type RoleType =
  | "PLATFORM_SUPER_ADMIN"
  | "SUPPORT_OPERATOR"
  | "HOSTEL_OWNER"
  | "INSTITUTION_ADMIN"
  | "HOSTEL_ADMIN"
  | "WARDEN"
  | "ACCOUNTANT"
  | "SECURITY_STAFF"
  | "MESS_STAFF"
  | "MAINTENANCE_STAFF"
  | "HOUSEKEEPING_STAFF"
  | "ADMISSIONS_OFFICER"
  | "MEDICAL_SAFEGUARDING_OFFICER"
  | "RESIDENT"
  | "PARENT_GUARDIAN";

export type PropertyMode =
  | "PG"
  | "PRIVATE_HOSTEL"
  | "CO_LIVING"
  | "COLLEGE_HOSTEL"
  | "SCHOOL_BOARDING";

export type Permission =
  | "org:manage"
  | "property:manage"
  | "property:archive"
  | "bed:read"
  | "bed:manage"
  | "bed:allocate"
  | "bed:transfer"
  | "resident:read"
  | "resident:write"
  | "resident:documents:read"
  | "resident:documents:verify"
  | "migration:run"
  | "invoice:read"
  | "invoice:generate"
  | "payment:read"
  | "payment:record"
  | "payment:verify"
  | "payment:reverse"
  | "ledger:read"
  | "ledger:adjust"
  | "expense:manage"
  | "finance:report"
  | "finance:approve_maker_checker"
  | "checkout:initiate"
  | "checkout:inspect"
  | "checkout:deduct"
  | "checkout:dispute"
  | "checkout:refund"
  | "housekeeping:manage"
  | "ticket:read_all"
  | "ticket:read_assigned"
  | "ticket:create"
  | "ticket:manage"
  | "announcement:manage"
  | "staff:manage"
  | "attendance:manage"
  | "leave:apply"
  | "leave:approve_guardian"
  | "leave:approve_warden"
  | "gate:verify"
  | "visitor:manage"
  | "mess:manage"
  | "mess:opt"
  | "utility:manage"
  | "health_safeguarding:read"
  | "health_safeguarding:write"
  | "platform:admin"
  | "support:grant_manage"
  | "export:read"
  | "overview:read"
  | "resident:self"
  | "guardian:ward_read";

const PERMISSION_MAP: Record<RoleType, Permission[]> = {
  PLATFORM_SUPER_ADMIN: ["platform:admin", "support:grant_manage"],
  SUPPORT_OPERATOR: ["export:read"],
  HOSTEL_OWNER: [
    "org:manage",
    "property:manage",
    "property:archive",
    "bed:read",
    "bed:manage",
    "bed:allocate",
    "bed:transfer",
    "resident:read",
    "resident:write",
    "resident:documents:read",
    "resident:documents:verify",
    "migration:run",
    "invoice:read",
    "invoice:generate",
    "payment:read",
    "payment:record",
    "payment:verify",
    "payment:reverse",
    "ledger:read",
    "ledger:adjust",
    "expense:manage",
    "finance:report",
    "finance:approve_maker_checker",
    "checkout:initiate",
    "checkout:inspect",
    "checkout:deduct",
    "checkout:refund",
    "housekeeping:manage",
    "ticket:read_all",
    "ticket:create",
    "ticket:manage",
    "announcement:manage",
    "staff:manage",
    "utility:manage",
    "support:grant_manage",
    "export:read",
    "overview:read",
    // Explicitly NO health_safeguarding:read or health_safeguarding:write per PRD Sec 7
  ],
  INSTITUTION_ADMIN: [
    "property:manage",
    "bed:read",
    "bed:manage",
    "bed:allocate",
    "bed:transfer",
    "resident:read",
    "resident:write",
    "resident:documents:read",
    "resident:documents:verify",
    "migration:run",
    "invoice:read",
    "finance:report",
    "finance:approve_maker_checker",
    "checkout:initiate",
    "checkout:inspect",
    "ticket:read_all",
    "ticket:manage",
    "announcement:manage",
    "staff:manage",
    "attendance:manage",
    "leave:approve_warden",
    "visitor:manage",
    "utility:manage",
    "export:read",
    "overview:read",
  ],
  HOSTEL_ADMIN: [
    "property:manage",
    "bed:read",
    "bed:manage",
    "bed:allocate",
    "bed:transfer",
    "resident:read",
    "resident:write",
    "resident:documents:read",
    "resident:documents:verify",
    "migration:run",
    "invoice:read",
    "payment:read",
    "payment:record",
    "ledger:read",
    "finance:report",
    "finance:approve_maker_checker",
    "checkout:initiate",
    "checkout:inspect",
    "checkout:deduct",
    "housekeeping:manage",
    "ticket:read_all",
    "ticket:create",
    "ticket:manage",
    "announcement:manage",
    "staff:manage",
    "utility:manage",
    "visitor:manage",
    "export:read",
    "overview:read",
  ],
  WARDEN: [
    "bed:read",
    "bed:allocate",
    "bed:transfer",
    "resident:read",
    "checkout:inspect",
    "ticket:read_all",
    "ticket:create",
    "ticket:manage",
    "announcement:manage",
    "attendance:manage",
    "leave:approve_warden",
    "visitor:manage",
    "overview:read",
  ],
  ACCOUNTANT: [
    "bed:read",
    "resident:read",
    "migration:run",
    "invoice:read",
    "invoice:generate",
    "payment:read",
    "payment:record",
    "payment:verify",
    "payment:reverse",
    "ledger:read",
    "ledger:adjust",
    "expense:manage",
    "finance:report",
    "checkout:initiate",
    "checkout:deduct",
    "checkout:refund",
    "utility:manage",
    "export:read",
    "overview:read",
  ],
  SECURITY_STAFF: ["gate:verify", "visitor:manage"],
  MESS_STAFF: ["mess:manage"],
  MAINTENANCE_STAFF: ["ticket:read_assigned", "ticket:manage"],
  HOUSEKEEPING_STAFF: ["bed:read", "housekeeping:manage"],
  ADMISSIONS_OFFICER: [
    "bed:read",
    "bed:allocate",
    "resident:read",
    "resident:write",
    "resident:documents:read",
    "overview:read",
  ],
  MEDICAL_SAFEGUARDING_OFFICER: [
    "resident:read",
    "health_safeguarding:read",
    "health_safeguarding:write",
  ],
  RESIDENT: [
    "resident:self",
    "ticket:create",
    "checkout:dispute",
    "leave:apply",
    "mess:opt",
  ],
  PARENT_GUARDIAN: ["guardian:ward_read", "leave:approve_guardian"],
};

export function hasPermission(role: RoleType, permission: Permission): boolean {
  return PERMISSION_MAP[role]?.includes(permission) ?? false;
}

export function getPermissionsForRole(role: RoleType): Permission[] {
  return [...(PERMISSION_MAP[role] ?? [])];
}

export function getDefaultModulesForMode(mode: PropertyMode): EnabledModules {
  switch (mode) {
    case "PG":
      return {
        attendance: false,
        leavePasses: false,
        visitors: true,
        guardianPortal: false,
        mess: true,
        utilities: true,
        housekeeping: true,
        inspections: true,
        safeguarding: false,
      };
    case "PRIVATE_HOSTEL":
    case "CO_LIVING":
      return {
        attendance: false,
        leavePasses: true,
        visitors: true,
        guardianPortal: false,
        mess: true,
        utilities: true,
        housekeeping: true,
        inspections: true,
        safeguarding: false,
      };
    case "COLLEGE_HOSTEL":
      return {
        attendance: true,
        leavePasses: true,
        visitors: true,
        guardianPortal: true,
        mess: true,
        utilities: true,
        housekeeping: true,
        inspections: true,
        safeguarding: true,
      };
    case "SCHOOL_BOARDING":
      return {
        attendance: true,
        leavePasses: true,
        visitors: true,
        guardianPortal: true,
        mess: true,
        utilities: false,
        housekeeping: true,
        inspections: true,
        safeguarding: true,
      };
  }
}

export const ROLE_LABELS: Record<RoleType, string> = {
  PLATFORM_SUPER_ADMIN: "Platform Super Admin",
  SUPPORT_OPERATOR: "Support Operator",
  HOSTEL_OWNER: "Hostel Owner",
  INSTITUTION_ADMIN: "Institution Administrator",
  HOSTEL_ADMIN: "Hostel Administrator",
  WARDEN: "Warden",
  ACCOUNTANT: "Accountant",
  SECURITY_STAFF: "Security Desk",
  MESS_STAFF: "Mess Staff",
  MAINTENANCE_STAFF: "Maintenance Staff",
  HOUSEKEEPING_STAFF: "Housekeeping Staff",
  ADMISSIONS_OFFICER: "Admissions Officer",
  MEDICAL_SAFEGUARDING_OFFICER: "Medical / Safeguarding Officer",
  RESIDENT: "Resident",
  PARENT_GUARDIAN: "Parent / Guardian",
};

/** Resolve the authorized initial dashboard route for a given role. */
export function getDefaultHomeRoute(role?: RoleType | null): string {
  switch (role) {
    case "RESIDENT":
      return "/portal";
    case "PARENT_GUARDIAN":
      return "/guardian";
    case "MAINTENANCE_STAFF":
      return "/maintenance";
    case "HOUSEKEEPING_STAFF":
      return "/checkout";
    case "SECURITY_STAFF":
    case "MESS_STAFF":
    case "MEDICAL_SAFEGUARDING_OFFICER":
      return "/operations";
    case "PLATFORM_SUPER_ADMIN":
    case "SUPPORT_OPERATOR":
      return "/platform";
    default:
      return "/overview";
  }
}
