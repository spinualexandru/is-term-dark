import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";

const OSC11_RESPONSE_PREFIX = "\x1b]11;rgb:";
const OSC11_RESPONSE_SUFFIX = "\x07";
const OSC11_RESPONSE_ST_SUFFIX = "\x1b\\";

function makeResponse(r: string, g: string, b: string, suffix = OSC11_RESPONSE_SUFFIX): string {
  return `${OSC11_RESPONSE_PREFIX}${r}/${g}/${b}${suffix}`;
}

const fakeStdin = Object.assign(new EventEmitter(), {
  isTTY: true,
  isRaw: false,
  isPaused: vi.fn(() => false),
  readableFlowing: null as boolean | null,
  setRawMode: vi.fn(),
  resume: vi.fn(),
  pause: vi.fn(),
  removeListener: vi.fn(function (
    this: typeof fakeStdin,
    event: string,
    fn: (...args: unknown[]) => void,
  ) {
    EventEmitter.prototype.removeListener.call(this, event, fn);
  }),
});

const fakeStdout = Object.assign(new EventEmitter(), {
  isTTY: true,
  write: vi.fn(),
});

vi.mock("node:process", () => ({
  stdin: fakeStdin,
  stdout: fakeStdout,
}));

describe("isTermDark", () => {
  let isTermDark: typeof import("../src/index.ts").isTermDark;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    fakeStdin.removeAllListeners();
    fakeStdout.removeAllListeners();
    fakeStdin.isTTY = true;
    fakeStdin.isRaw = false;
    fakeStdin.readableFlowing = null;
    fakeStdout.isTTY = true;
    fakeStdin.isPaused.mockReset();
    fakeStdin.isPaused.mockReturnValue(false);
    fakeStdin.setRawMode.mockReset();
    fakeStdin.resume.mockReset();
    fakeStdin.pause.mockReset();
    fakeStdout.write.mockReset();
    isTermDark = (await import("../src/index.ts")).isTermDark;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns null when stdout is not a TTY", async () => {
    fakeStdout.isTTY = false;
    const result = await isTermDark();
    expect(result).toBeNull();
    expect(fakeStdout.write).not.toHaveBeenCalled();
    expect(fakeStdin.setRawMode).not.toHaveBeenCalled();
    expect(fakeStdin.resume).not.toHaveBeenCalled();
  });

  it("returns null when stdin is not a TTY", async () => {
    fakeStdin.isTTY = false;
    const result = await isTermDark();
    expect(result).toBeNull();
    expect(fakeStdout.write).not.toHaveBeenCalled();
    expect(fakeStdin.setRawMode).not.toHaveBeenCalled();
    expect(fakeStdin.resume).not.toHaveBeenCalled();
  });

  it("sends the OSC 11 query escape sequence", async () => {
    const promise = isTermDark();
    expect(fakeStdout.write).toHaveBeenCalledWith("\x1b]11;?\x07");
    fakeStdin.emit("data", Buffer.from(makeResponse("0000", "0000", "0000")));
    await promise;
  });

  it("sets rawMode to true and resumes stdin", async () => {
    const promise = isTermDark();
    expect(fakeStdin.setRawMode).toHaveBeenCalledWith(true);
    expect(fakeStdin.resume).toHaveBeenCalled();
    fakeStdin.emit("data", Buffer.from(makeResponse("0000", "0000", "0000")));
    await promise;
  });

  it("restores the previous raw mode and pauses stdin after a response", async () => {
    fakeStdin.isRaw = false;
    fakeStdin.readableFlowing = null;

    const promise = isTermDark();
    fakeStdin.emit("data", Buffer.from(makeResponse("0000", "0000", "0000")));

    await promise;

    expect(fakeStdin.setRawMode).toHaveBeenNthCalledWith(1, true);
    expect(fakeStdin.setRawMode).toHaveBeenNthCalledWith(2, false);
    expect(fakeStdin.pause).toHaveBeenCalledTimes(1);
  });

  it("restores the original flowing state when stdin was already flowing", async () => {
    fakeStdin.isRaw = true;
    fakeStdin.readableFlowing = true;

    const promise = isTermDark();
    fakeStdin.emit("data", Buffer.from(makeResponse("0000", "0000", "0000")));

    await promise;

    expect(fakeStdin.setRawMode).toHaveBeenNthCalledWith(1, true);
    expect(fakeStdin.setRawMode).toHaveBeenNthCalledWith(2, true);
    expect(fakeStdin.pause).not.toHaveBeenCalled();
  });

  it("returns true (dark) for black background (0000/0000/0000)", async () => {
    const promise = isTermDark();
    fakeStdin.emit("data", Buffer.from(makeResponse("0000", "0000", "0000")));
    expect(await promise).toBe(true);
  });

  it("returns true (dark) for dark gray background (1a1a/1a1a/1a1a)", async () => {
    const promise = isTermDark();
    fakeStdin.emit("data", Buffer.from(makeResponse("1a1a", "1a1a", "1a1a")));
    expect(await promise).toBe(true);
  });

  it("returns false (light) for white background (ffff/ffff/ffff)", async () => {
    const promise = isTermDark();
    fakeStdin.emit("data", Buffer.from(makeResponse("ffff", "ffff", "ffff")));
    expect(await promise).toBe(false);
  });

  it("returns false (light) for bright color background", async () => {
    const promise = isTermDark();
    fakeStdin.emit("data", Buffer.from(makeResponse("ddee", "ddee", "ffff")));
    expect(await promise).toBe(false);
  });

  it("handles short hex values (2-char channels)", async () => {
    const promise = isTermDark();
    fakeStdin.emit("data", Buffer.from(makeResponse("00", "00", "00")));
    expect(await promise).toBe(true);
  });

  it("handles mixed-length hex channels", async () => {
    const promise = isTermDark();
    fakeStdin.emit("data", Buffer.from(makeResponse("ff", "8000", "0")));
    expect(await promise).toBe(false);
  });

  it("accepts responses terminated with ST", async () => {
    const promise = isTermDark();
    fakeStdin.emit(
      "data",
      Buffer.from(makeResponse("0000", "0000", "0000", OSC11_RESPONSE_ST_SUFFIX)),
    );
    expect(await promise).toBe(true);
  });

  it("returns null on timeout", async () => {
    const promise = isTermDark({ timeoutMs: 200 });
    vi.advanceTimersByTime(200);
    expect(await promise).toBeNull();
  });

  it("supports the deprecated numeric timeout argument", async () => {
    const promise = isTermDark(200);
    vi.advanceTimersByTime(200);
    expect(await promise).toBeNull();
  });

  it("restores stdin state on timeout", async () => {
    fakeStdin.isRaw = false;
    fakeStdin.readableFlowing = null;

    const promise = isTermDark({ timeoutMs: 200 });
    vi.advanceTimersByTime(200);

    expect(await promise).toBeNull();
    expect(fakeStdin.setRawMode).toHaveBeenNthCalledWith(1, true);
    expect(fakeStdin.setRawMode).toHaveBeenNthCalledWith(2, false);
    expect(fakeStdin.pause).toHaveBeenCalledTimes(1);
  });

  it("resolves dark before timeout fires", async () => {
    const promise = isTermDark({ timeoutMs: 500 });
    fakeStdin.emit("data", Buffer.from(makeResponse("0000", "0000", "0000")));
    vi.advanceTimersByTime(500);
    expect(await promise).toBe(true);
  });

  it("handles response arriving in multiple chunks", async () => {
    const promise = isTermDark();
    const resp = makeResponse("0000", "0000", "0000");
    const mid = Math.floor(resp.length / 2);
    fakeStdin.emit("data", Buffer.from(resp.slice(0, mid)));
    fakeStdin.emit("data", Buffer.from(resp.slice(mid)));
    expect(await promise).toBe(true);
  });

  it("handles response with extra data before the OSC sequence", async () => {
    const promise = isTermDark();
    fakeStdin.emit("data", Buffer.from("somejunk" + makeResponse("0000", "0000", "0000")));
    expect(await promise).toBe(true);
  });
});
