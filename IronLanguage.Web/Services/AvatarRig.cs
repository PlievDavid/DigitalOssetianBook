using System.Text;
using IronLanguage.Web.Models;

namespace IronLanguage.Web.Services;

// Angles are measured outwards from the resting vertical, in the character's local space.
// Elbow and wrist turns are relative to their parent, not translations of screen coordinates.
internal sealed class AvatarRig(AvatarOptions options, AvatarEmotion expression, bool play)
{
    private const int Upper = 46, Lower = 46;

    private readonly record struct Arm(int UpperAngle, int ForearmAngle, int HandAngle)
    {
        public int Shoulder => -UpperAngle;
        public int Elbow => UpperAngle - ForearmAngle;
        public int Wrist => ForearmAngle - HandAngle;
        // The outer sleeve swings from the same pivot as the upper arm, but its
        // weight keeps the free end below the shoulder even in a two-handed cheer.
        public int Drape => Math.Clamp(Shoulder / 4 - 5, -34, 6);
    }

    private enum Ease { Soft, Launch, Through, Brake }
    private record Frame(int At, int Torso, int Head, Arm Left, Arm Right, Ease Ease = Ease.Soft);
    private record Clip(int Duration, Frame[] Frames, int Accent);
    private static readonly Arm Rest = new(13, -5, -12);
    private static Frame Idle(int time) => new(time, 0, 0, Rest, Rest);

    // Hands lead the return, elbows follow; the last small overshoot settles back on the hips.
    // Separate left and right keys keep the cheer and the shrug from moving in lockstep.
    private static Clip Motion(AvatarEmotion emotion) => emotion switch
    {
        AvatarEmotion.Wave => new(2680, [
            Idle(0),
            new(8, 2, 1, new(15, -7, -13), new(17, -15, -24), Ease.Launch),
            new(16, 0, -2, new(14, -6, -12), new(9, 63, 46), Ease.Through),
            new(23, -2, -3, new(13, -6, -11), new(21, 136, 121), Ease.Brake),
            new(34, -3, 5, new(11, -9, -18), new(104, 181, 194)),
            new(44, -3, 3, new(11, -10, -15), new(105, 163, 148)),
            new(54, -2, 5, new(12, -8, -14), new(103, 182, 195)),
            new(64, -2, 3, new(13, -6, -11), new(104, 166, 153)),
            new(73, -2, 2, new(13, -6, -10), new(102, 181, 192), Ease.Launch),
            new(81, 0, -2, new(15, -7, -12), new(21, 133, 148), Ease.Through),
            new(88, 1, -1, new(15, -7, -12), new(8, 60, 78), Ease.Brake),
            new(95, 1, 0, new(13, -5, -11), new(10, -11, -17)),
            Idle(100)], 5),
        AvatarEmotion.Happy => new(2160, [
            Idle(0),
            new(10, -2, 3, new(18, -22, -28), new(15, -18, -24), Ease.Launch),
            new(19, -1, -2, new(8, 55, 34), new(9, 72, 52), Ease.Through),
            new(27, 1, -5, new(20, 141, 125), new(24, 151, 134), Ease.Brake),
            new(39, 3, -6, new(119, 168, 155), new(127, 172, 164)),
            new(53, 1, -2, new(97, 162, 154), new(100, 166, 157)),
            new(63, -2, 5, new(122, 171, 166), new(115, 166, 156), Ease.Launch),
            new(77, -1, 2, new(23, 146, 153), new(22, 140, 151), Ease.Through),
            new(85, 0, 1, new(8, 64, 76), new(8, 50, 62), Ease.Brake),
            new(94, 1, -1, new(12, -12, -18), new(11, -10, -16)),
            Idle(100)], 4),
        // A hand over the heart avoids the inverted fist a thumbs-up would show
        // halfway through a planar swing. The nod follows the hand, not vice versa.
        AvatarEmotion.Supportive => new(2240, [
            Idle(0),
            new(10, 1, -1, new(15, -7, -13), new(19, 1, -1), Ease.Launch),
            new(23, 1, 1, new(16, -9, -15), new(33, -58, -47), Ease.Brake),
            new(38, -2, 2, new(14, -10, -16), new(29, -117, -129)),
            new(48, -3, 6, new(14, -9, -15), new(28, -119, -127)),
            new(63, -2, -1, new(14, -9, -15), new(28, -116, -125), Ease.Launch),
            new(78, 0, 0, new(15, -7, -13), new(31, -59, -68), Ease.Brake),
            new(93, 1, 0, Rest, new(16, 2, -4)),
            Idle(100)], 3),
        AvatarEmotion.Surprised => new(1880, [
            Idle(0),
            new(11, 1, -2, new(18, -15, -21), new(16, -13, -22), Ease.Launch),
            new(25, -2, 4, new(5, 72, 56), new(6, 79, 68), Ease.Through),
            new(31, -3, 3, new(13, 116, 112), new(14, 124, 119), Ease.Brake),
            new(38, -3, 1, new(45, 154, 158), new(47, 154, 157)),
            new(55, 1, -4, new(37, 143, 149), new(35, 145, 150), Ease.Launch),
            new(64, 1, -2, new(14, 117, 131), new(12, 112, 125), Ease.Through),
            new(74, 1, -1, new(5, 68, 85), new(7, 59, 76), Ease.Brake),
            new(91, -1, 1, new(12, -12, -18), new(11, -10, -16)),
            Idle(100)], 4),
        AvatarEmotion.Thinking => new(2580, [
            Idle(0),
            new(9, 2, -1, new(22, 3, -2), new(17, -8, -15), Ease.Launch),
            new(21, 0, 3, new(22, -86, -73), new(22, -19, -20), Ease.Through),
            new(30, -1, 0, new(1, -138, -129), new(29, -64, -57), Ease.Brake),
            new(43, -3, -5, new(-33, -178, -163), new(16, -92, -90)),
            new(61, -2, -2, new(-33, -177, -162), new(16, -93, -91), Ease.Launch),
            new(74, 0, 0, new(2, -132, -138), new(25, -49, -55), Ease.Through),
            new(82, 1, 2, new(17, -76, -85), new(18, -18, -23), Ease.Brake),
            new(94, 1, -1, new(16, 0, -6), new(15, -1, -11)),
            Idle(100)], 4),
        // Two short phrases separated by a beat. Keep the arms at ease: the jaw
        // and the small nod carry the emphasis, not another full-body gesture.
        AvatarEmotion.Talking => new(2360, [
            Idle(0), new(12, 0, -2, Rest, Rest),
            new(22, 1, 2, new(14, -5, -12), new(15, -3, -11)),
            new(39, 0, 0, Rest, Rest), Idle(49),
            new(60, -1, -2, new(15, -4, -12), Rest),
            new(73, 0, 2, new(14, -5, -12), Rest),
            new(87, 0, -1, Rest, Rest), Idle(100)], 2),
        AvatarEmotion.Sad => new(1960, [
            Idle(0), new(13, 1, -3, new(15, -8, -14), new(16, -7, -13)),
            new(47, -3, -6, new(9, 2, 5), new(8, 1, 7)),
            new(69, -2, -4, new(10, 0, 3), new(9, -2, 3)), Idle(100)], 2),
        _ => new(1250, [
            Idle(0), new(15, 1, -1, Rest, Rest),
            new(42, -2, 6, new(16, -8, -17), new(18, -13, -20)),
            new(73, 1, -2, new(12, -5, -10), new(13, -3, -9)), Idle(100)], 2)
    };

    // The catalog and all portraits reuse the same immutable motion definitions.
    private static readonly IReadOnlyDictionary<AvatarEmotion, Clip> Clips =
        Enum.GetValues<AvatarEmotion>().ToDictionary(e => e, Motion);

    internal static int Duration(AvatarEmotion emotion) => Clips[emotion].Duration;
    private readonly Clip clip = Clips[expression];
    private Frame Pose => play || expression == AvatarEmotion.Neutral ? clip.Frames[0] : clip.Frames[clip.Accent];

    public string Animation()
    {
        var css = new StringBuilder("<style>@media (prefers-reduced-motion:no-preference){");
        void Track(string name, Func<Frame, int> angle)
        {
            css.Append($".{name}{{animation:{name} {clip.Duration}ms both}}@keyframes {name}{{");
            foreach (var frame in clip.Frames)
            {
                var curve = frame.Ease switch
                {
                    Ease.Launch => "cubic-bezier(.44,0,.75,.49)",
                    Ease.Through => "linear",
                    Ease.Brake => "cubic-bezier(.24,.51,.5,1)",
                    _ => "cubic-bezier(.38,0,.38,1)"
                };
                css.Append($"{frame.At}%{{transform:rotate({angle(frame)}deg);animation-timing-function:{curve}}}");
            }
            css.Append('}');
        }
        Track("spine", f => f.Torso);
        Track("nod", f => f.Head);
        foreach (var side in new[] { "left", "right" })
        {
            Arm Side(Frame f) => side == "left" ? f.Left : f.Right;
            Track(side + "-upper", f => Side(f).Shoulder);
            if (options.Top == "dress") Track(side + "-drape", f => Side(f).Drape);
            Track(side + "-lower", f => Side(f).Elbow);
            Track(side + "-hand", f => Side(f).Wrist);
        }
        css.Append(AvatarHands.Animation(expression, clip.Duration));
        return css.Append("}</style>").ToString();
    }

    // One projection behind the coat and one in front. Their shoulder bones use the exact
    // same local rotation, so a bent sleeve can cross the chest without detaching at the elbow.
    public string Arms(bool front)
    {
        var top = AvatarCatalog.Color(nameof(options.TopColor), options.TopColor);
        var skin = AvatarCatalog.Color(nameof(options.Skin), options.Skin);
        var tee = options.Top == "tee";
        var sleeve = options.Top switch { "dress" => "#fff1d9", "tee" => skin, _ => top };
        var s = new StringBuilder($"<g data-avatar-layer=\"arms-{(front ? "front" : "back")}\" stroke-linejoin=\"round\" stroke-linecap=\"round\">");
        foreach (var left in new[] { false, true })
        {
            var side = left ? "left" : "right";
            var arm = left ? Pose.Left : Pose.Right;
            s.Append($"<g data-side=\"{side}\" transform=\"translate({(left ? 119 : 201)} 242) scale({(left ? -1 : 1)} 1)\">");
            if (!front && options.Top == "dress")
                s.Append($"<g data-over-sleeve=\"{side}\" class=\"{side}-drape\" transform=\"rotate({arm.Drape})\">{AvatarWardrobe.OverSleeve}</g>");
            s.Append($"<g data-bone=\"shoulder\" class=\"{side}-upper\" transform=\"rotate({arm.Shoulder})\">");
            if (!front)
            {
                s.Append($"<path d=\"M-12 0C-12-17 12-17 12 0L12 12H-12Z\" fill=\"{top}\" stroke=\"#253e34\" stroke-opacity=\".2\"/>");
            }
            else
            {
                // Keep the shoulder seam behind the body, but bring the upper arm forward
                // with the elbow. Otherwise a bare forearm seems to grow out of a T-shirt.
                s.Append($"<path d=\"M-11 8Q0 3 11 8L11 {Upper}a11 11 0 0 1-22 0Z\" fill=\"{sleeve}\" stroke=\"#253e34\" stroke-opacity=\".17\"/>");
                if (options.Top == "dress") s.Append(AvatarWardrobe.ShoulderTrim);
                if (tee)
                    s.Append($"<path d=\"M-12 7Q0 1 12 7L13 23Q0 27-13 23Z\" fill=\"{top}\" stroke=\"#253e34\" stroke-opacity=\".23\"/><path d=\"M-11 20q11 4 22 0\" stroke=\"#fff\" opacity=\".28\"/>");
                s.Append($"<g transform=\"translate(0 {Upper})\"><g data-bone=\"elbow\" class=\"{side}-lower\" transform=\"rotate({arm.Elbow})\">");
                s.Append($"<path d=\"M-10.5 0C-10-14 10-14 10.5 0Q11 19 7 {Lower}h-14Q-11 19-10.5 0Z\" fill=\"{sleeve}\" stroke=\"#253e34\" stroke-opacity=\".18\"/>");
                s.Append($"<g transform=\"translate(0 {Lower})\"><g data-bone=\"wrist\" class=\"{side}-hand\" transform=\"rotate({arm.Wrist})\">");
                s.Append(AvatarHands.Draw(skin, expression, left, play));
                s.Append("</g></g>");
                if (AvatarWardrobe.Cuff(options.Top) is { } cuff)
                    s.Append(cuff);
                else if (!tee)
                    s.Append($"<path d=\"M-9 37q9 2 18 0l-1 10q-8 2-16 0Z\" fill=\"{top}\" stroke=\"#182e27\" stroke-opacity=\".25\"/><path d=\"M-7 39q7 2 14 0\" stroke=\"#fff\" opacity=\".2\"/>");
                s.Append("</g></g>");
            }
            s.Append("</g></g>");
        }
        return s.Append("</g>").ToString();
    }
}
