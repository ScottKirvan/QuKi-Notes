import { describe, expect, it } from "vitest";
import { FIRST_RETRY_MS, MAX_RETRY_MS, createOpenExpiryRetry, sweepWaitMs } from "./expiryRetry";

describe("the open QuKi's self-destruct retry", () => {
  it("given no block yet, then an attempt is allowed", () => {
    expect(createOpenExpiryRetry().mayAttempt("a", 1000, 2000)).toBe(true);
  });

  it("given a blocked attempt, then the next second does not retry and the report happens once", () => {
    const r = createOpenExpiryRetry();
    expect(r.blocked("a", 1000, 2000)).toBe(true);
    for (let t = 2000; t < 2000 + FIRST_RETRY_MS; t += 1000) expect(r.mayAttempt("a", 1000, t)).toBe(false);
    expect(r.mayAttempt("a", 1000, 2000 + FIRST_RETRY_MS)).toBe(true);
    expect(r.blocked("a", 1000, 2000 + FIRST_RETRY_MS)).toBe(false);
  });

  it("given repeated blocks, then the pause doubles up to a ceiling", () => {
    const r = createOpenExpiryRetry();
    let now = 0;
    r.blocked("a", 1, now);
    for (let i = 0; i < 10; i++) {
      now += MAX_RETRY_MS;
      r.blocked("a", 1, now);
    }
    expect(r.mayAttempt("a", 1, now + MAX_RETRY_MS - 1)).toBe(false);
    expect(r.mayAttempt("a", 1, now + MAX_RETRY_MS)).toBe(true);
  });

  it("given another QuKi or a new expiry time, then it starts afresh", () => {
    const r = createOpenExpiryRetry();
    r.blocked("a", 1000, 2000);
    expect(r.mayAttempt("b", 1000, 2001)).toBe(true);
    expect(r.mayAttempt("a", 5000, 2001)).toBe(true);
    expect(r.blocked("b", 1000, 2001)).toBe(true);
  });
});

describe("sweepWaitMs", () => {
  it("waits until just after a future expiry, at most a minute", () => {
    expect(sweepWaitMs(1500, 1000)).toBe(600);
    expect(sweepWaitMs(1_000_000, 1000)).toBe(60_000);
  });
  it("given an expiry already past, then it retries slowly rather than at once", () => {
    expect(sweepWaitMs(500, 1000)).toBe(FIRST_RETRY_MS);
  });
});
