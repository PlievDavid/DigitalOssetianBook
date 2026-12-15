namespace IronLanguage.Web.Services;

internal static class CourseEditorReturn
{
    public static string Query(Guid? courseId, Guid? lessonId, Guid? blockId = null) =>
        courseId is Guid course && lessonId is Guid lesson ? $"?courseId={course}&lessonId={lesson}" + BlockQuery(blockId) : "";

    public static string? Url(Guid? courseId, Guid? lessonId, Guid? blockId = null) =>
        courseId is Guid course && lessonId is Guid lesson ? $"/author/courses/{course}?lesson={lesson}" + BlockQuery(blockId) : null;

    private static string BlockQuery(Guid? blockId) => blockId is Guid id ? $"&blockId={id}" : "";
}
