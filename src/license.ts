import type { EndReason, QoeSession } from "./qoe";

type FetchLike = typeof fetch;

export interface LicenseClientOptions {
  /** The title's license URL from the catalog, e.g. https://drm.example/v1/license/clearkey */
  licenseUrl: string;
  token: string;
  qoe: QoeSession;
  position: () => number;
  fetch?: FetchLike;
  /** Half the server's 10-min lease (architecture §3.2). */
  renewEveryMs?: number;
}

const base = (licenseUrl: string) => licenseUrl.replace(/\/v1\/license\/[^/]+$/, "");

/**
 * Keeps a DRM session's lease alive and reports consumption (architecture §3.7): every renewal carries the seconds
 * actually played since the last report, the playhead and the engagement state; release closes the session and
 * frees the concurrent-stream slot. The key exchange itself is done by the player (EME / Shaka).
 */
export function createLicenseClient({ licenseUrl, token, qoe, position, fetch: f = fetch, renewEveryMs = 300_000 }: LicenseClientOptions) {
  const root = base(licenseUrl);
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  let timer: ReturnType<typeof setInterval> | undefined;
  let released = false;
  const usage = () => ({ playedSec: Math.round(qoe.drainPlayedSec() * 1000) / 1000, positionSec: position(), engagement: qoe.engagement });

  async function renew() {
    if (released) return;
    try {
      const res = await f(`${root}/v1/license/renew`, { method: "POST", headers, body: JSON.stringify(usage()) });
      if (!res.ok) qoe.error(`LICENSE_RENEW_${res.status}`);
    } catch { qoe.error("LICENSE_RENEW_NETWORK"); }
  }

  return {
    start() { if (!timer && !released) timer = setInterval(() => void renew(), renewEveryMs); },
    renew,
    /** keepalive lets the request finish even while the page is unloading. */
    async release(endReason: EndReason, positionSec: number) {
      if (released) return;
      released = true;
      if (timer) clearInterval(timer);
      const body = JSON.stringify({ ...usage(), positionSec, endReason });
      try { await f(`${root}/v1/license/release`, { method: "POST", headers, body, keepalive: true }); } catch { /* best effort; the lease expires anyway */ }
    },
  };
}
export type LicenseClient = ReturnType<typeof createLicenseClient>;

/** DEV ONLY: gets a token from fc-drm-server's /dev/v1/entitlements. Replaced by the entitlement service. */
export async function requestDevEntitlement(licenseUrl: string, req: { titleId: string; sessionId: string; territory?: string }, f: FetchLike = fetch): Promise<string> {
  const res = await f(`${base(licenseUrl)}/dev/v1/entitlements`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
  if (!res.ok) throw new Error(`entitlement request failed: HTTP ${res.status}`);
  return ((await res.json()) as { token: string }).token;
}
