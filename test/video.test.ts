import { describe, expect, it } from "vitest";
import { createQoeSession, type QoeEvent } from "../src/qoe";
import { trackVideoElement } from "../src/video";

/** Minimal stand-in for HTMLVideoElement: just events, currentTime and paused. */
class FakeVideo extends EventTarget {
  currentTime = 0; paused = true;
  fire(type: string) { this.dispatchEvent(new Event(type)); }
}

function setup() {
  const sent: QoeEvent[] = [];
  const qoe = createQoeSession({ titleId: "t", platform: "webos", sessionId: "sess-0001", now: () => 0, send: (e) => sent.push(e) });
  const video = new FakeVideo();
  let ended = 0;
  const stop = trackVideoElement(video as unknown as HTMLVideoElement, qoe, { onEnded: () => ended++ });
  qoe.playRequested(); qoe.firstFrame();
  return { sent, video, stop, ended: () => ended, types: () => sent.map((e) => e.type).slice(2) };
}

describe("trackVideoElement", () => {
  it("reports seeks from the last played position to the new one", () => {
    const { video, sent, types } = setup();
    video.currentTime = 31; video.fire("timeupdate");
    video.currentTime = 150; video.fire("seeking"); video.fire("seeked");
    expect(types()).toEqual(["seek_start", "seek_end"]);
    expect(sent[2].positionSec).toBe(31);
    expect(sent[3].positionSec).toBe(150);
  });

  it("reports user pauses and resumes, but not the initial play", () => {
    const { video, types } = setup();
    video.fire("play");
    video.currentTime = 40; video.fire("pause"); video.fire("play");
    expect(types()).toEqual(["pause", "resume"]);
  });

  it("calls onEnded when the title plays to the end", () => {
    const { video, ended } = setup();
    video.fire("ended");
    expect(ended()).toBe(1);
  });

  it("stops listening when unbound", () => {
    const { video, stop, types } = setup();
    stop(); video.fire("pause");
    expect(types()).toEqual([]);
  });
});
