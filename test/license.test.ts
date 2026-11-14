import { afterEach, describe, expect, it, vi } from "vitest";
import { createQoeSession } from "../src/qoe";
import { createLicenseClient, requestDevEntitlement } from "../src/license";

type Call = { url: string; init: RequestInit };
function fakeFetch(status = 200) {
  const calls: Call[] = [];
  const fetch = async (url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return new Response(status === 204 ? null : JSON.stringify({ token: "tok-123" }), { status });
  };
  return { calls, fetch: fetch as typeof globalThis.fetch };
}

function setup(status = 200) {
  vi.useFakeTimers();
  let t = 0; vi.setSystemTime(0);
  const qoe = createQoeSession({ titleId: "frog-prince", platform: "webos", sessionId: "web-12345678", now: () => Date.now(), send: () => {} });
  const f = fakeFetch(status);
  let position = 0;
  const lic = createLicenseClient({ licenseUrl: "http://drm.test/v1/license/clearkey", token: "tok-123", qoe, position: () => position, fetch: f.fetch });
  return { qoe, lic, calls: f.calls, setPosition: (p: number) => (position = p), t };
}

afterEach(() => vi.useRealTimers());

describe("license client", () => {
  it("renews every 5 minutes with the played seconds, position and engagement", async () => {
    const { qoe, lic, calls, setPosition } = setup();
    qoe.playRequested(); qoe.firstFrame(); lic.start();
    setPosition(299.5);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("http://drm.test/v1/license/renew");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer tok-123");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ playedSec: 300, positionSec: 299.5, engagement: "active" });
  });

  it("releases with the end reason and the remaining played seconds, and stops renewing", async () => {
    const { qoe, lic, calls } = setup(204);
    qoe.playRequested(); qoe.firstFrame(); lic.start();
    await vi.advanceTimersByTimeAsync(42_000);
    await lic.release("completed", 42);
    expect(calls.at(-1)!.url).toBe("http://drm.test/v1/license/release");
    expect(calls.at(-1)!.init.keepalive).toBe(true);
    expect(JSON.parse(String(calls.at(-1)!.init.body))).toEqual({ playedSec: 42, positionSec: 42, engagement: "active", endReason: "completed" });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(calls.filter((c) => c.url.endsWith("/renew"))).toHaveLength(0);
  });

  it("releases only once", async () => {
    const { lic, calls } = setup(204);
    lic.start(); await lic.release("back", 1); await lic.release("back", 1);
    expect(calls.filter((c) => c.url.endsWith("/release"))).toHaveLength(1);
  });

  it("reports a failed renewal as a QoE error", async () => {
    const sent: string[] = [];
    vi.useFakeTimers();
    const qoe = createQoeSession({ titleId: "t", platform: "webos", sessionId: "web-12345678", send: (e) => sent.push(e.errorCode ?? e.type) });
    const f = fakeFetch(404);
    const lic = createLicenseClient({ licenseUrl: "http://drm.test/v1/license/clearkey", token: "x", qoe, position: () => 0, fetch: f.fetch });
    qoe.playRequested(); lic.start();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(sent).toContain("LICENSE_RENEW_404");
  });
});

describe("requestDevEntitlement", () => {
  it("asks the DRM server's dev endpoint for a token for this title and session", async () => {
    const f = fakeFetch();
    const token = await requestDevEntitlement("http://drm.test/v1/license/clearkey", { titleId: "frog-prince", sessionId: "web-12345678" }, f.fetch);
    expect(token).toBe("tok-123");
    expect(f.calls[0].url).toBe("http://drm.test/dev/v1/entitlements");
    expect(JSON.parse(String(f.calls[0].init.body))).toMatchObject({ titleId: "frog-prince", sessionId: "web-12345678" });
  });
});
