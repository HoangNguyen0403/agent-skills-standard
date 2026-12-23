import { consentLockPath } from "./consent";

const CONSENT_CHANGED_MESSAGE =
  "Nothing was stored: the retrospective settings changed while the report was being prepared. Please prepare it again.";
const RUN_ACTIVE_MESSAGE =
  "Nothing was stored: an earlier preparation of this session was not finished. If no AGS process is preparing it now, it was interrupted. Please try again later.";

function busyMessage(consentPath?: string): string {
  return `another AGS process is using the retrospective settings. Please try again. If this stays so after all AGS processes have stopped, the user can delete this file: ${consentLockPath(consentPath)}`;
}

/** Plain-language messages for a preparation or index that did not store anything. */
export function preparationRunMessage(
  code: string | undefined,
  consentPath?: string,
): string | null {
  switch (code) {
    case "CONSENT_CHANGED":
      return CONSENT_CHANGED_MESSAGE;
    case "CONSENT_BUSY":
      return `Nothing was stored: ${busyMessage(consentPath)}`;
    case "RUN_ACTIVE":
      return RUN_ACTIVE_MESSAGE;
    case "CHILD_SESSION":
      return "This session came from another one: a worker or a fork. Prepare the session it came from.";
    case "UNAVAILABLE_SESSION":
      return 'AGS cannot read this file. It must be an OMP session file of at most 32 MiB, inside a folder that you allowed with "enable".';
    case "AMBIGUOUS_SESSION":
      return "More than one session fits this file, so AGS did not choose one.";
    case "SOURCE_CHANGED":
      return "The file changed while AGS was working. Please try again.";
    default:
      return null;
  }
}

/** Plain-language refusal for commands that change consent settings. */
export function consentCommandMessage(
  code: string,
  consentPath?: string,
): string | null {
  return code === "CONSENT_BUSY"
    ? `Nothing changed: ${busyMessage(consentPath)}`
    : null;
}
