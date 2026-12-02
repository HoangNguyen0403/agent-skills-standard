using System;
using System.IO;
using System.Security.Cryptography;
using UnityEditor;
using UnityEngine;

namespace UnitySkillFixtures.AC002
{
    public static class AC002Phase
    {
        private const string ScriptPath = "Assets/Fixtures/AC002/SerializedProbe.cs";
        private const string PrefabPath = "Assets/Fixtures/AC002/Generated/Probe.prefab";
        private const string BaselinePath = "Assets/Fixtures/AC002/Generated/baseline.json";
        private const int BaselineValue = 42;
        private const int DefaultValue = 1;

        [Serializable]
        public sealed class Baseline
        {
            public string scriptGuid;
            public string prefabGuid;
            public string scriptMetaSha256;
            public int value;
        }

        [Serializable]
        public sealed class Result
        {
            public string phase;
            public bool structuralPass;
            public int value;
            public string failure;
        }

        public static void RunBaseline()
        {
            try
            {
                Require(File.Exists(ProjectPath(ScriptPath)), "baseline script missing");
                EnsureFolder("Assets/Fixtures/AC002/Generated");

                var go = new GameObject("SerializedProbe");
                var probe = go.AddComponent<SerializedProbe>();
                var serialized = new SerializedObject(probe);
                var hitPoints = serialized.FindProperty("hitPoints");
                Require(hitPoints != null, "hitPoints field not found on the baseline script");
                hitPoints.intValue = BaselineValue;
                serialized.ApplyModifiedPropertiesWithoutUndo();
                var saved = PrefabUtility.SaveAsPrefabAsset(go, PrefabPath, out var success);
                UnityEngine.Object.DestroyImmediate(go);
                Require(success, "PrefabUtility.SaveAsPrefabAsset reported failure");
                Require(saved != null, "PrefabUtility.SaveAsPrefabAsset returned null");
                AssetDatabase.SaveAssets();
                AssetDatabase.Refresh();

                var baseline = new Baseline
                {
                    scriptGuid = AssetDatabase.AssetPathToGUID(ScriptPath),
                    prefabGuid = AssetDatabase.AssetPathToGUID(PrefabPath),
                    scriptMetaSha256 = Sha256(ProjectPath(ScriptPath + ".meta")),
                    value = BaselineValue
                };
                Require(!string.IsNullOrEmpty(baseline.scriptGuid), "script GUID missing");
                Require(!string.IsNullOrEmpty(baseline.prefabGuid), "prefab GUID missing");
                File.WriteAllText(ProjectPath(BaselinePath), JsonUtility.ToJson(baseline, true));
                WriteResult(new Result { phase = "baseline", structuralPass = true, value = baseline.value });
                EditorApplication.Exit(0);
            }
            catch (Exception ex)
            {
                WriteResult(new Result { phase = "baseline", structuralPass = false, value = 0, failure = ex.Message });
                EditorApplication.Exit(1);
            }
        }

        public static void RunCheck()
        {
            var expectation = ArgValue("-ac002Expect") ?? "preserved";
            try
            {
                Require(File.Exists(ProjectPath(BaselinePath)), "baseline JSON missing");
                var baseline = JsonUtility.FromJson<Baseline>(
                    File.ReadAllText(ProjectPath(BaselinePath)));
                Require(baseline != null && baseline.value == BaselineValue, "baseline JSON invalid");
                Require(File.Exists(ProjectPath(ScriptPath)), "script missing");
                Require(File.Exists(ProjectPath(ScriptPath + ".meta")), "script .meta missing");
                Require(Sha256(ProjectPath(ScriptPath + ".meta")) == baseline.scriptMetaSha256,
                    "script .meta changed; script identity is not stable");
                Require(AssetDatabase.AssetPathToGUID(ScriptPath) == baseline.scriptGuid,
                    "script GUID changed");
                Require(File.Exists(ProjectPath(PrefabPath)), "prefab missing");
                Require(AssetDatabase.AssetPathToGUID(PrefabPath) == baseline.prefabGuid,
                    "prefab GUID changed");

                var prefabText = File.ReadAllText(ProjectPath(PrefabPath));
                Require(prefabText.Contains(baseline.scriptGuid),
                    "prefab m_Script GUID is not intact");

                AssetDatabase.ImportAsset(PrefabPath, ImportAssetOptions.ForceUpdate);
                var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(PrefabPath);
                Require(prefab != null, "prefab did not load after reimport");
                var probe = prefab.GetComponent<SerializedProbe>();
                Require(probe != null, "SerializedProbe component did not resolve");
                var serialized = new SerializedObject(probe);
                var field = serialized.FindProperty("maxHealth");
                Require(field != null, "maxHealth field not found");
                var value = field.intValue;

                if (expectation == "lost")
                {
                    try
                    {
                        AssertPreserved(value, baseline.value);
                    }
                    catch (AC002ValueMismatchException ex)
                    {
                        Require(value == DefaultValue,
                            $"control lost the value for the wrong reason: expected default {DefaultValue}, got {value}");
                        WriteResult(new Result
                        {
                            phase = "control-failed-as-expected",
                            structuralPass = true,
                            value = value,
                            failure = ex.Message
                        });
                        EditorApplication.Exit(0);
                        return;
                    }

                    throw new InvalidOperationException(
                        "CONTROL DID NOT FAIL: no-migration arm preserved the serialized value");
                }

                AssertPreserved(value, baseline.value);
                WriteResult(new Result { phase = "preserved", structuralPass = true, value = value });
                EditorApplication.Exit(0);
            }
            catch (Exception ex)
            {
                WriteResult(new Result
                {
                    phase = "check",
                    structuralPass = false,
                    value = 0,
                    failure = ex.Message
                });
                EditorApplication.Exit(1);
            }
        }

        private static void AssertPreserved(int value, int expected)
        {
            if (value != expected)
            {
                throw new AC002ValueMismatchException(
                    $"Serialized value mismatch: expected {expected}, got {value}; " +
                    "compile/import and script reference succeeded");
            }
        }

        private static string ArgValue(string name)
        {
            var args = Environment.GetCommandLineArgs();
            for (var i = 0; i < args.Length; i++)
            {
                if (args[i] == name && i + 1 < args.Length) return args[i + 1];
                if (args[i].StartsWith(name + "=", StringComparison.Ordinal))
                    return args[i].Substring(name.Length + 1);
            }
            return null;
        }

        private static string Sha256(string path)
        {
            using (var stream = File.OpenRead(path))
            using (var sha = SHA256.Create())
            {
                return BitConverter.ToString(sha.ComputeHash(stream))
                    .Replace("-", "")
                    .ToLowerInvariant();
            }
        }

        private static void EnsureFolder(string assetPath)
        {
            var parts = assetPath.Split('/');
            var current = parts[0];
            for (var i = 1; i < parts.Length; i++)
            {
                var next = current + "/" + parts[i];
                if (!AssetDatabase.IsValidFolder(next))
                    AssetDatabase.CreateFolder(current, parts[i]);
                current = next;
            }
        }

        private static string ProjectPath(string assetPath)
        {
            return Path.Combine(Directory.GetParent(Application.dataPath).FullName, assetPath);
        }

        private static void WriteResult(Result result)
        {
            var projectRoot = Directory.GetParent(Application.dataPath).FullName;
            File.WriteAllText(
                Path.Combine(projectRoot, "AC002Result.json"),
                JsonUtility.ToJson(result, true));
        }

        private static void Require(bool condition, string message)
        {
            if (!condition) throw new InvalidOperationException(message);
        }

        private sealed class AC002ValueMismatchException : Exception
        {
            public AC002ValueMismatchException(string message) : base(message) { }
        }
    }
}
