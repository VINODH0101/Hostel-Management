"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BedDouble,
  Bell,
  Building2,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  Home,
  LayoutDashboard,
  Loader2,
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
import { AuthLoader } from "@/components/ui/auth-loader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import type { ShellContextData } from "@/lib/auth/server-helpers";
import { readJsonSafe } from "@/lib/http";
import {
  getDefaultHomeRoute,
  hasPermission,
  ROLE_LABELS,
  type RoleType,
} from "@/lib/rbac/policies";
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
    visible: (r) =>
      r !== "RESIDENT" &&
      r !== "PARENT_GUARDIAN" &&
      hasPermission(r, "overview:read"),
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

function isActivePath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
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
  const searchBoxRef = React.useRef<HTMLDivElement>(null);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [navStart, setNavStart] = React.useState<{ href: string; fromPath: string } | null>(
    null
  );
  const [roleSwitchFrom, setRoleSwitchFrom] = React.useState<string | null>(null);
  const [signingOut, setSigningOut] = React.useState(false);
  const [searchQuery, setSearchQuery] = React.useState("");

  const navigatingHref =
    navStart && navStart.fromPath === pathname ? navStart.href : null;
  const switchingRole =
    roleSwitchFrom !== null && roleSwitchFrom === context.auth.activeAssignmentId;
  const [searching, setSearching] = React.useState(false);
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

  const activeLabel =
    visibleNav.find((item) => isActivePath(pathname, item.href))?.label ??
    "Dashboard";

  const homeHref = getDefaultHomeRoute(context.auth.activeRole);

  async function handleLogout() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } catch {
      setSigningOut(false);
    }
  }

  async function handleRoleSwitch(assignmentId: string) {
    setRoleSwitchFrom(context.auth.activeAssignmentId);
    try {
      const res = await fetch("/api/auth/me", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignmentId }),
      });
      if (res.ok) {
        router.refresh();
      } else {
        setRoleSwitchFrom(null);
      }
    } catch {
      setRoleSwitchFrom(null);
    }
  }

  React.useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "Escape") {
        setSearchResults(null);
        setMobileOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Dismiss the search dropdown when clicking anywhere outside it.
  React.useEffect(() => {
    function onPointerDown(e: MouseEvent | TouchEvent) {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target as Node)
      ) {
        setSearchResults(null);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
    };
  }, []);

  // Lock page scroll while the mobile drawer is open.
  React.useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [mobileOpen]);

  React.useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) return;
    let active = true;
    const timer = setTimeout(async () => {
      if (!active) return;
      setSearching(true);
      try {
        const res = await fetch(`/api/overview?q=${encodeURIComponent(trimmed)}`);
        if (res.ok && active) {
          const data = await readJsonSafe<{ results?: typeof searchResults }>(res);
          if (data?.results) setSearchResults(data.results);
        }
      } catch {
        if (active) setSearchResults(null);
      } finally {
        if (active) setSearching(false);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  function clearSearch() {
    setSearchQuery("");
    setSearchResults(null);
    setSearching(false);
    searchRef.current?.focus();
  }

  const navContent = (
    <nav
      aria-label="Primary navigation"
      className="flex-1 space-y-5 overflow-y-auto px-3 py-4"
    >
      {groupedNav.map(({ group, items }) => (
        <div key={group} className="space-y-1">
          <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70">
            {group}
          </p>
          {items.map((item) => {
            const Icon = item.icon;
            const active = isActivePath(pathname, item.href);
            const isNavigating = navigatingHref === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  setMobileOpen(false);
                  if (!active) setNavStart({ href: item.href, fromPath: pathname });
                }}
                className={cn(
                  "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150",
                  active
                    ? "border border-indigo-500/20 bg-gradient-to-r from-indigo-500/14 via-indigo-500/7 to-transparent text-primary font-semibold shadow-2xs dark:border-indigo-400/25 dark:from-indigo-500/22"
                    : "border border-transparent text-muted-foreground hover:bg-secondary/75 hover:text-foreground"
                )}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-2 left-0 w-1 rounded-full bg-gradient-to-b from-indigo-500 to-teal-500"
                  />
                )}
                <Icon
                  className={cn(
                    "h-4 w-4 shrink-0 transition-transform duration-150 group-hover:scale-105",
                    active && "text-primary"
                  )}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
                {isNavigating && (
                  <Loader2
                    className="ml-auto h-3.5 w-3.5 shrink-0 animate-spin text-primary"
                    aria-hidden="true"
                  />
                )}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );

  const userSummary = (
    <div className="rounded-xl border border-border/75 bg-gradient-to-br from-secondary/75 to-secondary/30 p-3 shadow-2xs">
      <div className="flex items-center gap-2.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-600 to-teal-500 text-xs font-bold text-white shadow-sm ring-2 ring-background">
          {getInitials(context.auth.fullName)}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">
            {context.auth.fullName}
          </p>
          <p className="truncate text-[11px] font-medium text-muted-foreground">
            {ROLE_LABELS[context.auth.activeRole]}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
          onClick={handleLogout}
          aria-label="Sign out"
          title="Sign out"
        >
          <LogOut className="h-4 w-4" />
        </Button>
      </div>
      {context.subscription && (
        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          <span className="inline-flex items-center gap-1 rounded-md bg-background/80 px-1.5 py-0.5 text-primary">
            {context.subscription.tier}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                context.subscription.status === "ACTIVE"
                  ? "bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.7)]"
                  : "bg-amber-500"
              )}
              aria-hidden="true"
            />
            {context.subscription.status}
          </span>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen flex-col bg-background md:flex-row">
      {navigatingHref && (
        <div
          aria-hidden="true"
          className="fixed inset-x-0 top-0 z-50 h-0.5 bg-gradient-to-r from-indigo-500 via-primary to-teal-400 animate-pulse"
        />
      )}
      <AuthLoader
        open={switchingRole}
        title="Switching active role"
        subtitle="Reloading scoped permissions and workspace navigation…"
      />
      <AuthLoader
        open={signingOut}
        title="Signing out"
        subtitle="Closing your session securely…"
      />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        Skip to main content
      </a>

      {/* Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border/75 bg-card/95 backdrop-blur-xl md:flex md:w-64">
        <Link
          href={homeHref}
          className="flex min-w-0 items-center gap-2.5 border-b border-border/70 px-4 py-4 transition-opacity hover:opacity-90"
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 via-indigo-700 to-teal-500 text-sm font-bold text-white shadow-sm ring-1 ring-inset ring-white/25">
            H
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight">HostelOps</p>
            <p className="truncate text-[11px] text-muted-foreground">
              {context.organization?.name ?? "Platform Console"}
            </p>
          </div>
        </Link>

        {navContent}

        <div className="border-t border-border/70 p-3">{userSummary}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 animate-overlay-in bg-black/50 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="relative z-10 flex h-full w-72 max-w-[85vw] animate-slide-in-left flex-col border-r bg-card shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-border/70 px-4 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 via-indigo-700 to-teal-500 text-xs font-bold text-white">
                  H
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold leading-tight">HostelOps</p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {context.organization?.name ?? "Platform Console"}
                  </p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex flex-1 flex-col overflow-hidden">
              {navContent}
              <div className="border-t border-border/70 p-3">{userSummary}</div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col pb-16 md:pb-0">
        <header className="sticky top-0 z-30 border-b border-border/75 bg-card/85 backdrop-blur-xl">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <Button
                variant="ghost"
                size="icon"
                className="shrink-0 md:hidden"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" />
              </Button>

              <div className="hidden min-w-0 items-center gap-1.5 text-xs text-muted-foreground md:flex">
                <Home className="h-3.5 w-3.5" aria-hidden="true" />
                <ChevronRight className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />
                <span className="truncate font-semibold text-foreground">
                  {activeLabel}
                </span>
              </div>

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
                  className="h-9 max-w-[190px] sm:max-w-[240px] text-xs"
                  value={context.auth.activeAssignmentId}
                  onChange={(e) => void handleRoleSwitch(e.target.value)}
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

            <div className="flex min-w-0 flex-1 items-center justify-end gap-2 sm:flex-initial">
              {(hasPermission(context.auth.activeRole, "resident:read") ||
                hasPermission(context.auth.activeRole, "bed:read") ||
                hasPermission(context.auth.activeRole, "payment:read")) && (
                  <div ref={searchBoxRef} className="relative w-full max-w-sm">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      ref={searchRef}
                      type="search"
                      value={searchQuery}
                      onChange={(e) => {
                        const value = e.target.value;
                        setSearchQuery(value);
                        if (value.trim().length < 2) {
                          setSearchResults(null);
                          setSearching(false);
                        }
                      }}
                      placeholder="Search residents, beds, receipts…"
                      aria-label="Search records"
                      aria-expanded={Boolean(searchResults)}
                      className="h-9 pl-9 pr-16 text-xs [&::-webkit-search-cancel-button]:hidden"
                    />
                    <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
                      {searching ? (
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin text-muted-foreground"
                          aria-hidden="true"
                        />
                      ) : searchQuery ? (
                        <button
                          type="button"
                          onClick={clearSearch}
                          aria-label="Clear search"
                          className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <kbd className="hidden select-none items-center rounded-md border bg-muted/70 px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground sm:inline-flex">
                          Ctrl K
                        </kbd>
                      )}
                    </div>

                    {searchQuery.trim().length >= 2 &&
                      (searching || searchResults) && (
                        <div className="absolute left-0 right-0 top-11 z-50 overflow-hidden rounded-xl border bg-popover shadow-xl">
                          <div className="max-h-80 overflow-y-auto p-1.5 text-xs">
                            {searching && !searchResults && (
                              <p className="flex items-center gap-2 px-3 py-4 text-muted-foreground">
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Searching records…
                              </p>
                            )}
                            {searchResults &&
                              searchResults.residents.length === 0 &&
                              searchResults.beds.length === 0 &&
                              searchResults.payments.length === 0 && (
                                <p className="px-3 py-6 text-center text-muted-foreground">
                                  No matching records found.
                                </p>
                              )}

                            {searchResults && searchResults.residents.length > 0 && (
                              <>
                                <p className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                                  Residents
                                </p>
                                {searchResults.residents.map((r) => (
                                  <Link
                                    key={r.id}
                                    href="/residents"
                                    onClick={() => setSearchResults(null)}
                                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 transition-colors hover:bg-secondary"
                                  >
                                    <Users className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                    <span className="truncate font-medium">{r.fullName}</span>
                                    <span className="ml-auto shrink-0 text-muted-foreground">
                                      {r.phone}
                                    </span>
                                  </Link>
                                ))}
                              </>
                            )}

                            {searchResults && searchResults.beds.length > 0 && (
                              <>
                                <p className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                                  Beds
                                </p>
                                {searchResults.beds.map((b) => (
                                  <Link
                                    key={b.id}
                                    href="/rooms"
                                    onClick={() => setSearchResults(null)}
                                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 transition-colors hover:bg-secondary"
                                  >
                                    <BedDouble className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                    <span className="truncate">
                                      Bed {b.bedCode} · Rm {b.roomNumber}
                                    </span>
                                    <span className="ml-auto shrink-0 text-muted-foreground">
                                      {b.status}
                                    </span>
                                  </Link>
                                ))}
                              </>
                            )}

                            {searchResults && searchResults.payments.length > 0 && (
                              <>
                                <p className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                                  Payments
                                </p>
                                {searchResults.payments.map((p) => (
                                  <Link
                                    key={p.id}
                                    href="/finance"
                                    onClick={() => setSearchResults(null)}
                                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 transition-colors hover:bg-secondary"
                                  >
                                    <CreditCard className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                    <span className="truncate">{p.receiptNumber}</span>
                                    <span className="ml-auto shrink-0 font-medium tabular-nums">
                                      {formatINR(p.amountPaise)}
                                    </span>
                                  </Link>
                                ))}
                              </>
                            )}
                          </div>
                          <div className="flex items-center justify-between border-t px-3 py-1.5 text-[10px] text-muted-foreground">
                            <span>Press Esc to close</span>
                            <span className="font-mono">Ctrl K</span>
                          </div>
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
          className="mx-auto w-full max-w-7xl flex-1 space-y-6 p-3 sm:p-6"
        >
          {children}
        </main>

        {/* Mobile Bottom Quick Nav (< md) */}
        {visibleNav.length > 1 && (
          <nav
            aria-label="Mobile quick navigation"
            className="fixed inset-x-0 bottom-0 z-30 flex items-stretch justify-around gap-0.5 border-t border-border/70 bg-card/95 px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden"
          >
            {visibleNav.slice(0, 4).map((item) => {
              const Icon = item.icon;
              const active = isActivePath(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  onClick={() => {
                    if (!active) setNavStart({ href: item.href, fromPath: pathname });
                  }}
                  className={cn(
                    "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[10px] font-medium transition-colors",
                    active
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span className="w-full truncate text-center">
                    {item.label.split(" ")[0]}
                  </span>
                </Link>
              );
            })}
            {visibleNav.length > 4 && (
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[10px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                aria-label="Show more navigation"
              >
                <Menu className="h-4 w-4" aria-hidden="true" />
                <span>More</span>
              </button>
            )}
          </nav>
        )}
      </div>
    </div>
  );
}
