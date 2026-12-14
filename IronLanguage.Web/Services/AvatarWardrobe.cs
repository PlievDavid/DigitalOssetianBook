namespace IronLanguage.Web.Services;

// Original stylisations, not reproductions. All paths use the same local space as the
// existing head, torso and forearm bones. The palette always comes from the user's choice.
internal static class AvatarWardrobe
{
    internal const string Crop = """
        <g data-hair="crop">
          <path d="M102 121Q93 91 105 74L100 68Q114 67 124 54Q146 28 178 38Q189 40 195 52Q215 53 220 83L216 120L207 113L201 83Q196 80 192 73Q163 90 121 79L112 113Z" fill="url(#hair)"/>
          <path d="M104 79Q113 73 123 75Q169 87 192 70L199 79Q211 77 218 96L216 120L207 113L201 87L191 76Q159 92 121 82L112 113L102 121Z" fill="#141921" opacity=".23"/>
          <path d="M193 53Q185 68 159 73Q182 73 196 59Z" fill="#ffebce" opacity=".52"/>
          <path d="M122 67C145 48 158 40 176 45M202 63Q213 73 212 90" stroke="#fff9e9" stroke-width="2.5" stroke-linecap="round" opacity=".21"/>
        </g>
        """;

    internal const string BraidBack = """
        <g data-avatar-layer="hair-back" data-hair="braid">
          <path d="M111 79Q83 90 88 122Q77 127 79 141Q69 149 76 162Q66 174 76 185Q69 198 79 206Q74 216 85 226Q70 239 85 253Q87 245 96 242Q102 231 94 222Q103 214 97 202Q107 194 99 180Q109 168 100 158Q110 146 102 133L122 103Z" fill="url(#hair)"/>
          <g stroke-linecap="round" stroke-width="2.4">
            <path d="M98 123Q80 139 98 151M79 142Q100 154 78 165M99 158Q79 169 99 181M76 184Q96 191 80 205M99 182Q97 190 90 194M96 204Q82 213 93 222" stroke="#211918" opacity=".48"/>
            <path d="M86 130Q80 136 84 139M80 149Q74 155 81 160M82 170Q74 178 82 182M81 191Q76 196 84 200M84 210L87 215M86 231Q81 236 84 241" stroke="#fff6da" opacity=".23"/>
          </g>
          <path d="M82 220L95 218L97 225L84 228Z" fill="#e1ae57" stroke="#8e572b"/>
        </g>
        """;

    internal const string BraidFront = """
        <g data-hair="braid">
          <path d="M104 124C86 109 88 64 122 51C140 36 167 36 178 43C208 43 232 79 216 123L207 114Q202 97 198 92Q177 84 168 63C156 86 137 93 119 95L112 123Z" fill="url(#hair)"/>
          <path d="M168 62Q165 52 172 44Q176 54 171 64Z" fill="#ffe3c3" opacity=".43"/>
          <path d="M158 68Q143 85 117 86M150 52Q117 48 104 87M179 54Q188 77 205 79" stroke="#fff4e5" stroke-width="2.5" stroke-linecap="round" opacity=".2"/>
        </g>
        """;

    // The hem overlaps the articulated trousers, sharing the torso's waist pivot.
    internal static string? Outfit(string top) => top switch
    {
        "cherkeska" => Cherkeska,
        "dress" => Dress,
        _ => null
    };

    // The high, closed undercoat shows inside the deep V of the long outer coat.
    private const string Cherkeska = """
        <g data-outfit="cherkeska" stroke-linejoin="round" stroke-linecap="round">
          <path d="M113 294Q160 298 207 294C210 330 225 379 231 417Q206 427 170 427L160 361L150 427Q114 427 89 417C95 379 110 330 113 294Z" fill="url(#top)" stroke="#19262c" stroke-opacity=".48" stroke-width="1.5"/>
          <path d="M117 302C113 352 96 395 90 417L109 421L128 303ZM203 302C207 352 224 395 230 417L211 421L192 303Z" fill="#121d28" opacity=".28"/>
          <path d="M131 309Q128 363 113 423L124 424ZM189 309Q192 363 207 423L196 424Z" fill="#131c24" opacity=".2"/>
          <path d="M122 314Q119 366 102 413M198 314Q201 366 218 413M134 335L129 415M186 335L191 415" stroke="#f4e3bf" opacity=".18" stroke-width="2.4"/>
          <path d="M160 300V361L150 425Q112 424 91 416M160 361L170 425Q208 424 229 416" stroke="#18212b" stroke-width="4" stroke-opacity=".7"/>
          <path d="M160 300V361L150 425Q112 424 91 416M160 361L170 425Q208 424 229 416" stroke="#d4b685" stroke-width="1.55"/>
          <path d="M140 207Q160 214 180 207L180 219L185 221L160 277L135 221L140 219Z" fill="#f3ead4" stroke="#71604d" stroke-width="1.3"/>
          <path d="M140 217Q160 224 180 217M160 211V272" stroke="#9e8460" stroke-width="1.3"/>
          <path d="M156 218L160 215L164 218L160 221ZM157 230H163M157 239H163M157 248H163" stroke="#7d664b" fill="#d9c698" stroke-width="1.5"/>
          <path d="M135 221Q148 256 160 278Q172 256 185 221M160 278V300" stroke="#171e26" stroke-width="7" stroke-opacity=".72"/>
          <path d="M135 221Q148 256 160 278Q172 256 185 221M160 278V300" stroke="#e0c596" stroke-width="2"/>
          <path d="M119 246L140 242L146 258L122 263ZM201 246L180 242L174 258L198 263Z" fill="#1e252b" opacity=".26"/>
          <path d="M120 246L140 242M122 263L146 258M200 246L180 242M198 263L174 258" stroke="#d3b88a" stroke-width="1.8"/>
          <path d="M123 259L145 254M197 259L175 254" stroke="#913d37" stroke-width="1.8"/>
          <path d="M130 269L132 283L130 294M190 269L188 283L190 294" stroke="#1b2932" stroke-opacity=".38" stroke-width="2"/>
          <path d="M111 292Q160 298 209 292V302Q160 308 111 302Z" fill="#29211f" stroke="#181716" stroke-width="1.4"/>
          <path d="M115 295Q160 300 205 295M115 300Q160 305 205 300" stroke="#b8996d" stroke-width="1"/>
          <g fill="#e2ded1" stroke="#554e49">
            <path d="M148 295L159 294V305L148 304L145 300ZM172 295L161 294V305L172 304L175 300Z"/>
            <path d="M119 297L123 294L127 298L123 301ZM132 298L136 295L140 299L136 302ZM201 297L197 294L193 298L197 301ZM188 298L184 295L180 299L184 302Z"/>
            <circle cx="160" cy="300" r="4.3"/>
          </g>
          <circle cx="160" cy="300" r="1.6" fill="#624e3f"/>
        </g>
        """;

    // A fitted open outer dress, with the lighter full-length underdress showing
    // through the opening, repeated clasps on the bib and a braided belt.
    private const string Dress = """
        <g data-outfit="dress" stroke-linejoin="round" stroke-linecap="round">
          <path d="M117 294Q160 300 203 294C217 333 236 401 247 474Q160 493 73 474C84 401 103 333 117 294Z" fill="url(#top)" stroke="#31212b" stroke-opacity=".48" stroke-width="1.5"/>
          <path d="M121 304Q94 390 74 473L91 476L130 305ZM199 304Q226 390 246 473L229 476L190 305Z" fill="#221b2c" opacity=".22"/>
          <path d="M121 317Q106 384 90 466M199 317Q214 384 230 466M132 334L117 459M188 334L203 459" stroke="#ffeecb" stroke-opacity=".16" stroke-width="3"/>
          <path d="M141 318Q132 427 108 476L123 477ZM179 318Q188 427 212 476L197 477Z" fill="#251722" opacity=".2"/>
          <path d="M157 300C139 317 142 359 132 482Q160 485 188 482C178 359 181 317 163 300Z" fill="#fff1d9"/>
          <path d="M152 331Q144 378 144 481L152 482ZM168 331Q176 378 176 481L168 482Z" fill="#e0bd88" opacity=".42"/>
          <path d="M156 301C137 319 140 371 130 481M164 301C183 319 180 371 190 481" stroke="#674128" stroke-width="6.5"/>
          <path d="M156 301C137 319 140 371 130 481M164 301C183 319 180 371 190 481" stroke="#efd28c" stroke-width="3.3"/>
          <path d="M143 367Q153 376 160 374Q167 376 177 367M139 427Q154 435 160 433Q166 435 181 427" stroke="#b78c48" stroke-width="1.6"/>
          <path d="M160 373L163 378L160 384L157 378ZM160 432L163 437L160 443L157 437Z" fill="#c59447"/>
          <path d="M77 468Q101 474 130 475M190 475Q219 474 243 468" stroke="#efd599" stroke-width="2.5"/>
          <path d="M82 463Q107 468 126 468M194 468Q213 468 238 463" stroke="#e7c68d" stroke-width="1.3"/>
          <g stroke="#f2d394" stroke-width="2.3">
            <path d="M117 466Q113 453 102 454Q93 454 97 448Q101 445 104 451M116 460Q108 446 119 434Q128 446 116 460ZM203 466Q207 453 218 454Q227 454 223 448Q219 445 216 451M204 460Q212 446 201 434Q192 446 204 460Z"/>
          </g>
          <path d="M144 209Q160 214 176 209L178 219L183 222Q179 252 160 287Q141 252 137 222L142 219Z" fill="#fff1d9" stroke="#906b46" stroke-width="1.6"/>
          <path d="M141 218Q160 227 179 218M160 222V282" stroke="#c1985a" stroke-width="1.5"/>
          <path d="M136 222Q140 255 160 289Q180 255 184 222M160 287V299" stroke="#653e2b" stroke-width="6"/>
          <path d="M136 222Q140 255 160 289Q180 255 184 222M160 287V299" stroke="#eacb87" stroke-width="3.2"/>
          <g stroke="#82512c" stroke-width="1.8">
            <path d="M142 230Q151 235 160 231Q169 235 178 230M145 240Q153 245 160 241Q167 245 175 240M149 250Q155 255 160 251Q165 255 171 250M152 260Q157 264 160 261Q163 264 168 260M156 270H164"/>
          </g>
          <g fill="#f2d38a" stroke="#7b4928">
            <circle cx="160" cy="231" r="3.2"/><circle cx="160" cy="241" r="3.2"/><circle cx="160" cy="251" r="3"/>
            <circle cx="160" cy="261" r="2.7"/><circle cx="160" cy="270" r="2.2"/>
          </g>
          <path d="M114 290Q160 297 206 290L208 303Q160 311 112 303Z" fill="#50392d" stroke="#452922"/>
          <path d="M116 292Q159 299 204 292M115 301Q160 309 205 301" stroke="#ecc682" stroke-width="1.7"/>
          <path d="M118 296L123 300L128 295L133 301L139 296L145 302L151 297M202 296L197 300L192 295L187 301L181 296L175 302L169 297" stroke="#f5d992" stroke-width="3.5"/>
          <path d="M147 299Q141 292 147 290Q154 290 160 295Q166 290 173 290Q179 292 173 299Q179 305 173 308Q167 308 160 304Q153 308 147 308Q141 305 147 299Z" fill="#ebc06c" stroke="#7d562f" stroke-width="1.6"/>
          <ellipse cx="160" cy="299" rx="8" ry="10" fill="#ffdf92" stroke="#7a5528" stroke-width="1.5"/>
          <ellipse cx="160" cy="299" rx="5" ry="7" fill="#225c51" stroke="#143f39" stroke-width="1.4"/>
          <ellipse cx="158" cy="296" rx="1.6" ry="2.3" fill="#fff4d8" opacity=".73"/>
        </g>
        """;

    internal const string ShoulderTrim = """
        <path d="M-12 8Q0 3 12 8L12 24Q0 23-11 13Z" fill="url(#top)" stroke="#452622" stroke-opacity=".25"/>
        <path d="M-10 13Q-1 20 11 22" stroke="#f1d390" stroke-width="2.4"/>
        """;

    // Wide open sleeve over a separate fitted inner sleeve. Its tip drapes down
    // from the shoulder even when the narrow sleeve follows a raised forearm.
    internal const string OverSleeve = """
        <path d="M-9 4C-8-12 8-16 13 0C20 28 35 86 37 121Q10 118-7 89C-12 65-9 24-9 4Z" fill="url(#top)" stroke="#351c25" stroke-opacity=".44" stroke-width="1.5"/>
        <path d="M-4 12Q2 91 33 118Q-6 106-7 70Z" fill="#2b1420" opacity=".3"/>
        <path d="M12 5Q33 85 34 117Q9 111-5 88M14 44Q23 80 24 98Q13 90 8 76" stroke="#f3d48f" stroke-width="2.5"/>
        <path d="M8 32Q14 59 15 75M15 98Q21 108 30 110" stroke="#fff0d6" stroke-width="1.6" opacity=".46"/>
        """;

    // Draw the cuff over the wrist in the forearm's coordinate space, never on the hand.
    internal static string? Cuff(string top) => top switch
    {
        "cherkeska" => """
            <g data-cuff="cherkeska"><path d="M-10 29Q0 31 10 29L12 47Q0 50-12 47Z" fill="url(#top)" stroke="#19252d" stroke-opacity=".6"/>
            <path d="M-11 40Q0 42 11 40L11 46Q0 49-11 46Z" fill="#e7d6b7" stroke="#5d503e" stroke-width=".8"/>
            <path d="M-10 36Q0 39 10 36" stroke="#ba9968" stroke-width="1.6"/></g>
            """,
        "dress" => """
            <g data-cuff="dress"><path d="M-8 32Q0 35 8 32L9 47Q0 50-9 47Z" fill="#fff1d9" stroke="#97603d" stroke-opacity=".56"/>
            <path d="M-8 36Q0 39 8 36M-8 44Q0 47 8 44" stroke="#c39349" stroke-width="2.3"/></g>
            """,
        _ => null
    };
}
