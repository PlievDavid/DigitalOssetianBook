using IronLanguage.Web.Models;

namespace IronLanguage.Web.Services;

// Draw from the wrist (0,0), along the local +Y axis. The other hand uses the mirrored
// shoulder frame. The first six units of every palm tuck into the cuff even at full flexion.
internal static class AvatarHands
{
    private const string Relaxed = """
        <path d="M-6-5L-7 4Q-9 10-7 16L-5 24C-4 27-1 26-1 24Q1 28 3 25Q6 26 7 22L8 16C11 18 13 16 11 12L7 5L6-5Z"/>
        <path d="M-1 24l-2-8m6 9-2-9m6 6-2-7m3 1-3-7" fill="none" stroke-opacity=".23"/>
        """;
    // Matching path commands let the four fingers extend while the thumb swings clear.
    // The compressed fallback keeps the gesture legible in engines without CSS path morphing.
    private const string Tucked = "M-6-5L-7 4Q-8 9-7 15L-6 22C-6 25-4 26-3 23L-3.5 16L-2 24C-2 27 1 27 1 24L0 16L2 24C2 27 5 26 5 23L4 16L6 22C7 24 9 23 8 20L7 15Q6 10 6 10L8 16C10 19 13 16 11 12L7 5Q6 3 6-5Z";
    private const string Spread = "M-6-5L-8 5Q-11 9-11 15L-15 24C-16 27-13 29-11 26L-6 18L-9 31C-10 35-5 36-4 32L-1 20L-1 35C-1 39 4 39 4 35L4 20L8 32C9 35 13 34 12 30L10 19Q9 15 11 14L17 18C21 20 23 16 20 13L12 6Q7 3 6-5Z";
    private const string Open = $"""
        <path class="fingers" d="{Spread}"/>
        <path d="M10 14q-7 1-8-6m-10 6q4 4 11 2M-3 3q4 2 7 0" fill="none" stroke-opacity=".24" stroke-width="1.2"/>
        """;
    private const string Thumb = """
        <path d="M-6-5L-8 3Q-12 5-11 9L-10 19Q-10 23-5 23H0L1 32C2 38 8 37 8 31L9 22Q14 15 12 9L7 4L6-5Z"/>
        <path d="M-9 5H0C5 5 5 10 1 11H-8M-10 11H1Q6 14 2 17H-9M-9 17H1Q5 21 0 23M9 22Q10 14 5 12" fill="none" stroke-opacity=".36" stroke-width="1.3"/>
        """;
    private const string Point = """
        <path d="M-6-5L-9 5Q-12 10-10 18C-9 20-6 21-4 19Q-1 22 2 20L4 32C5 36 10 35 10 31L9 16L13 12C16 9 14 6 11 7L7 9L6-5Z"/>
        <path d="M-4 19l-1-8m7 9-1-8m6-3 2 7" fill="none" stroke-opacity=".29"/>
        """;

    public static string Animation(AvatarEmotion expression, int duration)
    {
        if (expression is AvatarEmotion.Neutral or AvatarEmotion.Sad) return "";
        // Change from a side view to a palm view at speed rather than cross-fading two hands.
        var css = $$$"""
            .rest-palm,.gesture-palm{animation:unfold {{{duration}}}ms steps(1,end) both}
            .rest-palm{animation-name:fold}
            @keyframes unfold{0%,88%,100%{opacity:0}14%{opacity:1}}
            @keyframes fold{0%,88%,100%{opacity:1}14%{opacity:0}}
            """;
        if (expression is AvatarEmotion.Thinking or AvatarEmotion.Supportive) return css;
        return css + $$$"""
            .gesture-palm .fingers{animation:spread {{{duration}}}ms ease-in-out both}
            @keyframes spread{0%,14%,88%,100%{transform:scale(.62,.68)}28%,73%{transform:scale(1)}}
            @supports (d:path("M0 0L1 1")){
              @keyframes spread{0%,14%,88%,100%{d:path("{{{Tucked}}}")}28%,73%{d:path("{{{Spread}}}")}}
            }
            """;
    }

    public static string Draw(string skin, AvatarEmotion expression, bool left, bool animate)
    {
        var pose = expression switch
        {
            AvatarEmotion.Wave when !left => Open,
            AvatarEmotion.Happy or AvatarEmotion.Surprised => Open,
            AvatarEmotion.Supportive when !left => Thumb,
            AvatarEmotion.Thinking when left => Point,
            _ => Relaxed
        };
        var palm = animate && pose != Relaxed
            ? $"<g class=\"rest-palm\">{Relaxed}</g><g class=\"gesture-palm\" opacity=\"0\">{pose}</g>"
            : pose;
        return $"<g data-bone=\"hand\" fill=\"{skin}\" stroke=\"#572f22\" stroke-opacity=\".3\" stroke-width=\"1\">{palm}</g>";
    }
}
