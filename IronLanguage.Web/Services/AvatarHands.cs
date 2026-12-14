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

    // The thumb rolls under the palm when presenting the back of the hand to the viewer.
    private static (int Angle, int Bend, int ThumbOffset) Joint(Digit finger, Pose pose)
    {
        if (finger == Thumb) return pose switch
        {
            Pose.Open => (Thumb.Spread, -15, 0),
            Pose.Heart => (-54, 18, -10),
            Pose.Chin => (-39, 23, -10),
            Pose.Brace => (-45, 24, -10),
            _ => (Thumb.Rest, -14, 0)
        };
        return pose switch
        {
            Pose.Open => (finger.Spread, finger.Id == "little" ? 4 : 1, 0),
            Pose.Heart => (finger.Spread / 3, 1, 0),
            Pose.Chin => (finger.Spread / 4, -3, 0),
            Pose.Brace => (finger.Spread / 4, 3, 0),
            _ => (finger.Rest, finger.Id is "little" or "ring" ? 9 : 6, 0)
        };
    }

    public static string Animation(AvatarEmotion expression, int duration)
    {
        var css = new StringBuilder();
        var poses = new[] { Gesture(expression, false), Gesture(expression, true) };
        foreach (var pose in poses.Distinct().Where(p => p != Pose.Relaxed))
        {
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
                    string Value(int value) => joint == "roll" ? $"translateX({value}px)" : $"rotate({-value}deg)";
                    css.Append($".{name}{{animation:{name} {duration}ms ease-in-out both}}@keyframes {name}{{");
                    css.Append($"0%,{at}%,{104 - at}%,100%{{transform:{Value(start)}}}");
                    css.Append($"{at + 15}%,{89 - at}%{{transform:{Value(end)}}}}}");
                }
                Track("base", rest.Angle, held.Angle, 0);
                Track("tip", rest.Bend, held.Bend, 2);
                Track("roll", rest.ThumbOffset, held.ThumbOffset, 0);
            }
        }
        return css.ToString();
    }

    public static string Draw(string skin, AvatarEmotion expression, bool left, bool animate)
    {
        var pose = Gesture(expression, left);
        var s = new StringBuilder($"<g data-bone=\"hand\" fill=\"{skin}\" stroke=\"#572f22\" stroke-opacity=\".32\" stroke-width=\".82\">");
        void DrawFinger(Digit finger)
        {
            var (angle, bend, offset) = Joint(finger, animate ? Pose.Relaxed : pose);
            var key = $"{pose}-{finger.Id}";
            var r = finger.Radius;
            var w = r - .16;
            var length = finger.Length;
            var tip = finger.Tip;
            s.Append(Invariant($"<g data-finger=\"{finger.Id}\" transform=\"translate({finger.X} {finger.Y})\">"));
            if (finger == Thumb) s.Append($"<g class=\"{key}-roll\" transform=\"translate({offset} 0)\">");
            s.Append($"<g data-joint=\"base\" class=\"{key}-base\" transform=\"rotate({-angle})\">");
            s.Append(Invariant($"<path d=\"M{-r} -1Q{-r - .1} 2 {-w} {length}M{w} {length}Q{r + .1} 2 {r} -1\"/>"));
            s.Append(Invariant($"<path stroke=\"none\" d=\"M{-r} -1L{-w} {length}H{w}L{r} -1Z\"/>"));
            s.Append(Invariant($"<g transform=\"translate(0 {length})\"><g data-joint=\"tip\" class=\"{key}-tip\" transform=\"rotate({-bend})\">"));
            s.Append(Invariant($"<circle r=\"{w - .05:0.##}\" stroke=\"none\"/>"));
            s.Append(Invariant($"<path d=\"M{-w} -.45L{.1 - w} {tip - 1.8}Q{.2 - w} {tip} 0 {tip}T{w - .1} {tip - 1.8}L{w} -.45\"/>"));
            s.Append("</g></g></g>");
            if (finger == Thumb) s.Append("</g>");
            s.Append("</g>");
        }
        DrawFinger(Thumb);
        foreach (var finger in Fingers) DrawFinger(finger);
        // The soft knuckle arc covers the roots of the fingers and the cuff covers the wrist.
        s.Append("""
            <path d="M-5.8-4Q-5.7 1-7.5 5Q-9 9-8.5 12.8Q-4 14.4 1 14.7Q5 14.8 8.6 13.5Q9.2 8 7.1 4L5.8-4Z" stroke="none"/>
            <path d="M-5.8-4Q-5.7 1-7.5 5Q-9 9-8.5 12.8M8.6 13.5Q9.2 8 7.1 4L5.8-4" fill="none"/>
            <path d="M-3.5 2q3.5 1.8 7 0" fill="none" stroke-opacity=".16"/>
            """);
        if (pose == Pose.Open)
            s.Append("<path d=\"M7 11Q3 10 2 6M-6 10q3 2 6 1\" fill=\"none\" stroke-opacity=\".2\"/>");
        return s.Append("</g>").ToString();
    }
}
