using System.Text;

namespace IronLanguage.Web.Services;

// The same closed garment outlines feed both the small wardrobe tiles and all five
// moving leg segments. Keep the crotch at (155,371) and the cuffs over both shoes.
internal static class AvatarTrousers
{
    internal const string ChinoGradient = """
        <linearGradient id="pants" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#eadbc1"/><stop offset="1" stop-color="#c3ad8e"/></linearGradient>
        """;

    internal static string Swatch(string bottom)
    {
        var svg = $$"""
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="92 323 128 161" fill="none">
              <defs>{{ChinoGradient}}</defs>
              {{Panel(bottom)}}
            </svg>
            """;
        return "data:image/svg+xml;base64," + Convert.ToBase64String(Encoding.UTF8.GetBytes(svg));
    }

    internal static string Panel(string bottom) => bottom switch
    {
        "chinos" => Straight(false),
        "jeans" => Jeans,
        "joggers" => Joggers,
        "cargo" => Cargo,
        _ => throw new ArgumentOutOfRangeException(nameof(bottom))
    };

    // The original leg silhouette remains the default for profiles without Bottom.
    internal static string Straight(bool formal) => $$"""
        <path d="M116 331h89l-7 72-10 72h-31l-2-104-10 103h-33l-5-65Z" fill="{{(formal ? "#433c39" : "url(#pants)")}}" stroke="{{(formal ? "#292325" : "#bda98d")}}" stroke-width="1.2"/>
        <path d="m155 348 1 24m-37-29-7 20m84-20 4 19m-67 33-10 69m57-71-6 70" stroke="{{(formal ? "#635651" : "#b5a086")}}" stroke-width="2" opacity=".65"/>
        """;

    private const string Jeans = """
        <path d="M116 331H204L199 385L195 422L192 474H157L159 403L155 371L149 409L143 474H109L110 417L112 375Z" fill="#36597a" stroke="#1f405e" stroke-width="1.5" stroke-linejoin="round"/>
        <path d="M118 360Q136 368 148 360L141 403Q136 423 116 425ZM165 359Q181 367 198 359L191 410Q179 426 166 410Z" fill="#688ba3" opacity=".48"/>
        <path d="M116 351Q131 360 138 343M181 343Q184 357 202 354M155 342V369Q164 366 164 357V343M116 363L113 461M199 365L189 461" stroke="#dfb478" stroke-width="1.55" stroke-linecap="round"/>
        <path d="M114 396L136 393M192 396L175 398M117 442L129 444M186 442L167 440" stroke="#8da8b9" stroke-width="2" opacity=".75"/>
        <path d="M108 459L145 460L143 474H108ZM157 460L193 458L192 474H157Z" fill="#86a4b7" stroke="#304f6c" stroke-width="1.3"/>
        <path d="M111 464L142 465M160 465L190 463" stroke="#bfd3df" stroke-width="1.6"/>
        """;

    private const string Joggers = """
        <path d="M116 331H205Q212 383 202 407L194 445Q193 454 186 462H163Q155 448 159 406L155 371L149 407Q149 446 139 462H116L109 450Q99 416 106 380Z" fill="#3c4353" stroke="#292f3e" stroke-width="1.5" stroke-linejoin="round"/>
        <path d="M127 348Q113 398 120 433L124 445L140 433L134 453H120Q110 435 110 404Q112 359 127 348ZM178 353Q192 364 194 383L185 427L169 435L183 439L174 454H165L162 415Z" fill="#586174" opacity=".7"/>
        <path d="M115 352Q104 409 115 442L120 454M201 351Q206 384 195 417L185 454" stroke="#d7dedb" stroke-width="3.7" stroke-linecap="round"/>
        <path d="M132 350L119 366M185 350L195 366M152 345L149 355M160 345L162 353" stroke="#c7cec9" stroke-width="2.1" stroke-linecap="round"/>
        <path d="M115 458L140 460L139 474H114ZM162 460L187 458L186 474H162Z" fill="#252e3d" stroke="#192430" stroke-width="1.4"/>
        <path d="M118 464L136 465M165 465L184 464" stroke="#74808d" stroke-width="1.6"/>
        """;

    private const string Cargo = """
        <path d="M116 331H205L208 370L204 421L199 452L193 474H156L158 417L155 371L150 421L146 474H107L104 449L103 411L105 373Z" fill="#787d56" stroke="#454f39" stroke-width="1.6" stroke-linejoin="round"/>
        <path d="M112 355L134 347L112 410L109 446L107 410ZM158 375L169 414L164 459L157 468L158 422ZM195 358L200 404L191 467L179 467L190 406Z" fill="#515d43" opacity=".62"/>
        <path d="M108 361L132 344M184 344L207 360M130 413L144 419M188 416L169 421M109 458L143 457M159 457L195 458" stroke="#bcc39b" stroke-width="2" stroke-linecap="round"/>
        <path d="M100 372L133 374L131 402L103 405L100 400ZM182 374L211 372L210 400L206 405L182 402Z" fill="#69724b" stroke="#404a34" stroke-width="1.7" stroke-linejoin="round"/>
        <path d="M99 370L134 372L133 382L115 386L99 381ZM181 372L212 370V381L197 386L181 382Z" fill="#9ea278" stroke="#445137" stroke-width="1.5" stroke-linejoin="round"/>
        <path d="M115 377V380M197 377V380" stroke="#4a5038" stroke-width="3.5" stroke-linecap="round"/>
        """;
}
