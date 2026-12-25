import { describe, expect, it } from 'vitest';
import type { RegistryMetadata } from '../../../models/types';
import {
  newestPublishedRef,
  withPublishedVersions,
} from '../publishedVersions';

function advertised(): RegistryMetadata {
  return {
    global: { author: 'test', repository: 'https://github.com/o/r' },
    categories: {
      common: {
        version: '2.10.5',
        tag_prefix: 'common-v',
        last_updated: '2026-12-01',
      },
      marketing: { version: '1.0.2', tag_prefix: 'marketing-v' },
    },
  };
}

describe('newestPublishedRef', () => {
  it('ignores a revocation of another category', () => {
    const tags = ['common-v2.10.4', 'common-v2.10.3'];
    const foreign = [
      {
        category: 'react',
        refs: ['common-v2.10.4'],
        reason: 'vulnerable',
        date: '2026-12-20',
      },
    ];

    expect(newestPublishedRef(tags, 'common-v', undefined, 'common')).toBe(
      'common-v2.10.4',
    );
    expect(newestPublishedRef(tags, 'common-v', foreign, 'common')).toBe(
      'common-v2.10.4',
    );
  });
});

describe('withPublishedVersions', () => {
  it('replaces an untagged version with the newest tag of its prefix', () => {
    const metadata = advertised();

    const result = withPublishedVersions(metadata, [
      'common-v2.10.4',
      'marketing-v1.0.0',
      'react-native-v9.9.9',
    ]);

    expect(result.categories?.common).toEqual({
      version: '2.10.4',
      tag_prefix: 'common-v',
      last_updated: '2026-12-01',
    });
    expect(result.categories?.marketing?.version).toBe('1.0.0');
    expect(metadata.categories.common.version).toBe('2.10.5');
  });

  it('skips a fallback that its own category revoked', () => {
    const metadata = advertised();
    metadata.revocations = [
      {
        category: 'common',
        refs: ['common-v2.10.4'],
        reason: 'vulnerable',
        date: '2026-12-20',
      },
    ];

    const result = withPublishedVersions(metadata, [
      'common-v2.10.4',
      'common-v2.10.3',
    ]);

    expect(result.categories?.common?.version).toBe('2.10.3');
  });

  it('leaves an entry that needs no change as the same object', () => {
    const metadata = advertised();

    const result = withPublishedVersions(metadata, [
      'common-v2.10.5',
      'marketing-v1.0.0',
    ]);

    expect(result.categories?.marketing?.version).toBe('1.0.0');
    expect(result.categories?.common).toBe(metadata.categories.common);
  });

  it('removes the version key when the prefix has no published tag', () => {
    const metadata = advertised();

    const result = withPublishedVersions(metadata, ['common-v2.10.4']);

    expect(result.categories?.marketing).not.toHaveProperty('version');
    expect(result.categories?.marketing?.tag_prefix).toBe('marketing-v');
  });
});
