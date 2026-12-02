using UnityEngine;
using UnityEngine.Serialization;

namespace UnitySkillFixtures.AC002
{
    public sealed class SerializedProbe : MonoBehaviour
    {
        [FormerlySerializedAs("hitPoints")]
        public int maxHealth = 1;
    }
}
