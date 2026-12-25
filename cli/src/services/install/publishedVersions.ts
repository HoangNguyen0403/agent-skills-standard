import {
  CategoryMetadata,
  RegistryMetadata,
  RevocationEntry,
} from '../../models/types';
import { newestStableRef } from './UpdatePolicy';

/**
 * The registry raises a version on its default branch days before the release
 * tag exists, so `ags init` must name only versions that already have a tag.
 * These helpers rewrite advertised versions to published ones; the fallback is
 * our own choice, so tags named by a revocation are never chosen.
 */

/** The newest stable tag of the prefix that no revocation of the category names. */
export function newestPublishedRef(
  tags: readonly string[],
  tagPrefix: string,
  revocations: RevocationEntry[] | undefined,
  category: string,
): string | undefined {
  const revoked = new Set(
    (revocations ?? [])
      .filter((entry) => entry.category === category)
      .flatMap((entry) => entry.refs),
  );
  return newestStableRef(
    tags.filter((tag) => !revoked.has(tag)),
    tagPrefix,
  );
}

/**
 * Replaces each advertised category version that has no tag with the newest
 * published one. A category with no published version loses its `version`;
 * unchanged entries keep their identity.
 */
export function withPublishedVersions(
  metadata: Partial<RegistryMetadata>,
  tags: readonly string[],
): Partial<RegistryMetadata> {
  if (!metadata.categories) return metadata;

  const published = new Set(tags);
  const categories: Record<string, CategoryMetadata> = {
    ...metadata.categories,
  };

  for (const [name, category] of Object.entries(categories)) {
    const prefix = category.tag_prefix ?? '';
    if (!category.version || published.has(`${prefix}${category.version}`)) {
      continue;
    }
    const newest = newestPublishedRef(tags, prefix, metadata.revocations, name);
    categories[name] = { ...category, version: newest?.slice(prefix.length) };
    if (newest === undefined) delete categories[name].version;
  }

  return { ...metadata, categories };
}
