import { describe, expect, it } from "vitest";
import fixture from "@fire-channel/contracts/fixtures/home.json";
import { fetchHome } from "../src/catalog";

// No network: fetch is injected.
const fakeFetch = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });

describe("fetchHome", () => {
  it("returns rails from the catalog API", async () => {
    const home = await fetchHome("http://api.test", fakeFetch(200, fixture));
    expect(home.rails.map((r) => r.id)).toEqual(["open-movies", "test-streams", "protected"]);
  });

  it("calls the versioned home endpoint", async () => {
    let called = "";
    await fetchHome("http://api.test/", async (url) => { called = String(url); return new Response(JSON.stringify(fixture)); });
    expect(called).toBe("http://api.test/v1/home");
  });

  it("throws a descriptive error on non-2xx responses", async () => {
    await expect(fetchHome("http://api.test", fakeFetch(429, {}))).rejects.toThrow(/429/);
  });
});
