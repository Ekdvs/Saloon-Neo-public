import { NextRequest, NextResponse } from "next/server";

import { errorResponse } from "@/lib/api-response";
import { getCurrentUser } from "@/lib/auth";
import { requireAuth } from "@/lib/require-auth";
import type { RequestUser } from "@/lib/type/requestUser";

// Roles that pass every "module:action" check.
const FULL_ACCESS_ROLES = ["ADMIN", "SALON_OWNER"];
// Management roles: see and manage everyone's records.
const ELEVATED_ROLES = ["ADMIN", "SALON_OWNER", "MANAGER", "ACCOUNTANT"];
const STAFF_ROLES = ["STAFF", "MANAGER", "ACCOUNTANT", "SALON_OWNER", "ADMIN"];

export const hasPrivilege = (user: RequestUser, privilege: string) =>
  FULL_ACCESS_ROLES.includes(user.role) || user.privileges.includes(privilege);

export const isElevated = (user: RequestUser) => ELEVATED_ROLES.includes(user.role);
export const isStaffUser = (user: RequestUser) => STAFF_ROLES.includes(user.role);

export type Guard =
  | { ok: true; user: RequestUser; response: null }
  | { ok: false; user: null; response: NextResponse };

// Any logged-in, active user.
export const requireUser = async (request: NextRequest): Promise<Guard> => {
  const auth = await requireAuth(request);
  if (!auth.user) return { ok: false, user: null, response: auth.response as NextResponse };
  return { ok: true, user: auth.user, response: null };
};

// Logged-in user holding a "module:action" privilege.
export const requirePrivilege = async (request: NextRequest, privilege: string): Promise<Guard> => {
  const guard = await requireUser(request);
  if (!guard.ok) return guard;
  if (!hasPrivilege(guard.user, privilege)) {
    return {
      ok: false,
      user: null,
      response: errorResponse("Forbidden. You do not have permission to perform this action.", null, 403),
    };
  }
  return guard;
};

// The user if logged in, otherwise null (for public endpoints with extra detail for staff).
export const optionalUser = async (request: NextRequest): Promise<RequestUser | null> =>
  (await getCurrentUser(request)).user;
