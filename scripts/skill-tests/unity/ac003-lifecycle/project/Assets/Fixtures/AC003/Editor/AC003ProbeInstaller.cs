using UnityEditor;
using UnityEngine;

namespace UnitySkillFixtures.AC003
{
    public static class AC003ProbeInstaller
    {
        [InitializeOnEnterPlayMode]
        private static void Install(EnterPlayModeOptions options)
        {
            var root = new GameObject("AC003Probe");
            root.AddComponent<ProbeSubscriber>();
            root.AddComponent<SessionRunner>();
        }
    }
}
