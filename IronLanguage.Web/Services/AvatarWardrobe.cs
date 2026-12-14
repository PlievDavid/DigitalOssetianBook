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

    // The hem overlaps the fixed trousers. Keeping it on the torso lets the coat swing
    // around the pelvis without introducing a second waist joint during a gesture.
    internal static string? Outfit(string top) => top switch
    {
        "cherkeska" => Cherkeska,
        "dress" => Dress,
        _ => null
    };

    private const string Cherkeska = """
        <g data-outfit="cherkeska" stroke-linejoin="round">
          <path d="M114 293Q160 298 206 293L218 393Q191 402 166 398L160 365L154 398Q128 402 102 393Z" fill="url(#top)" stroke="#21302e" stroke-opacity=".38" stroke-width="1.5"/>
          <path d="M119 305L104 392L116 395L130 310ZM201 305L216 392L204 395L190 310Z" fill="#0f2124" opacity=".2"/>
          <path d="M131 311L120 390M189 311L200 390" stroke="#fff8d8" stroke-opacity=".16" stroke-width="2"/>
          <path d="M142 209Q160 216 178 209L181 220L160 278L139 220Z" fill="#fcf1d7" stroke="#866447" stroke-width="1.5"/>
          <path d="M141 219Q160 227 179 219M160 214V271" stroke="#a77f46" stroke-width="1.5"/>
          <path d="M134 222L157 279V300H163V279L186 222" stroke="#1b2e31" stroke-width="6" stroke-opacity=".72"/>
          <path d="M135 222L160 282L185 222M160 282V365M106 389Q130 396 151 394L160 365L169 394Q190 396 214 389" stroke="#e6c386" stroke-width="2"/>
          <path d="M129 255L137 275L133 290M191 255L183 275L187 290" stroke="#162b30" stroke-width="2" opacity=".39"/>
          <path d="M112 292Q160 297 208 292L209 305Q160 310 111 305Z" fill="#372f2e" stroke="#201d1b"/>
          <path d="M117 295Q160 300 203 295M116 302Q160 307 204 302" stroke="#b48b56" stroke-width="1.25"/>
          <path d="M145 296L152 293H168L175 296V305L168 309H152L145 305Z" fill="#edce8f" stroke="#705136" stroke-width="1.5"/>
          <path d="M150 300H170M160 295L167 301L160 307L153 301Z" fill="#624330" stroke="#624330"/>
          <circle cx="160" cy="301" r="2.7" fill="#ffe3a1"/>
          <g fill="#e8d0a1"><circle cx="129" cy="300" r="2.3"/><circle cx="191" cy="300" r="2.3"/></g>
        </g>
        """;

    private const string Dress = """
        <g data-outfit="dress" stroke-linejoin="round" stroke-linecap="round">
          <path d="M114 293Q160 300 206 293C213 345 234 409 242 465Q160 482 78 465C86 409 107 345 114 293Z" fill="url(#top)" stroke="#35302c" stroke-opacity=".36" stroke-width="1.5"/>
          <path d="M122 307L86 464L111 468ZM198 307L234 464L209 468Z" fill="#141726" opacity=".18"/>
          <path d="M124 321L116 461M196 321L204 461" stroke="#ffe8be" stroke-opacity=".2" stroke-width="3"/>
          <path d="M151 296Q142 397 122 471Q160 476 198 471Q178 397 169 296Z" fill="#fff3d8"/>
          <path d="M158 319L139 470L152 472ZM162 319L181 470L168 472Z" fill="#d8b786" opacity=".37"/>
          <path d="M145 295Q137 385 116 466M175 295Q183 385 204 466" stroke="#533722" stroke-opacity=".55" stroke-width="7"/>
          <path d="M145 295Q137 385 116 466M175 295Q183 385 204 466" stroke="#f4d288" stroke-width="4"/>
          <path d="M84 457Q160 472 236 457M87 449L116 454M204 454L233 449" stroke="#f1ce86" stroke-width="2.5"/>
          <path d="M101 449Q95 443 104 435Q113 444 101 449M219 449Q225 443 216 435Q207 444 219 449" stroke="#f9dda0" stroke-width="2"/>
          <path d="M144 210Q160 216 176 210L180 220Q174 250 172 295H148Q146 250 140 220Z" fill="#fff3d8" stroke="#b88c50" stroke-width="2"/>
          <path d="M134 221Q147 264 143 294M186 221Q173 264 177 294" stroke="#f6d79a" stroke-width="3"/>
          <path d="M140 220Q160 232 180 220M160 226V294" stroke="#b88949" stroke-width="1.7"/>
          <g stroke="#916336" stroke-width="2.2">
            <path d="M146 235Q160 240 174 235M148 249Q160 254 172 249M149 263Q160 268 171 263M150 277Q160 282 170 277"/>
          </g>
          <g fill="#f3d996" stroke="#916336"><circle cx="160" cy="237" r="3.3"/><circle cx="160" cy="251" r="3.3"/><circle cx="160" cy="265" r="3.3"/><circle cx="160" cy="279" r="3.3"/></g>
          <path d="M113 290Q160 299 207 290L209 303Q160 312 111 303Z" fill="#f1d092" stroke="#8c6438" stroke-width="1.5"/>
          <path d="M116 296L148 300M172 300L204 296" stroke="#966b3b" stroke-width="2.5"/>
          <path d="M160 286L168 292L177 300L168 307L160 314L152 307L143 300L152 292Z" fill="#fff2c4" stroke="#8a6232" stroke-width="1.5"/>
          <path d="M160 292L168 300L160 308L152 300Z" fill="#ae7041"/>
          <circle cx="160" cy="300" r="3.7" fill="#fff4ce"/>
        </g>
        """;

    // Draw the cuff over the wrist in the forearm's coordinate space, never on the hand.
    internal static string? Cuff(string top) => top switch
    {
        "cherkeska" => """
            <g data-cuff="cherkeska"><path d="M-10 33Q0 36 10 33L9 47Q0 50-9 47Z" fill="#303232" stroke="#142228"/>
            <path d="M-9 36Q0 39 9 36M-8 44Q0 47 8 44" stroke="#e6c386" stroke-width="1.7"/></g>
            """,
        "dress" => """
            <g data-cuff="dress"><path d="M-10 16Q0 22 10 16L13 43Q0 48-13 43Z" fill="url(#top)" stroke="#504732" stroke-opacity=".48"/>
            <path d="M-12 40Q0 45 12 40M-10 22Q0 28 10 22" stroke="#f5d490" stroke-width="2.7"/>
            <path d="M-8 44Q0 47 8 44L8 48Q0 50-8 48Z" fill="#fff3d8"/></g>
            """,
        _ => null
    };
}
