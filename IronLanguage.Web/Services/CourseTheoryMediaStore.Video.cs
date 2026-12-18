using System.ComponentModel;
using System.Diagnostics;

namespace IronLanguage.Web.Services;

public sealed partial class CourseTheoryMediaStore
{
    internal const string ProbeUnavailable = "Загрузка видео недоступна. Попросите администратора проверить FFmpeg на сервере.";
    private const string ProbeBusy = "Не удалось проверить видео вовремя. Повторите попытку.";
    private readonly SemaphoreSlim probeSlots = new(2, 2);
    private readonly string webRoot = environment.WebRootPath;
    internal string? ProbePath => VideoPuzzleProbe.Find(configuration["VideoPuzzles:FfprobePath"], webRoot, root);
    public bool CanCheckPuzzleVideo => ProbePath is not null;

    // Only authoring uses ffprobe. Playback and ordinary videos in theory blocks do not require it.
    public async Task<string?> PuzzleVideoError(Guid owner, string? file, CancellationToken ct)
    {
        const string missing = "Загрузите видео в формате MP4 или WebM.";
        if (!IsPuzzleVideo(file)) return missing;
        var source = new FileInfo(Path.Combine(Folder(owner), file!));
        if (!source.Exists || source.Length is <= 0 or > VideoLimit || source.LinkTarget is not null) return missing;

        if (ProbePath is not { } executable)
        {
            logger?.LogError("Cannot find ffprobe. Check VideoPuzzles:FfprobePath or run --video-probe-check.");
            return ProbeUnavailable;
        }
        if (!await probeSlots.WaitAsync(TimeSpan.FromSeconds(3), ct)) return ProbeBusy;
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromSeconds(10));
            // Count decoded frames, not metadata, packets or loudness. Encoded silence is valid audio.
            if (!await Decodes(executable, source, audio: true, timeout.Token))
                return "Нужна звуковая дорожка. Выберите видео, где слышна фраза.";
            if (!await Decodes(executable, source, audio: false, timeout.Token))
                return "Не удалось прочитать изображение. Выберите другую видеозапись.";
            return null;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { return ProbeBusy; }
        catch (Exception error) when (error is Win32Exception or IOException or InvalidOperationException)
        {
            logger?.LogError(error, "Cannot run ffprobe. Check VideoPuzzles:FfprobePath and executable permissions.");
            return ProbeUnavailable;
        }
        finally { probeSlots.Release(); }
    }

    private static async Task<bool> Decodes(string ffprobePath, FileInfo source, bool audio, CancellationToken ct)
    {
        var webm = source.Extension == ".webm";
        var start = new ProcessStartInfo(ffprobePath)
        {
            UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true,
            ArgumentList =
            {
                "-v", "quiet", "-cpucount", "1", "-threads", "1", "-max_alloc", "67108864",
                "-max_pixels", "16777216", "-max_streams", "12", "-protocol_whitelist", "file",
                "-f", webm ? "matroska" : "mov",
                "-codec_whitelist", webm ? "vp8,vp9,av1,libdav1d,libaom-av1,opus,libopus,vorbis,libvorbis"
                                          : "h264,hevc,vp9,av1,libdav1d,libaom-av1,aac,opus,libopus",
                "-select_streams", audio ? "a:0" : "V:0", // V excludes album covers.
                "-count_frames", "-read_intervals", audio ? "%+#256" : "%+#8",
                "-show_entries", "stream=codec_name,nb_read_frames", "-of", "csv=p=0"
            }
        };
        // Do not pass application credentials to a media parser. No playlists, remote protocols or MP4 data references.
        start.Environment.Clear();
        if (OperatingSystem.IsWindows()) start.Environment["SystemRoot"] = Environment.GetEnvironmentVariable("SystemRoot");
        if (!webm) { start.ArgumentList.Add("-enable_drefs"); start.ArgumentList.Add("0"); }
        start.ArgumentList.Add("-i");
        start.ArgumentList.Add(source.FullName);

        using var probe = Process.Start(start) ?? throw new InvalidOperationException("ffprobe did not start.");
        try
        {
            var output = await probe.StandardOutput.ReadToEndAsync(ct);
            await probe.WaitForExitAsync(ct);
            if (probe.ExitCode != 0 || output.Trim().Split(',') is not [var codec, var frames, ..] ||
                !int.TryParse(frames, out var count) || count <= 0) return false;
            return !audio || (webm ? codec is "opus" or "vorbis" : codec is "aac" or "opus");
        }
        finally
        {
            if (!probe.HasExited) probe.Kill(entireProcessTree: true);
        }
    }
}
