using IronLanguage.Web.Models;

namespace IronLanguage.Web.Services;

// Stable keys in saved scripts, never user-supplied image URLs or account avatars.
public sealed record DialoguePortrait(string Id, string Name, AvatarOptions Options)
{
    public static readonly DialoguePortrait[] Templates =
    [
        new("waves", "Алан", new() { Background = "plain", Top = "hoodie" }),
        new("bob", "Зарина", new() { Background = "plain", Hair = "bob", HairColor = "black", Top = "knit", TopColor = "berry", Accessory = "earrings" }),
        new("curls", "Сослан", new() { Background = "plain", Hair = "curls", Skin = "tan", HairColor = "black", Top = "jacket", TopColor = "blue" }),
        new("ponytail", "Мадина", new() { Background = "plain", Hair = "ponytail", HairColor = "copper", Skin = "light", Accessory = "roundglasses", TopColor = "ochre" }),
        new("short", "Батрадз", new() { Background = "plain", Hair = "short", HairColor = "silver", Face = "angular", Brows = "bold", Top = "shirt", TopColor = "slate", Accessory = "glasses" }),
        new("long", "Фатима", new() { Background = "plain", Hair = "long", HairColor = "brown", Skin = "golden", Face = "round", TopColor = "cream", Accessory = "scarf" })
    ];

    public static DialoguePortrait? Find(string? id) => Array.Find(Templates, item => item.Id == id);
}
