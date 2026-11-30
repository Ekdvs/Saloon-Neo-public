import { Prisma } from "@/generated/prisma/client";

export const toDecimal = (amount: number | string): Prisma.Decimal => new Prisma.Decimal(amount);
export const fromDecimal = (decimal: Prisma.Decimal): number => decimal.toNumber();
