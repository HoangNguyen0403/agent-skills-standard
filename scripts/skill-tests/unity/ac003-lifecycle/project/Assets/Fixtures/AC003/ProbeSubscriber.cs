using UnityEngine;

namespace UnitySkillFixtures.AC003
{
    public sealed class ProbeSubscriber : MonoBehaviour
    {
        public static int CallbackCount;
        public static bool UnsubscribeOnDisable = true;

        private void OnEnable()
        {
            ProbeBus.Raised += OnRaised;
        }

        private void OnDisable()
        {
            if (UnsubscribeOnDisable)
            {
                ProbeBus.Raised -= OnRaised;
            }
        }

        private void OnRaised()
        {
            CallbackCount++;
        }
    }
}
