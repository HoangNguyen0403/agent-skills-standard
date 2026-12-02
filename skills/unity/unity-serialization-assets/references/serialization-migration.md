# Serialization Migration and Asset Identity

Load this reference when renaming serialized fields, changing prefab structure, or verifying asset references.

## Supported Serialization

- Public fields and `[SerializeField]` private fields are serialized by Unity.
- `[NonSerialized]` and `static` fields are not serialized.
- Supported field shapes include primitives, strings, enums, Unity object references, serializable classes/structs, and arrays/lists of those types.
- Dictionaries, interfaces, and polymorphic references need a custom serializable representation.
- Editor-only data belongs in an Editor script or a separate asset, not in runtime serialized fields.

## Rename Migration

```csharp
using UnityEngine;
using UnityEngine.Serialization;

public sealed class Health : MonoBehaviour
{
    [FormerlySerializedAs("hitPoints")]
    [FormerlySerializedAs("hp")]
    [SerializeField] private int maxHealth = 1;
}
```

Rules:

1. Preserve the script type and `.meta` GUID.
2. Add the old serialized name exactly, including case.
3. Keep multiple attributes when a field was renamed more than once.
4. Reimport every stored scene and prefab; serialized data lives in those assets, not only in code.
5. Assert the stored value and script reference after reimport and after reopening the asset.

## Retiring a Former Name

Loading an old asset upgrades the data only in memory. Before removing `[FormerlySerializedAs]`, write the migrated data to disk and verify it without the attribute:

1. Run a controlled resave over every affected scene and prefab, for example `AssetDatabase.ForceReserializeAssets(paths, ForceReserializeAssetsOptions.ReserializeAssets)`. Call it from a direct user action or menu, not an Editor callback.
2. Keep the resave in a disposable branch or a VCS-reviewed change so the old and new bytes are auditable.
3. Remove the attribute only from that branch.
4. Start a fresh Editor process or reload the domain, reopen the assets, and assert the original non-default value and script reference.
5. If the value is lost, restore the attribute. A load without a resave is not proof that the rename was persisted.

## Prefab Overrides

A prefab instance stores overrides relative to its source asset. Editing the source can change the effective value without deleting the override, or can expose a stale override.

Check:

- `PrefabUtility.GetPrefabInstanceStatus(instance)`
- `PrefabUtility.GetPropertyModifications(instance)`
- the source asset and the instance in Prefab Mode

Use `PrefabUtility` APIs or Prefab Mode. Do not patch YAML by hand.

## Asset and `.meta` Identity

For an asset at `Assets/Foo/Bar.asset`:

- `Assets/Foo/Bar.asset` contains the data.
- `Assets/Foo/Bar.asset.meta` contains the stable GUID and importer settings.
- References store the GUID, not the display path.

Keep both files together. Moving only the asset makes Unity generate a new GUID and breaks references. Deleting the `.meta` has the same effect.

## Verify a Field Rename in a Disposable Project

In the project's pinned Editor, verify the migration against an unannotated rename:

1. Import a probe script with `public int hitPoints = 1`.
2. Create a prefab, set `hitPoints = 42`, save it with `PrefabUtility.SaveAsPrefabAsset`, and record the script and prefab GUIDs.
3. Copy the saved project twice. Keep the Unity-generated script `.meta` in both copies.
4. The migration copy replaces only the script source with `[FormerlySerializedAs("hitPoints")] public int maxHealth = 1`.
5. The no-migration copy replaces only the script source with `public int maxHealth = 1`.
6. Each arm reimports the prefab and asserts:
   - the script `.meta` and GUID are unchanged;
   - the prefab text still contains the script GUID;
   - the component resolves after reimport;
   - the migration arm reads `42`;
   - the no-migration arm reads the default `1` and fails the value assertion, not build or import.

## Official Sources

- Serialization rules: <https://docs.unity3d.com/6000.3/Documentation/Manual/script-serialization-rules.html>
- `FormerlySerializedAs`: <https://docs.unity3d.com/6000.3/Documentation/ScriptReference/Serialization.FormerlySerializedAsAttribute.html>
- Asset metadata: <https://docs.unity3d.com/6000.3/Documentation/Manual/AssetMetadata.html>
- Prefab overrides: <https://docs.unity3d.com/6000.3/Documentation/Manual/prefab-overrides.html>
- `PrefabUtility.SaveAsPrefabAsset`: <https://docs.unity3d.com/6000.3/Documentation/ScriptReference/PrefabUtility.SaveAsPrefabAsset.html>
