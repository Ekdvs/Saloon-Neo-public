import { randomBytes } from "crypto";

// Human-readable reference numbers, e.g. ORD-LX3K9Z-A1B2C3
export const makeNo = (prefix: string) =>
  `${prefix}-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString("hex").toUpperCase()}`;
