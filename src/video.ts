import type { QoeSession } from "./qoe";

/**
 * Feeds standard HTML5 media events into the QoE session: seeks, user pauses and the end of the title.
 * Engine-agnostic (Shaka, hls.js, native), so webOS and future Tizen/web clients share it.
 * Returns an unbind function.
 */
export function trackVideoElement(video: HTMLVideoElement, qoe: QoeSession, opts: { onEnded?: () => void } = {}) {
  let lastPosition = video.currentTime;
  let userPaused = false;
  const on: Record<string, () => void> = {
    timeupdate: () => { if (!video.seeking) lastPosition = video.currentTime; },
    seeking: () => qoe.seekStart(lastPosition),
    seeked: () => { lastPosition = video.currentTime; qoe.seekEnd(video.currentTime); },
    pause: () => { if (video.ended) return; userPaused = true; qoe.pause(video.currentTime); },
    play: () => { if (userPaused) { userPaused = false; qoe.resume(video.currentTime); } },
    ended: () => opts.onEnded?.(),
  };
  for (const [type, fn] of Object.entries(on)) video.addEventListener(type, fn);
  return () => { for (const [type, fn] of Object.entries(on)) video.removeEventListener(type, fn); };
}
