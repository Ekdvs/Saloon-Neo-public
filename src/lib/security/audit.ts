import prisma from "@/lib/prisma";
import type { RequestUser } from "@/lib/type/requestUser";

export async function auditLog(
  user: RequestUser | null,
  action: string,
  entity: string,
  entityId: string | null = null,
  before: Record<string, any> | null = null,
  after: Record<string, any> | null = null,
  ipAddress: string | null = null
) {
  try {
    await prisma.auditLog.create({
      data: {
        userId: user?.id,
        action,
        entity,
        entityId,
        before: before ? JSON.parse(JSON.stringify(before)) : null,
        after: after ? JSON.parse(JSON.stringify(after)) : null,
        ipAddress,
      },
    });
  } catch (error) {
    console.error("AUDIT_LOG_ERROR:", error);
  }
}
