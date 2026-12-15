using System.Text;
using IronLanguage.Web.Models;
using static System.FormattableString;

namespace IronLanguage.Web.Services;

// In the wrist frame +Y follows the fingers. The opposite arm mirrors this entire chain,
// including the thumb. No silhouette swaps: even the return uses the same finger bones.
internal static class AvatarHands
{
    private enum Pose { Relaxed, Open, Heart, Chin, Brace }
    private record Digit(string Id, double X, double Y, double Length, double Tip, double Radius,
        int Rest, int Spread, int At);
    private static readonly Digit[] Fingers =
    [
        new("little", -6.4, 12.4, 5.4, 5.0, 2.04,  6, -18, 19),
        new("ring",   -2.2, 13.4, 6.9, 6.0, 2.24,  4,  -8, 17),
        new("middle",  2.1, 14.2, 7.6, 7.0, 2.27,  2,   2, 15),
        new("index",   6.4, 13.3, 7.1, 6.0, 2.23, -1,  12, 14)
    ];
    private static readonly Digit Thumb = new("thumb", 5, 6.8, 6.4, 5.4, 2.65, 23, 62, 12);

    private static Pose Gesture(AvatarEmotion expression, bool left) => expression switch
    {
        AvatarEmotion.Wave when !left => Pose.Open,
        AvatarEmotion.Happy or AvatarEmotion.Surprised => Pose.Open,
        AvatarEmotion.Supportive when !left => Pose.Heart,
        AvatarEmotion.Thinking => left ? Pose.Chin : Pose.Brace,
        _ => Pose.Relaxed
    };

    // Looking at the backs of lowered hands, the thumb and index are on the
    // torso side (local -X). Only the open palm turns towards the viewer.
    private static double Knuckle(Digit finger, Pose pose) => pose == Pose.Open ? finger.X : -finger.X;

    private static (int Angle, int Bend) Joint(Digit finger, Pose pose)
    {
        if (finger == Thumb) return pose switch
        {
            Pose.Open => (Thumb.Spread, -15),
            Pose.Heart => (-54, 18),
            Pose.Chin => (-39, 23),
            Pose.Brace => (-45, 24),
            _ => (-Thumb.Rest, 9)
        };
        return pose switch
        {
            Pose.Open => (finger.Spread, finger.Id == "little" ? 4 : 1),
            Pose.Heart => (-finger.Spread / 3, -1),
            Pose.Chin => (-finger.Spread / 4, 3),
            Pose.Brace => (-finger.Spread / 4, -3),
            _ => (-finger.Rest, finger.Id is "little" or "ring" ? 9 : 6)
        };
    }

    public static string Animation(AvatarEmotion expression, int duration)
    {
        var css = new StringBuilder();
        var poses = new[] { Gesture(expression, false), Gesture(expression, true) };
        foreach (var pose in poses.Distinct().Where(p => p != Pose.Relaxed))
        {
            // The palm narrows as it turns edge-on. Its width never goes to zero;
            // the wrist and articulated phalanges stay rigid throughout the roll.
            if (pose == Pose.Open)
            {
                css.Append($".Open-palm{{animation:Open-palm {duration}ms ease-in-out both}}");
                css.Append("@keyframes Open-palm{0%,12%,27%,77%,92%,100%{transform:scaleX(1)}19.5%,84.5%{transform:scaleX(.52)}}");
                css.Append($".Open-creases{{animation:Open-creases {duration}ms ease-in-out both}}");
                css.Append("@keyframes Open-creases{0%,19.5%,84.5%,100%{opacity:0}27%,77%{opacity:1}}");
            }
            foreach (var finger in Fingers.Append(Thumb))
            {
                var rest = Joint(finger, Pose.Relaxed);
                var held = Joint(finger, pose);
                var key = $"{pose}-{finger.Id}";
                // Open progressively from the index towards the little finger. The second
                // phalanx follows the knuckle; the outer fingers soften first on the way down.
                void Track(string joint, int start, int end, int offset)
                {
                    if (start == end) return;
                    var name = $"{key}-{joint}";
                    var at = finger.At + offset;
                    string Value(int value) => $"rotate({-value}deg)";
                    css.Append($".{name}{{animation:{name} {duration}ms ease-in-out both}}@keyframes {name}{{");
                    css.Append($"0%,{at}%,{104 - at}%,100%{{transform:{Value(start)}}}");
                    css.Append($"{at + 15}%,{89 - at}%{{transform:{Value(end)}}}}}");
                }
                Track("base", rest.Angle, held.Angle, 0);
                Track("tip", rest.Bend, held.Bend, 2);
                if (pose == Pose.Open)
                {
                    var x = Knuckle(finger, pose);
                    css.Append($".{key}-roll{{animation:{key}-roll {duration}ms ease-in-out both}}@keyframes {key}-roll{{");
                    css.Append(Invariant($"0%,12%,92%,100%{{transform:translateX({-x}px)}}27%,77%{{transform:translateX({x}px)}}}}"));
                }
            }
        }
        return css.ToString();
    }

    public static string Draw(string skin, AvatarEmotion expression, bool left, bool animate)
    {
        var pose = Gesture(expression, left);
        var s = new StringBuilder($"<g data-bone=\"hand\" fill=\"{skin}\" stroke=\"#572f22\" stroke-opacity=\".32\" stroke-width=\".82\">");
        var start = animate ? Pose.Relaxed : pose;
        void DrawFinger(Digit finger)
        {
            var (angle, bend) = Joint(finger, start);
            var key = $"{pose}-{finger.Id}";
            var r = finger.Radius;
            var w = r - .16;
            var length = finger.Length;
            var tip = finger.Tip;
            s.Append(Invariant($"<g data-finger=\"{finger.Id}\" transform=\"translate(0 {finger.Y})\">"));
            s.Append(Invariant($"<g class=\"{key}-roll\" transform=\"translate({Knuckle(finger, start)} 0)\">"));
            s.Append($"<g data-joint=\"base\" class=\"{key}-base\" transform=\"rotate({-angle})\">");
            s.Append(Invariant($"<path d=\"M{-r} -1Q{-r - .1} 2 {-w} {length}M{w} {length}Q{r + .1} 2 {r} -1\"/>"));
            s.Append(Invariant($"<path stroke=\"none\" d=\"M{-r} -1L{-w} {length}H{w}L{r} -1Z\"/>"));
            s.Append(Invariant($"<g transform=\"translate(0 {length})\"><g data-joint=\"tip\" class=\"{key}-tip\" transform=\"rotate({-bend})\">"));
            s.Append(Invariant($"<circle r=\"{w - .05:0.##}\" stroke=\"none\"/>"));
            s.Append(Invariant($"<path d=\"M{-w} -.45L{.1 - w} {tip - 1.8}Q{.2 - w} {tip} 0 {tip}T{w - .1} {tip - 1.8}L{w} -.45\"/>"));
            s.Append("</g></g></g></g></g>");
        }
        DrawFinger(Thumb);
        foreach (var finger in Fingers) DrawFinger(finger);
        // The soft knuckle arc covers the roots of the fingers and the cuff covers the wrist.
        s.Append($"<g class=\"{pose}-palm\">");
        s.Append("""
            <path d="M-5.8-4Q-5.7 1-7.5 5Q-9 9-8.5 12.8Q-8 15-2 15.4Q7 15.8 8.6 13.5Q9.2 8 7.1 4L5.8-4Z" stroke="none"/>
            <path d="M-5.8-4Q-5.7 1-7.5 5Q-9 9-8.5 12.8Q-8.3 13.9-7.2 14.2M7.5 14.3Q8.3 14.1 8.6 13.5Q9.2 8 7.1 4L5.8-4" fill="none"/>
            <path d="M-3.5 2q3.5 1.8 7 0" fill="none" stroke-opacity=".16"/>
            """);
        if (pose == Pose.Open)
            s.Append($"<path class=\"Open-creases\" opacity=\"{(animate ? 0 : 1)}\" d=\"M7 11Q3 10 2 6M-6 10q3 2 6 1\" fill=\"none\" stroke-opacity=\".2\"/>");
        return s.Append("</g></g>").ToString();
    }
}
