import { afterEach, describe, expect, it, vi } from "vitest";
import { createEventSender } from "../src/sender";
import type { QoeEvent } from "../src/qoe";

const e = (n: number): QoeEvent => ({ type: "heartbeat", sessionId: "sess-0001", titleId: "t", platform: "webos", tsMs: n, positionSec: n, engagement: "active", lastInputMs: 0 });

function setup(status = 202) {
  vi.useFakeTimers();
  const posts: { body: QoeEvent[]; keepalive?: boolean }[] = [];
  let fail = false;
  const fetch = (async (_url: string, init: RequestInit) => {
    if (fail) throw new Error("offline");
    posts.push({ body: JSON.parse(String(init.body)), keepalive: init.keepalive });
    return new Response(null, { status });
  }) as unknown as typeof globalThis.fetch;
  const sender = createEventSender({ url: "http://qoe.test/v1/events", fetch, flushEveryMs: 10_000, maxBatch: 50, maxQueue: 200 });
  return { sender, posts, setFail: (v: boolean) => (fail = v) };
}
afterEach(() => vi.useRealTimers());

describe("event sender", () => {
  it("batches events and flushes every 10 s", async () => {
    const { sender, posts } = setup();
    sender.push(e(1)); sender.push(e(2));
    expect(posts).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(posts.map((p) => p.body.length)).toEqual([2]);
  });

  it("flushes immediately when a batch is full", async () => {
    const { sender, posts } = setup();
    for (let i = 0; i < 50; i++) sender.push(e(i));
    await vi.advanceTimersByTimeAsync(0);
    expect(posts.map((p) => p.body.length)).toEqual([50]);
  });

  it("keeps events after a failed send and retries, with a bounded queue", async () => {
    const { sender, posts, setFail } = setup();
    setFail(true);
    for (let i = 0; i < 300; i++) sender.push(e(i));
    await vi.advanceTimersByTimeAsync(10_000);
    setFail(false);
    await vi.advanceTimersByTimeAsync(10_000);
    const sent = posts.flatMap((p) => p.body);
    expect(sent).toHaveLength(200);                  // oldest 100 dropped, never unbounded
    expect(sent.at(-1)!.tsMs).toBe(299);
  });

  it("final flush on exit uses keepalive", async () => {
    const { sender, posts } = setup();
    sender.push(e(1));
    await sender.flush({ final: true });
    expect(posts[0].keepalive).toBe(true);
  });
});
