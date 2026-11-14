export type Platform = "firetv" | "roku" | "webos" | "android" | "ios";
export type Engagement = "active" | "passive" | "abandoned";
export type EndReason = "back" | "app_exit" | "title_change" | "error" | "abandoned" | "completed";
export type QoeEventType =
  | "session_start" | "first_frame" | "exit_before_start"
  | "rebuffer_start" | "rebuffer_end" | "bitrate_change" | "error"
  | "seek_start" | "seek_end" | "pause" | "resume"
  | "heartbeat" | "state_change" | "session_end";

/** Mirrors fc-contracts/schemas/qoe-event.schema.json. */
export interface QoeEvent {
  type: QoeEventType; sessionId: string; titleId: string; platform: Platform; tsMs: number;
  startupMs?: number; bitrateKbps?: number; errorCode?: string;
  positionSec?: number; engagement?: Engagement; lastInputMs?: number; endReason?: EndReason;
}

export interface QoeOptions {
  titleId: string; platform: Platform; sessionId: string;
  now?: () => number; send: (e: QoeEvent) => void;
  /** No remote input for this long while playing = passive (architecture §2.1, initial 90 min). */
  passiveAfterMs?: number;
}

export const DEFAULT_PASSIVE_AFTER_MS = 90 * 60_000;

/**
 * The shared playback state machine (docs/architecture.md §2). Same rules on every platform:
 * - TTFF runs from playRequested() to the first rendered frame.
 * - Stalls before first frame, during a seek (until playback recovers), or while paused are not rebuffers.
 * - Engagement is active / passive / abandoned and is reported on every heartbeat and every change.
 * fc-kotlin-core's QoeSession implements the same machine with the same tests.
 */
export function createQoeSession({ titleId, platform, sessionId, now = Date.now, send, passiveAfterMs = DEFAULT_PASSIVE_AFTER_MS }: QoeOptions) {
  let requestedAt: number | undefined;
  let started = false;
  let ended = false;
  let rebuffering = false;  // a counted rebuffer is open
  let seeking = false;
  let seekStall = false;    // buffering that began during a seek; ignored until playback recovers
  let paused = false;
  let lastKbps: number | undefined;
  let lastInputAt = now();
  let engagement: Engagement = "active";
  // Played-time accounting for DRM usage reports: only time actually rendering content counts.
  let playedMs = 0;
  let lastTick = now();
  const playing = () => started && !ended && !paused && !seeking && !seekStall && !rebuffering;
  const tick = () => { const t = now(); if (playing()) playedMs += t - lastTick; lastTick = t; };

  const emit = (type: QoeEventType, extra: Partial<QoeEvent> = {}) => {
    if (!ended) send({ type, sessionId, titleId, platform, tsMs: now(), ...extra });
  };
  const sinceInput = () => Math.max(0, now() - lastInputAt);
  const setEngagement = (next: Engagement) => {
    if (next === engagement) return;
    engagement = next;
    emit("state_change", { engagement, lastInputMs: sinceInput() });
  };

  return {
    playRequested() { requestedAt = now(); lastInputAt = requestedAt; emit("session_start"); },

    firstFrame() { tick();
      if (started || requestedAt === undefined) return;
      started = true;
      emit("first_frame", { startupMs: now() - requestedAt });
    },

    stalled() { tick();
      if (!started || rebuffering || seekStall) return;
      if (seeking) { seekStall = true; return; }
      if (paused) return;
      rebuffering = true;
      emit("rebuffer_start");
    },
    resumed() { tick();
      if (seekStall) { seekStall = false; return; }
      if (rebuffering) { rebuffering = false; emit("rebuffer_end"); }
    },

    seekStart(positionSec: number) { tick(); seeking = true; emit("seek_start", { positionSec }); },
    seekEnd(positionSec: number) { tick(); seeking = false; emit("seek_end", { positionSec }); },
    pause(positionSec: number) { tick(); paused = true; emit("pause", { positionSec }); },
    resume(positionSec: number) { tick(); paused = false; emit("resume", { positionSec }); },

    bitrate(kbps: number) { if (kbps !== lastKbps) { lastKbps = kbps; emit("bitrate_change", { bitrateKbps: Math.round(kbps) }); } },
    error(code: string) { emit("error", { errorCode: code }); },

    /** Any remote key press. */
    input() { lastInputAt = now(); setEngagement("active"); },
    /** A signal that nobody is watching: TV off, input switched, screensaver, app backgrounded, ignored prompt. */
    absent() { setEngagement("abandoned"); },

    /** Call every 30 s (initial) while the player is open. Also where active → passive is decided. */
    heartbeat(positionSec: number) {
      if (engagement === "active" && sinceInput() >= passiveAfterMs) setEngagement("passive");
      emit("heartbeat", { positionSec, engagement, lastInputMs: sinceInput() });
    },

    end(reason: EndReason, positionSec?: number) { tick();
      if (ended) return;
      if (!started) emit("exit_before_start");
      emit("session_end", positionSec === undefined ? { endReason: reason } : { endReason: reason, positionSec });
      ended = true;
    },

    /** Seconds actually played since the last call (excludes startup, pauses, seeks, rebuffers). Resets to zero. */
    drainPlayedSec() { tick(); const sec = playedMs / 1000; playedMs = 0; return sec; },

    get engagement() { return engagement; },
  };
}
export type QoeSession = ReturnType<typeof createQoeSession>;
