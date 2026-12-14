using System.Text;
using IronLanguage.Web.Models;

namespace IronLanguage.Web.Services;

/// <summary>Shared, versioned SVG renderer. Expressions and poses do not modify saved appearance.</summary>
public static class AvatarRenderer
{
    public const string Version = "8";
    public static string SceneUrl(string background) =>
        $"/avatars/render?v={Version}&Background={Uri.EscapeDataString(background)}&sceneOnly=true";

    public static string SceneSvg(string background) =>
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 320 520\" preserveAspectRatio=\"none\" fill=\"none\">"
        + Scene(background) + "</svg>";
    public static string Url(AvatarOptions options, AvatarEmotion emotion = AvatarEmotion.Neutral, bool portrait = false) =>
        "/avatars/render?v=" + Version + "&" + string.Join("&", AvatarCatalog.Groups.Select(g => $"{g.Property}={Uri.EscapeDataString(options.Get(g.Property))}"))
        + $"&emotion={emotion}&portrait={portrait.ToString().ToLowerInvariant()}";

    public static string Svg(AvatarOptions o, AvatarEmotion emotion = AvatarEmotion.Neutral, bool portrait = false, bool animate = false)
    {
        if (!o.IsValid || !Enum.IsDefined(emotion)) throw new ArgumentException("Unknown avatar option.");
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
          <linearGradient id="pants" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#eadbc1"/><stop offset="1" stop-color="#c3ad8e"/></linearGradient>
          <radialGradient id="blush"><stop stop-color="#c47562" stop-opacity=".28"/><stop offset="1" stop-color="#c47562" stop-opacity="0"/></radialGradient>
          <pattern id="knit" width="6" height="6" patternUnits="userSpaceOnUse"><path d="m0 0 3 3 3-3" stroke="#fff" opacity=".055"/></pattern>
        </defs>
        """);
        var play = animate && !portrait;
        if (play) Add(Motion);
        Add(Scene(o.Background, rounded: true));
        Add("<ellipse cx=\"160\" cy=\"495\" rx=\"76\" ry=\"9\" fill=\"#536347\" opacity=\".14\"/>");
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
        if (o.Hair == "ponytail")
        {
            Add("<path d=\"M211 79q42-9 32 53l-10 62q-19-5-17-38l-5-54Z\" fill=\"url(#hair)\"/><path d=\"m217 91 19 4\" stroke=\"#d6b470\" stroke-width=\"6\"/>");
        }
        Add($"</g><g data-avatar-layer=\"body\" transform=\"{geometry.Body}\">");
        // Fixed lower outfit.
        Add("""
        <path d="M116 331h89l-7 72-10 72h-31l-2-104-10 103h-33l-5-65Z" fill="url(#pants)" stroke="#bda98d" stroke-width="1.2"/>
        <path d="m155 348 1 24m-37-29-7 20m84-20 4 19m-67 33-10 69m57-71-6 70" stroke="#b5a086" stroke-width="2" opacity=".65"/>
        <path d="M112 469h30l1 16q-9 12-39 7-5-10 8-23ZM158 469h29l13 14q7 9-2 11h-42q-5-11 2-25Z" fill="#fafaf3" stroke="#c5c8bf" stroke-width="1.5"/>
        <path d="m106 490 33 1m17 0h42m-85-13 19 1m30-1 21 1m-69-5 17 2m32-2 15 2" stroke="#b5bdb7" stroke-width="2"/>
        """);
        // Neck and body.
        Add("""
        <g data-avatar-layer="neck"><path d="M143 190h34v38q-14 20-34 0Z" fill="url(#skin)"/>
        <path d="M143 192h34v16q-15 8-34-1Z" fill="#894c37" opacity=".18"/></g>
        """);
        Add(Arms(o, emotion, front: false));
        Add("<g data-avatar-layer=\"torso\">");
        Add("<path d=\"M139 220q-19 0-29 14l-2 90 8 16q43 12 89 0l7-18-5-83q-7-17-29-19-19 13-39 0Z\" fill=\"url(#top)\" stroke=\"#263e36\" stroke-opacity=\".25\" stroke-width=\"1.4\"/>");
        if (o.Top == "hoodie")
            Add("<path d=\"M133 219q-17-30 28-25 39-3 28 25l-11 15-17-9-16 10Z\" fill=\"url(#top)\" stroke=\"#253e34\" stroke-opacity=\".45\"/><path d=\"m150 231 1 30m20-30-1 30m-36 42 12-11h29l11 11v15h-52Z\" stroke=\"#fff\" stroke-opacity=\".27\" stroke-width=\"2\"/>");
        else if (o.Top == "shirt")
            Add("<path d=\"m140 218 20 12-14 14-12-21m45-5-19 12 13 14 14-20M160 230v109m-35-72h21v21h-21Z\" stroke=\"#ecf0e5\" stroke-opacity=\".6\" stroke-width=\"2\"/>");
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
        Add("<path d=\"m129 264-5 47m64-47 4 48m-61 9 17 3m25-3 13-4\" stroke=\"#152d27\" opacity=\".15\" stroke-width=\"2\"/>");
        Add("</g>");
        if (o.Accessory == "scarf")
            Add("<g data-avatar-layer=\"scarf\"><path d=\"M134 216q27 19 53-1l3 16q-20 20-59 1ZM153 232h20l-2 51-19-3Z\" fill=\"#bb8c5b\"/><path d=\"m156 250 15 2m-16 9 16 2\" stroke=\"#ebd6b9\" stroke-width=\"2\"/></g>");
        Add(Arms(o, emotion, front: true));
        Add(Hands(o, emotion, afterFace: false));
        Add($"</g><g data-avatar-layer=\"head\" transform=\"{geometry.Head}\">");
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
        Add("<g data-avatar-layer=\"eyes\">");
        if (emotion == AvatarEmotion.Happy)
            Add("<path d=\"M121 135q10-13 20 0m38 0q10-13 20 0\" stroke=\"#352a24\" stroke-width=\"3\" stroke-linecap=\"round\"/>");
        else
        {
            var eyeHeight = emotion == AvatarEmotion.Surprised || o.Eyes == "round" ? 12 : o.Eyes == "relaxed" ? 7 : 9;
            if (o.Age == "child" && eyeHeight < 12) eyeHeight += 2;
            if (o.Age == "senior" && emotion != AvatarEmotion.Surprised) eyeHeight -= 2;
            foreach (var x in new[] { 131, 189 })
            {
                // Wink in the preview; blink with both eyes for other expressions.
                var closes = play && (x == 131 || emotion != AvatarEmotion.Neutral);
                Add(closes ? "<g class=\"blink\">" : "<g>");
                Add($"<ellipse cx=\"{x}\" cy=\"{eyeY}\" rx=\"12\" ry=\"{eyeHeight}\" fill=\"#fffcf3\"/><ellipse cx=\"{x + (emotion == AvatarEmotion.Thinking ? 3 : 0)}\" cy=\"{eyeY}\" rx=\"6.5\" ry=\"{eyeHeight - 1}\" fill=\"#574536\"/><ellipse cx=\"{x + (emotion == AvatarEmotion.Thinking ? 3 : 0)}\" cy=\"{eyeY + 1}\" rx=\"3.8\" ry=\"{eyeHeight - 2}\" fill=\"#242b27\"/><circle cx=\"{x - 2}\" cy=\"{eyeY - 3}\" r=\"2.3\" fill=\"#fff\"/>");
                Add($"<path d=\"M{x - 12} {eyeY - 3}q12 {-eyeHeight} 24 0\" stroke=\"#553b2b\" stroke-width=\"2\" stroke-linecap=\"round\"/>");
                if (o.Gender == "female")
                {
                    var lash = o.Accessory == "roundglasses" ? 2 : 4;
                    Add($"<path d=\"M{x + (x == 131 ? -10 : 10)} {eyeY - 5}l{(x == 131 ? -lash : lash)} -2\" stroke=\"#493225\" stroke-width=\"2.3\" stroke-linecap=\"round\"/>");
                }
                Add("</g>");
                if (closes)
                    Add($"<path class=\"lid\" d=\"M{x - 10} {eyeY}q10 6 20 0\" stroke=\"#553b2b\" stroke-width=\"3\" stroke-linecap=\"round\" opacity=\"0\"/>");
            }
        }
        Add("</g>");
        // Mirror the lifted inner corners for sadness. Keep the brows above either frame.
        var browsY = emotion == AvatarEmotion.Surprised ? 108 : eyeY - (hasGlasses ? 23 : 17);
        var lift = emotion == AvatarEmotion.Sad ? 7 : 1;
        var browCurve = o.Brows == "straight" ? -1 : o.Gender switch { "female" => -8, "male" => -3, _ => -5 };
        var browWidth = (o.Brows == "bold" ? 6 : 4) + (o.Gender switch { "male" => 1, "female" => -1, _ => 0 });
        var rightY = browsY - (emotion == AvatarEmotion.Thinking ? 6 : 0);
        Add($"<g data-avatar-layer=\"brows\" stroke=\"{hair}\" stroke-width=\"{browWidth}\" stroke-linecap=\"round\"><path d=\"M120 {browsY}q10 {browCurve} 21 -{lift}M200 {rightY}q-11 {browCurve} -21 -{lift}\"/></g>");
        Add("<g data-avatar-layer=\"mouth\">");
        Add(emotion switch
        {
            AvatarEmotion.Happy => "<path d=\"M140 174q20 7 40 0-3 23-20 23t-20-23Z\" fill=\"#643e34\"/><path d=\"M144 177q16 6 32 0l-3 6h-26Z\" fill=\"#fffcf3\"/>",
            AvatarEmotion.Surprised => "<ellipse cx=\"160\" cy=\"182\" rx=\"9\" ry=\"13\" fill=\"#643e34\"/>",
            AvatarEmotion.Sad => "<path d=\"M147 184q13-9 26 0\" stroke=\"#854c3e\" stroke-width=\"2.6\" stroke-linecap=\"round\"/>",
            AvatarEmotion.Thinking => "<path d=\"M151 179q11 5 21-2\" stroke=\"#854c3e\" stroke-width=\"2.6\" stroke-linecap=\"round\"/>",
            _ => "<path d=\"M142 177q18 17 36 0\" stroke=\"#854c3e\" stroke-width=\"2.6\" stroke-linecap=\"round\"/><path d=\"M150 186q10 3 20-1\" stroke=\"#fff\" stroke-opacity=\".35\" stroke-width=\"2\" stroke-linecap=\"round\"/>"
        });
        Add("</g>");
        // Six modular hair silhouettes; shared highlights keep all color choices consistent.
        Add("<g data-avatar-layer=\"hair-front\">");
        Add(o.Hair switch
        {
            "short" => "<path d=\"M104 117 101 82q-3-28 20-27l-1-8 16 4q17-17 29-6 25-10 34 6 23-1 25 25l-9 42-11-24-3-9q-48 21-83 3l-4 29Z\" fill=\"url(#hair)\"/>",
            "waves" => "<path d=\"m103 126-5-26-8-5 11-12q-13-15 3-23l-3-10 17 1q-2-17 17-12 11-15 27-7 23-9 31 7 21-4 23 16 19 4 10 22 13 11 0 26l-12 23-6-33-10-17q-16 25-48 19l15-19q-23 28-42 23l-10 24Z\" fill=\"url(#hair)\"/>",
            "curls" => "<path d=\"M103 126 96 109q-19-7-9-23-11-17 8-26-4-22 17-23 8-19 26-9 17-16 32-2 22-9 29 11 23-5 27 17 21 7 9 24 12 18-5 29l-13 20-9-30q-14-12-24-5-14-13-28-3-15-9-27 5Z\" fill=\"url(#hair)\"/><g stroke=\"#fff\" opacity=\".13\" stroke-width=\"3\"><path d=\"M112 51q-13 7 0 18m28-29q-12 7 0 18m30-17q-12 7 0 18m31-4q-12 7 0 18M126 68q-10 5 0 15M157 66q-10 6 0 14M188 68q-9 5 0 14\"/></g>",
            "long" => "<path d=\"M105 126q-18-62 23-75 59-21 91 38l-9 36-10-26-21-24q-18 24-57 26l2-8q-9 9-12 29Z\" fill=\"url(#hair)\"/>",
            "bob" => "<path d=\"M103 125q-17-65 20-71 56-20 94 21l1 51-11-18-8-28q-42 18-78 10l-8 32-1 6Z\" fill=\"url(#hair)\"/>",
            _ => "<path d=\"M103 126q-18-76 36-75 54-11 78 22l1 51-12-28-24-28q-24 31-61 28l-6 31Z\" fill=\"url(#hair)\"/>"
        });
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
        if (emotion == AvatarEmotion.Thinking)
        {
            Add($"<g transform=\"{geometry.Body}\">");
            Add(Hands(o, emotion, afterFace: true));
            Add("</g>");
        }
        Add("</svg>");
        return s.ToString();
    }

    // The preview and explicit reactions play once. A portrait or ordinary catalog render
    // contains no animation code. Only facial features move, never the frames or hairstyle.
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

    private static string Scene(string background, bool rounded = false)
    {
        var choice = AvatarCatalog.Backgrounds.Choices.Single(x => x.Id == background);
        var fill = choice.Color ?? (background == "plain" ? "none" : "#eff2e8");
        var radius = rounded ? " rx=\"20\"" : "";
        var ground = $"<rect data-avatar-background=\"true\" width=\"320\" height=\"520\"{radius} fill=\"{fill}\"/>";
        var scene = ground + (background switch
        {
            "mountains" => """
            <g opacity=".68">
              <!-- Simplified ridge of the selected Tsey glacier photograph: low left ridge and steep right face. -->
              <path d="M0 245 19 240 27 244 41 237 56 244 73 243 82 231 92 226 100 238 115 233 122 241 137 231 150 234 166 218 181 213 191 201 204 209 213 190 227 182 244 174 255 161 266 169 280 151 291 162 303 139 313 145 320 133V455H0Z" fill="#aebfc4"/>
              <path d="M0 245 19 240 27 244 41 237 56 244 73 243 82 231 92 226 87 247 79 256 56 260 35 254 0 267Zm137 231 150 234 166 218 181 213 173 231 157 244Zm213 190 227 182 244 174 255 161 246 195 233 205 223 211Zm53 297Q126 266 181 252L213 233 239 222 320 194V294Q233 270 171 297T53 333Z" fill="#f5f7f4" opacity=".88"/>
              <path d="m0 336 58-64 56 24 91-40 115 85v134H0Z" fill="#b6c8b8"/>
              <path d="m0 421 70-57 86 41 56-43 108 28v130H0Z" fill="#dce1c7"/>
              <path d="m242 351 6-102 31-3 6 105Z" fill="#b4ab92"/>
              <path d="m248 249 17-6 14 3-14 6v98l-23 1Z" fill="#d2c8ae"/>
              <path d="m265 252 14-6 6 105-20-1Z" fill="#9e9987"/>
              <g stroke="#8c897b" stroke-width="1" opacity=".5"><path d="m247 273 17-3m-18 24 18-3m-19 24 19-3m-21 25 22-3m4-58 9 3m-9 19 10 4m-9 19 10 4"/></g>
              <path d="M255 268h3v8h-3Zm-1 26h3v8h-3Zm-1 28h4v12h-4Zm18-43h3v8h-3Zm1 25h3v8h-3Z" fill="#5b6258"/>
              <path d="m228 355 19-11 25 4 22-3 15 21Z" fill="#b6b7a2"/>
              <g stroke="#9baa87" stroke-width="2"><path d="m28 455 2-38m0 21-12-10m12 2 13-15m245 56 3-38m-2 21-11-9m12 0 12-13"/></g>
            </g>
            """,
            "lake" => """
            <defs><linearGradient id="lake-sky" x2="0" y2="1"><stop stop-color="#b7d7de"/><stop offset="1" stop-color="#f0f3e7"/></linearGradient></defs>
            <rect width="320" height="520" fill="url(#lake-sky)"/>
            <circle cx="254" cy="119" r="25" fill="#fcf5da"/>
            <path d="M0 279 49 201l37 33 41-64 59 78 55-61 79 87v67H0Z" fill="#9aafb8"/>
            <path d="m89 233 38-63 38 51-31-13-11 12-13-13Zm131-22 21-24 25 27-21-6-11 8Z" fill="#e7eef0"/>
            <path d="M0 279q51 19 104 16t102 4q48 9 114-23v175H0Z" fill="#91bcb9"/>
            <path d="M35 336h59m125 21h61m-104 32h45M16 388h49m177 31h68" stroke="#e5f2ea" stroke-width="3" stroke-linecap="round" opacity=".75"/>
            <path d="M0 431q59-24 133 7t187 6v76H0Z" fill="#d9dfc2"/>
            """,
            "forest" => """
            <defs>
              <linearGradient id="forest-sky" x2="0" y2="1"><stop stop-color="#bbd4bc"/><stop offset="1" stop-color="#f5f1d3"/></linearGradient>
              <path id="fir" d="M0 0 17 36H9l16 26H13l17 27H3v14h-6V89h-27l17-27h-12l16-26h-8Z"/>
            </defs>
            <rect width="320" height="520" fill="url(#forest-sky)"/>
            <circle cx="77" cy="129" r="38" fill="#f6efc7" opacity=".86"/>
            <path d="M0 302q70-67 136-37t184-16v190H0Z" fill="#a6bd9c"/>
            <path d="M0 372q91-62 154-18t166-17v183H0Z" fill="#b4c8a0"/>
            <g fill="#7f9c80"><use href="#fir" transform="translate(86 250) scale(.83)"/><use href="#fir" transform="translate(251 246)"/></g>
            <g fill="#63856e"><use href="#fir" transform="translate(24 233) scale(1.55)"/><use href="#fir" transform="translate(293 226) scale(1.64)"/></g>
            <path d="M0 438q79-16 139 2t181-6v86H0Z" fill="#d6dcb7"/>
            """,
            "sunset" => """
            <defs><linearGradient id="sunset-sky" x2="0" y2="1"><stop stop-color="#d4c6df"/><stop offset=".63" stop-color="#f8d4b0"/><stop offset="1" stop-color="#f4ebcc"/></linearGradient></defs>
            <rect width="320" height="520" fill="url(#sunset-sky)"/>
            <circle cx="250" cy="170" r="42" fill="#fff0c0"/>
            <path d="M0 277q34-12 58-44 34-37 75 7l36 39q81-90 151-34v163H0Z" fill="#b0a2b4"/>
            <path d="M0 334q54-39 108-27t104-20q53-29 108 13v150H0Z" fill="#b5a9a3"/>
            <path d="M0 417q50-28 128-24t192-43v170H0Z" fill="#c6bd9d"/>
            <path d="M0 468q68-17 117-7t203-26v85H0Z" fill="#e2d0aa"/>
            <path d="M12 142h60m204-25h27m-267 68h27" stroke="#fff0d7" stroke-width="3" stroke-linecap="round" opacity=".72"/>
            """,
            "snow" => """
            <defs><linearGradient id="snow-sky" x2="0" y2="1"><stop stop-color="#b4c9e1"/><stop offset="1" stop-color="#f0f4f5"/></linearGradient></defs>
            <rect width="320" height="520" fill="url(#snow-sky)"/>
            <circle cx="62" cy="129" r="27" fill="#f7f7ee"/>
            <path d="M0 299 62 205l34 20 54-87 36 73 45 32 36-79 53 89v176H0Z" fill="#9aaec1"/>
            <path d="m0 299 62-94 34 20-34 4-18 29-12 3Zm96-74 54-87 36 73-29-24-10 15-15-10Zm135 18 36-79 53 89-39-40-12 17-12-10Z" fill="#f0f4f3"/>
            <path d="M0 346q67 0 124-38t196 12v200H0Z" fill="#d3e0e7"/>
            <path d="M0 444q87-27 156-14t164-21v111H0Z" fill="#edf3f3"/>
            <path d="M19 467q29-9 56-9m164 21q29-7 57-19" stroke="#cbdce4" stroke-width="3" stroke-linecap="round"/>
            """,
            _ => ""
        });
        return rounded
            ? "<defs><clipPath id=\"scene-clip\"><rect width=\"320\" height=\"520\" rx=\"20\"/></clipPath></defs><g clip-path=\"url(#scene-clip)\">" + scene + "</g>"
            : scene;
    }

    private record ArmPaths(string Full, string Forearm, string ShortSleeve);

    private static (ArmPaths Left, ArmPaths Right) Pose(AvatarEmotion emotion) => emotion switch
    {
        AvatarEmotion.Happy => (
            new("M119 242Q102 232 92 210Q80 185 70 164", "M92 210Q80 185 70 164", "M119 242Q107 234 102 225"),
            new("M201 242Q218 232 228 210Q240 185 250 164", "M228 210Q240 185 250 164", "M201 242Q213 234 218 225")),
        AvatarEmotion.Surprised => (
            new("M119 242Q104 260 98 287Q86 267 77 235", "M98 287Q86 267 77 235", "M119 242Q110 254 107 261"),
            new("M201 242Q216 260 222 287Q234 267 243 235", "M222 287Q234 267 243 235", "M201 242Q210 254 213 261")),
        AvatarEmotion.Thinking => (
            new("M119 242Q103 254 112 280Q130 255 143 228", "M112 280Q130 255 143 228", "M119 242Q111 254 111 262"),
            new("M201 242Q218 256 216 282Q180 291 145 290", "M216 282Q180 291 145 290", "M201 242Q213 254 215 262")),
        AvatarEmotion.Supportive => (
            new("M119 242Q105 262 98 292Q107 312 118 321", "M98 292Q107 312 118 321", "M119 242Q110 254 107 264"),
            new("M201 242Q218 257 224 280Q232 256 228 232", "M224 280Q232 256 228 232", "M201 242Q213 254 217 264")),
        _ => (
            new("M119 242Q105 262 98 292Q107 312 118 321", "M98 292Q107 312 118 321", "M119 242Q110 254 107 264"),
            new("M201 242Q215 262 222 292Q213 312 202 321", "M222 292Q213 312 202 321", "M201 242Q210 254 213 264"))
    };

    private static string Arms(AvatarOptions o, AvatarEmotion emotion, bool front)
    {
        var skin = AvatarCatalog.Color(nameof(o.Skin), o.Skin);
        var top = AvatarCatalog.Color(nameof(o.TopColor), o.TopColor);
        var (left, right) = Pose(emotion);
        var s = new StringBuilder($"<g data-avatar-layer=\"arms-{(front ? "front" : "back")}\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\">");
        void Stroke(string path, string color, int width) => s.Append($"<path d=\"{path}\" stroke=\"{color}\" stroke-width=\"{width}\"/>");
        void Limb(string path, bool bare)
        {
            var color = bare ? skin : top;
            Stroke(path, Mix(color, bare ? "#75472e" : "#142a25", .18), bare ? 22 : 27);
            Stroke(path, color, bare ? 20 : 25);
        }
        if (!front)
        {
            foreach (var arm in new[] { left, right })
            {
                Limb(arm.Full, o.Top == "tee");
                if (o.Top == "tee") Limb(arm.ShortSleeve, bare: false);
            }
        }
        else if (emotion == AvatarEmotion.Thinking)
        {
            Limb(right.Forearm, o.Top == "tee");
            Limb(left.Forearm, o.Top == "tee");
        }
        else if (emotion == AvatarEmotion.Supportive)
            Limb(right.Forearm, o.Top == "tee");
        s.Append("</g>");
        return s.ToString();
    }

    private static string Hands(AvatarOptions o, AvatarEmotion emotion, bool afterFace)
    {
        var skin = AvatarCatalog.Color(nameof(o.Skin), o.Skin);
        var edge = Mix(skin, "#75472e", .22);
        var s = new StringBuilder($"<g data-avatar-layer=\"hands-{(afterFace ? "chin" : "front")}\" fill=\"{skin}\" stroke=\"{edge}\" stroke-width=\"1\" stroke-linecap=\"round\" stroke-linejoin=\"round\">");
        void Rest(int x, int y, bool mirror = false) => s.Append($$"""
            <g transform="translate({{x}} {{y}}) scale({{(mirror ? "-1" : "1")}} 1)">
              <path d="M-8-4Q-12 1-7 7L1 12Q5 14 8 10L11 4Q12 0 8-3L2-8Q-2-11-5-8Z"/>
              <path d="m-3 2 6 6m-3-9 6 6" fill="none" stroke-opacity=".35"/>
            </g>
            """);
        void Open(int x, int y, int rotation, bool mirror = false) => s.Append($$"""
            <g transform="translate({{x}} {{y}}) rotate({{rotation}}) scale({{(mirror ? "-1" : "1")}} 1)">
              <ellipse cx="0" cy="-6" rx="8" ry="11"/>
              <g fill="none" stroke="{{skin}}" stroke-width="4.5">
                <path d="m-6-12-3-11m7 9-1-15m5 15 1-15m3 18 4-11M-6-3q-7-2-9-9"/>
              </g>
              <path d="m-3-8 5 2" fill="none" stroke-opacity=".25"/>
            </g>
            """);
        if (afterFace)
        {
            if (emotion == AvatarEmotion.Thinking)
                s.Append("""
                <path d="M136 227q-5-8 1-15l8-6q7-2 10 3l-7 8 3 9-7 8Z"/>
                <path d="M140 214q-2-8 6-14" fill="none" stroke="inherit" stroke-width="4"/>
                <path d="m142 221 5 1" fill="none" stroke-opacity=".3"/>
                """);
        }
        else if (emotion is AvatarEmotion.Happy or AvatarEmotion.Surprised)
        {
            var happy = emotion == AvatarEmotion.Happy;
            Open(happy ? 70 : 77, happy ? 164 : 235, -15);
            Open(happy ? 250 : 243, happy ? 164 : 235, 15, mirror: true);
        }
        else if (emotion == AvatarEmotion.Thinking)
            Rest(141, 290, mirror: true);
        else if (emotion == AvatarEmotion.Supportive)
        {
            Rest(118, 321);
            s.Append("""
            <g transform="translate(228 232)">
              <path d="M-8 2q-4-7 1-15l5-7v-12q0-7 5-5l3 5 1 14h9q6 1 4 7l-3 12q-2 5-8 5Z"/>
              <path d="m8-13 9 1m-10 5 9 1m-10 5 7 1" fill="none" stroke-opacity=".4"/>
            </g>
            """);
        }
        else { Rest(118, 321); Rest(202, 321, mirror: true); }
        s.Append("</g>");
        return s.ToString();
    }

    private static string Mix(string first, string second, double amount)
    {
        var rgb = new int[3];
        for (var i = 0; i < 3; i++)
            rgb[i] = (int)Math.Round(Convert.ToInt32(first.Substring(1 + i * 2, 2), 16) * (1 - amount)
                + Convert.ToInt32(second.Substring(1 + i * 2, 2), 16) * amount);
        return $"#{rgb[0]:X2}{rgb[1]:X2}{rgb[2]:X2}";
    }
}
