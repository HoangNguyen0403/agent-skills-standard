import {
  GithubRequestError,
  ReleaseManifest,
} from '../../../services/GithubService';
import { GitHubTreeItem } from '../../../models/types';
import { sha256 } from '../../../services/LockfileService';

/**
 * Deterministic registry double. Trees are derived from published files, so
 * trees and content cannot drift; every ref resolves to a real commit; release
 * manifests are keyed by tag and record which tags consumers actually fetched.
 */
export class FakeRegistryTransport {
  readonly refs = new Map<string, string>();
  readonly snapshots = new Map<string, Map<string, string>>();
  readonly manifests = new Map<string, ReleaseManifest>();
  readonly manifestTags: string[] = [];
  metadata = '{}';
  rateLimitFailure: GithubRequestError | null = null;
  /** Test seam: runs after a tree is served, e.g. to simulate a concurrent edit. */
  onGetRepoTree?: () => void | Promise<void>;
  private readonly faults = new Map<string, GithubRequestError>();

  failOn(method: string, error: GithubRequestError): void {
    this.faults.set(method, error);
    if (error.kind === 'rate-limited') this.rateLimitFailure = error;
  }

  clearFaults(): void {
    this.faults.clear();
    this.rateLimitFailure = null;
  }

  private maybeFail(method: string): void {
    const fault = this.faults.get(method);
    if (fault) throw fault;
  }

  publish(ref: string, commit: string, files: Record<string, string>): void {
    this.refs.set(ref, commit);
    const snapshot = this.snapshots.get(commit) ?? new Map<string, string>();
    for (const [filePath, content] of Object.entries(files)) {
      snapshot.set(filePath, content);
    }
    this.snapshots.set(commit, snapshot);
  }

  publishManifest(ref: string, commit: string): void {
    const files = this.snapshots.get(commit) ?? new Map<string, string>();
    const digests: Record<string, string> = {};
    for (const [filePath, content] of files) {
      digests[filePath] = sha256(content);
    }
    this.manifests.set(ref, {
      schema_version: 1,
      tag: ref,
      commit,
      files: digests,
    });
  }

  private filesAt(ref: string): Map<string, string> | undefined {
    return this.snapshots.get(this.refs.get(ref) ?? ref);
  }

  async getRepoTree(
    _owner: string,
    _repo: string,
    ref: string,
  ): Promise<{
    sha: string;
    url: string;
    tree: GitHubTreeItem[];
    truncated: boolean;
  } | null> {
    this.maybeFail('getRepoTree');
    const files = this.filesAt(ref);
    if (!files) return null;
    if (this.onGetRepoTree) await this.onGetRepoTree();
    const items = new Map<string, GitHubTreeItem>();
    for (const [filePath, content] of files) {
      const segments = filePath.split('/');
      for (let depth = 1; depth < segments.length; depth += 1) {
        const dir = segments.slice(0, depth).join('/');
        if (!items.has(dir)) {
          items.set(dir, {
            path: dir,
            type: 'tree',
            sha: sha256(dir).slice(0, 40),
            url: `fake://${dir}`,
          });
        }
      }
      items.set(filePath, {
        path: filePath,
        type: 'blob',
        sha: sha256(content).slice(0, 40),
        url: `fake://${filePath}`,
      });
    }
    return {
      sha: sha256(ref).slice(0, 40),
      url: `fake://${ref}`,
      tree: [...items.values()],
      truncated: false,
    };
  }

  async resolveCommit(
    _owner: string,
    _repo: string,
    ref: string,
  ): Promise<string | null> {
    this.maybeFail('resolveCommit');
    if (this.refs.has(ref)) return this.refs.get(ref)!;
    return /^[0-9a-f]{40}$/.test(ref) ? ref : null;
  }

  async getRawFile(
    _owner: string,
    _repo: string,
    ref: string,
    filePath: string,
  ): Promise<string | null> {
    if (filePath === 'skills/metadata.json') return this.metadata;
    return this.filesAt(ref)?.get(filePath) ?? null;
  }

  async getRepoInfo(): Promise<{ default_branch: string }> {
    return { default_branch: 'trunk' };
  }

  async getReleaseManifest(
    _owner: string,
    _repo: string,
    tag: string,
  ): Promise<ReleaseManifest | null> {
    this.maybeFail('getReleaseManifest');
    this.manifestTags.push(tag);
    return this.manifests.get(tag) ?? null;
  }

  async downloadFilesConcurrent(
    tasks: Array<{ ref: string; path: string }>,
  ): Promise<{
    ok: Array<{ path: string; content: string }>;
    failed: Array<{ path: string; reason: string }>;
  }> {
    const ok: Array<{ path: string; content: string }> = [];
    const failed: Array<{ path: string; reason: string }> = [];
    for (const task of tasks) {
      const content = this.filesAt(task.ref)?.get(task.path);
      if (content === undefined) {
        failed.push({ path: task.path, reason: 'not found' });
        continue;
      }
      ok.push({ path: task.path, content });
    }
    return { ok, failed };
  }

  async downloadFilesConcurrentBytes(
    tasks: Array<{ ref: string; path: string }>,
  ): Promise<{
    ok: Array<{ path: string; content: Buffer }>;
    failed: Array<{ path: string; reason: string }>;
  }> {
    const ok: Array<{ path: string; content: Buffer }> = [];
    const failed: Array<{ path: string; reason: string }> = [];
    for (const task of tasks) {
      const content = this.filesAt(task.ref)?.get(task.path);
      if (content === undefined) {
        failed.push({ path: task.path, reason: 'not found' });
        continue;
      }
      ok.push({ path: task.path, content: Buffer.from(content) });
    }
    return { ok, failed };
  }
}
