import { describe, expect, it, vi } from 'vitest';
import { SkillConfig } from '../../../models/config';
import { RegistryMetadata } from '../../../models/types';
import { GithubService } from '../../GithubService';
import { RefResolver } from '../RefResolver';

type GithubStub = Pick<
  GithubService,
  'resolveCommit' | 'getRepoInfo' | 'getTagNames'
>;

describe('RefResolver', () => {
  const baseConfig: SkillConfig = {
    registry: 'https://github.com/owner/repo',
    agents: [],
    skills: {
      typescript: { ref: 'typescript-v1.0.0' },
      common: {},
    },
  };

  const sampleMeta: RegistryMetadata = {
    global: { author: 'test', repository: 'https://github.com/owner/repo' },
    categories: {
      typescript: { version: '1.0.0', tag_prefix: 'typescript-v' },
      specialists: { version: '2.3.0', tag_prefix: 'specialists-v' },
    },
    releases: {
      workflows: { version: '1.2.0', tag_prefix: 'workflows-v' },
    },
  };

  it('honors existing config pins without generating newPins', async () => {
    const config: SkillConfig = {
      ...baseConfig,
      workflows_ref: 'workflows-v0.9.0',
      specialists_ref: 'specialists-v2.0.0',
    };

    const github: GithubStub = {
      resolveCommit: vi
        .fn()
        .mockImplementation((_o, _r, ref) => Promise.resolve(`commit-${ref}`)),
      getRepoInfo: vi.fn(),
      getTagNames: vi.fn(),
    };

    const resolver = new RefResolver(github);
    const resolved = await resolver.resolve(
      config,
      'owner',
      'repo',
      sampleMeta,
    );

    expect(resolved.workflows).toEqual({
      ref: 'workflows-v0.9.0',
      commit: 'commit-workflows-v0.9.0',
      pinned: true,
    });
    expect(resolved.specialists).toEqual({
      ref: 'specialists-v2.0.0',
      commit: 'commit-specialists-v2.0.0',
      pinned: true,
    });
    expect(resolved.newPins).toEqual({});
    expect(resolved.warnings).toHaveLength(0);
    expect(github.getRepoInfo).not.toHaveBeenCalled();
    expect(github.getTagNames).not.toHaveBeenCalled();
    expect(github.resolveCommit).not.toHaveBeenCalledWith(
      'owner',
      'repo',
      'workflows-v1.2.0',
    );
    expect(github.resolveCommit).not.toHaveBeenCalledWith(
      'owner',
      'repo',
      'specialists-v2.3.0',
    );
  });

  it('pins a named release without reading the tags', async () => {
    const github: GithubStub = {
      resolveCommit: vi
        .fn()
        .mockImplementation((_o, _r, ref) => Promise.resolve(`commit-${ref}`)),
      getRepoInfo: vi.fn(),
      getTagNames: vi.fn(),
    };

    const resolver = new RefResolver(github);
    const resolved = await resolver.resolve(
      baseConfig,
      'owner',
      'repo',
      sampleMeta,
    );

    expect(resolved.workflows).toEqual({
      ref: 'workflows-v1.2.0',
      commit: 'commit-workflows-v1.2.0',
      pinned: true,
    });
    expect(resolved.specialists).toEqual({
      ref: 'specialists-v2.3.0',
      commit: 'commit-specialists-v2.3.0',
      pinned: true,
    });
    expect(resolved.newPins).toEqual({
      workflows_ref: 'workflows-v1.2.0',
      specialists_ref: 'specialists-v2.3.0',
    });
    expect(resolved.warnings).toHaveLength(0);
    expect(github.getTagNames).not.toHaveBeenCalled();
  });

  it('pins the newest published tag when the named release does not exist', async () => {
    const meta: RegistryMetadata = {
      global: { author: 'test', repository: 'https://github.com/owner/repo' },
      categories: {
        specialists: { version: '2.3.0', tag_prefix: 'specialists-v' },
      },
      releases: {
        workflows: { version: '1.3.14', tag_prefix: 'workflows-v' },
      },
    };
    const named: Record<string, true> = {
      'workflows-v1.3.14': true,
      'specialists-v2.3.0': true,
    };

    const github: GithubStub = {
      resolveCommit: vi
        .fn()
        .mockImplementation((_o, _r, ref) =>
          Promise.resolve(named[ref] ? null : `commit-${ref}`),
        ),
      getRepoInfo: vi.fn(),
      getTagNames: vi
        .fn()
        .mockResolvedValue([
          'workflows-v1.3.9',
          'workflows-v1.3.13',
          'specialists-v2.2.0',
          'specialists-v2.2.10',
        ]),
    };

    const resolver = new RefResolver(github);
    const resolved = await resolver.resolve(baseConfig, 'owner', 'repo', meta);

    expect(resolved.workflows.ref).toBe('workflows-v1.3.13');
    expect(resolved.specialists.ref).toBe('specialists-v2.2.10');
    expect(resolved.newPins).toEqual({
      workflows_ref: 'workflows-v1.3.13',
      specialists_ref: 'specialists-v2.2.10',
    });
    expect(resolved.warnings).toHaveLength(0);
  });

  it('pins nothing when neither the named release nor a tag exists', async () => {
    const meta: RegistryMetadata = {
      global: { author: 'test', repository: 'https://github.com/owner/repo' },
      categories: {
        specialists: { version: '2.3.0', tag_prefix: 'specialists-v' },
      },
      releases: {
        workflows: { version: '1.3.14', tag_prefix: 'workflows-v' },
      },
    };

    const github: GithubStub = {
      resolveCommit: vi
        .fn()
        .mockImplementation((_o, _r, ref) =>
          Promise.resolve(ref === 'develop' ? 'develop-commit' : null),
        ),
      getRepoInfo: vi.fn().mockResolvedValue({ default_branch: 'develop' }),
      getTagNames: vi.fn().mockResolvedValue(['common-v9.9.9']),
    };

    const resolver = new RefResolver(github);
    const resolved = await resolver.resolve(baseConfig, 'owner', 'repo', meta);

    expect(resolved.workflows).toEqual({
      ref: 'develop',
      commit: 'develop-commit',
      pinned: false,
    });
    expect(resolved.specialists).toEqual({
      ref: 'develop',
      commit: 'develop-commit',
      pinned: false,
    });
    expect(resolved.newPins).toEqual({});
    expect(resolved.warnings).toEqual([
      '⚠️  Registry publishes no workflows release; using develop (unpinned)',
      '⚠️  Registry publishes no specialists release; using develop (unpinned)',
    ]);
  });

  it('keeps the named release when the tags cannot be read', async () => {
    const github: GithubStub = {
      resolveCommit: vi.fn().mockResolvedValue(null),
      getRepoInfo: vi.fn(),
      getTagNames: vi.fn().mockResolvedValue(null),
    };

    const resolver = new RefResolver(github);
    const resolved = await resolver.resolve(
      baseConfig,
      'owner',
      'repo',
      sampleMeta,
    );

    expect(resolved.workflows).toEqual({
      ref: 'workflows-v1.2.0',
      commit: null,
      pinned: true,
    });
    expect(resolved.specialists).toEqual({
      ref: 'specialists-v2.3.0',
      commit: null,
      pinned: true,
    });
    expect(resolved.newPins).toEqual({
      workflows_ref: 'workflows-v1.2.0',
      specialists_ref: 'specialists-v2.3.0',
    });
    expect(resolved.warnings).toHaveLength(0);
  });

  it('falls back to default branch with warnings when releases are missing', async () => {
    const emptyMeta: RegistryMetadata = {
      global: { author: 'test', repository: 'https://github.com/owner/repo' },
      categories: {},
    };

    const github: GithubStub = {
      resolveCommit: vi.fn().mockResolvedValue('main-commit'),
      getRepoInfo: vi.fn().mockResolvedValue({ default_branch: 'develop' }),
      getTagNames: vi.fn(),
    };

    const resolver = new RefResolver(github);
    const resolved = await resolver.resolve(
      baseConfig,
      'owner',
      'repo',
      emptyMeta,
    );

    expect(resolved.workflows).toEqual({
      ref: 'develop',
      commit: 'main-commit',
      pinned: false,
    });
    expect(resolved.specialists).toEqual({
      ref: 'develop',
      commit: 'main-commit',
      pinned: false,
    });
    expect(resolved.newPins).toEqual({});
    expect(resolved.warnings).toEqual([
      '⚠️  Registry publishes no workflows release; using develop (unpinned)',
      '⚠️  Registry publishes no specialists release; using develop (unpinned)',
    ]);
  });

  it('handles null resolveCommit without throwing and sets commit to null', async () => {
    const github: GithubStub = {
      resolveCommit: vi.fn().mockResolvedValue(null),
      getRepoInfo: vi.fn().mockResolvedValue(null),
      getTagNames: vi.fn(),
    };

    const resolver = new RefResolver(github);
    const resolved = await resolver.resolve(baseConfig, 'owner', 'repo', null);

    expect(resolved.workflows.commit).toBeNull();
    expect(resolved.specialists.commit).toBeNull();
    expect(resolved.skills.typescript.commit).toBeNull();
    expect(resolved.workflows.ref).toBe('main'); // fallback when getRepoInfo returns null
    expect(resolved.workflows.pinned).toBe(false);
  });

  it('builds skills map from config respecting ref presence', async () => {
    const github: GithubStub = {
      resolveCommit: vi.fn().mockResolvedValue('commit-sha'),
      getRepoInfo: vi.fn().mockResolvedValue(null),
      getTagNames: vi.fn(),
    };

    const resolver = new RefResolver(github);
    const resolved = await resolver.resolve(
      baseConfig,
      'owner',
      'repo',
      sampleMeta,
    );

    expect(resolved.skills).toEqual({
      typescript: {
        ref: 'typescript-v1.0.0',
        commit: 'commit-sha',
        pinned: true,
      },
      common: {
        ref: 'main',
        commit: 'commit-sha',
        pinned: false,
      },
    });
  });
});
