using IronLanguage.Web.Services;
using Microsoft.AspNetCore.Razor.TagHelpers;

namespace IronLanguage.Web.TagHelpers;

// Bind only UI keys. SetContent encodes the label and preserves the existing control
// (including its focus, CSS selectors, and native semantics) without extra wrappers.
[HtmlTargetElement(Attributes = "ui-text")]
[HtmlTargetElement(Attributes = "ui-aria-label")]
public sealed class UiLabelTagHelper(UiText ui) : TagHelper
{
    public string? UiText { get; set; }
    public string? UiAriaLabel { get; set; }

    public override void Process(TagHelperContext context, TagHelperOutput output)
    {
        if (UiText is not null)
        {
            output.Content.SetContent(ui[UiText]);
            if (ui.HasHint(UiText)) output.Attributes.SetAttribute("data-ui-key", UiText);
        }
        if (UiAriaLabel is not null) output.Attributes.SetAttribute("aria-label", ui[UiAriaLabel]);
        if ((UiAriaLabel ?? UiText) is { } key) output.Attributes.SetAttribute("lang", ui.LanguageFor(key));
    }
}
