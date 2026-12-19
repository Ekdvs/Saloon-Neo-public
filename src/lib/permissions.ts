
import { NextRequest, NextResponse } from "next/server";

import { errorResponse } from "@/lib/api-response";
import { getCurrentUser } from "@/lib/auth";
import { requireAuth } from "@/lib/require-auth";
import type { RequestUser } from "@/lib/type/requestUser";

// Roles with unrestricted access.
const FULL_ACCESS_ROLES = [
  "SUPER_ADMIN",
  "ADMIN",
  "SALON_OWNER",
] as const;

// Management roles.
const ELEVATED_ROLES = [
  ...FULL_ACCESS_ROLES,
  "MANAGER",
  "ACCOUNTANT",
];

// Staff-related roles.
const STAFF_ROLES = [
  ...ELEVATED_ROLES,
  "STAFF",
];

// Check whether a user has a specific privilege.
export const hasPrivilege = (
  user: RequestUser,
  privilege: string,
): boolean => {
  return (
    FULL_ACCESS_ROLES.includes(
      user.role as (typeof FULL_ACCESS_ROLES)[number],
    ) || user.privileges.includes(privilege)
  );
};

// Check whether a user has ANY of the required privileges.
export const hasAnyPrivilege = (
  user: RequestUser,
  privileges: string[],
): boolean => {
  return privileges.some((privilege) =>
    hasPrivilege(user, privilege),
  );
};

// Check whether a user has ALL required privileges.
export const hasAllPrivileges = (
  user: RequestUser,
  privileges: string[],
): boolean => {
  return privileges.every((privilege) =>
    hasPrivilege(user, privilege),
  );
};

export const isElevated = (user: RequestUser): boolean =>
  ELEVATED_ROLES.includes(
    user.role as (typeof ELEVATED_ROLES)[number],
  );

export const isStaffUser = (user: RequestUser): boolean =>
  STAFF_ROLES.includes(
    user.role as (typeof STAFF_ROLES)[number],
  );

export type Guard =
  | { ok: true; user: RequestUser; response: null }
  | { ok: false; user: null; response: NextResponse };

// Any authenticated, active user.
export const requireUser = async (
  request: NextRequest,
): Promise<Guard> => {
  const auth = await requireAuth(request);

  if (!auth.user) {
    return {
      ok: false,
      user: null,
      response: auth.response as NextResponse,
    };
  }

  return {
    ok: true,
    user: auth.user,
    response: null,
  };
};

// Require a specific privilege.
export const requirePrivilege = async (
  request: NextRequest,
  privilege: string,
): Promise<Guard> => {
  const guard = await requireUser(request);

  if (!guard.ok) return guard;

  if (!hasPrivilege(guard.user, privilege)) {
    return {
      ok: false,
      user: null,
      response: errorResponse(
        "Forbidden. You do not have permission to perform this action.",
        null,
        403,
      ),
    };
  }

  return guard;
};

// Require ANY of the specified privileges.
export const requireAnyPrivilege = async (
  request: NextRequest,
  privileges: string[],
): Promise<Guard> => {
  const guard = await requireUser(request);

  if (!guard.ok) return guard;

  if (!hasAnyPrivilege(guard.user, privileges)) {
    return {
      ok: false,
      user: null,
      response: errorResponse(
        "Forbidden. You do not have permission to perform this action.",
        null,
        403,
      ),
    };
  }

  return guard;
};

// Require ALL specified privileges.
export const requireAllPrivileges = async (
  request: NextRequest,
  privileges: string[],
): Promise<Guard> => {
  const guard = await requireUser(request);

  if (!guard.ok) return guard;

  if (!hasAllPrivileges(guard.user, privileges)) {
    return {
      ok: false,
      user: null,
      response: errorResponse(
        "Forbidden. You do not have permission to perform this action.",
        null,
        403,
      ),
    };
  }

  return guard;
};

// Optional authenticated user.
export const optionalUser = async (
  request: NextRequest,
): Promise<RequestUser | null> =>
  (await getCurrentUser(request)).user;
