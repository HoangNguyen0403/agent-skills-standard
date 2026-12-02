using System;
using System.IO;
using UnityEditor;
using UnityEditorInternal;
using UnityEngine;

namespace UnitySkillFixtures.VersionProbe
{
    public static class UnityVersionProbe
    {
        [Serializable]
        public sealed class Result
        {
            public string version;
            public string displayVerbose;
            public string buildHash;
        }

        [Serializable]
        public sealed class ErrorResult
        {
            public string error;
        }

        public static void Run()
        {
            var projectRoot = Directory.GetParent(Application.dataPath).FullName;
            try
            {
                var result = new Result
                {
                    version = Application.unityVersion,
                    displayVerbose = InternalEditorUtility.GetFullUnityVersion(),
                    buildHash = InternalEditorUtility.GetUnityBuildHash()
                };
                File.WriteAllText(
                    Path.Combine(projectRoot, "version-probe.json"),
                    JsonUtility.ToJson(result, true));
                EditorApplication.Exit(0);
            }
            catch (Exception ex)
            {
                File.WriteAllText(
                    Path.Combine(projectRoot, "version-probe.json"),
                    JsonUtility.ToJson(new ErrorResult { error = ex.ToString() }, true));
                EditorApplication.Exit(1);
            }
        }
    }
}
