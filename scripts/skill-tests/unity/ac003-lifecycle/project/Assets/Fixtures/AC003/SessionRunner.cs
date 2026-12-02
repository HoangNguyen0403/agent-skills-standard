using System.Collections;
using UnityEngine;

namespace UnitySkillFixtures.AC003
{
    public sealed class SessionRunner : MonoBehaviour
    {
        private IEnumerator Start()
        {
            yield return null;

            var before = ProbeSubscriber.CallbackCount;
            ProbeBus.Raise();
            SessionState.Callbacks = ProbeSubscriber.CallbackCount;
            SessionState.Delta = ProbeSubscriber.CallbackCount - before;
            SessionState.Session++;
        }
    }
}
