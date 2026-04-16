import { stdin, stdout } from "node:process";

const OSC11_QUERY = "\x1b]11;?\x07";
const OSC_TERMINATOR = "(?:\x07|\x1b\\\\)";
const OSC11_RESPONSE = new RegExp(
  `\\x1b\\]11;rgb:([0-9a-fA-F]{1,4})\\/([0-9a-fA-F]{1,4})\\/([0-9a-fA-F]{1,4})${OSC_TERMINATOR}`,
);
const DEFAULT_TIMEOUT_MS = 1000;

export interface IsTermDarkOptions {
  timeoutMs?: number;
}

function normalizeChannel(hex: string): number {
  const val = parseInt(hex, 16);
  const bits = hex.length * 4;
  return val / ((1 << bits) - 1);
}

function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** @deprecated Pass an options object like `{ timeoutMs }` instead. */
export function isTermDark(timeoutMs?: number): Promise<boolean | null>;
export function isTermDark(options?: IsTermDarkOptions): Promise<boolean | null>;
export async function isTermDark(arg?: number | IsTermDarkOptions): Promise<boolean | null> {
  const timeoutMs = typeof arg === "number" ? arg : (arg?.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  if (!stdout.isTTY || !stdin.isTTY) {
    return null;
  }

  return new Promise<boolean | null>((resolve) => {
    let resolved = false;
    let buffer = "";
    const wasRaw = stdin.isRaw === true;
    const shouldPauseOnCleanup = stdin.readableFlowing !== true;

    const cleanup = () => {
      stdin.removeListener("data", onData);
      stdin.setRawMode?.(wasRaw);
      if (shouldPauseOnCleanup) {
        stdin.pause();
      }
    };

    const timeout = setTimeout(() => {
      if (!resolved) {
        resolved = true;
        cleanup();
        resolve(null);
      }
    }, timeoutMs);

    function onData(chunk: Buffer) {
      buffer += chunk.toString();
      const match = buffer.match(OSC11_RESPONSE);
      if (match) {
        clearTimeout(timeout);
        resolved = true;
        cleanup();

        const r = normalizeChannel(match[1]);
        const g = normalizeChannel(match[2]);
        const b = normalizeChannel(match[3]);

        resolve(relativeLuminance(r, g, b) < 0.5);
      }
    }

    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.on("data", onData);
    stdout.write(OSC11_QUERY);
  });
}
