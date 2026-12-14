using IronLanguage.Web.Models;

namespace IronLanguage.Web.Services;

/// <summary>One landscape for the editor, its still thumbnails and the fixed-size character frame.</summary>
internal static class AvatarBackdrop
{
    // No outer viewBox: the sky fills the actual image viewport. The panorama is fitted uniformly
    // inside it; the paths continue past the 8:5 composition to cover tall and wide frames.
    public static string Render(string background, bool idle = false) =>
        """<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none">"""
        + Layers(background, idle) + "</svg>";

    public static string InFrame(string background) =>
        """<defs><clipPath id="scene-clip"><rect width="320" height="520" rx="20"/></clipPath></defs><g clip-path="url(#scene-clip)"><svg width="320" height="520" fill="none">"""
        + Layers(background, false) + "</svg></g>";

    private static string Layers(string background, bool idle)
    {
        var choice = AvatarCatalog.Backgrounds.Choices.Single(x => x.Id == background);
        if (choice.Color is not null || background == "plain")
            return $"""<rect data-avatar-background="true" width="100%" height="100%" fill="{choice.Color ?? "none"}"/>""";

        var (sky, horizon, sun, landscape) = background switch
        {
            "mountains" => ("#e0e9e9", "#f0f3e7", "", Mountains),
            "lake" => ("#b7d7de", "#f0f3e7", Sun("80%", "14%", "10%", "16%", "#fcf5da"), Lake),
            "forest" => ("#bbd4bc", "#f5f1d3", Sun("8%", "11%", "13%", "20%", "#f6efc7"), Forest),
            "sunset" => ("#d4c6df", "#f8d4b0", Sun("79%", "10%", "14%", "22%", "#fff0c0"), Sunset),
            "snow" => ("#b4c9e1", "#f0f4f5", Sun("10%", "14%", "10%", "16%", "#f7f7ee"), Snow),
            _ => throw new ArgumentException("Unknown avatar background.", nameof(background))
        };

        return $"""
            <defs><linearGradient id="scene-sky" x2="0" y2="1"><stop stop-color="{sky}"/><stop offset=".68" stop-color="{horizon}"/></linearGradient></defs>
            <rect data-avatar-background="true" width="100%" height="100%" fill="url(#scene-sky)"/>
            {sun}
            <svg width="100%" height="100%" viewBox="0 0 800 500" preserveAspectRatio="xMidYMid meet">{landscape}</svg>
            """ + (idle ? Weather(background) : "");
    }

    // A percentage box positions the sun in the open sky, while its own square viewBox
    // constrains the diameter to whichever dimension is smaller. It never stretches to an oval.
    private static string Sun(string x, string y, string width, string height, string fill) =>
        $"""<svg x="{x}" y="{y}" width="{width}" height="{height}" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet"><circle data-avatar-sun="true" cx="50" cy="50" r="49" fill="{fill}"/></svg>""";

    private const string Mountains = """
        <!-- The ridge of Tsey and the tower of Kurt and Tag from the original illustration. -->
        <path d="M-4000 268H-30L65 207 89 220 140 175 170 188 230 142 267 189 305 172 372 224 435 205 480 245 499 240 507 244 521 237 536 244 553 243 562 231 572 226 580 238 595 233 602 241 617 231 630 234 646 218 661 213 671 201 684 209 693 190 707 182 724 174 735 161 746 169 760 151 771 162 783 139 793 145 800 133 834 150 870 134 946 202 976 184 1120 258H4800V3000H-4000Z" fill="#b9c9cd"/>
        <path d="m105 207 35-32 30 13 60-46 37 47-27-13-14 8-7-11-34 34-44-13Zm375 38 19-5 8 4 14-7 15 7 17-1 9-12 10-5-5 21-8 9-23 4-56 7Zm137-14 13 3 16-16 15-5-8 18-16 13Zm76-41 14-8 17-8 11-13-9 34-13 10-10 6Z" fill="#f3f7f5"/>
        <path d="M-4000 310H-120L-54 254 9 270 87 234 185 288 311 243 438 310 529 274 594 296 685 256 800 301 920 244 1080 308H4800V3000H-4000Z" fill="#bbccbd"/>
        <path d="M-4000 403H-110Q-15 351 84 370T283 387Q411 418 534 378T798 357Q894 392 1023 372H4800V3000H-4000Z" fill="#d3ddc8"/>
        <g transform="translate(250 -70) scale(1.55)">
          <path d="m242 351 6-102 31-3 6 105Z" fill="#b4ab92"/>
          <path d="m248 249 17-6 14 3-14 6v98l-23 1Z" fill="#d2c8ae"/>
          <path d="m265 252 14-6 6 105-20-1Z" fill="#9e9987"/>
          <g stroke="#8c897b" stroke-width="1" opacity=".5"><path d="m247 273 17-3m-18 24 18-3m-19 24 19-3m-21 25 22-3m4-58 9 3m-9 19 10 4m-9 19 10 4"/></g>
          <path d="M255 268h3v8h-3Zm-1 26h3v8h-3Zm-1 28h4v12h-4Zm18-43h3v8h-3Zm1 25h3v8h-3Z" fill="#5b6258"/>
        </g>
        <path d="M-4000 428H-160Q20 389 131 419T368 450Q524 472 625 453L658 446 699 453Q777 470 879 425T1110 440H4800V3000H-4000Z" fill="#dce1c7"/>
        <path d="M98 453v-38m0 21-12-10m12 2 13-15m621 59v-38m0 20-11-9m11 1 12-13" stroke="#9baa87" stroke-width="3" stroke-linecap="round"/>
        """;

    private const string Lake = """
        <path d="M-4000 268H-150L-55 175 47 247 151 166 248 218 351 129 507 254 636 201 704 251 802 177 924 267 1024 211 1160 284H4800V3000H-4000Z" fill="#9aafb8"/>
        <path d="M89 214L151 166 210 198 174 198 153 187 133 206ZM276 194 351 129 426 189 370 176 351 159 323 186ZM596 218 636 201 671 227 629 219 614 225ZM742 222 802 177 859 219 809 199 782 223Z" fill="#e7eef0"/>
        <path d="M-4000 292H-90Q7 258 115 289T345 288Q460 259 560 280T789 268Q952 241 1047 283H4800V3000H-4000Z" fill="#91bcb9"/>
        <g stroke="#e5f2ea" stroke-width="4" stroke-linecap="round">
          <path d="M-20 312H99M162 347h97M509 322h95M281 390h85M48 383h45M513 366h92" opacity=".76"/>
          <path class="lake-ripples" d="M676 351h67M654 309h48" stroke-opacity=".76"/>
        </g>
        <path d="M-4000 430H-86Q30 372 156 416T435 433Q582 463 733 421T1104 436H4800V3000H-4000Z" fill="#d9dfc2"/>
        """;

    private const string Forest = """
        <defs><path id="scene-fir" d="M0 0 17 36H9l16 26H13l17 27H3v14h-6V89h-27l17-27h-12l16-26h-8Z"/></defs>
        <path d="M-4000 295H-106Q4 224 123 274T333 260Q456 193 591 241T821 236Q928 208 1010 270H4800V3000H-4000Z" fill="#a6bd9c"/>
        <path d="M-4000 354H-171Q-19 294 133 346T455 313Q605 264 742 320T1080 338H4800V3000H-4000Z" fill="#b4c8a0"/>
        <g fill="#7f9c80">
          <use href="#scene-fir" transform="translate(-60 258) scale(1.7)"/><use href="#scene-fir" transform="translate(180 236) scale(1.6)"/>
          <use href="#scene-fir" transform="translate(256 258) scale(1.2)"/><use href="#scene-fir" transform="translate(574 236) scale(1.45)"/>
          <use href="#scene-fir" transform="translate(769 211) scale(1.74)"/><use href="#scene-fir" transform="translate(930 236) scale(1.7)"/>
        </g>
        <g fill="#63856e">
          <use href="#scene-fir" transform="translate(55 202) scale(2.42)"/><use href="#scene-fir" transform="translate(135 262) scale(1.75)"/>
          <use href="#scene-fir" transform="translate(659 156) scale(2.72)"/><use href="#scene-fir" transform="translate(860 195) scale(2.4)"/>
        </g>
        <path d="M-4000 442H-90Q92 395 233 434T506 427Q643 407 821 442T1008 413H4800V3000H-4000Z" fill="#d6dcb7"/>
        """;

    private const string Sunset = """
        <path d="M-4000 260H-200Q-64 285 69 227T301 239L405 291Q522 184 644 230T854 207Q963 169 1100 248H4800V3000H-4000Z" fill="#b0a2b4"/>
        <path d="M-4000 302H-132Q-22 246 135 298T436 320Q635 251 826 304T1166 335H4800V3000H-4000Z" fill="#b5a9a3"/>
        <path d="M-4000 382H-56Q75 346 244 377T570 368Q672 334 802 356T987 371H4800V3000H-4000Z" fill="#c6bd9d"/>
        <path d="M-4000 460H-68Q38 424 190 452T497 444Q643 412 805 440T1025 438H4800V3000H-4000Z" fill="#e2d0aa"/>
        <path d="M28 144h110m72-24h57m260 33h50" stroke="#fff0d7" stroke-width="5" stroke-linecap="round" opacity=".72"/>
        """;

    private const string Snow = """
        <path d="M-4000 285H-166L-38 190 48 262 148 193 232 222 372 130 450 226 530 255 662 158 827 249 953 166 1063 270H4800V3000H-4000Z" fill="#9aaec1"/>
        <path d="M48 262 148 193 232 222 151 217 98 251ZM232 222 372 130 450 226 381 180 354 201 332 190ZM578 220 662 158 827 249 682 196 646 205 615 209Z" fill="#f0f4f3"/>
        <path d="M-4000 324H-87Q56 345 170 310T404 327Q602 274 754 317T1005 311H4800V3000H-4000Z" fill="#d3e0e7"/>
        <path d="M-4000 439H-112Q74 398 238 429T540 427Q704 396 835 420T1137 449H4800V3000H-4000Z" fill="#edf3f3"/>
        <path d="M68 455q63-15 124-7m398 9q50-13 117-18" stroke="#cbdce4" stroke-width="4" stroke-linecap="round"/>
        """;

    // Only the two existing reflections under the sun catch the light; the waterline stays still.
    private const string Shimmer = """
        <style data-avatar-weather="water">
          @media (prefers-reduced-motion: no-preference) {
            .lake-ripples { animation:shimmer 40s ease-in-out infinite }
            @keyframes shimmer {
              0%,32%,100% { stroke-opacity:.76; stroke-width:4; stroke:#e5f2ea }
              13% { stroke-opacity:1; stroke-width:5.5; stroke:#fffbe4 }
              22% { stroke-opacity:.66; stroke-width:4; stroke:#e5f2ea }
            }
          }
        </style>
        """;

    // A single wisp, restricted to the outer sky opposite the sun. Most of the cycle is still.
    private static string Weather(string background) => background == "lake" ? Shimmer : $$"""
        <svg data-avatar-weather="sky" x="{{(background is "forest" or "snow" ? "77%" : "2%")}}" y="9%" width="21%" height="12%" viewBox="0 0 200 70">
          <defs>
            <linearGradient id="scene-mist">
              <stop stop-color="#fffef8" stop-opacity="0"/>
              <stop offset=".37" stop-color="#fffef8"/>
              <stop offset="1" stop-color="#fffef8" stop-opacity="0"/>
            </linearGradient>
          </defs>
          <style>
            @media (prefers-reduced-motion: no-preference) {
              .scene-mist { animation:drift 40s linear infinite }
              @keyframes drift {
                0%,3% { opacity:0; transform:translateX(0) }
                14%,23% { opacity:.7 }
                36%,100% { opacity:0; transform:translateX(38px) }
              }
            }
          </style>
          <path class="scene-mist" opacity="0" fill="url(#scene-mist)" d="M2 42Q22 40 34 35T55 32Q78 14 101 32Q114 31 126 36T158 41Q85 47 2 42Z"/>
        </svg>
        """;
}
