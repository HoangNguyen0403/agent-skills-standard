---
name: unity-serialization-assets
description: "Preserve Unity serialized values, prefab overrides, and asset identity across field renames and reimports. Use for Unity serialization, prefab edits, Inspector fields, FormerlySerializedAs, or asset .meta pairing. (triggers: Unity serialization, Unity prefab, Unity asset meta, Unity scene serialization, FormerlySerializedAs)"
metadata:
  triggers:
    files:
      - "**/*.unity"
      - "**/*.prefab"
      - "**/Assets/**/*.meta"
    keywords:
      - Unity serialization
      - Unity prefab
      - Unity asset meta
      - Unity scene serialization
      - FormerlySerializedAs
      - Unity serialized field
---

# Unity Serialization and Assets

## **Priority: P1 (HIGH)**

Preserve stored values and asset identity; a successful compile does not prove serialized data survived.

## Fields and Serialization

- Use `[SerializeField]` for private fields that the Inspector or prefab must store; public fields serialize by default.
- Use `[NonSerialized]` for runtime-only state, caches, and references rebuilt at startup.
- Serialize supported value types, `UnityEngine.Object` references, and serializable classes/structs. Do not expect dictionaries or plain interfaces to serialize without a custom representation.
- Treat the serialized field name as data identity. Renaming it is a migration, not a cosmetic refactor.

## Field Renames

- Add `[FormerlySerializedAs("oldName")]` from `UnityEngine.Serialization` to the new field.
- Keep the exact old name, including case. Add multiple attributes for multiple historical names.
- Keep the script's class identity and `.meta` GUID stable.
- Reimport the affected prefab or scene and assert the original non-default value and the script reference after reopening.
- Remove historical attributes only after a controlled resave (`AssetDatabase.ForceReserializeAssets`) of every affected scene/prefab and a fresh reload check with the attribute removed; loading alone upgrades only in memory.

## Prefab Overrides

- Inspect instance overrides before editing a base prefab; an override can legitimately differ from the asset.
- Use Prefab Mode or `PrefabUtility` APIs rather than hand-editing prefab YAML.
- Record which properties are overridden, then reimport and reopen to verify the override and its target reference survive.
- Do not delete and recreate a prefab to "fix" a reference; that changes the asset GUID and breaks external references.

## Asset and `.meta` Pairing

- The `.meta` GUID is the asset identity. Keep the asset and its `.meta` together when moving, copying, or version-controlling files.
- Never delete a `.meta` file to force a refresh, and never hand-author a replacement GUID.
- Move assets through the Editor or move both files together; reimport and verify references afterward.
- For a fixture, let Unity generate the original `.meta` on first import, retain it byte-for-byte, and replace only the script source between arms.

## Verification

- Run an Edit Mode fixture on the pinned Editor.
- Generate a prefab from the old field with a non-default value.
- Branch migration and no-migration arms from copies of the same baseline; keep the script `.meta` stable.
- Reimport, load the prefab, and assert the non-default value and the `m_Script` GUID.
- The no-migration control must fail the value assertion, not build or import; a compile-only result is not evidence.

## Anti-Patterns

- **No compile-only proof**: A build passing does not prove a renamed field kept its value.
- **No YAML hand edits**: Use the Editor or `PrefabUtility`; hand edits bypass import and reference handling.
- **No `.meta` regeneration**: Regenerating a GUID breaks prefab, scene, and asset references.
- **No attribute-free rename**: Renaming a serialized field without `[FormerlySerializedAs]` resets stored values to defaults.

## References

- [Serialization migration and asset identity](references/serialization-migration.md)
