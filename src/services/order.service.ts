import type { z } from "zod";

import { Prisma, type DeliveryStatus } from "@/generated/prisma/client";
import prisma from "@/lib/prisma";
import { ServiceError } from "@/lib/service-error";
import { makeNo } from "@/lib/ids";
import { pageMeta, skipTake } from "@/lib/pagination";
import { isElevated } from "@/lib/permissions";
import type { RequestUser } from "@/lib/type/requestUser";
import * as v from "@/lib/validations/salon.validation";

const orderInclude = {
  orderItems: true,
  payments: true,
  totalAdjustments: true,
} satisfies Prisma.OrderInclude;

// Turns the customer's cart into an order. Stock is claimed atomically per line,
// so two checkouts can never sell the same unit twice.
export const checkout = async (
  userId: string,
  input: z.output<typeof v.createOrderSchema>,
) => {
  const orderId = await prisma.$transaction(async (tx) => {
    const cart = await tx.cart.findFirst({
      where: { placedByUserId: userId },
      include: { cartItems: true },
    });
    if (!cart || cart.cartItems.length === 0) throw new ServiceError("Your cart is empty", 400);

    const lines: {
      productId: string;
      productName: string;
      quantity: number;
      price: Prisma.Decimal;
      compareAtPrice: Prisma.Decimal | null;
    }[] = [];
    let total = new Prisma.Decimal(0);

    for (const item of cart.cartItems) {
      const product = await tx.product.findUnique({ where: { id: item.productId } });
      if (!product || product.status !== "ACTIVE") {
        throw new ServiceError(`"${item.productName}" is no longer available`, 409);
      }

      const claimed = await tx.product.updateMany({
        where: { id: product.id, status: "ACTIVE", stock: { gte: item.quantity } },
        data: { stock: { decrement: item.quantity } },
      });
      if (claimed.count !== 1) {
        throw new ServiceError(`Insufficient stock for "${product.name}"`, 409);
      }

      // Same rule as product update: out of stock means INACTIVE.
      await tx.product.updateMany({
        where: { id: product.id, stock: 0, status: "ACTIVE" },
        data: { status: "INACTIVE" },
      });

      lines.push({
        productId: product.id,
        productName: product.name,
        quantity: item.quantity,
        price: product.price,
        compareAtPrice: product.compareAtPrice,
      });
      total = total.add(product.price.mul(item.quantity));
    }

    const order = await tx.order.create({
      data: {
        orderNo: makeNo("ORD"),
        placedByUserId: userId,
        totalAmount: total,
        note: input.note,
        orderItems: { create: lines },
        payments: {
          create: {
            paidAmount: total,
            paymentMethod: input.paymentMethod,
            paymentStatus: "PENDING",
            paidByUserId: userId,
          },
        },
      },
      select: { id: true },
    });

    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await tx.cart.update({ where: { id: cart.id }, data: { totalAmount: 0 } });
    return order.id;
  });

  return prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
};

export const listOrders = async (user: RequestUser, q: z.output<typeof v.orderListQuery>) => {
  const where: Prisma.OrderWhereInput = {};
  if (!isElevated(user)) where.placedByUserId = user.id;
  if (q.deliveryStatus) where.deliveryStatus = q.deliveryStatus;

  const [items, total] = await prisma.$transaction([
    prisma.order.findMany({
      where,
      ...skipTake(q.page, q.limit),
      orderBy: { createdAt: "desc" },
      include: { orderItems: true, payments: true },
    }),
    prisma.order.count({ where }),
  ]);
  return { items, pagination: pageMeta(q.page, q.limit, total) };
};

export const getOrder = async (user: RequestUser, id: string) => {
  const order = await prisma.order.findUnique({ where: { id }, include: orderInclude });
  if (!order || (!isElevated(user) && order.placedByUserId !== user.id)) {
    throw new ServiceError("Order not found", 404);
  }
  return order;
};

const TRANSITIONS: Record<DeliveryStatus, DeliveryStatus[]> = {
  PENDING: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED", "CANCELLED"],
  DELIVERED: [],
  CANCELLED: [],
};

// Cancelling returns the stock that checkout claimed.
export const updateDeliveryStatus = async (id: string, next: DeliveryStatus) => {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({ where: { id }, include: { orderItems: true } });
    if (!order) throw new ServiceError("Order not found", 404);

    if (!TRANSITIONS[order.deliveryStatus].includes(next)) {
      throw new ServiceError(`Cannot change order from ${order.deliveryStatus} to ${next}`, 409);
    }

    if (next === "CANCELLED") {
      for (const line of order.orderItems) {
        await tx.product.updateMany({
          where: { id: line.productId },
          data: { stock: { increment: line.quantity } },
        });
      }
      await tx.payment.updateMany({
        where: { orderId: id, paymentStatus: "PENDING" },
        data: { paymentStatus: "REJECTED" },
      });
    }

    return tx.order.update({
      where: { id },
      data: { deliveryStatus: next },
      include: orderInclude,
    });
  });
};
