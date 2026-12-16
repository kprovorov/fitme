import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import type { VideoPlayerStatus } from "expo-video";

import {
  HELD_CHECKS,
  HOLD_CHECK_INTERVAL_MS,
  holdClip,
  markFrameRendered,
  markViewReady,
} from "~/capture/app/video-hold";
import type { HoldablePlayer } from "~/capture/app/video-hold";
import { HOLD_TIMEOUT_MS } from "~/capture/contract";
import type { CaptureReport } from "~/capture/contract";

const CLIP = "/storage/v1/object/public/library/example/clip.mp4";
const SECONDS = 30.5 / 30;

/** What the player tells its listeners: its status, or whether it plays. */
interface Payload {
  readonly isPlaying: boolean;
  readonly status: VideoPlayerStatus;
}

type Listener = (payload: Payload) => void;

/**
 * A player as the hold sees it: its position moves only when a seek lands
 * (`landSeek`), its status and playing state when the test says so.
 */
class FakePlayer implements HoldablePlayer {
  loop = true;
  muted = false;
  pauses = 0;
  playing = true;
  seekTolerance = { toleranceAfter: 0.5, toleranceBefore: 0.5 };
  readonly seeks: number[] = [];
  status: VideoPlayerStatus = "loading";
  private readonly listeners = new Map<string, Listener[]>();
  private landed = true;

  /** Setting the position is a seek, which lands later. */
  get currentTime() {
    return this.landed ? (this.seeks.at(-1) ?? 0) : 0;
  }

  set currentTime(seconds: number) {
    this.seeks.push(seconds);
    this.landed = false;
  }

  addListener(event: string, listener: Listener) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);

    return { remove: () => undefined };
  }

  pause() {
    this.pauses += 1;
    this.playing = false;
  }

  play() {
    this.playing = true;
  }

  emit(event: string, payload: Partial<Payload>) {
    for (const listener of this.listeners.get(event) ?? []) {
      listener({ isPlaying: this.playing, status: this.status, ...payload });
    }
  }

  landSeek() {
    this.landed = true;
  }

  setStatus(status: VideoPlayerStatus) {
    this.status = status;
    this.emit("statusChange", { status });
  }
}

let reports: CaptureReport[];

const hold = (
  fake: FakePlayer,
  path: string | null = CLIP,
  load = () => Promise.resolve()
) => {
  holdClip(fake, {
    load,
    path,
    report: (report) => reports.push(report),
    seconds: SECONDS,
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  reports = [];
});

afterEach(() => {
  jest.useRealTimers();
});

describe("holding a clip at the Scene's frame", () => {
  it("loads the clip once its native view is attached, only once", () => {
    const fake = new FakePlayer();
    const load = jest.fn(() => Promise.resolve());
    hold(fake, CLIP, load);
    expect(load).not.toHaveBeenCalled();
    markViewReady(fake);
    markViewReady(fake);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("reports a rejected load once, without waiting for a seek", async () => {
    const fake = new FakePlayer();
    hold(fake, CLIP, () => Promise.reject(new Error("load failed")));
    markViewReady(fake);
    await jest.advanceTimersByTimeAsync(HOLD_TIMEOUT_MS);
    expect(reports).toEqual([
      { kind: "video", path: CLIP, seconds: null, status: "failed" },
    ]);
    expect(fake.seeks).toEqual([]);
  });

  it("recovers an interrupted seek without moving a landed frame", () => {
    const fake = new FakePlayer();
    hold(fake);
    markViewReady(fake);
    fake.setStatus("readyToPlay");
    jest.advanceTimersByTime(3500);
    expect(fake.seeks).toEqual([SECONDS, SECONDS]);
    fake.landSeek();
    jest.advanceTimersByTime(3500);
    expect(fake.seeks).toHaveLength(2);
    expect(reports).toEqual([]);
    markFrameRendered(fake);
    jest.advanceTimersByTime(HOLD_CHECK_INTERVAL_MS * HELD_CHECKS);
    expect(reports).toEqual([
      { kind: "video", path: CLIP, seconds: SECONDS, status: "held" },
    ]);
  });

  it("pauses it with no seek tolerance, then seeks once it can show a frame", () => {
    const fake = new FakePlayer();
    hold(fake);

    expect(fake).toMatchObject({
      loop: false,
      muted: true,
      playing: false,
      seekTolerance: { toleranceAfter: 0, toleranceBefore: 0 },
      seeks: [],
    });

    fake.setStatus("readyToPlay");
    fake.setStatus("readyToPlay");

    expect(fake.seeks).toEqual([SECONDS]);
  });

  it("reports it held once a frame is drawn and its seek has landed at the frame", () => {
    const fake = new FakePlayer();
    hold(fake);
    fake.setStatus("readyToPlay");
    jest.advanceTimersByTime(HOLD_CHECK_INTERVAL_MS * 5);

    // The seek hasn't landed, and no frame has been drawn.
    expect(reports).toEqual([]);

    fake.landSeek();
    jest.advanceTimersByTime(HOLD_CHECK_INTERVAL_MS * 5);
    expect(reports).toEqual([]);

    markFrameRendered(fake);
    jest.advanceTimersByTime(HOLD_CHECK_INTERVAL_MS * (HELD_CHECKS - 1));
    // Not yet: it has to stay held for every check.
    expect(reports).toEqual([]);

    jest.advanceTimersByTime(HOLD_CHECK_INTERVAL_MS);

    expect(reports).toEqual([
      { kind: "video", path: CLIP, seconds: SECONDS, status: "held" },
    ]);

    jest.advanceTimersByTime(HOLD_TIMEOUT_MS);
    expect(reports).toHaveLength(1);
  });

  it("keeps it paused when something starts it again", () => {
    const fake = new FakePlayer();
    hold(fake);
    const paused = fake.pauses;

    fake.playing = true;
    fake.emit("playingChange", { isPlaying: true });

    expect(fake.pauses).toBe(paused + 1);
    expect(fake.playing).toBe(false);
  });

  it("never lets the app play a held clip again", () => {
    const fake = new FakePlayer();
    hold(fake);
    markViewReady(fake);
    fake.setStatus("readyToPlay");

    fake.play();

    expect(fake.playing).toBe(false);
  });

  it("reports a clip that failed to load as failed", () => {
    const fake = new FakePlayer();
    hold(fake);
    fake.setStatus("error");

    expect(reports).toEqual([
      { kind: "video", path: CLIP, seconds: null, status: "failed" },
    ]);
  });

  it("reports a seek that never lands as failed, with where the player is", () => {
    const fake = new FakePlayer();
    hold(fake);
    fake.setStatus("readyToPlay");
    markFrameRendered(fake);
    jest.advanceTimersByTime(HOLD_TIMEOUT_MS);

    expect(reports).toEqual([
      { kind: "video", path: CLIP, seconds: 0, status: "failed" },
    ]);
  });

  it("reports a clip that never loads as failed, never seeked", () => {
    const fake = new FakePlayer();
    hold(fake);
    jest.advanceTimersByTime(HOLD_TIMEOUT_MS);

    expect(reports).toEqual([
      { kind: "video", path: CLIP, seconds: null, status: "failed" },
    ]);
  });

  it("reports a clip off the fixture server as failed at once", () => {
    const fake = new FakePlayer();
    hold(fake, null);

    expect(reports).toEqual([
      { kind: "video", path: null, seconds: null, status: "failed" },
    ]);
  });

  it("starts counting again when the player moves off the frame", () => {
    const fake = new FakePlayer();
    hold(fake);
    fake.setStatus("readyToPlay");
    fake.landSeek();
    markFrameRendered(fake);
    jest.advanceTimersByTime(HOLD_CHECK_INTERVAL_MS * (HELD_CHECKS - 1));

    fake.playing = true;
    jest.advanceTimersByTime(HOLD_CHECK_INTERVAL_MS);
    fake.playing = false;
    jest.advanceTimersByTime(HOLD_CHECK_INTERVAL_MS * (HELD_CHECKS - 1));
    expect(reports).toEqual([]);

    jest.advanceTimersByTime(HOLD_CHECK_INTERVAL_MS);
    expect(reports).toEqual([
      { kind: "video", path: CLIP, seconds: SECONDS, status: "held" },
    ]);
  });

  it("reports a player released before it held as failed", () => {
    const fake = new FakePlayer();
    hold(fake);
    fake.setStatus("readyToPlay");
    markFrameRendered(fake);
    Object.defineProperty(fake, "playing", {
      get: () => {
        throw new Error("released");
      },
    });
    jest.advanceTimersByTime(HOLD_CHECK_INTERVAL_MS);

    expect(reports).toEqual([
      { kind: "video", path: CLIP, seconds: null, status: "failed" },
    ]);
  });
});
