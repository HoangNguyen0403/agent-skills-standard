import path from "path";
import {
  CHANGE_STREAMS,
  collectChangeNotes,
  type ChangeStream,
  writeCollectedChanges,
} from "./changes";

const ROOT_DIR = path.resolve(__dirname, "../..");
const CHANGES_DIR = path.join(ROOT_DIR, "changes");

function isStream(value: string | undefined): value is ChangeStream {
  return (
    typeof value === "string" && CHANGE_STREAMS.includes(value as ChangeStream)
  );
}

async function check(): Promise<void> {
  try {
    const notes = await collectChangeNotes(CHANGES_DIR);
    console.log(
      `Checked ${notes.length} change note${notes.length === 1 ? "" : "s"}.`,
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

async function collect(args: readonly string[]): Promise<void> {
  let stream: string | undefined;
  let heading: string | undefined;
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--stream") stream = args[++index];
    else if (args[index] === "--heading") heading = args[++index];
    else throw new Error(`Unknown argument: ${args[index]}`);
  }
  if (!isStream(stream))
    throw new Error(`Unknown or missing stream: ${String(stream)}`);
  if (!heading) throw new Error("Missing --heading");
  const count = await writeCollectedChanges(
    CHANGES_DIR,
    path.join(ROOT_DIR, "CHANGELOG.md"),
    stream,
    heading,
  );
  if (count === 0) {
    console.log(`No notes for ${stream}; nothing changed.`);
  } else {
    console.log(
      `Collected ${count} note${count === 1 ? "" : "s"} under ${heading}.`,
    );
  }
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command === "check") await check();
  else if (command === "collect") await collect(args);
  else throw new Error("Expected check or collect");
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
