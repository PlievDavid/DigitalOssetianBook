using System.Text.Json;

namespace IronLanguage.Web.Services;

internal static class VideoPuzzleProbe
{
    // Do not let Process.Start implicitly resolve a program relative to the working directory.
    // An explicit administrator override is authoritative, even if it is currently broken.
    internal static string? Find(string? configured, string webRoot, string mediaRoot)
    {
        var path = configured?.Trim().Trim('"');
        if (!string.IsNullOrEmpty(path) && path is not ("ffprobe" or "ffprobe.exe"))
            return Executable(path) && !Inside(webRoot, path) && !Inside(mediaRoot, path) ? path : null;

        var name = OperatingSystem.IsWindows() ? "ffprobe.exe" : "ffprobe";
        foreach (var directory in Directories())
        {
            if (!Path.IsPathFullyQualified(directory)) continue;
            try
            {
                if (Path.GetRelativePath(Environment.CurrentDirectory, directory) == "." ||
                    Inside(webRoot, directory) || Inside(mediaRoot, directory)) continue;
                var candidate = Path.Combine(directory, name);
                if (Executable(candidate)) return candidate;
            }
            catch (Exception ex) when (ex is ArgumentException or IOException or UnauthorizedAccessException)
            {
                // A stale or malformed entry should not hide a working installation.
            }
        }
        return null;
    }

    private static bool Inside(string root, string directory)
    {
        var relative = Path.GetRelativePath(root, directory);
        return !Path.IsPathRooted(relative) && relative != ".." &&
            !relative.StartsWith(".." + Path.DirectorySeparatorChar, StringComparison.Ordinal);
    }

    private static bool Executable(string path)
    {
        if (!Path.IsPathFullyQualified(path) || !File.Exists(path)) return false;
        if (OperatingSystem.IsWindows()) return true;
        try
        {
            const UnixFileMode execute = UnixFileMode.UserExecute | UnixFileMode.GroupExecute | UnixFileMode.OtherExecute;
            return (File.GetUnixFileMode(path) & execute) != 0;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return false; }
    }

    private static IEnumerable<string> Directories()
    {
        foreach (var entry in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
            yield return entry.Trim().Trim('"');

        // A service or an already running IDE often has a shorter/older PATH than an interactive shell.
        if (OperatingSystem.IsWindows())
        {
            var programs = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            yield return Path.Combine(programs, "FFmpeg", "bin");
            yield return Path.Combine(programs, "WinGet", "Links");
            yield return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Microsoft", "WinGet", "Links");
        }
        else
        {
            yield return "/usr/bin";
            yield return "/usr/local/bin";
            if (OperatingSystem.IsMacOS()) yield return "/opt/homebrew/bin";
        }
        yield return Path.Combine(AppContext.BaseDirectory, "tools", "ffprobe");
    }

    // Exercise the real validation pipeline, not just "ffprobe -version". Some builds omit Opus.
    internal static async Task<int> CheckAsync(IWebHostEnvironment environment, IConfiguration settings)
    {
        environment.WebRootPath ??= Path.Combine(environment.ContentRootPath, "wwwroot");
        var executable = new CourseTheoryMediaStore(environment, settings).ProbePath;
        if (executable is null)
        {
            Console.Error.WriteLine("ffprobe не найден. Установите FFmpeg или задайте полный путь VideoPuzzles__FfprobePath.");
            return 1;
        }
        Console.WriteLine($"ffprobe: {executable}");
        var temp = Directory.CreateTempSubdirectory("adam-video-check-");
        try
        {
            var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["VideoPuzzles:FfprobePath"] = executable, ["CourseTheoryMedia:Root"] = temp.FullName
            }).Build();
            var store = new CourseTheoryMediaStore(environment, config);
            using var stream = typeof(VideoPuzzleProbe).Assembly.GetManifestResourceStream("Adam.VideoProbeSamples")!;
            using var samples = await JsonDocument.ParseAsync(stream);
            var owner = Guid.NewGuid();
            var result = 0;
            foreach (var (key, file, format) in new[]
            {
                ("toneMp4", "test.mp4", "MP4 · H.264 + AAC"),
                ("toneWebm", "test.webm", "WebM · VP8 + Opus")
            })
            {
                using var data = new MemoryStream(samples.RootElement.GetProperty(key).GetBytesFromBase64());
                try
                {
                    await store.Upload(owner, new FormFile(data, 0, data.Length, "file", file), CancellationToken.None, forPuzzle: true);
                    Console.WriteLine($"{format}: OK");
                }
                catch (ArgumentException error)
                {
                    Console.Error.WriteLine($"{format}: {error.Message} Проверьте права запуска и сборку FFmpeg.");
                    result = 1;
                }
            }
            return result;
        }
        finally { temp.Delete(recursive: true); }
    }
}
