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

    // One close-sleeved Ossetian silhouette. Keep the two front edges almost
    // together below the waist; folds widen gradually towards the ankles.
    private const string Dress = """
        <g data-outfit="dress" stroke-linejoin="round" stroke-linecap="round">
          <path data-dress="skirt" d="M118 291Q160 296 202 291C212 315 219 334 222 365L234 475Q225 479 214 478Q202 482 185 480Q160 484 134 480Q120 482 105 478Q94 479 86 475L98 365C101 334 108 315 118 291Z" fill="url(#top)" stroke="#241924" stroke-width="1.5" stroke-opacity=".48"/>
          <g data-dress="folds">
            <path d="M117 301Q103 337 99 371L87 475Q95 478 105 477L111 371Q112 334 121 304ZM204 301Q216 334 221 370L233 475Q226 478 214 477L209 375Q208 334 200 303Z" fill="#211924" opacity=".23"/>
            <path d="M130 302Q120 348 116 396L106 477Q112 480 121 480Q123 390 130 302ZM144 307Q133 404 134 479L143 480ZM190 302Q201 358 203 393L213 477Q206 480 200 480Q197 397 190 302ZM176 307Q187 404 186 479L177 480Z" fill="#211522" opacity=".2"/>
            <path d="M125 308Q112 363 107 452M137 319L126 468M195 308Q208 363 213 452M183 319L194 468" stroke="#ffe8da" stroke-width="3" opacity=".13"/>
            <path d="M158 299Q151 328 151 373L146 481Q160 483 174 481L169 373Q169 328 162 299Z" fill="#f3e8d6"/>
            <path d="M159 303Q156 345 155 372L153 480L147 481L152 369Q152 328 159 303Z" fill="#bba890" opacity=".54"/>
            <path d="M157 299Q150 323 149 373L144 480M163 299Q170 323 171 373L176 480" stroke="#49352d" stroke-width="5"/>
            <path d="M157 299Q150 323 149 373L144 480M163 299Q170 323 171 373L176 480" stroke="#d7bb8d" stroke-width="2.3"/>
            <path d="M89 471Q98 474 106 473Q117 477 133 475L144 476M176 476L186 475Q203 477 214 473Q222 474 231 471" stroke="#dabe95" stroke-width="1.8"/>
          </g>
          <g data-dress="bib">
            <path d="M144 209Q160 214 176 209L178 219L184 222Q179 252 160 287Q141 252 136 222L142 219Z" fill="#eee2cf" stroke="#836954" stroke-width="1.4"/>
            <path d="M142 218Q160 224 178 218M160 223V282" stroke="#b09a7d" stroke-width="1.5"/>
            <path d="M136 222Q141 254 160 288Q179 254 184 222M160 288V295" stroke="#47342b" stroke-width="5.6"/>
            <path d="M136 222Q141 254 160 288Q179 254 184 222M160 288V295" stroke="#d7bb8d" stroke-width="2.5"/>
            <path d="M142 227L155 232L160 230L165 232L178 227M145 236L156 241L160 239L164 241L175 236M148 245L157 250L160 248L163 250L172 245M151 254L157 258L160 257L163 258L169 254M155 264L160 267L165 264" stroke="#53483e" stroke-width="3.3"/>
            <path d="M142 226L155 231L160 229L165 231L178 226M145 235L156 240L160 238L164 240L175 235M148 244L157 249L160 247L163 249L172 244M151 253L157 257L160 256L163 257L169 253M155 263L160 266L165 263" stroke="#fcf5e3" stroke-width="1.4"/>
          </g>
          <g data-dress="belt">
            <path d="M114 289Q160 294 206 289L207 300Q160 306 113 300Z" fill="#362d2b" stroke="#251e22" stroke-width="1.4"/>
            <path d="M116 291Q160 296 204 291M115 298Q160 304 205 298" stroke="#aa9680" stroke-width="1.4"/>
            <g fill="#e0dbca" stroke="#574b40" stroke-width="1.3">
              <path d="M158 291Q154 285 148 289Q142 289 140 297Q142 304 148 304Q154 308 158 302ZM162 291Q166 285 172 289Q178 289 180 297Q178 304 172 304Q166 308 162 302Z"/>
              <path d="M146 297Q150 292 155 293Q152 295 155 300Q150 301 146 297ZM174 297Q170 292 165 293Q168 295 165 300Q170 301 174 297Z" fill="#685a51"/>
              <path d="M156 291L160 288L164 291V302L160 305L156 302Z"/>
              <path d="M125 295L129 292L133 296L129 299ZM195 295L191 292L187 296L191 299Z"/>
            </g>
          </g>
        </g>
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
            <g data-cuff="dress"><path d="M-9 35Q0 38 9 35L8 47Q0 49-8 47Z" fill="url(#top)" stroke="#332729" stroke-opacity=".5"/>
            <path d="M-8 38Q0 41 8 38M-8 45Q0 47 8 45" stroke="#d7bb8d" stroke-width="2"/>
            <path d="M-8 42Q0 44 8 42" stroke="#5b4130" stroke-width="1.6"/></g>
            """,
        _ => null
    };
}
