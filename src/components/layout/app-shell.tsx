"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BedDouble,
  Bell,
  Building2,
  ClipboardCheck,
  CreditCard,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  UserCheck,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import type { ShellContextData } from "@/lib/auth/server-helpers";
import { hasPermission, ROLE_LABELS, type RoleType } from "@/lib/rbac/policies";
import { formatINR } from "@/lib/money";
import { cn } from "@/lib/utils";

type NavItem = {
  href: string;
  label: string;
  group: "Core" | "Operations" | "Management";
  icon: React.ComponentType<{ className?: string }>;
  visible: (role: RoleType) => boolean;
};

const NAV_ITEMS: NavItem[] = [
  {
    href: "/overview",
    label: "Overview",
    group: "Core",
    icon: LayoutDashboard,
    visible: (r) => r !== "RESIDENT" && r !== "PARENT_GUARDIAN",
  },
  {
    href: "/portal",
    label: "Resident Portal",
    group: "Core",
    icon: Home,
    visible: (r) => r === "RESIDENT",
  },
  {
    href: "/guardian",
    label: "Guardian Portal",
    group: "Core",
    icon: ShieldCheck,
    visible: (r) => r === "PARENT_GUARDIAN",
  },
  {
    href: "/properties",
    label: "Properties",
    group: "Core",
    icon: Building2,
    visible: (r) =>
      hasPermission(r, "property:manage") || r === "HOSTEL_OWNER",
  },
  {
    href: "/rooms",
    label: "Rooms & Beds",
    group: "Core",
    icon: BedDouble,
    visible: (r) =>
      r !== "RESIDENT" &&
      r !== "PARENT_GUARDIAN" &&
      hasPermission(r, "bed:read"),
  },
  {
    href: "/residents",
    label: "Residents & Import",
    group: "Core",
    icon: Users,
    visible: (r) =>
      r !== "RESIDENT" &&
      r !== "PARENT_GUARDIAN" &&
      hasPermission(r, "resident:read"),
  },
  {
    href: "/finance",
    label: "Finance & Payments",
    group: "Operations",
    icon: CreditCard,
    visible: (r) =>
      r !== "RESIDENT" &&
      (hasPermission(r, "invoice:read") ||
        hasPermission(r, "payment:read") ||
        hasPermission(r, "finance:report")),
  },
  {
    href: "/checkout",
    label: "Checkout & Turnover",
    group: "Operations",
    icon: ClipboardCheck,
    visible: (r) =>
      r !== "RESIDENT" &&
      (hasPermission(r, "checkout:initiate") ||
        hasPermission(r, "housekeeping:manage")),
  },
  {
    href: "/maintenance",
    label: "Maintenance",
    group: "Operations",
    icon: Wrench,
    visible: (r) =>
      r !== "RESIDENT" &&
      (hasPermission(r, "ticket:read_all") ||
        hasPermission(r, "ticket:read_assigned")),
  },
  {
    href: "/operations",
    label: "Campus & Gate",
    group: "Operations",
    icon: Shield,
    visible: (r) =>
      r !== "RESIDENT" &&
      r !== "PARENT_GUARDIAN" &&
      (hasPermission(r, "attendance:manage") ||
        hasPermission(r, "gate:verify") ||
        hasPermission(r, "visitor:manage") ||
        hasPermission(r, "mess:manage") ||
        hasPermission(r, "utility:manage") ||
        hasPermission(r, "health_safeguarding:read")),
  },
  {
    href: "/communications",
    label: "Notices & Alerts",
    group: "Management",
    icon: Bell,
    visible: (r) => r !== "PARENT_GUARDIAN",
  },
  {
    href: "/staff",
    label: "Staff & Activity",
    group: "Management",
    icon: UserCheck,
    visible: (r) => hasPermission(r, "staff:manage"),
  },
  {
    href: "/platform",
    label: "Subscriptions & Support",
    group: "Management",
    icon: Settings,
    visible: (r) =>
      r === "PLATFORM_SUPER_ADMIN" ||
      r === "HOSTEL_OWNER" ||
      r === "SUPPORT_OPERATOR",
  },
];

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function AppShell({
  context,
  children,
}: {
  context: ShellContextData;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchRef = React.useRef<HTMLInputElement>(null);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [searchResults, setSearchResults] = React.useState<{
    residents: Array<{ id: string; fullName: string; phone: string }>;
    beds: Array<{ id: string; bedCode: string; status: string; roomNumber: string }>;
    payments: Array<{ id: string; receiptNumber: string; amountPaise: number; status: string }>;
  } | null>(null);

  const visibleNav = NAV_ITEMS.filter((item) =>
    item.visible(context.auth.activeRole)
  );

  const groupedNav = (["Core", "Operations", "Management"] as const)
    .map((group) => ({
      group,
      items: visibleNav.filter((i) => i.group === group),
    }))
    .filter((g) => g.items.length > 0);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  async function handleRoleSwitch(assignmentId: string) {
    const res = await fetch("/api/auth/me", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assignmentId }),
    });
    if (res.ok) {
      router.refresh();
    }
  }

  React.useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "Escape") {
        setSearchResults(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  React.useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      return;
    }
    const timer = setTimeout(async () => {
      const res = await fetch(`/api/overview?q=${encodeURIComponent(trimmed)}`);
      if (res.ok) {
        const data = await res.json();
        setSearchResults(data.results);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const navContent = (
    <nav aria-label="Primary navigation" className="flex-1 space-y-4 px-3 py-3 overflow-y-auto">
      {groupedNav.map(({ group, items }) => (
        <div key={group} className="space-y-1">
          <p className="px-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
            {group}
          </p>
          {items.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-all duration-150",
                  active
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-secondary/80 hover:text-foreground"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        Skip to main content
      </a>

      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col border-r bg-card shrink-0 sticky top-0 h-screen">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-4">
          <Link href="/overview" className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white font-bold text-sm shadow-xs">
              H
            </div>
            <div className="min-w-0">
              <p className="font-bold text-sm truncate tracking-tight">HostelOps</p>
              <p className="text-[11px] text-muted-foreground truncate">
                {context.organization?.name ?? "Platform Console"}
              </p>
            </div>
          </Link>
        </div>

        {navContent}

        <div className="border-t p-3 space-y-2 text-xs">
          <div className="flex items-center gap-2.5 rounded-xl bg-secondary/70 p-2.5">
            <div className="h-8 w-8 rounded-full bg-primary/15 text-primary font-bold text-xs flex items-center justify-center shrink-0">
              {getInitials(context.auth.fullName)}
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-foreground truncate">
                {context.auth.fullName}
              </p>
              <p className="text-[11px] text-muted-foreground truncate">
                {ROLE_LABELS[context.auth.activeRole]}
              </p>
              {context.subscription && (
                <p className="text-[10px] text-muted-foreground">
                  {context.subscription.tier} · {context.subscription.status}
                </p>
              )}
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="w-full justify-start"
            onClick={handleLogout}
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </Button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-card border-r h-full shadow-xl">
            <div className="flex items-center justify-between border-b px-4 py-3.5">
              <span className="font-bold text-sm">HostelOps Menu</span>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto">{navContent}</div>
            <div className="border-t p-3">
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-start"
                onClick={handleLogout}
              >
                <LogOut className="h-4 w-4" />
                Sign Out
              </Button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 pb-16 md:pb-0">
        <header className="sticky top-0 z-30 border-b bg-card/90 backdrop-blur-md px-3 sm:px-6 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Button
                variant="ghost"
                size="icon"
                className="md:hidden shrink-0"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" />
              </Button>

              {context.organization?.isDemoData && (
                <Badge variant="reserved" className="shrink-0">
                  Sample Data
                </Badge>
              )}

              {context.subscription?.status === "SUSPENDED_READ_ONLY" && (
                <Badge variant="destructive" className="shrink-0">
                  Read-Only Mode (Exports Available)
                </Badge>
              )}

              {context.auth.availableAssignments.length > 1 && (
                <Select
                  aria-label="Active role"
                  className="h-9 max-w-[190px] text-xs"
                  value={context.auth.activeAssignmentId}
                  onChange={(e) => handleRoleSwitch(e.target.value)}
                >
                  {context.auth.availableAssignments.map((a) => (
                    <option key={a.id} value={a.id}>
                      {ROLE_LABELS[a.role]}
                      {a.propertyId ? " (Property)" : " (Organization)"}
                    </option>
                  ))}
                </Select>
              )}
            </div>

            <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end min-w-0">
              {context.auth.activeRole !== "RESIDENT" &&
                context.auth.activeRole !== "PARENT_GUARDIAN" && (
                  <div className="relative w-full max-w-xs">
                    <Search
                      className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      ref={searchRef}
                      type="search"
                      value={searchQuery}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSearchQuery(val);
                        if (val.trim().length < 2) setSearchResults(null);
                      }}
                      placeholder="Search resident, bed or receipt... (Ctrl+K)"
                      aria-label="Search records"
                      className="h-9 pl-8 text-xs"
                    />
                    {searchResults && (
                      <div className="absolute right-0 left-0 top-10 z-50 rounded-xl border bg-popover p-2 shadow-xl text-xs space-y-2 max-h-72 overflow-y-auto">
                        {searchResults.residents.length === 0 &&
                          searchResults.beds.length === 0 &&
                          searchResults.payments.length === 0 && (
                            <p className="p-2 text-muted-foreground">
                              No matching records.
                            </p>
                          )}
                        {searchResults.residents.map((r) => (
                          <Link
                            key={r.id}
                            href="/residents"
                            onClick={() => setSearchResults(null)}
                            className="flex justify-between rounded-lg px-2.5 py-1.5 hover:bg-secondary"
                          >
                            <span className="font-medium">{r.fullName}</span>
                            <span className="text-muted-foreground">{r.phone}</span>
                          </Link>
                        ))}
                        {searchResults.beds.map((b) => (
                          <Link
                            key={b.id}
                            href="/rooms"
                            onClick={() => setSearchResults(null)}
                            className="flex justify-between rounded-lg px-2.5 py-1.5 hover:bg-secondary"
                          >
                            <span>
                              Bed {b.bedCode} (Rm {b.roomNumber})
                            </span>
                            <span className="text-muted-foreground">{b.status}</span>
                          </Link>
                        ))}
                        {searchResults.payments.map((p) => (
                          <Link
                            key={p.id}
                            href="/finance"
                            onClick={() => setSearchResults(null)}
                            className="flex justify-between rounded-lg px-2.5 py-1.5 hover:bg-secondary"
                          >
                            <span>{p.receiptNumber}</span>
                            <span className="text-muted-foreground tabular-nums">
                              {formatINR(p.amountPaise)}
                            </span>
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              <ThemeToggle />
            </div>
          </div>
        </header>

        <main
          id="main-content"
          className="flex-1 p-3 sm:p-6 max-w-7xl w-full mx-auto space-y-6"
        >
          {children}
        </main>

        {/* Mobile Bottom Quick Nav (< md) */}
        {visibleNav.length > 1 && (
          <nav
            aria-label="Mobile quick navigation"
            className="fixed bottom-0 inset-x-0 z-30 flex md:hidden border-t bg-card/95 backdrop-blur-md justify-around py-1.5 px-1"
          >
            {visibleNav.slice(0, 4).map((item) => {
              const Icon = item.icon;
              const active =
                pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex flex-col items-center justify-center rounded-lg px-2 py-1 text-[10px] font-medium min-w-0",
                    active ? "text-primary" : "text-muted-foreground"
                  )}
                >
                  <Icon className="h-4 w-4 mb-0.5" aria-hidden="true" />
                  <span className="truncate max-w-[68px]">
                    {item.label.split(" ")[0]}
                  </span>
                </Link>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
}
