import crypto from "crypto";

import { env } from "@/lib/env";

// PayHere checkout lives at a different host per mode.
export const PAYHERE_CHECKOUT_URL =
  env.PAYHERE_MODE === "live"
    ? "https://www.payhere.lk/pay/checkout"
    : "https://sandbox.payhere.lk/pay/checkout";

const md5 = (input: string) => crypto.createHash("md5").update(input).digest("hex").toUpperCase();

// The merchant secret hashed once; reused in both the checkout hash and the
// notify verification hash.
const hashedSecret = md5(env.PAYHERE_MERCHANT_SECRET);

export interface PayHereCheckout {
  merchant_id: string;
  return_url: string;
  cancel_url: string;
  notify_url: string;
  order_id: string;
  items: string;
  currency: string;
  amount: string;
  hash: string;
}

// Builds the fields for the PayHere checkout form. amount must be a string with
// 2 decimals and the SAME value used to create the Payment row, or the notify
// hash check will fail.
export const buildCheckout = (params: {
  orderId: string;
  amount: string;
  items: string;
}): PayHereCheckout => {
  const { orderId, amount, items } = params;

  const hash = md5(
    env.PAYHERE_MERCHANT_ID +
      orderId +
      amount +
      env.PAYHERE_CURRENCY +
      "0" +
      hashedSecret,
  );

  return {
    merchant_id: env.PAYHERE_MERCHANT_ID,
    return_url: `${env.NEXT_PUBLIC_APP_URL}/payments/payhere/return`,
    cancel_url: `${env.NEXT_PUBLIC_APP_URL}/payments/payhere/cancel`,
    notify_url: env.PAYHERE_NOTIFY_URL,
    order_id: orderId,
    items,
    currency: env.PAYHERE_CURRENCY,
    amount,
    hash,
  };
};

// PayHere posts back: merchant_id, order_id, payhere_id, status_code, md5sig.
// status_code 2 == success. md5sig must equal our locally computed hash.
export const verifyNotification = (params: {
  merchant_id: string;
  order_id: string;
  payhere_id: string;
  status_code: string;
  md5sig: string;
}): boolean => {
  if (params.merchant_id !== env.PAYHERE_MERCHANT_ID) return false;

  const localSig = md5(
    params.merchant_id +
      params.order_id +
      params.payhere_id +
      params.status_code +
      hashedSecret,
  );

  return localSig === params.md5sig;
};