import { close as closeDescriptor, read as readDescriptor } from "node:fs";
import { promisify } from "node:util";
import type {
  NativeDirectory,
  NativeIngressApi,
} from "../retrospective/native-ingress";

const readFd = promisify(readDescriptor);
const closeFd = promisify(closeDescriptor);

export type NativeFileRead =
  | { readonly state: "read"; readonly bytes: Buffer }
  | { readonly state: "missing" }
  | { readonly state: "unsafe" };

export function nativeErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return null;
  }
  return typeof error.code === "string" ? error.code : null;
}

/**
 * Read at most `maxBytes` from a descriptor this module owns, then close it.
 * A read error or an exceeded bound reports null; the caller treats both as
 * unsafe and falls back.
 */
async function readAndCloseDescriptor(
  fd: number,
  maxBytes: number,
): Promise<Buffer | null> {
  const buffer = Buffer.allocUnsafe(maxBytes + 1);
  let total = 0;
  try {
    while (total < buffer.length) {
      const { bytesRead } = await readFd(
        fd,
        buffer,
        total,
        buffer.length - total,
        total,
      );
      if (bytesRead === 0) break;
      total += bytesRead;
    }
  } catch {
    return null;
  } finally {
    await closeFd(fd).catch(() => undefined);
  }
  if (total > maxBytes) return null;
  return Buffer.from(buffer.subarray(0, total));
}

/**
 * Open one child through the native no-follow capability and read at most
 * `maxBytes` from the regular descriptor it returns. The descriptor is always
 * closed here. Only a confirmed absence is `missing`; every other outcome is
 * `unsafe`, so callers keep their conservative behavior instead of guessing.
 */
export async function readNativeChildFile(
  api: NativeIngressApi,
  directory: NativeDirectory,
  component: string,
  maxBytes: number,
): Promise<NativeFileRead> {
  let fd: number;
  try {
    fd = await api.openRegularFile(directory, component);
  } catch (error) {
    return nativeErrorCode(error) === "NATIVE_NOT_FOUND"
      ? { state: "missing" }
      : { state: "unsafe" };
  }
  const bytes = await readAndCloseDescriptor(fd, maxBytes);
  return bytes === null ? { state: "unsafe" } : { state: "read", bytes };
}
