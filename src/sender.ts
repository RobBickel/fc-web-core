import type { QoeEvent } from "./qoe";

export interface EventSenderOptions {
  url: string; fetch?: typeof fetch;
  flushEveryMs?: number; maxBatch?: number;
  /** Bound on queued events while the network is down: oldest are dropped first, memory never grows unbounded. */
  maxQueue?: number;
}

/** Batches QoE events to fc-qoe-ingest (POST /v1/events). */
export function createEventSender({ url, fetch: f = (...a) => fetch(...a), flushEveryMs = 10_000, maxBatch = 50, maxQueue = 1_000 }: EventSenderOptions) {
  const queue: QoeEvent[] = [];
  let inFlight = false;

  async function flush(opts: { final?: boolean } = {}) {
    if (inFlight || queue.length === 0) return;
    inFlight = true;
    const batch = queue.splice(0, Math.min(queue.length, 500));
    try {
      const res = await f(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(batch), keepalive: opts.final });
      if (!res.ok && res.status >= 500) throw new Error(String(res.status)); // 4xx: the batch itself is bad; don't retry it forever
    } catch {
      queue.unshift(...batch);
      if (queue.length > maxQueue) queue.splice(0, queue.length - maxQueue);
    } finally { inFlight = false; }
  }

  const timer = setInterval(() => void flush(), flushEveryMs);
  return {
    push(e: QoeEvent) {
      queue.push(e);
      if (queue.length > maxQueue) queue.splice(0, queue.length - maxQueue);
      if (queue.length >= maxBatch) void flush();
    },
    flush,
    stop() { clearInterval(timer); },
  };
}
export type EventSender = ReturnType<typeof createEventSender>;
