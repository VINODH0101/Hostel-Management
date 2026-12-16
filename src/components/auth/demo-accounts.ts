import type * as React from "react";
import {
  Building2,
  KeyRound,
  ReceiptIndianRupee,
  Shield,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserCheck,
  Users,
  Utensils,
  Wrench,
} from "lucide-react";

export type DemoCategoryId =
  | "SPOTLIGHT"
  | "MANAGEMENT"
  | "OPERATIONS"
  | "PORTAL"
  | "ALL";

export type DemoAccount = {
  email: string;
  label: string;
  dest: string;
  destLabel: string;
  note: string;
  category: Exclude<DemoCategoryId, "SPOTLIGHT" | "ALL">;
  featured?: boolean;
  icon: React.ComponentType<{ className?: string }>;
};

export const DEMO_ACCOUNTS: DemoAccount[] = [
  // Management & Finance
  {
    email: "owner@demo.hostelops.in",
    label: "Hostel Owner",
    dest: "/overview",
    destLabel: "Overview",
    note: "Full portfolio KPIs, rooms, billing & approvals",
    category: "MANAGEMENT",
    featured: true,
    icon: Building2,
  },
  {
    email: "director@demo.hostelops.in",
    label: "Institution Director",
    dest: "/overview",
    destLabel: "Approvals",
    note: "Co-approver for high-value refunds & policy changes",
    category: "MANAGEMENT",
    featured: true,
    icon: ShieldCheck,
  },
  {
    email: "admin@demo.hostelops.in",
    label: "Hostel Admin",
    dest: "/rooms",
    destLabel: "Rooms",
    note: "Koramangala PG check-ins, beds & resident KYC",
    category: "MANAGEMENT",
    featured: true,
    icon: KeyRound,
  },
  {
    email: "accountant@demo.hostelops.in",
    label: "Accountant",
    dest: "/finance",
    destLabel: "Finance",
    note: "Monthly rent billing, payment proofs & reversals",
    category: "MANAGEMENT",
    featured: true,
    icon: ReceiptIndianRupee,
  },
  {
    email: "superadmin@demo.hostelops.in",
    label: "Platform Admin",
    dest: "/platform",
    destLabel: "Platform",
    note: "Tenant plans, bed limits & audited support grants",
    category: "MANAGEMENT",
    icon: Shield,
  },

  // Campus, Gate & Specialist Staff
  {
    email: "warden@demo.hostelops.in",
    label: "Warden",
    dest: "/operations",
    destLabel: "Operations",
    note: "Attendance rolls, gate passes & visitor logbook",
    category: "OPERATIONS",
    featured: true,
    icon: UserCheck,
  },
  {
    email: "guard@demo.hostelops.in",
    label: "Security Desk",
    dest: "/operations",
    destLabel: "Gate QR",
    note: "Scan resident QR exit passes & walk-in visitors",
    category: "OPERATIONS",
    icon: Shield,
  },
  {
    email: "maintenance@demo.hostelops.in",
    label: "Maintenance Staff",
    dest: "/maintenance",
    destLabel: "Tickets",
    note: "Scoped repair queue with SLA countdowns",
    category: "OPERATIONS",
    icon: Wrench,
  },
  {
    email: "housekeeping@demo.hostelops.in",
    label: "Housekeeping",
    dest: "/checkout",
    destLabel: "Turnover",
    note: "Vacating room cleaning & inspection clearance",
    category: "OPERATIONS",
    icon: Sparkles,
  },
  {
    email: "mess@demo.hostelops.in",
    label: "Mess Staff",
    dest: "/operations",
    destLabel: "Mess",
    note: "Daily meal counts & dietary allergy lists",
    category: "OPERATIONS",
    icon: Utensils,
  },
  {
    email: "medical@demo.hostelops.in",
    label: "Medical Officer",
    dest: "/operations",
    destLabel: "Medical",
    note: "Confidential health & safeguarding records",
    category: "OPERATIONS",
    icon: Stethoscope,
  },

  // Residents & Guardians
  {
    email: "resident@demo.hostelops.in",
    label: "Resident (Aarav)",
    dest: "/portal",
    destLabel: "Portal",
    note: "Pay open invoice via UPI QR & raise tickets",
    category: "PORTAL",
    featured: true,
    icon: Users,
  },
  {
    email: "rohan@demo.hostelops.in",
    label: "Resident (Rohan)",
    dest: "/portal",
    destLabel: "Checkout",
    note: "Review deposit deductions & disputed notice",
    category: "PORTAL",
    icon: Users,
  },
  {
    email: "diya@demo.hostelops.in",
    label: "Student (Diya)",
    dest: "/portal",
    destLabel: "Pass",
    note: "Minor leave request awaiting parent approval",
    category: "PORTAL",
    icon: Users,
  },
  {
    email: "guardian@demo.hostelops.in",
    label: "Guardian (Sunita)",
    dest: "/guardian",
    destLabel: "Guardian",
    note: "Approve ward leave passes & view ward stay",
    category: "PORTAL",
    icon: ShieldCheck,
  },
];

export const DEMO_TABS: Array<{
  id: DemoCategoryId;
  label: string;
  count: number;
}> = [
  {
    id: "SPOTLIGHT",
    label: "Spotlight",
    count: DEMO_ACCOUNTS.filter((a) => a.featured).length,
  },
  {
    id: "MANAGEMENT",
    label: "Management",
    count: DEMO_ACCOUNTS.filter((a) => a.category === "MANAGEMENT").length,
  },
  {
    id: "OPERATIONS",
    label: "Campus Staff",
    count: DEMO_ACCOUNTS.filter((a) => a.category === "OPERATIONS").length,
  },
  {
    id: "PORTAL",
    label: "Residents & Family",
    count: DEMO_ACCOUNTS.filter((a) => a.category === "PORTAL").length,
  },
  { id: "ALL", label: "All Roles", count: DEMO_ACCOUNTS.length },
];

export const CATEGORY_TONE: Record<
  DemoAccount["category"],
  { chip: string; badge: string }
> = {
  MANAGEMENT: {
    chip: "bg-indigo-500/12 text-indigo-600 dark:bg-indigo-400/15 dark:text-indigo-300",
    badge:
      "text-indigo-700 bg-indigo-50 border-indigo-200 dark:text-indigo-300 dark:bg-indigo-950/60 dark:border-indigo-800/70",
  },
  OPERATIONS: {
    chip: "bg-teal-500/12 text-teal-700 dark:bg-teal-400/15 dark:text-teal-300",
    badge:
      "text-teal-700 bg-teal-50 border-teal-200 dark:text-teal-300 dark:bg-teal-950/60 dark:border-teal-800/70",
  },
  PORTAL: {
    chip: "bg-amber-500/12 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300",
    badge:
      "text-amber-800 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/60 dark:border-amber-800/70",
  },
};
