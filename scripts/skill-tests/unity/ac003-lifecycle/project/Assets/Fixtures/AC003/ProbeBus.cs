using System;

namespace UnitySkillFixtures.AC003
{
    public static class ProbeBus
    {
        public static event Action Raised;
        public static int RaiseCount;

        public static void Raise()
        {
            RaiseCount++;
            Raised?.Invoke();
        }
    }
}
