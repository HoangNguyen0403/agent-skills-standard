import { toEpochMillis } from "./row-time";

export type SessionOrigin = {
  readonly folder: string | null;
  readonly startedMs: number | null;
  readonly moved: boolean;
};

export function sessionOriginOf(row: Record<string, unknown>): SessionOrigin {
  return {
    folder: typeof row.cwd === "string" && row.cwd.length > 0 ? row.cwd : null,
    startedMs: toEpochMillis(row.timestamp),
    moved:
      row.previousSessionFiles !== undefined &&
      (!Array.isArray(row.previousSessionFiles) ||
        row.previousSessionFiles.length > 0),
  };
}

export function isSameOrigin(
  left: SessionOrigin,
  right: SessionOrigin,
): boolean {
  return (
    left.folder === right.folder &&
    left.startedMs === right.startedMs &&
    left.moved === right.moved
  );
}
