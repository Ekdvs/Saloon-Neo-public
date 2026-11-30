import { env } from "@/lib/env";

export const getNow = () => new Date(new Date().toLocaleString("en-US", { timeZone: env.BUSINESS_TIMEZONE }));
export const startOfDay = (date: Date) => {
  const d = new Date(date.toLocaleString("en-US", { timeZone: env.BUSINESS_TIMEZONE }));
  d.setHours(0, 0, 0, 0);
  return d;
};
