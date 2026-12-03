

import { Resend } from "resend";

import { env } from "@/lib/env";
import prisma from "@/lib/prisma";

const resend = new Resend(env.RESEND_API_KEY);

type SendResult = { id: string | null; error: string | null };

// Single choke point for outbound mail. Every attempt is recorded in EmailLog
// (status SENT | FAILED) so we can audit delivery without ever storing tokens.
const send = async (
  to: string,
  template: string,
  subject: string,
  html: string,
  userId?: string | null,
): Promise<SendResult> => {
  try {
    const { data, error } = await resend.emails.send({
      from: env.EMAIL_FROM,
      to,
      subject,
      html,
      ...(env.EMAIL_REPLY_TO && { replyTo: env.EMAIL_REPLY_TO }),
    });

    if (error) {
      await log(to, template, subject, "FAILED", null, error.message, userId);
      return { id: null, error: error.message };
    }

    await log(to, template, subject, "SENT", data?.id ?? null, null, userId);
    return { id: data?.id ?? null, error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    await log(to, template, subject, "FAILED", null, message, userId);
    return { id: null, error: message };
  }
};

const log = async (
  to: string,
  template: string,
  subject: string,
  status: "SENT" | "FAILED",
  providerId: string | null,
  error: string | null,
  userId?: string | null,
) => {
  try {
    await prisma.emailLog.create({
      data: { to, template, subject, status, providerId, error, userId: userId ?? null },
    });
  } catch (err) {
    console.error("EMAIL_LOG_ERROR:", err);
  }
};

// ── Layout ──
const wrap = (title: string, body: string) => `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#1a1a1a;">
    <h2 style="color:#b5476b;margin:0 0 16px;">${title}</h2>
    ${body}
    <hr style="border:none;border-top:1px solid #eee;margin:24px 0 12px;" />
    <p style="font-size:12px;color:#888;">This is an automated message. Please do not reply.</p>
  </div>`;

const button = (url: string, label: string) =>
  `<a href="${url}" style="display:inline-block;background:#b5476b;color:#fff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:bold;">${label}</a>`;

// ── Templates ──

export const sendVerificationEmail = async (
  to: string,
  verificationUrl: string,
  userId?: string | null,
) => {
  const subject = "Verify your email address";
  const html = wrap(
    "Confirm your email",
    `<p>Welcome! Please confirm your email address to activate your account.</p>
     <p style="margin:20px 0;">${button(verificationUrl, "Verify email")}</p>
     <p style="font-size:13px;color:#666;">This link expires in 15 minutes. If you did not create an account, ignore this email.</p>`,
  );
  return send(to, "verify-email", subject, html, userId);
};

export const sendPaymentConfirmationEmail = async (
  to: string,
  opts: { reference: string; amount: string; method: string; subject: string },
  userId?: string | null,
) => {
  const subject = opts.subject;
  const html = wrap(
    "Payment received",
    `<p>Thank you! We have received your payment.</p>
     <table style="margin:16px 0;font-size:14px;">
       <tr><td style="padding:4px 12px 4px 0;color:#666;">Reference</td><td><strong>${opts.reference}</strong></td></tr>
       <tr><td style="padding:4px 12px 4px 0;color:#666;">Amount</td><td><strong>${opts.amount}</strong></td></tr>
       <tr><td style="padding:4px 12px 4px 0;color:#666;">Method</td><td><strong>${opts.method}</strong></td></tr>
     </table>`,
  );
  return send(to, "payment-confirmation", subject, html, userId);
};