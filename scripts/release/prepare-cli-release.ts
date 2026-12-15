import { updateCLIVersion } from "../release-utils";
import {
  type HookSyncResult,
  syncGeneratedHooks,
} from "./sync-generated-hooks";

/**
 * Prepares the local state for a CLI release without publishing anything:
 * version surfaces plus the tracked hook copies whose embedded version marker
 * would otherwise stay on the previous release.
 *
 * Release effects (build, commit, tag, push) stay in scripts/release-cli.ts.
 */
export async function prepareCliReleaseVersion(
  rootDir: string,
  version: string,
  opts: { template?: string; revision?: string } = {},
): Promise<HookSyncResult> {
  await updateCLIVersion(rootDir, version);
  // syncGeneratedHooks loads the canonical template and revision when they
  // are not injected; loading it here would bypass the revision plumbing.
  return syncGeneratedHooks({ rootDir, version, ...opts });
}
