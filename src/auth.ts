import { createHash, timingSafeEqual } from "node:crypto";

const digest = (value: string): Buffer => createHash("sha256").update(value).digest();

export function checkBearer(header: string | undefined, expectedToken: string): boolean {
  const match = /^Bearer (.+)$/.exec(header ?? "");
  const provided = match?.[1] ?? "";
  // Hash both sides so the comparison has a fixed length and runs in constant time.
  return timingSafeEqual(digest(provided), digest(expectedToken)) && provided.length > 0;
}

export function createRateLimiter(maxPerMinute: number, now: () => number = Date.now) {
  let windowStart = now();
  let count = 0;
  return (): boolean => {
    const t = now();
    if (t - windowStart >= 60_000) {
      windowStart = t;
      count = 0;
    }
    count += 1;
    return count <= maxPerMinute;
  };
}
