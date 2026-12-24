import fs from "fs-extra";
import type { Dirent } from "node:fs";
import path from "path";
import yaml from "js-yaml";
import { insertChangelogEntry, updateChangelog } from "../release-utils";

export const CHANGE_STREAMS = [
  "cli",
  "mcp",
  "server",
  "website",
  "skills",
  "tooling",
] as const;
export const CHANGE_TYPES = [
  "added",
  "changed",
  "fixed",
  "removed",
  "security",
] as const;

export type ChangeStream = (typeof CHANGE_STREAMS)[number];
export type ChangeType = (typeof CHANGE_TYPES)[number];

export interface ChangeNote {
  fileName: string;
  stream: ChangeStream;
  type: ChangeType;
  body: string;
}

export interface ReleaseChangeNotes {
  stream: ChangeStream;
  notes: string;
  files: string[];
}

const TYPE_HEADINGS: Record<ChangeType, string> = {
  added: "### Added",
  changed: "### Changed",
  fixed: "### Fixed",
  removed: "### Removed",
  security: "### Security",
};
const STREAM_CATEGORIES: Record<ChangeStream, string> = {
  cli: "CLI Tool",
  mcp: "MCP Server",
  server: "Feedback Server",
  website: "Website",
  skills: "Skill & Workflow Packs",
  tooling: "Tooling",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseChangeNote(fileName: string, content: string): ChangeNote {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(content);
  if (!match)
    throw new Error(
      `${fileName}: expected YAML front matter followed by a body`,
    );
  let metadata: unknown;
  try {
    metadata = yaml.load(match[1]);
  } catch (error) {
    throw new Error(`${fileName}: invalid front matter: ${String(error)}`);
  }
  if (!isRecord(metadata))
    throw new Error(`${fileName}: front matter must contain stream and type`);
  const keys = Object.keys(metadata).sort();
  if (keys.join(",") !== "stream,type") {
    throw new Error(
      `${fileName}: front matter must contain exactly stream and type`,
    );
  }
  if (
    typeof metadata.stream !== "string" ||
    !CHANGE_STREAMS.includes(metadata.stream as ChangeStream)
  ) {
    throw new Error(`${fileName}: unknown stream ${String(metadata.stream)}`);
  }
  if (
    typeof metadata.type !== "string" ||
    !CHANGE_TYPES.includes(metadata.type as ChangeType)
  ) {
    throw new Error(`${fileName}: unknown type ${String(metadata.type)}`);
  }
  const body = match[2].trim();
  if (!body) throw new Error(`${fileName}: body must not be empty`);
  return {
    fileName,
    stream: metadata.stream as ChangeStream,
    type: metadata.type as ChangeType,
    body,
  };
}

export async function collectChangeNotes(
  changesDir: string,
  stream?: ChangeStream,
): Promise<ChangeNote[]> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(changesDir, { withFileTypes: true });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return [];
    }
    throw error;
  }
  const errors: string[] = [];
  const notes: ChangeNote[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "README.md") continue;
    if (entry.isDirectory()) {
      errors.push(
        `${entry.name}: nested directories are not allowed in changes/`,
      );
      continue;
    }
    if (!entry.isFile() || !entry.name.endsWith(".md")) {
      errors.push(
        `${entry.name}: change notes must be Markdown files directly in changes/`,
      );
      continue;
    }
    try {
      const parsed = parseChangeNote(
        entry.name,
        await fs.readFile(path.join(changesDir, entry.name), "utf8"),
      );
      notes.push(parsed);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (errors.length) throw new Error(errors.join("\n"));
  return notes.filter((note) => stream === undefined || note.stream === stream);
}

export function renderChangeNotes(notes: readonly ChangeNote[]): string {
  const sections: string[] = [];
  for (const type of CHANGE_TYPES) {
    const items = notes
      .filter((note) => note.type === type)
      .sort((a, b) => a.fileName.localeCompare(b.fileName));
    if (!items.length) continue;
    const bullets = items.map(({ body }) => {
      const lines = body.split("\n");
      if (lines[0].startsWith("- ")) {
        return lines.map((line) => (line.trim() ? line : "")).join("\n");
      }
      return `- ${lines[0]}${lines
        .slice(1)
        .map((line) => (line.trim() ? `\n  ${line}` : "\n"))
        .join("")}`;
    });
    sections.push(`${TYPE_HEADINGS[type]}\n${bullets.join("\n")}`);
  }
  return sections.join("\n\n");
}

export async function loadReleaseChangeNotes(
  rootDir: string,
  stream: ChangeStream,
): Promise<ReleaseChangeNotes> {
  const allNotes = await collectChangeNotes(path.join(rootDir, "changes"));
  const selected = allNotes.filter((note) => note.stream === stream);
  return {
    stream,
    notes: renderChangeNotes(selected),
    files: selected.map((note) => path.join("changes", note.fileName)),
  };
}

export async function writeCollectedChanges(
  changesDir: string,
  changelogPath: string,
  stream: ChangeStream,
  heading: string,
): Promise<number> {
  if (!heading.startsWith("[")) throw new Error("heading must start with [");
  const notes = await collectChangeNotes(changesDir, stream);
  const rendered = renderChangeNotes(notes);
  if (!rendered) return 0;
  const entry = `## ${heading}\n\n**Category**: ${STREAM_CATEGORIES[stream]}\n\n${rendered}\n\n`;
  await insertChangelogEntry(changelogPath, entry);
  const changelog = await fs.readFile(changelogPath, "utf8");
  if (!changelog.includes(entry)) {
    throw new Error(
      `CHANGELOG.md does not contain the written entry ${heading}`,
    );
  }
  await Promise.all(
    notes.map((note) => fs.remove(path.join(changesDir, note.fileName))),
  );
  return notes.length;
}

export async function writeReleaseChangeNotes(
  rootDir: string,
  changelogPath: string,
  tagName: string,
  category: string,
  notes: string,
  changeNotes: ReleaseChangeNotes,
): Promise<void> {
  if (changeNotes.files.length > 0 && !notes.trim()) return;
  if (changeNotes.files.length > 0) {
    const current = await loadReleaseChangeNotes(rootDir, changeNotes.stream);
    const currentFiles = [...current.files].sort();
    const loadedFiles = [...changeNotes.files].sort();
    if (
      current.notes !== changeNotes.notes ||
      currentFiles.length !== loadedFiles.length ||
      currentFiles.some((file, index) => file !== loadedFiles[index])
    ) {
      throw new Error(
        "A note in changes/ was added or edited after this release started. CHANGELOG.md is unchanged; undo the version change and start the release again.",
      );
    }
  }
  const entry = await updateChangelog(changelogPath, tagName, category, notes);
  if (changeNotes.files.length === 0) return;
  const changelog = await fs.readFile(changelogPath, "utf8");
  if (!changelog.includes(entry)) {
    throw new Error(
      `CHANGELOG.md does not contain the written entry ${tagName}`,
    );
  }
  await Promise.all(
    changeNotes.files.map((file) => fs.remove(path.join(rootDir, file))),
  );
}
