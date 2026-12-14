using System.Text;
using IronLanguage.Web.Models;
using static System.FormattableString;

namespace IronLanguage.Web.Services;

// Work in the same local coordinates as the spine. The body transform handles age and height;
// neither that transform nor the ground shadow is animated.
internal static class AvatarFootwork
{
    // Paint the soft tops on the existing shin mesh so there is no separate ankle.
    private const string BootTops = """
        <path d="M108 424L149 428L145 474H112ZM156 428L195 424L188 475H157Z" fill="#493b35" stroke="#302823" stroke-width="1.5"/>
        <path d="M109 429L148 433M157 433L194 429M113 458L138 462M162 462L187 458" stroke="#8e7463" stroke-width="1.7" opacity=".68"/>
        """;

    // One fabric panel keeps its continuous gradient and creases. The cuts overlap slightly so
    // antialiasing cannot open seams on a small preview. Both shoes pivot at the tip of the sole.
    internal static string Legs(bool formal) => $$"""
        <defs>
          <g id="trousers">
            <path d="M116 331h89l-7 72-10 72h-31l-2-104-10 103h-33l-5-65Z" fill="{{(formal ? "#433c39" : "url(#pants)")}}" stroke="{{(formal ? "#292325" : "#bda98d")}}" stroke-width="1.2"/>
            <path d="m155 348 1 24m-37-29-7 20m84-20 4 19m-67 33-10 69m57-71-6 70" stroke="{{(formal ? "#635651" : "#b5a086")}}" stroke-width="2" opacity=".65"/>
            {{(formal ? BootTops : "")}}
          </g>
          <clipPath id="belt"><rect x="95" y="325" width="125" height="48"/></clipPath>
          <clipPath id="upper-l"><path d="M95 369H155L153 412H95Z"/></clipPath>
          <clipPath id="upper-r"><path d="M155 369H220V412H153Z"/></clipPath>
          <clipPath id="lower-l"><rect x="95" y="408" width="58" height="72"/></clipPath>
          <clipPath id="lower-r"><rect x="153" y="408" width="67" height="72"/></clipPath>
          <g id="shoe">
            <path d="M-40-25H-11L1-12Q7-3 0 0H-39Q-44-8-40-25Z" fill="{{(formal ? "#493b35" : "#fafaf3")}}" stroke="{{(formal ? "#302823" : "#c5c8bf")}}" stroke-width="1.5"/>
            <path d="M-39-4H2{{(formal ? "" : "M-34-16l18 1m-18-6 15 1")}}" stroke="{{(formal ? "#302823" : "#b5bdb7")}}" stroke-width="2" stroke-linecap="round"/>
          </g>
        </defs>
        <use data-bone="shin-left" href="#trousers" clip-path="url(#lower-l)"/>
        <use data-bone="shin-right" href="#trousers" clip-path="url(#lower-r)"/>
        <use data-bone="thigh-left" href="#trousers" clip-path="url(#upper-l)"/>
        <use data-bone="thigh-right" href="#trousers" clip-path="url(#upper-r)"/>
        <use data-bone="waist" class="weight-shift" href="#trousers" clip-path="url(#belt)"/>
        <g transform="translate(104 494) scale(-1 1)"><use data-foot="left" href="#shoe"/></g>
        <g transform="translate(198 494)"><use data-foot="right" href="#shoe"/></g>
        """;

    private readonly record struct Pose(int At, double X = 0, double Y = 0, double Heel = 0, double Knee = 0);
    private readonly record struct Offset(double X, double Y);

    private static readonly string Wave = Track(AvatarRig.Duration(AvatarEmotion.Wave), right: true, repeat: false,
        [new(0), new(8, 1, 2.4, 0, 2), new(22, -4, 1, 5, 5), new(36, -7, -1.5, 17, 8),
         new(57, -6, -.4, 13, 7), new(71, -6, -1, 14, 7), new(86, -1.5, 2.1, 1, 3), new(100)]);
    private static readonly string Cheer = Track(AvatarRig.Duration(AvatarEmotion.Happy), right: false, repeat: false,
        [new(0), new(10, -1.5, 5, 0, 5), new(27, 5, -1.4, 11, 6), new(39, 7, -2, 20, 10),
         new(52, 4, 2, 9, 7), new(64, 6, -1.8, 15, 9), new(79, 1.5, 4, 0, 4), new(100)]);
    // Briefly relax one knee once in four breaths, not on every inhale.
    private static readonly string Rest = Track(19200, right: true, repeat: true,
        [new(0), new(14), new(26, -2.7, .6, 4.5, 3), new(36, -2, .4, 2.5, 2), new(48), new(100)]);

    internal static string Motion(AvatarEmotion emotion, bool idle) => idle ? Rest : emotion switch
    {
        AvatarEmotion.Wave => Wave,
        AvatarEmotion.Happy => Cheer,
        _ => ""
    };

    private static string Track(int duration, bool right, bool repeat, Pose[] poses)
    {
        var css = new StringBuilder("<style>@media (prefers-reduced-motion:no-preference){");
        void Animate(string selector, string name, Func<Pose, string> frame, int origin = 0)
        {
            css.Append($"{selector}{{animation:{name} {duration}ms ease-in-out {(repeat ? "infinite" : "both")};");
            if (origin != 0) css.Append($"transform-box:view-box;transform-origin:0 {origin}px;");
            css.Append($"}}@keyframes {name}{{");
            foreach (var pose in poses)
                css.Append($"{pose.At}%{{{frame(pose)}}}");
            css.Append('}');
        }

        // Translate both sides of the belt together without overriding the spine's own rotation.
        Animate(".weight-shift", "weight", p => Invariant($"translate:{p.X}px {p.Y}px"));
        var free = right ? "right" : "left";
        Animate($"[data-foot='{free}']", "heel", p => Invariant($"transform:rotate({p.Heel}deg)"));
        foreach (var side in new[] { "left", "right" })
        {
            var sign = side == "right" ? 1 : -1;
            Offset Ankle(Pose p)
            {
                if (side != free) return default;
                // The cuff centre is (-22,-23) from the toe, mirrored on the left shoe.
                var angle = p.Heel * Math.PI / 180;
                var versine = 1 - Math.Cos(angle);
                var sine = Math.Sin(angle);
                return new(sign * (22 * versine + 23 * sine), 23 * versine - 22 * sine);
            }

            Offset Knee(Pose p) => new(.5 * p.X + sign * p.Knee * (side == free ? 1 : .25),
                .5 * p.Y + .42 * Ankle(p).Y);
            Animate($"[data-bone='thigh-{side}']", $"upper-{side}", p => Span(new(p.X, p.Y), Knee(p), 39), 371);
            Animate($"[data-bone='shin-{side}']", $"lower-{side}", p => Span(Knee(p), Ankle(p), 61), 410);
        }
        return css.Append("}</style>").ToString();
    }

    // Pin each fabric section to its two joints, preserving its horizontal width.
    private static string Span(Offset begin, Offset end, int length) =>
        Invariant($"transform:translate({begin.X:0.###}px,{begin.Y:0.###}px) scaleY({1 + (end.Y - begin.Y) / length:0.#####}) skewX({Math.Atan((end.X - begin.X) / length):0.#####}rad)");
}
