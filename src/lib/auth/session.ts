import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db, type AppDatabase } from "@/db";
import {
  roleAssignments,
  supportAccessGrants,
  userSessions,
  users,
} from "@/db/schema";
import { getEnv } from "@/lib/env";
import {
  ForbiddenError,
  UnauthorizedError,
} from "@/lib/errors";
import {
  hasPermission,
  type Permission,
  type RoleType,
} from "@/lib/rbac/policies";

export const SESSION_COOKIE_NAME = "hostelops_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

export type AuthContext = {
  userId: string;
  email: string;
  fullName: string;
  preferredLanguage: string;
  sessionId: string;
  activeAssignmentId: string;
  activeRole: RoleType;
  organizationId: string | null;
  propertyId: string | null;
  availableAssignments: Array<{
    id: string;
    role: RoleType;
    organizationId: string | null;
    propertyId: string | null;
  }>;
  supportGrantOrganizationId: string | null;
};

function getJwtSecret(): Uint8Array {
  return new TextEncoder().encode(getEnv().AUTH_SECRET);
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(
  plain: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export async function createSessionToken(payload: {
  sessionId: string;
  userId: string;
  tokenVersion: number;
}): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getJwtSecret());
}

export async function createUserSession(
  userId: string,
  preferredAssignmentId?: string,
  userAgent?: string,
  dbClient: AppDatabase = db
): Promise<{ token: string; sessionId: string; activeRole: RoleType }> {
  const [user] = await dbClient
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user || !user.isActive) {
    throw new UnauthorizedError("Account is inactive or missing");
  }

  const assignments = await dbClient
    .select()
    .from(roleAssignments)
    .where(
      and(
        eq(roleAssignments.userId, userId),
        eq(roleAssignments.isActive, true),
        isNull(roleAssignments.revokedAt)
      )
    );

  const chosen =
    assignments.find((a) => a.id === preferredAssignmentId) ?? assignments[0];

  if (!chosen) {
    throw new ForbiddenError("No active role assignments exist for this user");
  }

  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  const [session] = await dbClient
    .insert(userSessions)
    .values({
      userId: user.id,
      tokenVersion: user.tokenVersion,
      activeRoleAssignmentId: chosen.id,
      userAgent: userAgent ?? null,
      expiresAt,
    })
    .returning();

  if (!session) {
    throw new Error("Failed to create session record");
  }

  await dbClient
    .update(users)
    .set({ lastLoginAt: new Date() })
    .where(eq(users.id, user.id));

  const token = await createSessionToken({
    sessionId: session.id,
    userId: user.id,
    tokenVersion: user.tokenVersion,
  });

  return { token, sessionId: session.id, activeRole: chosen.role };
}

export async function resolveAuthFromToken(
  token: string,
  dbClient: AppDatabase = db
): Promise<AuthContext | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    const sessionId = payload.sessionId as string | undefined;
    const userId = payload.userId as string | undefined;
    const tokenVersion = payload.tokenVersion as number | undefined;
    if (!sessionId || !userId || typeof tokenVersion !== "number") {
      return null;
    }

    const now = new Date();
    const [[session], [user], assignments] = await Promise.all([
      dbClient
        .select()
        .from(userSessions)
        .where(
          and(
            eq(userSessions.id, sessionId),
            eq(userSessions.userId, userId),
            isNull(userSessions.revokedAt),
            gt(userSessions.expiresAt, now)
          )
        )
        .limit(1),
      dbClient
        .select()
        .from(users)
        .where(and(eq(users.id, userId), eq(users.isActive, true)))
        .limit(1),
      dbClient
        .select()
        .from(roleAssignments)
        .where(
          and(
            eq(roleAssignments.userId, userId),
            eq(roleAssignments.isActive, true),
            isNull(roleAssignments.revokedAt)
          )
        ),
    ]);

    if (!session) return null;

    if (
      !user ||
      user.tokenVersion !== tokenVersion ||
      user.tokenVersion !== session.tokenVersion
    ) {
      return null;
    }

    if (assignments.length === 0) return null;

    const active =
      assignments.find((a) => a.id === session.activeRoleAssignmentId) ??
      assignments[0]!;

    let supportGrantOrganizationId: string | null = null;
    if (
      active.role === "PLATFORM_SUPER_ADMIN" ||
      active.role === "SUPPORT_OPERATOR"
    ) {
      const [grant] = await dbClient
        .select()
        .from(supportAccessGrants)
        .where(
          and(
            eq(supportAccessGrants.supportUserId, user.id),
            isNull(supportAccessGrants.revokedAt),
            gt(supportAccessGrants.expiresAt, now)
          )
        )
        .limit(1);
      supportGrantOrganizationId = grant?.organizationId ?? null;
    }

    return {
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      preferredLanguage: user.preferredLanguage,
      sessionId: session.id,
      activeAssignmentId: active.id,
      activeRole: active.role as RoleType,
      organizationId: active.organizationId ?? supportGrantOrganizationId,
      propertyId: active.propertyId ?? null,
      availableAssignments: assignments.map((a) => ({
        id: a.id,
        role: a.role as RoleType,
        organizationId: a.organizationId ?? null,
        propertyId: a.propertyId ?? null,
      })),
      supportGrantOrganizationId,
    };
  } catch {
    return null;
  }
}

export async function getAuthContext(): Promise<AuthContext | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return resolveAuthFromToken(token);
}

export async function requireAuth(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) {
    throw new UnauthorizedError();
  }
  return ctx;
}

export function requirePermission(
  ctx: AuthContext,
  permission: Permission,
  scope?: { organizationId?: string | null; propertyId?: string | null }
): AuthContext {
  if (!hasPermission(ctx.activeRole, permission)) {
    throw new ForbiddenError(
      `Role ${ctx.activeRole} lacks permission ${permission}`
    );
  }

  if (scope?.organizationId) {
    const allowedOrg =
      ctx.organizationId === scope.organizationId ||
      ctx.supportGrantOrganizationId === scope.organizationId;
    if (!allowedOrg) {
      throw new ForbiddenError("Cross-organization access denied");
    }
  }

  if (scope?.propertyId && ctx.propertyId) {
    if (ctx.propertyId !== scope.propertyId) {
      throw new ForbiddenError("Cross-property access denied");
    }
  }

  return ctx;
}

export async function revokeAllUserSessions(
  userId: string,
  dbClient: AppDatabase = db
): Promise<void> {
  const [user] = await dbClient
    .select()
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!user) return;

  await dbClient
    .update(users)
    .set({ tokenVersion: user.tokenVersion + 1 })
    .where(eq(users.id, userId));

  await dbClient
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(
      and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt))
    );
}

export async function switchSessionRole(
  ctx: AuthContext,
  assignmentId: string,
  dbClient: AppDatabase = db
): Promise<void> {
  const valid = ctx.availableAssignments.find((a) => a.id === assignmentId);
  if (!valid) {
    throw new ForbiddenError("Target role assignment does not belong to you");
  }
  await dbClient
    .update(userSessions)
    .set({ activeRoleAssignmentId: assignmentId })
    .where(eq(userSessions.id, ctx.sessionId));
}
