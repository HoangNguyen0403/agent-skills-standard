import fs from 'fs-extra';
import path from 'path';
import {
  ManifestEntry,
  NativeMirrorRecord,
  Owner,
  sha256,
} from '../LockfileService';
import { BackupService, BackupSession } from './BackupService';
import { removeEmptyParents } from './fsUtil';
import { isOverriddenRel, toPosixRel } from './pathMatch';
import { assertNoSymlinksUnderRoot } from './safePath';
export interface WriteMeta {
  owner: Owner;
  source: string;
  agent: string;
  /**
   * Record this file in the additive `nativeMirrors` namespace instead of
   * `entries`. Mirrors live outside `entries` so a CLI released before the
   * feature still parses the v2 lock.
   */
  mirror?: boolean;
  /**
   * `false` forbids adopting an existing unowned file at this path. Native
   * mirrors use it so a user's own same-named skill folder is never claimed,
   * even during a v1-lock migration that adopts unknown files elsewhere.
   */
  adoptUnknown?: boolean;
}

export interface InstallWriter {
  write(
    absPath: string,
    content: string | Buffer,
    meta: WriteMeta,
  ): Promise<void>;
}

export class PassthroughWriter implements InstallWriter {
  constructor(private rootDir: string) {}

  async write(absPath: string, content: string | Buffer): Promise<void> {
    await assertNoSymlinksUnderRoot(this.rootDir, absPath);
    await fs.outputFile(absPath, content);
  }
}

export interface InstallPlan {
  added: string[];
  updated: string[];
  unchanged: string[];
  kept: string[]; // owned but edited by the user -> not overwritten
  unknown: string[]; // exists, not owned -> not overwritten
  pruned: string[]; // owned, unchanged, no longer desired -> deleted (backed up)
  keptOrphans: string[]; // owned, edited, no longer desired -> left in place, record dropped
  backupId: string | null;
}

export interface OwnershipWriterOptions {
  rootDir: string;
  previous: Record<string, ManifestEntry>;
  /** Ownership of host-native mirrors, stored outside `entries`. */
  previousMirrors?: Record<string, NativeMirrorRecord>;
  dryRun: boolean;
  force: Set<string>;
  adoptUnknown: boolean;
  overrides: string[];
  backups: BackupService;
  /** A non-owned file on a mirror path differs from the intended bytes. */
  onMirrorConflict?: (rel: string) => void;
}

export class OwnershipWriter implements InstallWriter {
  readonly plan: InstallPlan = {
    added: [],
    updated: [],
    unchanged: [],
    kept: [],
    unknown: [],
    pruned: [],
    keptOrphans: [],
    backupId: null,
  };
  private next: Record<string, ManifestEntry> = {};
  private nextMirrors: Record<string, NativeMirrorRecord> = {};
  private touched = new Set<string>();
  private session: BackupSession | null = null;

  constructor(private opts: OwnershipWriterOptions) {}

  async write(
    absPath: string,
    content: string | Buffer,
    meta: WriteMeta,
  ): Promise<void> {
    await assertNoSymlinksUnderRoot(this.opts.rootDir, absPath);
    const rel = toPosixRel(this.opts.rootDir, absPath);
    this.touched.add(rel);
    const incoming = sha256(content);
    const isMirror = meta.mirror === true;
    const prev = isMirror
      ? this.opts.previousMirrors?.[rel]
      : this.opts.previous[rel];
    // `meta` carries writer-only flags; only the lock fields are recorded.
    const record = () => {
      if (isMirror) {
        this.nextMirrors[rel] = {
          source: meta.source,
          agent: meta.agent,
          sha256: incoming,
        };
      } else {
        this.next[rel] = {
          owner: meta.owner,
          source: meta.source,
          agent: meta.agent,
          sha256: incoming,
        };
      }
    };

    if (!(await fs.pathExists(absPath))) {
      await this.put(absPath, content);
      this.plan.added.push(rel);
      record();
      return;
    }
    const current = sha256(await fs.readFile(absPath));
    if (current === incoming) {
      // Byte-identical content is adopted even without a record: an older CLI
      // preserves the namespace but never writes these files.
      this.plan.unchanged.push(rel);
      record();
      return;
    }
    if (prev && current === prev.sha256) {
      await this.put(absPath, content);
      this.plan.updated.push(rel);
      record();
      return;
    }
    if (this.opts.force.has(rel)) {
      await this.backup(rel);
      await this.put(absPath, content);
      this.plan.updated.push(rel);
      record();
      return;
    }
    if (prev) {
      this.plan.kept.push(rel);
      if (isMirror) this.nextMirrors[rel] = prev as NativeMirrorRecord;
      else this.next[rel] = prev as ManifestEntry;
      return;
    }
    if (this.opts.adoptUnknown && meta.adoptUnknown !== false) {
      await this.put(absPath, content);
      this.plan.updated.push(rel);
      record();
      return;
    }
    this.plan.unknown.push(rel);
    if (isMirror) this.opts.onMirrorConflict?.(rel);
  }

  async finalize(
    shouldPrune: (rel: string, entry: ManifestEntry) => boolean,
    afterPrune?: () => Promise<void>,
    shouldPruneMirror?: (rel: string, record: NativeMirrorRecord) => boolean,
  ) {
    for (const rel of Object.keys(this.opts.previous).sort()) {
      if (this.touched.has(rel)) continue;
      const prev = this.opts.previous[rel];
      if (
        isOverriddenRel(rel, this.opts.overrides) ||
        !shouldPrune(rel, prev)
      ) {
        this.next[rel] = prev;
        continue;
      }
      await this.pruneOwned(rel, prev.sha256);
    }
    for (const rel of Object.keys(this.opts.previousMirrors ?? {}).sort()) {
      if (this.touched.has(rel)) continue;
      const prev = this.opts.previousMirrors![rel];
      // No predicate means mirrors are not managed by this run: keep them.
      if (
        isOverriddenRel(rel, this.opts.overrides) ||
        !(shouldPruneMirror?.(rel, prev) ?? false)
      ) {
        this.nextMirrors[rel] = prev;
        continue;
      }
      await this.pruneOwned(rel, prev.sha256);
    }
    await afterPrune?.();

    if (this.session) this.plan.backupId = await this.session.commit();
    const entries = Object.fromEntries(
      Object.keys(this.next)
        .sort()
        .map((k) => [k, this.next[k]]),
    );
    const nativeMirrors = Object.fromEntries(
      Object.keys(this.nextMirrors)
        .sort()
        .map((k) => [k, this.nextMirrors[k]]),
    );
    return { plan: this.plan, entries, nativeMirrors };
  }

  /** Removes one owned, unchanged, no-longer-desired file (or keeps a record). */
  private async pruneOwned(rel: string, expectedSha: string): Promise<void> {
    const abs = path.join(this.opts.rootDir, rel);
    await assertNoSymlinksUnderRoot(this.opts.rootDir, abs);
    if (!(await fs.pathExists(abs))) return;
    if (sha256(await fs.readFile(abs)) !== expectedSha) {
      this.plan.keptOrphans.push(rel);
      return;
    }
    if (!this.opts.dryRun) {
      await this.backup(rel);
      await fs.remove(abs);
      await removeEmptyParents(this.opts.rootDir, path.dirname(abs));
    }
    this.plan.pruned.push(rel);
  }

  private async put(absPath: string, content: string | Buffer): Promise<void> {
    if (!this.opts.dryRun) await fs.outputFile(absPath, content);
  }

  private async backup(rel: string): Promise<void> {
    if (this.opts.dryRun) return;
    this.session ??= await this.opts.backups.begin(this.opts.rootDir, 'sync');
    await this.session.add(rel);
  }
}
