import { and, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { organizations, organizationSubscriptions, properties } from "@/db/schema";
import { getAuthContext, type AuthContext } from "@/lib/auth/session";

export type ShellContextData = {
  auth: AuthContext;
  organization: {
    id: string;
    name: string;
    isDemoData: boolean;
  } | null;
  subscription: {
    tier: string;
    status: string;
    maxBeds: number;
    maxProperties: number;
  } | null;
  properties: Array<{
    id: string;
    name: string;
    code: string;
    mode: string;
    enabledModules: {
      attendance: boolean;
      leavePasses: boolean;
      visitors: boolean;
      guardianPortal: boolean;
      mess: boolean;
      utilities: boolean;
      housekeeping: boolean;
      inspections: boolean;
      safeguarding: boolean;
    };
  }>;
};

export async function requireShellContext(): Promise<ShellContextData> {
  const auth = await getAuthContext();
  if (!auth) {
    redirect("/login");
  }

  if (!auth.organizationId) {
    return {
      auth,
      organization: null,
      subscription: null,
      properties: [],
    };
  }

  const [[org], [sub], propRows] = await Promise.all([
    db
      .select({
        id: organizations.id,
        name: organizations.name,
        isDemoData: organizations.isDemoData,
      })
      .from(organizations)
      .where(eq(organizations.id, auth.organizationId))
      .limit(1),
    db
      .select({
        tier: organizationSubscriptions.tier,
        status: organizationSubscriptions.status,
        maxBeds: organizationSubscriptions.maxBeds,
        maxProperties: organizationSubscriptions.maxProperties,
      })
      .from(organizationSubscriptions)
      .where(eq(organizationSubscriptions.organizationId, auth.organizationId))
      .limit(1),
    db
      .select({
        id: properties.id,
        name: properties.name,
        code: properties.code,
        mode: properties.mode,
        enabledModules: properties.enabledModules,
      })
      .from(properties)
      .where(
        auth.propertyId
          ? and(
              eq(properties.organizationId, auth.organizationId),
              eq(properties.id, auth.propertyId),
              isNull(properties.archivedAt)
            )
          : and(
              eq(properties.organizationId, auth.organizationId),
              isNull(properties.archivedAt)
            )
      ),
  ]);

  return {
    auth,
    organization: org ?? null,
    subscription: sub ?? null,
    properties: propRows,
  };
}
