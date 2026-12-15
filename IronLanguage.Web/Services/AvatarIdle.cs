namespace IronLanguage.Web.Services;

// Opt in only on the large, visible editor preview. The pelvis, backdrop and limbs retain
// their original proportions. Both renders of the shoulder follow the same ribcage lift.
internal static class AvatarIdle
{
    internal const string Motion = """
        <style>
          @media (prefers-reduced-motion:no-preference) {
            .spine { animation:balance 9.6s ease-in-out infinite }
            [data-avatar-layer="torso"],[data-avatar-layer="scarf"] {
              transform-origin:160px 337px; transform-box:view-box;
              animation:chest 4.8s ease-in-out infinite
            }
            [data-bone="shoulder"] { animation:shoulders 4.8s ease-in-out infinite }
            [data-avatar-layer="neck"] { animation:neck 4.8s ease-in-out infinite }
            .nod { animation:chin 4.8s ease-in-out infinite }
            @keyframes balance { 0%,100% { transform:rotate(0) } 28% { transform:rotate(.22deg) } 74% { transform:rotate(-.16deg) } }
            @keyframes chest {
              0%,94%,100% { transform:scale(1) }
              40% { transform:scale(1.015,1.033) }
            }
            @keyframes shoulders { 0%,96%,100% { translate:0 0 } 42% { translate:.62px -3.2px } }
            @keyframes neck { 0%,98%,100% { translate:0 0 } 44% { translate:0 -2.8px } }
            @keyframes chin {
              0%,100% { transform:translateY(0) rotate(0) }
              46% { transform:translateY(-2.7px) rotate(-.28deg) }
            }
            .blink,[data-avatar-layer="mouth"] { transform-box:fill-box; transform-origin:center }
            .blink { animation:soft-blink 18s ease-in-out infinite }
            .lid { animation:soft-lid 18s ease-in-out infinite }
            [data-avatar-layer="mouth"] { animation:soft-smile 18s ease-in-out infinite }
            .blink,.lid,[data-avatar-layer="mouth"] { animation-delay:2s }
            @keyframes soft-blink {
              0%,13%,14.25%,67%,68.25%,100% { transform:scaleY(1); opacity:1 }
              13.5%,13.7%,67.5%,67.7% { transform:scaleY(.04); opacity:0 }
            }
            @keyframes soft-lid {
              0%,13.25%,14%,67.25%,68%,100% { opacity:0 }
              13.5%,13.7%,67.5%,67.7% { opacity:1 }
            }
            @keyframes soft-smile {
              0%,35%,49%,100% { transform:scale(1) }
              40%,43% { transform:translateY(-1px) scale(1.13,1.21) }
            }
          }
        </style>
        """;
}
