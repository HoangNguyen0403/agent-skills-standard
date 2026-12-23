import { RetrospectiveError } from "./errors";
import {
  identifyProject,
  isSameFolder,
  readFolderIdentity,
} from "./project-identity";
import type { FolderIdentity, ProjectIdentity } from "./project-identity";
import type { TextChoice } from "./consent";
import type { SessionOrigin } from "./session-origin";

export type TextRefusal =
  | "text-off"
  | "started-earlier"
  | "project-unknown"
  | "another-project"
  | "folder-changed"
  | "moved";
export type SessionTextRule = {
  readonly text: "allowed" | TextRefusal;
  /** Choice applied, or null if absent or a refusal was propagated. */
  readonly choice: TextChoice | null;
};

function denied(text: TextRefusal, choice: TextChoice | null): SessionTextRule {
  return { text, choice };
}

function choiceFor(
  project: ProjectIdentity,
  choices: readonly TextChoice[],
): TextChoice | null {
  return choices.find((choice) => choice.projectId === project.id) ?? null;
}

function startedAfter(origin: SessionOrigin, time: number | null): boolean {
  return origin.startedMs !== null && time !== null && origin.startedMs > time;
}

function aborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new RetrospectiveError(
      "ABORTED",
      "Question text rule evaluation was aborted",
    );
  }
}

async function identifyProjectFor(
  folder: string,
  signal: AbortSignal,
): Promise<ProjectIdentity | null> {
  aborted(signal);
  const project = await identifyProject(folder, signal);
  aborted(signal);
  return project;
}

/** Ordered text-rule points; the first failure is the reason. */
function firstRefusal(
  session: SessionOrigin,
  project: ProjectIdentity,
  choice: TextChoice | null,
  inStartFolder: boolean,
): TextRefusal | null {
  if (choice?.text !== "on") return "text-off";
  if (session.moved) return "moved";
  if (!inStartFolder || !startedAfter(session, project.createdMs))
    return "folder-changed";
  // An invalid onSince parses to NaN; no start time is later than NaN.
  const onSince = choice.onSince === null ? null : Date.parse(choice.onSince);
  return startedAfter(session, onSince) ? null : "started-earlier";
}

export async function decideQuestionText(
  input: {
    /** Index 0 is the main session; the rest are helpers. */
    sessions: readonly SessionOrigin[];
    choices: readonly TextChoice[];
    startFolder: FolderIdentity | null;
  },
  signal: AbortSignal,
): Promise<SessionTextRule[]> {
  const [main, ...helpers] = input.sessions;
  if (main === undefined) return [];
  /** The main session's reason also stands for every helper; Git was not asked about them. */
  const refuseAll = (
    text: TextRefusal,
    choice: TextChoice | null,
  ): SessionTextRule[] => [
    { text, choice },
    ...helpers.map(() => ({ text, choice: null })),
  ];

  aborted(signal);
  if (main.folder === null || main.startedMs === null) {
    return refuseAll("project-unknown", null);
  }
  const project = await identifyProjectFor(main.folder, signal);
  if (project === null) return refuseAll("project-unknown", null);
  const choice = choiceFor(project, input.choices);
  // Compare after Git identifies the project, against the same session folder.
  const inStartFolder = isSameFolder(
    await readFolderIdentity(main.folder),
    input.startFolder,
  );
  aborted(signal);
  const refusal = firstRefusal(main, project, choice, inStartFolder);
  if (refusal !== null) return refuseAll(refusal, choice);

  const projects = new Map<string, ProjectIdentity | null>([
    [main.folder, project],
  ]);
  const folders = [
    ...new Set(
      helpers.flatMap((session) =>
        session.folder !== null &&
        session.folder !== main.folder &&
        session.startedMs !== null
          ? [session.folder]
          : [],
      ),
    ),
  ];
  for (let offset = 0; offset < folders.length; offset += 4) {
    aborted(signal);
    const batch = folders.slice(offset, offset + 4);
    const found = await Promise.all(
      batch.map((folder) => identifyProjectFor(folder, signal)),
    );
    batch.forEach((folder, index) =>
      projects.set(folder, found[index] ?? null),
    );
  }

  const rules: SessionTextRule[] = [{ text: "allowed", choice }];
  for (const helper of helpers) {
    if (helper.folder === null || helper.startedMs === null) {
      rules.push(denied("project-unknown", null));
      continue;
    }
    const helperProject = projects.get(helper.folder) ?? null;
    if (helperProject === null) {
      rules.push(denied("project-unknown", null));
      continue;
    }
    const helperChoice = choiceFor(helperProject, input.choices);
    if (helperProject.id !== project.id) {
      rules.push(denied("another-project", helperChoice));
      continue;
    }
    const helperRefusal = firstRefusal(
      helper,
      helperProject,
      helperChoice,
      true,
    );
    rules.push(
      helperRefusal === null
        ? { text: "allowed", choice: helperChoice }
        : denied(helperRefusal, helperChoice),
    );
  }
  return rules;
}

export function rulesForChosenSessions(count: number): SessionTextRule[] {
  return Array.from({ length: count }, () => denied("project-unknown", null));
}
