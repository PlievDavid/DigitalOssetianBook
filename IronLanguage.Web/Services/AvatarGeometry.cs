using IronLanguage.Web.Models;
using static System.FormattableString;

namespace IronLanguage.Web.Services;

// Keep all existing parts in their original coordinate space. Both halves of the head share
// one chin anchor with the neck and thinking hand; the shoes always meet the ground at y=495.
internal sealed class AvatarGeometry(AvatarOptions o)
{
    private readonly double height = o.Age switch { "child" => .74, "adult" => 1.04, "senior" => .96, _ => 1 };
    private readonly double shoulders = (o.Age switch { "child" => .87, "adult" => 1.07, "senior" => 1.03, _ => 1 })
        * ((o.Age, o.Gender) switch
        {
            ("child", "male") => 1.035, ("child", "female") => .975,
            (_, "male") => 1.09, (_, "female") => .94, _ => 1
        });
    private readonly double head = o.Age switch { "child" => 1.05, "adult" => .87, "senior" => .91, _ => 1 };
    private readonly double headWidth = (o.Age, o.Gender) switch
    {
        ("child", "male") => 1.025, ("child", "female") => .99,
        (_, "male") => 1.06, (_, "female") => .96, _ => 1
    };

    private double Chin => 495 - 289 * height;
    public string Body => Invariant($"translate(160 495) scale({shoulders:0.######} {height:0.###}) translate(-160 -495)");
    // The spine owns both halves of the head. Undo the torso's non-uniform scale locally.
    public string Head => Invariant($"translate(160 206) scale({head * headWidth / shoulders:0.######} {head / height:0.######}) translate(-160 -206)");
    public string Portrait => Invariant($"{160 - 120 * head:0.###} {Chin - 194 * head:0.###} {240 * head:0.###} {240 * head:0.###}");

    // Keep neckline, shoulder anchors and hem fixed. Broad outerwear follows the body
    // less closely than a shirt. The child and legacy silhouettes do not use this cut.
    public int Fit => o.Gender != "female" || o.Age == "child" ? 0 : o.Top switch
    {
        "tee" or "shirt" => 3,
        "knit" or "sweatshirt" => 2,
        _ => 1
    };

    public string Torso => (o.Age, o.Gender) switch
    {
        (not "child", "male") => "M139 220Q112 218 105 232L109 280L115 322L116 340Q160 350 205 340L206 322L211 283L215 232Q206 218 179 220Q160 235 139 220Z",
        (not "child", "female") => $"M139 220Q119 222 113 238C{113 - Fit} 249 {112 - Fit} 258 {114 - Fit} 266"
            + $"S{119 + Fit} 282 {118 + Fit} 296Q118 308 108 326L112 340Q160 352 208 340L212 326"
            + $"Q202 308 {202 - Fit} 296C{201 - Fit} 282 {204 + Fit} 274 {206 + Fit} 266"
            + $"S{207 + Fit} 249 207 238Q201 222 179 220Q160 235 139 220Z",
        _ => "M139 220q-19 0-29 14l-2 90 8 16q43 12 89 0l7-18-5-83q-7-17-29-19-19 13-39 0Z"
    };

    public string Neck => (o.Age, o.Gender) switch
    {
        (not "child", "male") => "translate(160 0) scale(1.13 1) translate(-160 0)",
        (not "child", "female") => "translate(160 0) scale(.84 1) translate(-160 0)",
        _ => "translate(0 0)"
    };

    public string Face()
    {
        if (o.Gender == "neutral" && o.Age == "classic")
            return o.Face switch
            {
                "round" => "M108 105q3-47 52-47t52 47v42q0 61-52 61t-52-61Z",
                "angular" => "M109 104q0-45 51-45t51 45l-3 62-24 31-24 11-24-11-24-31Z",
                _ => "M111 104q0-46 49-46t49 46v43q-4 47-49 62-45-15-49-62Z"
            };

        var width = o.Face switch { "round" => 52, "angular" => 51, _ => 49 };
        var jaw = (o.Age, o.Gender) switch
        {
            ("child", "male") => 39, ("child", "female") => 32, ("child", _) => 35,
            (_, "male") => 41, (_, "female") => 25, _ => 31
        };
        var chin = (o.Age, o.Gender) switch
        {
            ("child", "male") => 16, ("child", "female") => 10,
            (_, "male") => 21, (_, "female") => 9, _ => 12
        };
        var left = 160 - width;
        var right = 160 + width;
        var outline = $"M{left} 105Q{left} 58 160 58T{right} 105V145";
        return outline + (o.Face switch
        {
            "round" => $"C{right} 188 {160 + jaw} 208 160 208S{left} 188 {left} 145Z",
            "oval" when o.Gender == "male" && o.Age != "child" => $"Q{right} 173 201 187Q199 195 181 204Q160 214 139 204Q121 195 119 187Q{left} 173 {left} 145Z",
            "angular" => $"L{right - 3} 168L{160 + jaw} 193L{160 + chin} 206Q160 211 {160 - chin} 206L{160 - jaw} 193L{left + 3} 168Z",
            _ => $"C{right} 178 {160 + jaw} 192 {160 + chin} 204Q160 213 {160 - chin} 204C{160 - jaw} 192 {left} 178 {left} 145Z"
        });
    }

    public string Features()
    {
        var nose = (o.Age, o.Gender) switch
        {
            ("child", _) => "M159 149l-3 8q3 4 8 0",
            (_, "male") => "M160 136l-7 23q4 6 14 1",
            (_, "female") => "M160 142l-4 16q3 4 8 1",
            _ => "M161 137l-6 22q4 5 10 0"
        };
        return $"""<path d="{nose}" stroke="#92553d" stroke-opacity=".45" stroke-width="2" stroke-linecap="round"/>"""
            + (o.Age switch
            {
                "child" => """
                    <g data-avatar-layer="age-details" fill="#703c24" opacity=".38">
                      <circle cx="124" cy="161" r="1.6"/><circle cx="131" cy="165" r="1.4"/><circle cx="136" cy="160" r="1.5"/>
                      <circle cx="184" cy="160" r="1.5"/><circle cx="189" cy="165" r="1.4"/><circle cx="196" cy="161" r="1.6"/>
                    </g>
                    """,
                "senior" => """
                    <g data-avatar-layer="age-details" stroke="#523329" stroke-width="1.8" stroke-linecap="round" opacity=".48">
                      <path d="M143 100q17 4 34 0M123 157q8 6 16 0M181 157q8 6 16 0"/>
                      <path d="M142 164q-8 5-10 15m46-15q8 5 10 15"/>
                    </g>
                    """,
                _ => ""
            });
    }
}
