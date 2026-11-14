export interface Stream { url: string; format: "hls" | "dash"; drm?: { scheme: string; licenseUrl: string } }
export interface Title { id: string; name: string; synopsis: string; year: number; durationSec: number; accent: string; stream: Stream }
export interface Rail { id: string; name: string; titles: Title[] }
export interface Home { rails: Rail[] }

type FetchLike = (url: string) => Promise<Response>;

export async function fetchHome(baseUrl: string, fetchImpl: FetchLike = fetch): Promise<Home> {
  const url = `${baseUrl.replace(/\/+$/, "")}/v1/home`;
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`GET ${url} failed: HTTP ${res.status}`);
  return (await res.json()) as Home;
}
