import { Prisma } from "@/generated/prisma/client";
import prisma from "@/lib/prisma";
import { ServiceError } from "@/lib/service-error";
import { makeNo } from "@/lib/ids";

const cartInclude = {
  cartItems: {
    orderBy: { productName: "asc" as const },
    include: {
      product: {
        select: {
          id: true,
          name: true,
          price: true,
          compareAtPrice: true,
          stock: true,
          status: true,
          media: { orderBy: { sortOrder: "asc" as const }, take: 1 },
        },
      },
    },
  },
} satisfies Prisma.CartInclude;

type Tx = Prisma.TransactionClient;

const getOrCreateCart = async (tx: Tx, userId: string) => {
  const existing = await tx.cart.findFirst({ where: { placedByUserId: userId }, select: { id: true } });
  if (existing) return existing;
  return tx.cart.create({
    data: { cartNo: makeNo("CART"), placedByUserId: userId },
    select: { id: true },
  });
};

// Keeps cart.totalAmount in step with its lines.
const recalculate = async (tx: Tx, cartId: string) => {
  const items = await tx.cartItem.findMany({ where: { cartId }, select: { price: true, quantity: true } });
  const total = items.reduce(
    (sum, item) => sum.add(item.price.mul(item.quantity)),
    new Prisma.Decimal(0),
  );
  await tx.cart.update({ where: { id: cartId }, data: { totalAmount: total } });
};

export const getCart = async (userId: string) => {
  const cart = await prisma.cart.findFirst({ where: { placedByUserId: userId }, include: cartInclude });
  return cart ?? { id: null, cartNo: null, totalAmount: new Prisma.Decimal(0), cartItems: [] };
};

export const addItem = async (userId: string, productId: string, quantity: number) => {
  await prisma.$transaction(async (tx) => {
    const product = await tx.product.findUnique({ where: { id: productId } });
    if (!product || product.status !== "ACTIVE") throw new ServiceError("Product is not available", 404);

    const cart = await getOrCreateCart(tx, userId);
    const existing = await tx.cartItem.findUnique({
      where: { cartId_productId: { cartId: cart.id, productId } },
      select: { quantity: true },
    });

    const newQuantity = (existing?.quantity ?? 0) + quantity;
    if (newQuantity > product.stock) {
      throw new ServiceError(`Only ${product.stock} unit(s) of "${product.name}" available`, 409);
    }

    await tx.cartItem.upsert({
      where: { cartId_productId: { cartId: cart.id, productId } },
      create: {
        cartId: cart.id,
        productId,
        productName: product.name,
        quantity,
        price: product.price,
        compareAtPrice: product.compareAtPrice,
      },
      update: {
        quantity: newQuantity,
        productName: product.name,
        price: product.price,
        compareAtPrice: product.compareAtPrice,
      },
    });
    await recalculate(tx, cart.id);
  });
  return getCart(userId);
};

// quantity 0 removes the line.
export const setQuantity = async (userId: string, productId: string, quantity: number) => {
  await prisma.$transaction(async (tx) => {
    const cart = await tx.cart.findFirst({ where: { placedByUserId: userId }, select: { id: true } });
    if (!cart) throw new ServiceError("Item not in cart", 404);

    const item = await tx.cartItem.findUnique({
      where: { cartId_productId: { cartId: cart.id, productId } },
      include: { product: { select: { stock: true } } },
    });
    if (!item) throw new ServiceError("Item not in cart", 404);

    if (quantity === 0) {
      await tx.cartItem.delete({ where: { id: item.id } });
    } else {
      if (quantity > item.product.stock) {
        throw new ServiceError(`Only ${item.product.stock} unit(s) available`, 409);
      }
      await tx.cartItem.update({ where: { id: item.id }, data: { quantity } });
    }
    await recalculate(tx, cart.id);
  });
  return getCart(userId);
};

export const clearCart = async (userId: string) => {
  await prisma.$transaction(async (tx) => {
    const cart = await tx.cart.findFirst({ where: { placedByUserId: userId }, select: { id: true } });
    if (!cart) return;
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await recalculate(tx, cart.id);
  });
  return getCart(userId);
};
