using System.Text;
using IronLanguage.Web.Models;

namespace IronLanguage.Web.Services;

/// <summary>Shared, versioned SVG renderer. Expressions and poses do not modify saved appearance.</summary>
public static class AvatarRenderer
{
    public const string Version = "13";
    public static string SceneUrl(string background) =>
        $"/avatars/render?v={Version}&Background={Uri.EscapeDataString(background)}&sceneOnly=true";

    public static string SceneSvg(string background, bool idle = false) =>
        AvatarBackdrop.Render(background, idle);

    public static string Url(AvatarOptions options, AvatarEmotion emotion = AvatarEmotion.Neutral, bool portrait = false)
    {
        var display = options.ForDisplay();
        return "/avatars/render?v=" + Version + "&" + string.Join("&", AvatarCatalog.Groups.Select(g => $"{g.Property}={Uri.EscapeDataString(display.Get(g.Property))}"))
            + $"&emotion={emotion}&portrait={portrait.ToString().ToLowerInvariant()}";
    }

    public static string OutfitUrl(AvatarOptions o)
    {
        o = o.ForDisplay();
        return $"/avatars/render?v={Version}&outfitOnly=true&Gender={Uri.EscapeDataString(o.Gender)}"
            + $"&Top={Uri.EscapeDataString(o.Top)}"
            + $"&TopColor={Uri.EscapeDataString(o.TopColor)}&Skin={Uri.EscapeDataString(o.Skin)}";
    }

    public static string OutfitSvg(AvatarOptions o)
    {
        o = o.ForDisplay();
        string box = o.Top is "cherkeska" or "dress" ? "74 200 172 288" : "75 200 170 166";
        string skin = AvatarCatalog.Color(nameof(o.Skin), o.Skin);
        string bareArms = o.Top == "tee"
            ? $"[data-bone=shoulder] > path[fill='{skin}'], [data-bone=elbow] > path[fill='{skin}'] {{ display: none; }}"
            : "";
        var outfit = $$"""
            viewBox="{{box}}" fill="none">
            <style>
              {{bareArms}}
              [data-avatar-background], [data-avatar-layer=head], [data-avatar-layer=head-back],
              [data-avatar-layer=neck], [data-avatar-layer=pelvis], [data-bone=hand] { display: none; }
            </style>
            """;
        return Svg(new() { Gender = o.Gender, Top = o.Top, TopColor = o.TopColor, Skin = o.Skin, Background = "plain" })
            .Replace("viewBox=\"0 0 320 520\" fill=\"none\">", outfit, StringComparison.Ordinal);
    }

    public static string Svg(AvatarOptions o, AvatarEmotion emotion = AvatarEmotion.Neutral, bool portrait = false, bool animate = false, bool idle = false)
    {
        if (!o.IsValid || !Enum.IsDefined(emotion)) throw new ArgumentException("Unknown avatar option.");
        o = o.ForDisplay();
        var geometry = new AvatarGeometry(o);
        var skin = AvatarCatalog.Color(nameof(o.Skin), o.Skin);
        var hair = AvatarCatalog.Color(nameof(o.HairColor), o.HairColor);
        var top = AvatarCatalog.Color(nameof(o.TopColor), o.TopColor);
        var skinShadow = Mix(skin, "#75472e", .18);
        var topShadow = Mix(top, "#142a25", .25);
        var s = new StringBuilder();
        void Add(string svg) => s.Append(svg);
        Add($$"""
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="{{(portrait ? geometry.Portrait : "0 0 320 520")}}" fill="none">
        <defs>
          <linearGradient id="skin" x1="0" y1="0" x2="1" y2="1"><stop stop-color="{{skin}}"/><stop offset=".6" stop-color="{{skin}}"/><stop offset="1" stop-color="{{skinShadow}}"/></linearGradient>
          <linearGradient id="hair" x1="0" y1="0" x2="1" y2="1"><stop stop-color="{{hair}}"/><stop offset=".6" stop-color="{{hair}}"/><stop offset="1" stop-color="#171c1c"/></linearGradient>
          <linearGradient id="top" x1="0" y1="0" x2=".9" y2="1"><stop stop-color="{{top}}"/><stop offset=".65" stop-color="{{top}}"/><stop offset="1" stop-color="{{topShadow}}"/></linearGradient>
          {{AvatarTrousers.ChinoGradient}}
          <linearGradient id="iris" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#50342a"/><stop offset="1" stop-color="#9d704b"/></linearGradient>
          <radialGradient id="blush"><stop stop-color="#c47562" stop-opacity=".28"/><stop offset="1" stop-color="#c47562" stop-opacity="0"/></radialGradient>
          <pattern id="knit" width="6" height="6" patternUnits="userSpaceOnUse"><path d="m0 0 3 3 3-3" stroke="#fff" opacity=".055"/></pattern>
        </defs>
        """);
        var play = animate && !portrait;
        var breathe = idle && !animate && !portrait && emotion == AvatarEmotion.Neutral;
        if (breathe) Add(AvatarIdle.Motion);
        var rig = new AvatarRig(o, emotion, play);
        if (play)
        {
            Add(emotion == AvatarEmotion.Talking ? Conversation : Motion);
            Add(rig.Animation());
        }
        if (play || breathe) Add(AvatarFootwork.Motion(emotion, breathe));
        Add(AvatarBackdrop.InFrame(o.Background));
        Add("<ellipse cx=\"160\" cy=\"495\" rx=\"76\" ry=\"9\" fill=\"#536347\" opacity=\".14\"/>");
        Add($"<g data-avatar-layer=\"body\" transform=\"{geometry.Body}\"><g data-avatar-layer=\"pelvis\">");
        var outfit = AvatarWardrobe.Outfit(o.Top);
        Add(AvatarFootwork.Legs(outfit is not null, o.Bottom));
        Add("</g><g class=\"weight-shift\" transform=\"translate(160 337)\"><g data-bone=\"spine\" class=\"spine\"><g transform=\"translate(-160 -337)\">");
        const string HeadPivot = "<g transform=\"translate(160 206)\"><g class=\"nod\"><g transform=\"translate(-160 -206)\">";
        Add(HeadPivot);
        Add($"<g data-avatar-layer=\"head-back\" transform=\"{geometry.Head}\">");
        // A continuous scalp joins every fringe to the temples, independently of face shape.
        Add("<path data-avatar-layer=\"scalp\" d=\"M106 139C99 125 96 102 103 82C111 59 130 47 160 47C191 47 210 61 217 83C225 104 221 126 214 139L205 120L115 120Z\" fill=\"url(#hair)\"/>");
        // The entire back section, including its shine, stays behind raised sleeves and ears.
        if (o.Hair is "long" or "bob")
        {
            var ends = o.Hair == "long" ? "L232 267q-37 13-53-15-34 28-85 7Z" : "L223 198q-14 16-33 9-27 10-53 0-23 8-40-7Z";
            Add($"<g data-avatar-layer=\"hair-back\"><path d=\"M102 94Q96 48 158 48q69-2 65 62{ends}\" fill=\"url(#hair)\"/>");
            if (o.Hair == "long")
                Add("<path d=\"M106 150q-9 40-4 83m109-77q8 45 4 78\" stroke=\"#fff\" stroke-opacity=\".1\" stroke-width=\"3\"/>");
            Add("</g>");
        }
        if (o.Hair == "braid") Add(AvatarWardrobe.BraidBack);
        if (o.Hair == "ponytail")
        {
            Add("<path d=\"M211 79q42-9 32 53l-10 62q-19-5-17-38l-5-54Z\" fill=\"url(#hair)\"/><path d=\"m217 91 19 4\" stroke=\"#d6b470\" stroke-width=\"6\"/>");
        }
        Add("</g></g></g></g>");
        // Neck and body.
        Add($$"""
        <g data-avatar-layer="neck" transform="{{geometry.Neck}}"><path d="M143 190h34v38q-14 20-34 0Z" fill="url(#skin)"/>
        <path d="M143 192h34v16q-15 8-34-1Z" fill="#894c37" opacity=".18"/></g>
        """);
        Add(rig.Arms(front: false));
        Add("<g data-avatar-layer=\"torso\">");
        var fabric = "top";
        if (geometry.Fit > 0)
        {
            // A single, opaque fabric surface. Soften the fall of light across the
            // whole garment instead of drawing anatomy or adding a separate overlay.
            fabric = "drape";
            Add($$"""
                <defs><radialGradient id="drape" cx=".5" cy=".29" r=".7" gradientTransform="translate(0 .29) scale(1 .46) translate(0 -.29)">
                  <stop stop-color="{{Mix(top, "#fff9ef", .025 * geometry.Fit)}}"/>
                  <stop offset=".48" stop-color="{{top}}"/>
                  <stop offset=".84" stop-color="{{Mix(top, "#142a25", .04 * geometry.Fit)}}"/>
                  <stop offset="1" stop-color="{{top}}"/>
                </radialGradient></defs>
                """);
        }
        Add($"<path d=\"{geometry.Torso}\" fill=\"url(#{fabric})\" stroke=\"#263e36\" stroke-opacity=\".25\" stroke-width=\"1.4\"/>");
        if (o.Top == "hoodie")
            Add("<path d=\"M133 219q-17-30 28-25 39-3 28 25l-11 15-17-9-16 10Z\" fill=\"url(#top)\" stroke=\"#253e34\" stroke-opacity=\".45\"/><path d=\"m150 231 1 30m20-30-1 30m-36 42 12-11h29l11 11v15h-52Z\" stroke=\"#fff\" stroke-opacity=\".27\" stroke-width=\"2\"/>");
        else if (o.Top == "shirt")
            Add("<path d=\"m140 218 20 12-14 14-12-21m45-5-19 12 13 14 14-20M160 230v109m-35-72h21v21h-21Z\" stroke=\"#ecf0e5\" stroke-opacity=\".6\" stroke-width=\"2\"/>");
        else if (outfit is not null)
            Add(outfit);
        else
            Add("<path d=\"M139 221q20 22 41-1m-62 111q39 9 83 0\" stroke=\"#ecf0e5\" stroke-opacity=\".28\" stroke-width=\"3\"/>");
        if (o.Top == "jacket")
            Add("""
            <path d="M149 225h23l5 114h-33Z" fill="#e9e3d3"/>
            <path d="m141 220 11 9-6 37-14-23Zm36 0-10 9 8 37 15-23Z" fill="url(#top)" stroke="#e9e3d3" stroke-opacity=".35" stroke-width="2"/>
            <path d="m143 265-1 66m34-66 2 66m-57-52 13-5m50 5 13-5" stroke="#182e27" stroke-opacity=".4" stroke-width="2"/>
            """);
        if (o.Top == "shirt")
            Add("<g fill=\"#eee8db\"><circle cx=\"160\" cy=\"255\" r=\"2\"/><circle cx=\"160\" cy=\"277\" r=\"2\"/><circle cx=\"160\" cy=\"299\" r=\"2\"/><circle cx=\"160\" cy=\"321\" r=\"2\"/></g>");
        if (o.Top == "knit") Add("<path d=\"m119 241 81-1 4 86q-38 11-89 0Z\" fill=\"url(#knit)\"/>");
        if (outfit is null) Add("<path d=\"m129 264-5 47m64-47 4 48m-61 9 17 3m25-3 13-4\" stroke=\"#152d27\" opacity=\".15\" stroke-width=\"2\"/>");
        Add("</g>");
        if (o.Accessory == "scarf")
            Add("<g data-avatar-layer=\"scarf\"><path d=\"M134 216q27 19 53-1l3 16q-20 20-59 1ZM153 232h20l-2 51-19-3Z\" fill=\"#bb8c5b\"/><path d=\"m156 250 15 2m-16 9 16 2\" stroke=\"#ebd6b9\" stroke-width=\"2\"/></g>");
        Add(HeadPivot);
        Add($"<g data-avatar-layer=\"head\" transform=\"{geometry.Head}\">");
        // Ears are behind an opaque face, including the jaw over the neck.
        Add("<g data-avatar-layer=\"ears\">");
        Add("<ellipse cx=\"107\" cy=\"139\" rx=\"13\" ry=\"22\" fill=\"url(#skin)\"/><ellipse cx=\"213\" cy=\"139\" rx=\"13\" ry=\"22\" fill=\"url(#skin)\"/><path d=\"M104 130q-8 7 3 18m109-18q8 7-3 18\" stroke=\"#92553d\" stroke-opacity=\".4\" stroke-width=\"2\"/>");
        Add("</g>");
        var face = geometry.Face();
        Add($"<path data-avatar-layer=\"face\" d=\"{face}\" fill=\"url(#skin)\"/>");
        Add("<ellipse cx=\"127\" cy=\"159\" rx=\"19\" ry=\"14\" fill=\"url(#blush)\"/><ellipse cx=\"193\" cy=\"159\" rx=\"19\" ry=\"14\" fill=\"url(#blush)\"/>");
        Add(geometry.Features());
        var eyeY = emotion == AvatarEmotion.Sad ? 139 : 134;
        var hasGlasses = o.Accessory is "glasses" or "roundglasses";
        Add(Eyes(o, emotion, eyeY, play, breathe));
        // Mirror the lifted inner corners for sadness. Keep the brows above either frame.
        var browsY = eyeY - (hasGlasses ? 23 : 15) - (emotion == AvatarEmotion.Surprised ? 5 : 0);
        var lift = emotion == AvatarEmotion.Sad ? 6 : 0;
        var browCurve = o.Brows == "straight" ? -1 : (o.Age, o.Gender) switch
        {
            ("child", "female") => -5, ("child", "male") => -4,
            (_, "female") => -6, (_, "male") => -3, _ => -4
        };
        var browWidth = (o.Brows == "bold" ? 5 : 3) + (o.Gender == "male" ? 1 : 0);
        var rightY = browsY - (emotion == AvatarEmotion.Thinking ? 4 : 0);
        var outer = o.Gender == "male" && o.Age != "child" ? 117 : 120;
        var reach = 141 - outer;
        var arch = o.Gender == "female" && o.Age != "child" ? 7 : 10;
        Add($"<g data-avatar-layer=\"brows\" stroke=\"{hair}\" stroke-width=\"{browWidth}\" stroke-linecap=\"round\"><path d=\"M{outer} {browsY}q{arch} {browCurve} {reach} -{lift}M{320 - outer} {rightY}q-{arch} {browCurve} -{reach} -{lift}\"/></g>");
        // A darker contour keeps the smile readable without a white line below it.
        var (lip, shadow) = o.Skin switch
        {
            "deep" => ("#361c1d", "#32191b"),
            "brown" => ("#542926", "#472222"),
            "tan" => ("#733b31", "#62372e"),
            _ => ("#854c3e", "#62372e")
        };
        Add($"<g data-avatar-layer=\"mouth\" color=\"{lip}\" fill=\"{shadow}\">");
        Add(emotion switch
        {
            AvatarEmotion.Happy => """
                <path d="M140 174q20 7 40 0-3 23-20 23t-20-23Z"/>
                <path d="M149 191Q160 184 171 191Q160 201 149 191Z" fill="#b76959"/>
                """,
            AvatarEmotion.Surprised => "<ellipse cx=\"160\" cy=\"182\" rx=\"9\" ry=\"13\"/>",
            AvatarEmotion.Sad => "<path d=\"M147 184q13-9 26 0\" stroke=\"currentColor\" fill=\"none\" stroke-width=\"2.6\" stroke-linecap=\"round\"/>",
            AvatarEmotion.Thinking => "<path d=\"M151 179q11 5 21-2\" stroke=\"currentColor\" fill=\"none\" stroke-width=\"2.6\" stroke-linecap=\"round\"/>",
            AvatarEmotion.Talking when play =>
                $"""
                <g class="lips-rest">{RestingMouth}</g>
                <g class="syllable" opacity="0">
                  <g class="wide-sound">{TalkingMouth}</g>
                  <path class="round-sound" opacity="0" d="M142 184C142 173 178 173 178 184C178 196 142 196 142 184"/>
                </g>
                """,
            AvatarEmotion.Talking => TalkingMouth,
            _ => RestingMouth
        });
        Add("</g>");
        // The cropped part and braid have their own strand highlights.
        Add("<g data-avatar-layer=\"hair-front\">");
        Add(o.Hair switch
        {
            "crop" => AvatarWardrobe.Crop,
            "braid" => AvatarWardrobe.BraidFront,
            "short" => "<path d=\"M104 117 101 82q-3-28 20-27l-1-8 16 4q17-17 29-6 25-10 34 6 23-1 25 25l-9 42-11-24-3-9q-48 21-83 3l-4 29Z\" fill=\"url(#hair)\"/>",
            "waves" => "<path d=\"m103 126-5-26-8-5 11-12q-13-15 3-23l-3-10 17 1q-2-17 17-12 11-15 27-7 23-9 31 7 21-4 23 16 19 4 10 22 13 11 0 26l-12 23-6-33-10-17q-16 25-48 19l15-19q-23 28-42 23l-10 24Z\" fill=\"url(#hair)\"/>",
            "curls" => "<path d=\"M103 126 96 109q-19-7-9-23-11-17 8-26-4-22 17-23 8-19 26-9 17-16 32-2 22-9 29 11 23-5 27 17 21 7 9 24 12 18-5 29l-13 20-9-30q-14-12-24-5-14-13-28-3-15-9-27 5Z\" fill=\"url(#hair)\"/><g stroke=\"#fff\" opacity=\".13\" stroke-width=\"3\"><path d=\"M112 51q-13 7 0 18m28-29q-12 7 0 18m30-17q-12 7 0 18m31-4q-12 7 0 18M126 68q-10 5 0 15M157 66q-10 6 0 14M188 68q-9 5 0 14\"/></g>",
            "long" => "<path d=\"M105 126q-18-62 23-75 59-21 91 38l-9 36-10-26-21-24q-18 24-57 26l2-8q-9 9-12 29Z\" fill=\"url(#hair)\"/>",
            "bob" => "<path d=\"M103 125q-17-65 20-71 56-20 94 21l1 51-11-18-8-28q-42 18-78 10l-8 32-1 6Z\" fill=\"url(#hair)\"/>",
            _ => "<path d=\"M103 126q-18-76 36-75 54-11 78 22l1 51-12-28-24-28q-24 31-61 28l-6 31Z\" fill=\"url(#hair)\"/>"
        });
        if (o.Hair is not ("crop" or "braid"))
            Add("<path d=\"M120 67q18-15 42-13m18 3q15 4 23 18\" stroke=\"#fff\" stroke-opacity=\".14\" stroke-width=\"3\" stroke-linecap=\"round\"/>");
        if (o.Age == "senior")
            Add("<path d=\"M106 100q-2-26 14-35m-10 26q3-15 12-21m84 10q8 8 8 21m-5-7 2 9\" stroke=\"#eeeae3\" stroke-width=\"4\" stroke-linecap=\"round\" opacity=\".8\"/>");
        Add("</g>");
        if (hasGlasses)
        {
            // Lens centres follow the eyes; the ends of the temples stay on the ears.
            var round = o.Accessory == "roundglasses";
            var radius = round ? 17 : 20;
            Add("<g data-avatar-layer=\"glasses\" stroke=\"#35453e\" stroke-width=\"3\" stroke-linecap=\"round\" fill=\"#fff\" fill-opacity=\".09\">");
            foreach (var x in new[] { 131, 189 })
                Add(round
                    ? $"<circle cx=\"{x}\" cy=\"{eyeY}\" r=\"{radius}\"/>"
                    : $"<rect x=\"{x - radius}\" y=\"{eyeY - 16}\" width=\"{2 * radius}\" height=\"32\" rx=\"8\"/>");
            Add($"<path d=\"M{131 + radius} {eyeY - 1}Q160 {eyeY - 7} {189 - radius} {eyeY - 1}M{131 - radius} {eyeY - 1}L104 127M{189 + radius} {eyeY - 1}L216 127\" fill=\"none\"/></g>");
        }
        if (o.Accessory == "earrings") Add("<circle cx=\"106\" cy=\"158\" r=\"5\" stroke=\"#d6ad55\" stroke-width=\"3\"/><circle cx=\"214\" cy=\"158\" r=\"5\" stroke=\"#d6ad55\" stroke-width=\"3\"/>");
        Add("</g>");
        Add("</g></g></g>");
        Add(rig.Arms(front: true));
        Add("</g></g></g></g></svg>");
        return s.ToString();
    }

    private static string Eyes(AvatarOptions o, AvatarEmotion emotion, int y, bool play, bool breathe)
    {
        if (emotion == AvatarEmotion.Happy)
            return """<g data-avatar-layer="eyes"><path d="M121 135q10-12 20 0m38 0q10-12 20 0" stroke="#50352b" stroke-width="2.5" stroke-linecap="round"/></g>""";

        // The lid defines the visible part of a circular iris. A wider expression reveals
        // more of it, rather than stretching the pupil or adding a white ring around it.
        var (rise, drop, spread) = o.Eyes switch
        {
            "round" => (11, 9, 9),
            "relaxed" => (7, 7, 6),
            _ => (9, 8, 6)
        };
        var child = o.Age == "child";
        var age = o.Age switch { "child" => 1, "senior" => -1, _ => 0 };
        var surprise = emotion == AvatarEmotion.Surprised;
        var height = rise + age + (surprise ? 2 : 0);
        var depth = drop + age + (surprise ? 1 : 0);
        var radius = (o.Eyes == "round" ? 8 : 7) + (child ? 1 : 0) + (surprise ? 1 : 0);
        var pupil = child ? "4.6" : "4.2";
        var svg = new StringBuilder("""<g data-avatar-layer="eyes">""");
        foreach (var x in new[] { 131, 189 })
        {
            var side = x == 131 ? 1 : -1;
            var outer = !child && o.Gender == "female" ? y - 1 : y;
            var inner = !child && o.Gender == "male" ? y : y + 1;
            var upper = $"M{x - 12 * side} {outer}C{x - spread * side} {y - height} {x + spread * side} {y - height} {x + 12 * side} {inner}";
            var opening = $"{upper}C{x + spread * side} {y + depth} {x - spread * side} {y + depth} {x - 12 * side} {outer}Z";
            var gaze = x + (emotion == AvatarEmotion.Thinking ? 2 : 0);
            var closes = breathe || play && (x == 131 || emotion != AvatarEmotion.Neutral);
            svg.Append(closes ? "<g class=\"blink\">" : "<g>");
            svg.Append($$"""
                <defs><clipPath id="eye-{{x}}"><path d="{{opening}}"/></clipPath></defs>
                <path data-eye="sclera" d="{{opening}}" fill="#fff5e8" fill-opacity=".72"/>
                <g clip-path="url(#eye-{{x}})">
                  <circle data-eye="iris" cx="{{gaze}}" cy="{{y}}" r="{{radius}}" fill="url(#iris)"/>
                  <circle data-eye="pupil" cx="{{gaze}}" cy="{{y}}" r="{{pupil}}" fill="#372720"/>
                  <circle cx="{{gaze - 2}}" cy="{{y - 2}}" r="1.55" fill="#fff7df" opacity=".85"/>
                </g>
                <path d="{{upper}}" stroke="#51352a" stroke-width="1.9" stroke-opacity=".82" stroke-linecap="round"/>
                </g>
                """);
            if (closes)
                svg.Append($"""<path class="lid" d="M{x - 10} {y}q10 6 20 0" stroke="#58382b" stroke-width="2.4" stroke-linecap="round" opacity="0"/>""");
        }
        return svg.Append("</g>").ToString();
    }

    // One closed contour for portraits, breathing, smiles and the pauses between syllables.
    private const string RestingMouth = """<path d="M142 177q18 17 36 0" stroke="currentColor" fill="none" stroke-width="2.6" stroke-linecap="round"/>""";
    private const string TalkingMouth = """
        <path d="M142 176Q160 179 178 176C176 186 169 193 160 193S144 186 142 176"/>
        <path d="M151 189Q160 183 169 189Q160 195 151 189" fill="#bd7060"/>
        """;

    // A single, silent utterance. The resting mouth is also the fallback when the
    // image is viewed with reduced motion. A static Talking tile shows the open pose.
    private static readonly string Conversation = $$"""
        <style>
          @media (prefers-reduced-motion:no-preference) {
            .syllable,.lips-rest,.wide-sound,.round-sound,.blink,.lid,
            [data-avatar-layer="head"],[data-avatar-layer="head-back"] {
              animation-duration:{{AvatarRig.Duration(AvatarEmotion.Talking)}}ms;
              animation-timing-function:ease-in-out;
            }
            .syllable { transform-box:fill-box; transform-origin:50% 25%; animation-name:utter }
            .lips-rest { animation-name:pause }
            .wide-sound { animation-name:wide }
            .round-sound { animation-name:round }
            .blink { transform-box:fill-box; transform-origin:center; animation-name:talk-blink }
            .lid { animation-name:talk-lid }
            [data-avatar-layer="head"],[data-avatar-layer="head-back"] { animation-name:beat }
            @keyframes utter {
              0%,6%,42%,51%,91%,100% { opacity:0; transform:scale(.92,.10) }
              9%,37%,55%,88% { opacity:1; transform:scale(1,.38) }
              15%,61% { opacity:1; transform:scale(1,.94) }
              22%,69%,81% { opacity:1; transform:scale(.88,.24) }
              29%,75% { opacity:1; transform:scale(.55,.88) }
            }
            @keyframes wide { 0%,22%,37%,69%,81%,100% { opacity:1 } 28%,31%,74%,76% { opacity:0 } }
            @keyframes round { 0%,22%,37%,69%,81%,100% { opacity:0 } 28%,31%,74%,76% { opacity:1 } }
            @keyframes pause { 0%,6%,42%,51%,91%,100% { opacity:1 } 9%,37%,55%,88% { opacity:0 } }
            @keyframes beat { 0%,44%,100% { translate:0 0 } 12%,59% { translate:0 -1.5px } 23%,74% { translate:0 3px } }
            @keyframes talk-blink {
              0%,40%,49%,100% { transform:scaleY(1); opacity:1 }
              44%,45% { transform:scaleY(.04); opacity:0 }
            }
            @keyframes talk-lid { 0%,41%,48%,100% { opacity:0 } 44%,45% { opacity:1 } }
          }
        </style>
        """;

    // The preview and explicit reactions play once. A portrait or ordinary catalog render
    // contains no animation code. The frames and hairstyle ride the head, not the eyelids.
    private const string Motion = """
        <style>
          @media (prefers-reduced-motion: no-preference) {
            .blink, [data-avatar-layer="mouth"] { transform-box:fill-box; transform-origin:center }
            .blink { animation:blink 1.25s ease-in-out }
            .lid { animation:lid 1.25s ease-in-out }
            [data-avatar-layer="brows"] { animation:lift 1.25s ease-in-out }
            [data-avatar-layer="mouth"] { animation:smile 1.25s ease-in-out }
            @keyframes blink {
              0%,20%,62%,100% { transform:scaleY(1); opacity:1 }
              30%,52% { transform:scaleY(.18); opacity:1 }
              33%,49% { transform:scaleY(.05); opacity:0 }
            }
            @keyframes lid { 0%,28%,54%,100% { opacity:0 } 32%,50% { opacity:1 } }
            @keyframes lift { 0%,100% { transform:translateY(0) } 38% { transform:translateY(-3px) } }
            @keyframes smile { 0%,100% { transform:scale(1) } 42% { transform:scale(1.13,1.22) } }
          }
        </style>
        """;

    private static string Mix(string first, string second, double amount)
    {
        var rgb = new int[3];
        for (var i = 0; i < 3; i++)
            rgb[i] = (int)Math.Round(Convert.ToInt32(first.Substring(1 + i * 2, 2), 16) * (1 - amount)
                + Convert.ToInt32(second.Substring(1 + i * 2, 2), 16) * amount);
        return $"#{rgb[0]:X2}{rgb[1]:X2}{rgb[2]:X2}";
    }
}
