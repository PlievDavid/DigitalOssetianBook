using System.Diagnostics;

internal static class VideoProbeChecks
{
    internal static async Task Run(string webRoot, string assembly, Action<bool, string> check)
    {
        var start = new ProcessStartInfo("dotnet")
        {
            WorkingDirectory = webRoot, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardOutput = true, RedirectStandardError = true,
            ArgumentList = { assembly, "--video-probe-check" }
        };
        start.Environment.Remove("ConnectionStrings__Adam");
        async Task<(int ExitCode, string Text)> RunCheck()
        {
            using var process = Process.Start(start)!;
            var stdout = process.StandardOutput.ReadToEndAsync();
            var stderr = process.StandardError.ReadToEndAsync();
            await process.WaitForExitAsync();
            return (process.ExitCode, await stdout + await stderr);
        }

        // Reproduce a service account missing its regular PATH, without requiring that layout on all hosts.
        if (OperatingSystem.IsLinux() && File.Exists("/usr/bin/ffprobe") &&
            string.IsNullOrEmpty(Environment.GetEnvironmentVariable("VideoPuzzles__FfprobePath")))
            start.Environment["PATH"] = ".:./tools";
        var valid = await RunCheck();
        check(valid.ExitCode == 0 && valid.Text.Contains("AAC: OK") && valid.Text.Contains("Opus: OK"),
            "Сервер не смог проверить оба видео без БД: " + valid.Text);

        foreach (var unavailable in new[] { Path.Combine(webRoot, Guid.NewGuid().ToString("N")), "./ffprobe" })
        {
            start.Environment["VideoPuzzles__FfprobePath"] = unavailable;
            var missing = await RunCheck();
            check(missing.ExitCode == 1 && missing.Text.Contains("VideoPuzzles__FfprobePath"),
                "Некорректный путь к ffprobe не должен подменяться системной установкой");
        }
    }
}
