import fetch from 'cross-fetch';
import { PassThrough } from 'node:stream';
import {
  setImmediate as tick,
  setTimeout as delay,
} from 'node:timers/promises';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GithubService, IntegrityError } from '../GithubService';
import { GithubRequestError } from '../github/GithubRequestError';

vi.mock('cross-fetch', () => ({
  default: vi.fn(),
}));

/**
 * Runs the operation under fake timers and fires every pending retry, so tests
 * exercise the backoff without sleeping.
 */
async function withRetryTimers<T>(operation: () => Promise<T>): Promise<T> {
  vi.useFakeTimers();
  try {
    const pending = operation();
    const settled = pending.then(
      (value) => ({ ok: true as const, value }),
      (error: unknown) => ({ ok: false as const, error }),
    );
    await vi.runAllTimersAsync();
    const outcome = await settled;
    if (outcome.ok) return outcome.value;
    throw outcome.error;
  } finally {
    vi.useRealTimers();
  }
}

describe('GithubService', () => {
  let githubService: GithubService;

  beforeEach(() => {
    vi.clearAllMocks();
    githubService = new GithubService('mock-token');
  });

  describe('headers', () => {
    it('should generate headers without token if none provided', async () => {
      const publicService = new GithubService();
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({}),
      } as Response);

      // Trigger headers via any public method
      await publicService.getRepoInfo('o', 'r');

      expect(fetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          headers: {
            Accept: 'application/vnd.github.v3+json',
          },
        }),
      );
    });
  });

  describe('getRepoTree', () => {
    it('should return tree data on success', async () => {
      const mockTree = { tree: [{ path: 'file.txt', type: 'blob' }] };
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockTree),
      } as Response);

      const result = await githubService.getRepoTree('owner', 'repo', 'main');
      expect(result).toEqual(mockTree);
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining('/repos/owner/repo/git/trees/main'),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'token mock-token',
          }),
        }),
      );
    });

    it('should return null on 404', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 404,
      } as Response);

      const result = await githubService.getRepoTree('owner', 'repo', 'main');
      expect(result).toBeNull();
    });

    it('should throw error on other API errors', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
      } as Response);

      // We need to silence the console.error for this test
      const consoleSpy = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      const result = await withRetryTimers(() =>
        githubService.getRepoTree('owner', 'repo', 'main'),
      );
      expect(result).toBeNull();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('GitHub API Error: 500'),
      );
      expect(fetch).toHaveBeenCalledTimes(6);
      consoleSpy.mockRestore();
    });
  });

  describe('getRawFile', () => {
    function mockOkResponse(content: string) {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        arrayBuffer: () => Promise.resolve(Buffer.from(content, 'utf8')),
      } as unknown as Response);
    }

    it('should return file content as text', async () => {
      mockOkResponse('hello world');

      const result = await githubService.getRawFile(
        'owner',
        'repo',
        'main',
        'file.txt',
      );
      expect(result).toBe('hello world');
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining(
          'raw.githubusercontent.com/owner/repo/main/file.txt',
        ),
        expect.objectContaining({ signal: expect.anything() }),
      );
    });

    // Test intent: binary package resources retain every downloaded byte;
    // decoding the raw response as UTF-8 would corrupt non-text resources.
    it('should return raw file bytes without UTF-8 decoding', async () => {
      const bytes = Buffer.from([0, 255, 17, 128]);
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        arrayBuffer: () => Promise.resolve(bytes),
      } as unknown as Response);

      const result = await githubService.getRawFileBytes(
        'owner',
        'repo',
        'main',
        'assets/payload.bin',
      );

      expect(result).toEqual(bytes);
    });

    it('should return null if file fetch is not ok', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
      } as Response);

      const result = await githubService.getRawFile(
        'owner',
        'repo',
        'main',
        'non-existent.txt',
      );
      expect(result).toBeNull();
    });

    it('should handle fetch errors gracefully', async () => {
      vi.mocked(fetch).mockRejectedValue(new Error('Network failure'));
      const consoleSpy = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});

      const result = await withRetryTimers(() =>
        githubService.getRawFile('owner', 'repo', 'main', 'file.txt'),
      );
      expect(result).toBeNull();
      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('Failed to fetch file'),
      );
      expect(fetch).toHaveBeenCalledTimes(6);
      consoleSpy.mockRestore();
    });

    it('should return content when the blob sha matches', async () => {
      mockOkResponse('hello world');
      // Precomputed: git hash-object for content "hello world"
      const result = await githubService.getRawFile(
        'owner',
        'repo',
        'main',
        'file.txt',
        { expectedSha: '95d09f2b10159347eece71399a7e2e907ea3df4f' },
      );
      expect(result).toBe('hello world');
    });

    it('should throw IntegrityError when the blob sha does not match', async () => {
      mockOkResponse('hello world');
      await expect(
        githubService.getRawFile('owner', 'repo', 'main', 'file.txt', {
          expectedSha: 'deadbeef00000000000000000000000000000000',
        }),
      ).rejects.toThrow(/blob sha mismatch/);
    });

    it('should throw IntegrityError when the file exceeds maxBytes', async () => {
      mockOkResponse('x'.repeat(100));
      await expect(
        githubService.getRawFile('owner', 'repo', 'main', 'file.txt', {
          maxBytes: 10,
        }),
      ).rejects.toThrow(/exceeds the 10-byte limit/);
    });
  });

  describe('getRepoInfo', () => {
    it('should return repo info on success', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ default_branch: 'develop' }),
      } as Response);

      const result = await githubService.getRepoInfo('owner', 'repo');
      expect(result?.default_branch).toBe('develop');
    });

    it('should return null if repo info fetch is not ok', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
      } as Response);

      const result = await githubService.getRepoInfo('owner', 'repo');
      expect(result).toBeNull();
    });

    it('should handle repo info fetch errors', async () => {
      vi.mocked(fetch).mockRejectedValue(new Error('API Down'));
      const consoleSpy = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});

      const result = await withRetryTimers(() =>
        githubService.getRepoInfo('owner', 'repo'),
      );
      expect(result).toBeNull();
      expect(fetch).toHaveBeenCalledTimes(6);
      consoleSpy.mockRestore();
    });
  });

  describe('getLatestReleaseTag', () => {
    it('should return tag name on success', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ tag_name: 'v1.0.0' }),
      } as Response);

      const tag = await githubService.getLatestReleaseTag('owner', 'repo');
      expect(tag).toBe('v1.0.0');
    });

    it('should return null if fetch fails', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
      } as Response);

      const tag = await githubService.getLatestReleaseTag('owner', 'repo');
      expect(tag).toBeNull();
    });

    it('should handle catch block in getLatestReleaseTag', async () => {
      process.env.DEBUG = 'true';
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.mocked(fetch).mockRejectedValue(new Error('API Error'));
      const tag = await withRetryTimers(() =>
        githubService.getLatestReleaseTag('o', 'r'),
      );
      expect(tag).toBeNull();
      expect(warnSpy).toHaveBeenCalled();
      expect(fetch).toHaveBeenCalledTimes(6);
      delete process.env.DEBUG;
    });
  });

  describe('getTagNames', () => {
    it('returns tag names without the refs/tags/ prefix', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve([
            { ref: 'refs/tags/golang-v1.3.14', node_id: 'a' },
            { ref: 'refs/tags/common-v2.10.4', node_id: 'b' },
          ]),
      } as Response);

      const tags = await githubService.getTagNames('owner', 'repo');

      expect(tags).toEqual(['golang-v1.3.14', 'common-v2.10.4']);
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining(
          'https://api.github.com/repos/owner/repo/git/matching-refs/tags/',
        ),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'token mock-token',
          }),
        }),
      );
    });

    it('shares one request between two callers', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([{ ref: 'refs/tags/common-v2.10.4' }]),
      } as Response);

      const [first, second] = await Promise.all([
        githubService.getTagNames('owner', 'repo'),
        githubService.getTagNames('owner', 'repo'),
      ]);

      expect(first).toEqual(['common-v2.10.4']);
      expect(second).toEqual(['common-v2.10.4']);
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('returns null when the repository has no readable tag list', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 404,
      } as Response);

      const tags = await githubService.getTagNames('owner', 'repo');

      expect(tags).toBeNull();
    });

    it('returns null when the connection fails', async () => {
      vi.mocked(fetch).mockRejectedValue(new Error('API Down'));

      const tags = await withRetryTimers(() =>
        githubService.getTagNames('owner', 'repo'),
      );

      expect(tags).toBeNull();
      expect(fetch).toHaveBeenCalledTimes(6);
    });

    it('throws the typed error for a rate limit', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 429,
        statusText: 'Too Many Requests',
        headers: new Headers({ 'retry-after': '60' }),
        text: () => Promise.resolve(''),
      } as unknown as Response);

      const failure = await githubService
        .getTagNames('owner', 'repo')
        .catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(GithubRequestError);
      expect((failure as GithubRequestError).kind).toBe('rate-limited');
    });
  });

  describe('downloadFilesConcurrent', () => {
    it('should hit concurrency limit', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        arrayBuffer: () => Promise.resolve(Buffer.from('ok', 'utf8')),
      } as unknown as Response);

      const tasks = Array(5).fill({
        owner: 'o',
        repo: 'r',
        ref: 'm',
        path: 'file',
      });
      const { ok } = await githubService.downloadFilesConcurrent(tasks, 2);
      expect(ok).toHaveLength(5);
    });
    it('should download multiple files concurrently', async () => {
      vi.mocked(fetch).mockImplementation((url: RequestInfo | URL) => {
        const content = url.toString().includes('file1')
          ? 'content1'
          : 'content2';
        return Promise.resolve({
          ok: true,
          arrayBuffer: () => Promise.resolve(Buffer.from(content, 'utf8')),
        } as unknown as Response);
      });

      const tasks = [
        { owner: 'o', repo: 'r', ref: 'm', path: 'file1' },
        { owner: 'o', repo: 'r', ref: 'm', path: 'file2' },
      ];

      const { ok, failed } = await githubService.downloadFilesConcurrent(tasks);
      expect(ok).toHaveLength(2);
      expect(failed).toHaveLength(0);
      expect(ok).toContainEqual({ path: 'file1', content: 'content1' });
      expect(ok).toContainEqual({ path: 'file2', content: 'content2' });
    });

    it('should collect partial failures instead of dropping them silently', async () => {
      vi.mocked(fetch).mockImplementation((url: RequestInfo | URL) => {
        if (url.toString().includes('fail')) {
          return Promise.resolve({ ok: false } as Response);
        }
        return Promise.resolve({
          ok: true,
          arrayBuffer: () => Promise.resolve(Buffer.from('ok', 'utf8')),
        } as unknown as Response);
      });

      const tasks = [
        { owner: 'o', repo: 'r', ref: 'm', path: 'ok-file' },
        { owner: 'o', repo: 'r', ref: 'm', path: 'fail-file' },
      ];

      const { ok, failed } = await githubService.downloadFilesConcurrent(tasks);
      expect(ok).toHaveLength(1);
      expect(ok[0].path).toBe('ok-file');
      expect(failed).toEqual([{ path: 'fail-file', reason: 'not found' }]);
    });

    it('rethrows an integrity failure only after a sibling body settles', async () => {
      const siblingBody = new PassThrough();
      const expectedError = new IntegrityError(
        'injected body integrity failure',
      );
      vi.mocked(fetch).mockImplementation((url: RequestInfo | URL) => {
        if (url.toString().includes('sibling')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            statusText: 'OK',
            headers: new Headers(),
            arrayBuffer: async () => {
              const chunks: Buffer[] = [];
              for await (const chunk of siblingBody) {
                chunks.push(Buffer.from(chunk));
              }
              return Buffer.concat(chunks);
            },
          } as unknown as Response);
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          statusText: 'OK',
          headers: new Headers(),
          arrayBuffer: async () => {
            throw expectedError;
          },
        } as unknown as Response);
      });

      const tasks = [
        { owner: 'o', repo: 'r', ref: 'm', path: 'tampered' },
        { owner: 'o', repo: 'r', ref: 'm', path: 'sibling' },
      ];

      let settled = false;
      const batch = githubService.downloadFilesConcurrent(tasks).then(
        (value) => {
          settled = true;
          return { kind: 'value' as const, value };
        },
        (error: unknown) => {
          settled = true;
          return { kind: 'error' as const, error };
        },
      );

      try {
        await tick();
        await tick();
        expect(settled).toBe(false);

        siblingBody.end('hello world');
        const outcome = await batch;

        expect(outcome.kind).toBe('error');
        if (outcome.kind !== 'error') throw new Error('expected rejection');
        expect(outcome.error).toBe(expectedError);
        expect(fetch).toHaveBeenCalledTimes(2);
      } finally {
        siblingBody.destroy();
        if (!settled) {
          const cleanupTimeout = new AbortController();
          await Promise.race([
            batch,
            delay(1000, undefined, { signal: cleanupTimeout.signal }),
          ]);
          cleanupTimeout.abort();
        }
      }
    });

    it('should handle empty task list', async () => {
      const { ok, failed } = await githubService.downloadFilesConcurrent([]);
      expect(ok).toEqual([]);
      expect(failed).toEqual([]);
    });

    it('should handle undefined task if shift returns nothing (line 104 coverage)', async () => {
      const { ok, failed } = await githubService.downloadFilesConcurrent(
        // @ts-expect-error - testing defensive logic
        [undefined],
      );
      expect(ok).toEqual([]);
      expect(failed).toEqual([]);
    });
  });

  describe('parseGitHubUrl', () => {
    it('should correctly parse valid GitHub URLs', () => {
      const result = GithubService.parseGitHubUrl(
        'https://github.com/HoangNguyen0403/agent-skills-standard',
      );
      expect(result).toEqual({
        owner: 'HoangNguyen0403',
        repo: 'agent-skills-standard',
      });
    });

    it('should handle .git suffix', () => {
      const result = GithubService.parseGitHubUrl(
        'https://github.com/owner/repo.git',
      );
      expect(result).toEqual({ owner: 'owner', repo: 'repo' });
    });

    it('should return null for invalid URLs', () => {
      expect(GithubService.parseGitHubUrl('invalid-url')).toBeNull();
      expect(
        GithubService.parseGitHubUrl('https://gitlab.com/owner/repo'),
      ).toBeNull();
    });

    it('should reject a URL that only contains "github.com/owner/repo" as a substring', () => {
      // Previously unanchored — this would have resolved to { owner: 'a', repo: 'b' }
      // and driven real requests to the actual github.com API, even though the
      // registry URL's real host is evil.com.
      expect(
        GithubService.parseGitHubUrl('https://evil.com/?x=github.com/a/b'),
      ).toBeNull();
      expect(
        GithubService.parseGitHubUrl(
          'https://not-github.com.evil.com/owner/repo',
        ),
      ).toBeNull();
    });
  });

  describe('resolveCommit', () => {
    it('calls commits endpoint with Accept: application/vnd.github.sha and returns trimmed 40-hex sha', async () => {
      const sha = 'a'.repeat(40);
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(`  ${sha}\n`),
      } as Response);

      const result = await githubService.resolveCommit(
        'owner',
        'repo',
        'v1.0.0',
      );
      expect(result).toBe(sha);
      expect(fetch).toHaveBeenCalledWith(
        'https://api.github.com/repos/owner/repo/commits/v1.0.0',
        expect.objectContaining({
          headers: expect.objectContaining({
            Accept: 'application/vnd.github.sha',
            Authorization: 'token mock-token',
          }),
        }),
      );
    });

    it('returns null on non-200, on non-sha body, and when fetch throws', async () => {
      vi.mocked(fetch).mockResolvedValueOnce({
        ok: false,
        status: 404,
      } as Response);
      expect(
        await githubService.resolveCommit('owner', 'repo', 'v1.0.0'),
      ).toBeNull();

      vi.mocked(fetch).mockResolvedValueOnce({
        ok: true,
        text: () => Promise.resolve('not-a-sha'),
      } as Response);
      expect(
        await githubService.resolveCommit('owner', 'repo', 'v1.0.0'),
      ).toBeNull();

      const callsBeforeFailure = vi.mocked(fetch).mock.calls.length;
      vi.mocked(fetch).mockRejectedValue(new Error('Network error'));
      expect(
        await withRetryTimers(() =>
          githubService.resolveCommit('owner', 'repo', 'v1.0.0'),
        ),
      ).toBeNull();
      expect(vi.mocked(fetch).mock.calls.length - callsBeforeFailure).toBe(6);
    });
  });

  describe('getReleaseManifest', () => {
    it('fetches release MANIFEST.json without auth headers and returns valid manifest', async () => {
      const manifest = {
        schema_version: 1,
        tag: 'workflows-v1.0.0',
        commit: 'a'.repeat(40),
        files: {
          '.agents/workflows/dev-fix.md': 'b'.repeat(64),
        },
      };
      vi.mocked(fetch).mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(manifest),
      } as Response);

      const result = await githubService.getReleaseManifest(
        'owner',
        'repo',
        'workflows-v1.0.0',
      );
      expect(result).toEqual(manifest);
      expect(fetch).toHaveBeenCalledWith(
        'https://github.com/owner/repo/releases/download/workflows-v1.0.0/MANIFEST.json',
        expect.objectContaining({ signal: expect.anything() }),
      );
    });

    it('returns null only for a genuine 404', async () => {
      vi.mocked(fetch).mockResolvedValueOnce({
        ok: false,
        status: 404,
      } as Response);
      expect(
        await githubService.getReleaseManifest('owner', 'repo', 'v1.0.0'),
      ).toBeNull();
    });

    it('throws on malformed JSON instead of silently skipping verification', async () => {
      vi.mocked(fetch).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.reject(new Error('Invalid JSON')),
      } as Response);
      await expect(
        githubService.getReleaseManifest('owner', 'repo', 'v1.0.0'),
      ).rejects.toBeInstanceOf(IntegrityError);
    });

    it('throws typed failures on non-404 HTTP failures and transport errors', async () => {
      vi.mocked(fetch).mockResolvedValue({
        ok: false,
        status: 500,
      } as Response);
      const httpFailure = await withRetryTimers(() =>
        githubService
          .getReleaseManifest('owner', 'repo', 'v1.0.0')
          .catch((error: unknown) => error),
      );
      expect(httpFailure).toBeInstanceOf(GithubRequestError);
      expect(httpFailure).toMatchObject({ kind: 'transport', status: 500 });
      expect(fetch).toHaveBeenCalledTimes(6);

      vi.mocked(fetch).mockRejectedValue(new Error('Network error'));
      const transportFailure = await withRetryTimers(() =>
        githubService
          .getReleaseManifest('owner', 'repo', 'v1.0.0')
          .catch((error: unknown) => error),
      );
      expect(transportFailure).toBeInstanceOf(GithubRequestError);
      expect(transportFailure).toMatchObject({ kind: 'transport' });
    });

    it('throws on schema and digest-shape violations', async () => {
      vi.mocked(fetch).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            schema_version: 2,
            tag: 'v1.0.0',
            commit: 'a'.repeat(40),
            files: { 'foo.md': 'b'.repeat(64) },
          }),
      } as Response);
      await expect(
        githubService.getReleaseManifest('owner', 'repo', 'v1.0.0'),
      ).rejects.toThrow('unsupported schema_version');

      vi.mocked(fetch).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            schema_version: 1,
            tag: 'v1.0.0',
            commit: 'a'.repeat(40),
            files: { 'foo.md': 'short' },
          }),
      } as Response);
      await expect(
        githubService.getReleaseManifest('owner', 'repo', 'v1.0.0'),
      ).rejects.toThrow('invalid digest');
      vi.mocked(fetch).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            schema_version: 1,
            tag: 'different-tag',
            commit: 'a'.repeat(40),
            files: {},
          }),
      } as Response);
      await expect(
        githubService.getReleaseManifest('owner', 'repo', 'v1.0.0'),
      ).rejects.toBeInstanceOf(IntegrityError);

      vi.mocked(fetch).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            schema_version: 1,
            tag: 'v1.0.0',
            commit: 'not-a-commit',
            files: {},
          }),
      } as Response);
      await expect(
        githubService.getReleaseManifest('owner', 'repo', 'v1.0.0'),
      ).rejects.toBeInstanceOf(IntegrityError);
    });
  });
});
