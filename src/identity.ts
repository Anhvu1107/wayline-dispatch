import {
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";

export const role = z.enum(["viewer", "editor", "admin"]);
export const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9_-]{2,31}$/);
export const password = z
  .string()
  .min(15)
  .max(128)
  .refine((s) => s.trim().length >= 15);
export const secret = () => randomBytes(32).toString("base64url");
export const digest = (key: string) =>
  createHash("sha256").update(key).digest("hex");
export const csrf = (key: string) =>
  createHmac("sha256", key).update("workspace:csrf:v1").digest("hex");

const derive = (value: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) => {
    scrypt(
      value,
      salt,
      64,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (err, key) => (err ? reject(err) : resolve(key)),
    );
  });
export async function encode(value: string) {
  const salt = randomBytes(16).toString("hex");
  return ["scrypt-v1", salt, (await derive(value, salt)).toString("hex")].join(
    "$",
  );
}
export async function verify(value: string, stored?: string | null) {
  // A missing or inactive account still takes the expensive path.
  const [scheme, salt, hash] = (stored ?? "").split("$");
  const actual = await derive(value, salt || "0".repeat(32));
  const reference = Buffer.from(hash || "0".repeat(128), "hex");
  return (
    actual.length === reference.length &&
    timingSafeEqual(actual, reference) &&
    scheme === "scrypt-v1"
  );
}

// Fixed windows are deliberately process-local. Bound memory and concurrent scrypt work.
export function attemptBudget() {
  const hits = new Map<string, { end: number; count: number }>();
  let running = 0;
  return (ip: string, name: string) => {
    const now = Date.now();
    if (hits.size >= 2048)
      for (const [k, h] of hits) if (h.end <= now) hits.delete(k);
    if (running >= 3) return;
    const keys = ["ip:" + ip, "account:" + name];
    for (const [i, k] of keys.entries()) {
      let h = hits.get(k);
      if (!h || h.end <= now) {
        if (hits.size >= 2048) return;
        hits.set(k, (h = { end: now + 60000, count: 0 }));
      }
      if (++h.count > (i === 0 ? 40 : 8)) return;
    }
    running++;
    return () => {
      running--;
    };
  };
}
