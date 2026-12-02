using System;
using System.IO;
using UnityEditor;
using UnityEditor.Compilation;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace UnitySkillFixtures.AC003
{
    public static class AC003TwoSessionDriver
    {
        private static bool _originalOptionsEnabled;
        private static EnterPlayModeOptions _originalOptions;
        private static int _compilations;
        private static int _phase;
        private static int _sessionBaseline;
        private static int _delta1 = -1;
        private static int _delta2 = -1;
        private static int _totalBeforeSession2 = -1;
        private static bool _missingCleanup;
        private static double _deadline;
        private static string _resultPath;

        public static void Run()
        {
            try
            {
                _resultPath = Path.Combine(
                    Directory.GetParent(Application.dataPath).FullName,
                    "AC003Result.json");
                _missingCleanup = (ArgValue("-ac003Arm") ?? "cleanup") == "missing-cleanup";
                ProbeSubscriber.UnsubscribeOnDisable = !_missingCleanup;

                _originalOptionsEnabled = EditorSettings.enterPlayModeOptionsEnabled;
                _originalOptions = EditorSettings.enterPlayModeOptions;
                EditorSettings.enterPlayModeOptionsEnabled = true;
                EditorSettings.enterPlayModeOptions =
                    EnterPlayModeOptions.DisableDomainReload |
                    EnterPlayModeOptions.DisableSceneReload;

                CompilationPipeline.compilationStarted += OnCompilationStarted;
                EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);

                _deadline = EditorApplication.timeSinceStartup + 120.0;
                _sessionBaseline = SessionState.Session;
                _phase = 1;
                EditorApplication.update += Tick;
                EditorApplication.EnterPlaymode();
            }
            catch (Exception ex)
            {
                Fail("startup: " + ex.Message);
            }
        }

        private static void OnCompilationStarted(object context)
        {
            _compilations++;
        }

        private static void Tick()
        {
            if (EditorApplication.timeSinceStartup > _deadline)
            {
                Fail("timeout waiting for two Play sessions");
                return;
            }

            switch (_phase)
            {
                case 1:
                    if (EditorApplication.isPlaying && SessionState.Session > _sessionBaseline)
                    {
                        _delta1 = SessionState.Delta;
                        _totalBeforeSession2 = ProbeSubscriber.CallbackCount;
                        _sessionBaseline = SessionState.Session;
                        _phase = 2;
                        EditorApplication.ExitPlaymode();
                    }
                    break;

                case 2:
                    if (!EditorApplication.isPlaying && !EditorApplication.isPlayingOrWillChangePlaymode)
                    {
                        _phase = 3;
                        EditorApplication.EnterPlaymode();
                    }
                    break;

                case 3:
                    if (EditorApplication.isPlaying && SessionState.Session > _sessionBaseline)
                    {
                        _delta2 = SessionState.Delta;
                        _phase = 4;
                        EditorApplication.ExitPlaymode();
                    }
                    break;

                case 4:
                    if (!EditorApplication.isPlaying && !EditorApplication.isPlayingOrWillChangePlaymode)
                    {
                        Finish();
                    }
                    break;
            }
        }

        private static void Finish()
        {
            var expectedSession2 = _missingCleanup ? 2 : 1;
            var pass = _delta1 == 1 &&
                       _delta2 == expectedSession2 &&
                       SessionState.Session == 2 &&
                       _compilations == 0;
            var failure = pass
                ? null
                : $"expected session deltas 1/{expectedSession2}, got {_delta1}/{_delta2}; " +
                  $"sessions={SessionState.Session}; compilationEvents={_compilations}";

            WriteResult(pass, failure);
            Restore();
            EditorApplication.Exit(pass ? 0 : 1);
        }

        private static void Fail(string message)
        {
            WriteResult(false, message);
            Restore();
            EditorApplication.Exit(1);
        }

        private static void Restore()
        {
            EditorApplication.update -= Tick;
            CompilationPipeline.compilationStarted -= OnCompilationStarted;
            EditorSettings.enterPlayModeOptionsEnabled = _originalOptionsEnabled;
            EditorSettings.enterPlayModeOptions = _originalOptions;
        }

        private static void WriteResult(bool pass, string failure)
        {
            var payload = new Result
            {
                arm = _missingCleanup ? "missing-cleanup" : "cleanup",
                session1Delta = _delta1,
                session2Delta = _delta2,
                expectedSession2Delta = _missingCleanup ? 2 : 1,
                callbackTotal = ProbeSubscriber.CallbackCount,
                callbackTotalBeforeSession2 = _totalBeforeSession2,
                sessions = SessionState.Session,
                compilationEvents = _compilations,
                domainReloadDisabled =
                    (EditorSettings.enterPlayModeOptions & EnterPlayModeOptions.DisableDomainReload) != 0,
                sceneReloadDisabled =
                    (EditorSettings.enterPlayModeOptions & EnterPlayModeOptions.DisableSceneReload) != 0,
                pass = pass,
                failure = failure
            };

            File.WriteAllText(_resultPath, JsonUtility.ToJson(payload, true));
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

        [Serializable]
        public sealed class Result
        {
            public string arm;
            public int session1Delta;
            public int session2Delta;
            public int expectedSession2Delta;
            public int callbackTotal;
            public int callbackTotalBeforeSession2;
            public int sessions;
            public int compilationEvents;
            public bool domainReloadDisabled;
            public bool sceneReloadDisabled;
            public bool pass;
            public string failure;
        }
    }
}
