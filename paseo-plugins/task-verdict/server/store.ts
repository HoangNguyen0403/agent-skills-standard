import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  deriveChatState,
  parseVerdictLine,
  type ChatVerdictState,
  type VerdictChangeRecord,
  type VerdictReasonRecord,
  type VerdictRecord,
  type VerdictRecordLine,
  type VerdictValue,
} from "../shared/verdicts";

export type SaveVerdictMode = "new" | "correct";

export interface SaveVerdictInput {
  readonly agentId: string;
  readonly workspaceId: string;
  readonly value: VerdictValue;
  readonly mode?: SaveVerdictMode;
  readonly expectedLatestLineId: string | null;
  readonly now?: Date;
}

export type SaveVerdictResult =
  | {
      readonly ok: true;
      readonly verdictId: string;
      readonly state: ChatVerdictState;
    }
  | {
      readonly ok: false;
      readonly reason: "stale" | "mode_required" | "invalid_mode";
      readonly state: ChatVerdictState;
    };

export interface AddReasonInput {
  readonly agentId: string;
  readonly verdictId: string;
  readonly reason: string;
  readonly now?: Date;
}

export type AddReasonResult =
  | {
      readonly ok: true;
      readonly state: ChatVerdictState;
    }
  | {
      readonly ok: false;
      readonly reason: "empty_reason" | "verdict_not_found";
      readonly state: ChatVerdictState;
    };

/**
 * Append-only JSONL verdict store with owner-only permissions and serialized writes.
 */
export class VerdictStore {
  private readonly filePath: string;
  private writeQueue: Promise<void> = Promise.resolve();

  public constructor(filePath: string) {
    this.filePath = filePath;
  }

  public async getChatState(agentId: string): Promise<ChatVerdictState> {
    const records = await this.readRecords();
    return deriveChatState(records, agentId);
  }

  public saveVerdict(input: SaveVerdictInput): Promise<SaveVerdictResult> {
    return this.enqueue(async () => {
      const records = await this.readRecords();
      const state = deriveChatState(records, input.agentId);

      if (state.latestLineId !== input.expectedLatestLineId) {
        return { ok: false, reason: "stale", state };
      }

      const at = (input.now ?? new Date()).toISOString();

      if (state.lastVerdict === null) {
        if (input.mode === "correct") {
          return { ok: false, reason: "invalid_mode", state };
        }
        const record: VerdictRecord = {
          v: 1,
          id: randomUUID(),
          at,
          value: input.value,
          agentId: input.agentId,
          workspaceId: input.workspaceId,
        };
        await this.appendRecord(record);
        const updated = deriveChatState([...records, record], input.agentId);
        return { ok: true, verdictId: record.id, state: updated };
      }

      if (input.mode !== "new" && input.mode !== "correct") {
        return { ok: false, reason: "mode_required", state };
      }

      if (input.mode === "new") {
        const record: VerdictRecord = {
          v: 1,
          id: randomUUID(),
          at,
          value: input.value,
          agentId: input.agentId,
          workspaceId: input.workspaceId,
        };
        await this.appendRecord(record);
        const updated = deriveChatState([...records, record], input.agentId);
        return { ok: true, verdictId: record.id, state: updated };
      }

      const change: VerdictChangeRecord = {
        v: 1,
        id: randomUUID(),
        at,
        target: state.lastVerdict.id,
        value: input.value,
      };
      await this.appendRecord(change);
      const updated = deriveChatState([...records, change], input.agentId);
      return { ok: true, verdictId: state.lastVerdict.id, state: updated };
    });
  }

  public addReason(input: AddReasonInput): Promise<AddReasonResult> {
    return this.enqueue(async () => {
      const records = await this.readRecords();
      const state = deriveChatState(records, input.agentId);
      const trimmed = input.reason.trim();

      if (!trimmed) {
        return { ok: false, reason: "empty_reason", state };
      }

      const targetExists = state.verdicts.some((v) => v.id === input.verdictId);
      if (!targetExists) {
        return { ok: false, reason: "verdict_not_found", state };
      }

      const reasonRecord: VerdictReasonRecord = {
        v: 1,
        id: randomUUID(),
        at: (input.now ?? new Date()).toISOString(),
        target: input.verdictId,
        reason: trimmed,
      };
      await this.appendRecord(reasonRecord);
      const updated = deriveChatState(
        [...records, reasonRecord],
        input.agentId,
      );
      return { ok: true, state: updated };
    });
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.then(task, task);
    this.writeQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async readRecords(): Promise<VerdictRecordLine[]> {
    let raw: string;
    try {
      raw = await fs.promises.readFile(this.filePath, "utf8");
    } catch (error: unknown) {
      if (isEnoent(error)) return [];
      throw error;
    }

    const records: VerdictRecordLine[] = [];
    for (const line of raw.split("\n")) {
      const parsed = parseVerdictLine(line);
      if (parsed) {
        records.push(parsed);
      }
    }
    return records;
  }

  private async appendRecord(record: VerdictRecordLine): Promise<void> {
    await fs.promises.mkdir(path.dirname(this.filePath), {
      recursive: true,
      mode: 0o700,
    });

    let prefix = "";
    try {
      const stat = await fs.promises.stat(this.filePath);
      if (stat.size > 0) {
        const handle = await fs.promises.open(this.filePath, "r");
        try {
          const buf = Buffer.alloc(1);
          await handle.read(buf, 0, 1, stat.size - 1);
          if (buf[0] !== 0x0a) {
            prefix = "\n";
          }
        } finally {
          await handle.close();
        }
      }
    } catch (error: unknown) {
      if (!isEnoent(error)) throw error;
    }

    const line = `${prefix}${JSON.stringify(record)}\n`;
    const handle = await fs.promises.open(this.filePath, "a", 0o600);
    try {
      await handle.writeFile(line, "utf8");
      await fs.promises.chmod(this.filePath, 0o600);
    } finally {
      await handle.close();
    }
  }
}

function isEnoent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "ENOENT"
  );
}
