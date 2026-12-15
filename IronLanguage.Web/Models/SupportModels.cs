using System.ComponentModel.DataAnnotations;
using IronLanguage.Db;

namespace IronLanguage.Web.Models;

public class SupportMessageInput
{
    public Guid RequestId { get; set; }

    [Required(ErrorMessage = "Напишите сообщение.")]
    [MaxLength(SupportReport.MessageLimit, ErrorMessage = "Сократите сообщение до {1} символов.")]
    [RegularExpression(@"[^\0]*", ErrorMessage = "Уберите недопустимый символ из сообщения.")]
    public string Message { get; set => field = value?.ReplaceLineEndings("\n") ?? ""; } = "";
}

public sealed class SupportReportInput : SupportMessageInput
{
    [Required(ErrorMessage = "Укажите тему обращения.")]
    [MaxLength(SupportReport.SubjectLimit, ErrorMessage = "Сократите тему до {1} символов.")]
    [RegularExpression(@"[^\0\r\n]*", ErrorMessage = "Напишите тему в одну строку.")]
    public string Subject { get; set; } = "";
}

public sealed record SupportIndex(SupportReportInput Input, SupportPage Reports);
public sealed record SupportDetails(SupportThread Thread, SupportMessageInput Input);

// Only carry the two list controls across detail, validation and POST → GET.
public sealed record SupportReturn(int? Page, string? Pending)
{
    public static SupportReturn From(IQueryCollection query) => new(
        int.TryParse(query["page"], out var page) && page > 1 ? page : null,
        bool.TryParse(query["pending"], out var pending) && pending ? "true" : null);
}

public sealed record SupportList(SupportPage Reports, bool Admin = false, bool Pending = false);
