import type { z } from "zod";

import { Prisma, PaymentMethod, PaymentStatus } from "@/generated/prisma/client";
import prisma from "@/lib/prisma";
import { ServiceError } from "@/lib/service-error";
import { buildCheckout, verifyNotification } from "@/lib/payhere";
import { sendPaymentConfirmationEmail } from "@/lib/email";
import type { RequestUser } from "@/lib/type/requestUser";
import * as v from "@/lib/validations/salon.validation";

// Formats a Decimal as a PayHere amount string ("1234.50"). PayHere requires 2
// decimals and the exact same string in the notify hash, so we never reformat.
const amountString = (amount: Prisma.Decimal) => amount.toFixed(2);

const loadPayable = async (orderId?: string, appointmentId?: string) => {
  if (orderId) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { payments: { orderBy: { createdAt: "desc" }, take: 1 } },
    });
    if (!order) throw new ServiceError("Order not found", 404);
    const payment = order.payments[0];
    if (!payment) throw new ServiceError("Order has no payment to settle", 409);
    return { payment, amount: order.totalAmount, order, appointment: null };
  }

  if (appointmentId) {
    const appt = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      include: { payment: true },
    });
    if (!appt || !appt.payment) throw new ServiceError("Appointment not found", 404);
    return { payment: appt.payment, amount: appt.totalAmount, order: null, appointment: appt };
  }

  throw new ServiceError("orderId or appointmentId is required", 400);
};

// Step 1: customer picks "pay by card" -> we return the PayHere form fields.
export const initPayhere = async (
  user: RequestUser,
  input: z.output<typeof v.payhereInitSchema>,
) => {
  if (Boolean(input.orderId) === Boolean(input.appointmentId)) {
    throw new ServiceError("Provide exactly one of orderId or appointmentId", 400);
  }

  const { payment, amount } = await loadPayable(input.orderId, input.appointmentId);

  // Ownership: only the payer (or management) may initiate payment.
  const ownerId = input.orderId
    ? (await prisma.order.findUnique({ where: { id: input.orderId }, select: { placedByUserId: true } }))?.placedByUserId
    : (await prisma.appointment.findUnique({ where: { id: input.appointmentId! }, select: { placedByUserId: true } }))?.placedByUserId;
  if (ownerId !== user.id && !["ADMIN", "SALON_OWNER", "MANAGER", "ACCOUNTANT"].includes(user.role)) {
    throw new ServiceError("You cannot pay for this record", 403);
  }

  if (payment.paymentStatus === "COMPLETED") {
    throw new ServiceError("This payment is already completed", 409);
  }

  // Persist the chosen method + gateway before redirecting so the notify
  // handler can match the row by order_id (our Payment.referenceNo).
  await prisma.payment.update({
    where: { id: payment.id },
    data: { paymentMethod: PaymentMethod.CREDIT_CARD, gateway: "PAYHERE" },
  });

  const checkout = buildCheckout({
    orderId: payment.referenceNo ?? payment.id,
    amount: amountString(amount),
    items: input.items,
  });

  return { paymentId: payment.id, checkout };
};

interface PayHereNotify {
  merchant_id: string;
  order_id: string;
  payhere_id: string;
  status_code: string;
  md5sig: string;
  method?: string;
  status_message?: string;
}

// Step 2: PayHere server-to-server callback. Verified by MD5 hash, idempotent
// via WebhookEvent, and never trusts the client. Returns a plain ack body.
export const handlePayhereNotify = async (form: PayHereNotify) => {
  if (!verifyNotification(form)) {
    throw new ServiceError("Invalid PayHere signature", 400);
  }

  // Dedupe on the PayHere payment id so retries are safe.
  const existing = await prisma.webhookEvent.findUnique({
    where: { provider_eventId: { provider: "PAYHERE", eventId: form.payhere_id } },
  });
  if (existing) return { received: true, duplicate: true };

  const payment = await prisma.payment.findFirst({
    where: { referenceNo: form.order_id, gateway: "PAYHERE" },
    include: { order: { select: { placedByUserId: true, totalAmount: true } }, appointment: { select: { placedByUserId: true, totalAmount: true } } },
  });
  if (!payment) throw new ServiceError("Payment not found for PayHere order", 404);

  const succeeded = form.status_code === "2";

  await prisma.$transaction(async (tx) => {
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        paymentStatus: succeeded ? PaymentStatus.COMPLETED : PaymentStatus.FAILED,
        gatewayPaymentId: form.payhere_id,
        gatewayStatusCode: Number(form.status_code),
        gatewayMethod: form.method ?? null,
        gatewayPayload: form as unknown as Prisma.InputJsonValue,
        paidByUserId: payment.paidByUserId,
      },
    });

    await tx.webhookEvent.create({
      data: { provider: "PAYHERE", eventId: form.payhere_id, payload: form as unknown as Prisma.InputJsonValue, processedAt: new Date() },
    });
  });

  if (succeeded) {
    const buyerId = payment.order?.placedByUserId ?? payment.appointment?.placedByUserId ?? payment.paidByUserId;
    const buyer = buyerId
      ? await prisma.user.findUnique({ where: { id: buyerId }, select: { email: true } })
      : null;
    if (buyer?.email) {
      void sendPaymentConfirmationEmail(
        buyer.email,
        {
          reference: payment.referenceNo ?? payment.id,
          amount: amountString(payment.paidAmount),
          method: "Card (PayHere)",
          subject: payment.order ? "Payment received - Order confirmed" : "Payment received - Appointment confirmed",
        },
        buyerId,
      );
    }
  }

  return { received: true };
};

// Cash / bank transfer for an appointment, recorded by staff at the desk.
// Allowed any time from booking up to completion (not after cancellation).
export const payAppointmentOffline = async (
  user: RequestUser,
  appointmentId: string,
  input: z.output<typeof v.payAppointmentSchema>,
) => {
  const appt = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    include: { payment: true, placedBy: { select: { email: true } } },
  });
  if (!appt || !appt.payment) throw new ServiceError("Appointment not found", 404);

  const isOwner = appt.placedByUserId === user.id;
  const isManagement = ["ADMIN", "SALON_OWNER", "MANAGER", "ACCOUNTANT", "STAFF"].includes(user.role);
  if (!isOwner && !isManagement) throw new ServiceError("You cannot pay for this appointment", 403);

  if (appt.status === "CANCELLED" || appt.status === "NO_SHOW") {
    throw new ServiceError("This appointment cannot be paid", 409);
  }
  if (appt.payment.paymentStatus === "COMPLETED") {
    throw new ServiceError("This appointment is already paid", 409);
  }

  const method = input.method === "CASH" ? PaymentMethod.CASH : PaymentMethod.BANK_TRANSFER;

  const payment = await prisma.payment.update({
    where: { id: appt.payment.id },
    data: {
      paymentMethod: method,
      paymentStatus: PaymentStatus.COMPLETED,
      referenceNo: input.referenceNo ?? appt.payment.referenceNo,
      reviewedByUserId: isOwner ? null : user.id,
    },
  });

  if (appt.placedBy.email) {
    void sendPaymentConfirmationEmail(
      appt.placedBy.email,
      {
        reference: payment.referenceNo ?? payment.id,
        amount: amountString(appt.totalAmount),
        method: input.method === "CASH" ? "Cash" : "Bank transfer",
        subject: "Payment received - Appointment confirmed",
      },
      appt.placedByUserId,
    );
  }

  return payment;
};