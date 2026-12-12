import { AppShell } from "@/components/layout/app-shell";
import { requireShellContext } from "@/lib/auth/server-helpers";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const context = await requireShellContext();
  return <AppShell context={context}>{children}</AppShell>;
}
