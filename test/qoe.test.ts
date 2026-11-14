import { describe, expect, it } from "vitest";
import Ajv from "ajv/dist/2020.js";
import schema from "@fire-channel/contracts/schemas/qoe-event.schema.json";
import { createQoeSession, type QoeEvent } from "../src/qoe";

const validate = new Ajv({ strict: false }).compile(schema);

function harness() {
  let t = 1_000;
  const sent: QoeEvent[] = [];
  const s = createQoeSession({ titleId: "sintel", platform: "webos", sessionId: "sess-0001", now: () => t, send: (e) => sent.push(e) });
  return { s, sent, advance: (ms: number) => (t += ms) };
}

describe("QoE session", () => {
  it("measures time to first frame from the play request", () => {
    const { s, sent, advance } = harness();
    s.playRequested();
    advance(840);
    s.firstFrame();
    expect(sent.map((e) => e.type)).toEqual(["session_start", "first_frame"]);
    expect(sent[1].startupMs).toBe(840);
  });

  it("reports first_frame only once per session", () => {
    const { s, sent } = harness();
    s.playRequested();
    s.firstFrame();
    s.firstFrame();
    expect(sent.filter((e) => e.type === "first_frame")).toHaveLength(1);
  });

  it("does not count stalls before first frame as rebuffers", () => {
    const { s, sent } = harness();
    s.playRequested();
    s.stalled();
    s.firstFrame();
    s.stalled();
    s.resumed();
    expect(sent.map((e) => e.type)).toEqual(["session_start", "first_frame", "rebuffer_start", "rebuffer_end"]);
  });

  it("emits a bitrate change only when the bitrate actually changes", () => {
    const { s, sent } = harness();
    s.playRequested();
    s.bitrate(2_500);
    s.bitrate(2_500);
    s.bitrate(5_000);
    expect(sent.filter((e) => e.type === "bitrate_change").map((e) => e.bitrateKbps)).toEqual([2_500, 5_000]);
  });

  it("emits only events that satisfy the shared contract schema", () => {
    const { s, sent, advance } = harness();
    s.playRequested(); advance(500); s.firstFrame(); s.bitrate(3_000); s.stalled(); s.resumed(); s.error("MEDIA_ERR_NETWORK"); s.end("back", 12);
    for (const e of sent) expect(validate(e), JSON.stringify(validate.errors)).toBe(true);
  });
});

const MIN = 60_000;
const types = (sent: QoeEvent[]) => sent.map((e) => e.type);

describe("QoE session: seeks and pauses (architecture §2.3)", () => {
  it("buffering caused by a seek is not a rebuffer, even if it outlasts seek_end", () => {
    const { s, sent } = harness();
    s.playRequested(); s.firstFrame();
    s.seekStart(10); s.stalled(); s.seekEnd(150); s.resumed();
    expect(types(sent)).toEqual(["session_start", "first_frame", "seek_start", "seek_end"]);
  });

  it("a stall after the seek has recovered is a real rebuffer", () => {
    const { s, sent } = harness();
    s.playRequested(); s.firstFrame();
    s.seekStart(10); s.stalled(); s.seekEnd(150); s.resumed();
    s.stalled(); s.resumed();
    expect(types(sent).slice(-2)).toEqual(["rebuffer_start", "rebuffer_end"]);
  });

  it("buffering while paused is not a rebuffer", () => {
    const { s, sent } = harness();
    s.playRequested(); s.firstFrame();
    s.pause(30); s.stalled(); s.resumed(); s.resume(30);
    expect(types(sent).slice(2)).toEqual(["pause", "resume"]);
  });
});

describe("QoE session: engagement (architecture §2.1)", () => {
  it("heartbeats carry position, engagement and time since last input", () => {
    const { s, sent, advance } = harness();
    s.playRequested(); s.firstFrame();
    advance(30_000); s.heartbeat(29.5);
    expect(sent.at(-1)).toMatchObject({ type: "heartbeat", positionSec: 29.5, engagement: "active", lastInputMs: 30_000 });
  });

  it("goes passive after 90 min without input, and active again on a key press", () => {
    const { s, sent, advance } = harness();
    s.playRequested(); s.firstFrame();
    advance(89 * MIN); s.heartbeat(5340);
    expect(sent.at(-1)).toMatchObject({ engagement: "active" });
    advance(1 * MIN); s.heartbeat(5400);
    expect(types(sent).slice(-2)).toEqual(["state_change", "heartbeat"]);
    expect(sent.at(-1)).toMatchObject({ engagement: "passive" });
    s.input();
    expect(sent.at(-1)).toMatchObject({ type: "state_change", engagement: "active", lastInputMs: 0 });
  });

  it("a signal of absence marks the session abandoned", () => {
    const { s, sent } = harness();
    s.playRequested(); s.firstFrame();
    s.absent();
    expect(sent.at(-1)).toMatchObject({ type: "state_change", engagement: "abandoned" });
    s.heartbeat(100);
    expect(sent.at(-1)).toMatchObject({ type: "heartbeat", engagement: "abandoned" });
  });

  it("the passive threshold is configurable", () => {
    let t = 0; const sent: QoeEvent[] = [];
    const s = createQoeSession({ titleId: "t", platform: "webos", sessionId: "sess-0002", now: () => t, send: (e) => sent.push(e), passiveAfterMs: 5 * MIN });
    s.playRequested(); s.firstFrame(); t += 5 * MIN; s.heartbeat(300);
    expect(sent.at(-1)).toMatchObject({ engagement: "passive" });
  });
});

describe("QoE session: ending", () => {
  it("ending before the first frame reports exit_before_start", () => {
    const { s, sent } = harness();
    s.playRequested(); s.end("back");
    expect(types(sent)).toEqual(["session_start", "exit_before_start", "session_end"]);
    expect(sent.at(-1)).toMatchObject({ endReason: "back" });
  });

  it("ends once, with a reason and the final position", () => {
    const { s, sent } = harness();
    s.playRequested(); s.firstFrame(); s.end("completed", 888); s.end("back", 888);
    expect(sent.filter((e) => e.type === "session_end")).toHaveLength(1);
    expect(sent.at(-1)).toMatchObject({ endReason: "completed", positionSec: 888 });
  });

  it("every event in a full session satisfies the shared contract", () => {
    const { s, sent, advance } = harness();
    s.playRequested(); advance(700); s.firstFrame(); s.bitrate(2_239);
    advance(30_000); s.heartbeat(30); s.seekStart(30); s.stalled(); s.seekEnd(150); s.resumed();
    s.pause(151); s.resume(151); advance(90 * MIN); s.heartbeat(5551); s.input(); s.absent();
    s.error("SHAKA_1001"); s.end("abandoned", 5600);
    for (const e of sent) expect(validate(e), `${e.type}: ${JSON.stringify(validate.errors)}`).toBe(true);
  });
});

describe("QoE session: played-time accounting (for DRM usage reports)", () => {
  it("counts only time actually playing: not before first frame, paused, seeking or rebuffering", () => {
    const { s, advance } = harness();
    s.playRequested(); advance(900);                       // startup: not played
    s.firstFrame(); advance(10_000);                       // +10 s
    s.pause(10); advance(5_000); s.resume(10);             // paused: not played
    advance(4_000);                                        // +4 s
    s.seekStart(14); s.stalled(); advance(2_000); s.seekEnd(60); s.resumed(); // seeking: not played
    advance(3_000);                                        // +3 s
    s.stalled(); advance(1_000); s.resumed();              // rebuffer: not played
    advance(1_000);                                        // +1 s
    expect(s.drainPlayedSec()).toBeCloseTo(18, 6);
  });

  it("drain resets the counter, and nothing accrues after the session ends", () => {
    const { s, advance } = harness();
    s.playRequested(); s.firstFrame(); advance(5_000);
    expect(s.drainPlayedSec()).toBeCloseTo(5, 6);
    advance(2_000); s.end("back", 7); advance(10_000);
    expect(s.drainPlayedSec()).toBeCloseTo(2, 6);
    expect(s.drainPlayedSec()).toBe(0);
  });
});
