using System.IO.Compression;
using System.Net;
using System.Security.Cryptography;
using static IronLanguage.Spellcheck.PinnedSpellcheckDictionary;

namespace SpellcheckDictionary;

public static class Installer
{
    private const int MaxXpiBytes = 4 * 1024 * 1024;
    private static readonly (string Name, string Hash, int Length)[] Entries =
    [
        ("os.dic", DicSha256, DicLength),
        ("os.aff", AffSha256, AffLength),
    ];

    public static async Task<bool> InstallAsync(
        string outputDirectory, string? localXpi = null, CancellationToken cancellationToken = default)
    {
        var directory = Path.GetFullPath(outputDirectory);
        // A supplied XPI must pass verification even if the cache is complete.
        Dictionary<string, byte[]>? assets = null;
        if (localXpi is not null)
        {
            await using var file = File.OpenRead(localXpi);
            assets = await ReadPackageAsync(file, localXpi, cancellationToken);
        }

        if (InstalledPairMatches(directory))
            return false;

        // Acquire one writer per directory; the lock file itself stays in the
        // generated directory to keep its pathname stable for waiting processes.
        Directory.CreateDirectory(directory);
        await using var installationLock = await AcquireLockAsync(directory, cancellationToken);
        if (InstalledPairMatches(directory))
            return false;

        assets ??= await DownloadAsync(cancellationToken);

        // Validate both targets before making any change, then stage verified bytes
        // on the same filesystem. If a move fails, restore any replaced prior files.
        var staged = new List<(string Target, string Temporary, string Backup, bool Replaced)>();
        var retainBackups = false;
        try
        {
            foreach (var (name, _, _) in Entries)
            {
                var target = Path.Combine(directory, name);
                if (Directory.Exists(target))
                    throw new IOException($"Expected a file, found a directory: {target}");

                var temporary = Path.Combine(directory, $".{name}.{Guid.NewGuid():N}.tmp");
                var backup = temporary + ".bak";
                var replaced = File.Exists(target);
                staged.Add((target, temporary, backup, replaced));
                if (replaced)
                    File.Copy(target, backup);
                await File.WriteAllBytesAsync(temporary, assets[name], cancellationToken);
            }

            var applied = 0;
            try
            {
                for (; applied < staged.Count; applied++)
                {
                    var (target, temporary, _, _) = staged[applied];
                    File.Move(temporary, target, overwrite: true);
                }

                if (!InstalledPairMatches(directory))
                    throw new IOException($"Installed dictionary verification failed in {directory}.");
            }
            catch
            {
                try
                {
                    for (var i = applied - 1; i >= 0; i--)
                    {
                        var (target, _, backup, replaced) = staged[i];
                        if (replaced)
                            File.Move(backup, target, overwrite: true);
                        else
                            File.Delete(target);
                    }
                }
                catch (Exception rollbackError)
                {
                    retainBackups = true;
                    throw new IOException($"Dictionary rollback failed; backups retained in {directory}.", rollbackError);
                }
                throw;
            }
        }
        finally
        {
            foreach (var (_, temporary, backup, _) in staged)
            {
                File.Delete(temporary);
                if (!retainBackups)
                    File.Delete(backup);
            }
        }

        return true;
    }

    private static bool InstalledPairMatches(string directory)
    {
        foreach (var (name, hash, expectedLength) in Entries)
        {
            var path = Path.Combine(directory, name);
            if (!File.Exists(path))
                return false;

            // Open with delete-sharing so a parallel verifier doesn't block an
            // atomic rename on Windows.
            using var file = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
            if (file.Length != expectedLength || !MatchesHash(SHA256.HashData(file), hash))
                return false;
        }
        return true;
    }

    private static async Task<FileStream> AcquireLockAsync(string directory, CancellationToken cancellationToken)
    {
        var path = Path.Combine(directory, ".install.lock");
        for (var attempt = 0; ; attempt++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            try
            {
                return new FileStream(path, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
            }
            catch (IOException) when (attempt < 120)
            {
                await Task.Delay(TimeSpan.FromMilliseconds(500), cancellationToken);
            }
        }
    }

    private static async Task<Dictionary<string, byte[]>> DownloadAsync(CancellationToken cancellationToken)
    {
        using var handler = new HttpClientHandler { AutomaticDecompression = DecompressionMethods.None };
        using var client = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(60) };
        using var response = await client.GetAsync(PackageUrl, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
        response.EnsureSuccessStatusCode();
        if (response.RequestMessage?.RequestUri?.Scheme != Uri.UriSchemeHttps)
            throw new InvalidDataException("The dictionary download did not end on HTTPS.");
        if (response.Content.Headers.ContentLength is > MaxXpiBytes)
            throw new InvalidDataException("The dictionary package is larger than expected.");
        await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
        return await ReadPackageAsync(stream, PackageUrl, cancellationToken);
    }

    private static async Task<Dictionary<string, byte[]>> ReadPackageAsync(
        Stream stream, string source, CancellationToken cancellationToken)
    {
        using var package = new MemoryStream();
        var buffer = new byte[32 * 1024];
        int read;
        while ((read = await stream.ReadAsync(buffer, cancellationToken)) > 0)
        {
            if (package.Length + read > MaxXpiBytes)
                throw new InvalidDataException($"The dictionary XPI exceeds the size limit: {source}");
            package.Write(buffer, 0, read);
        }

        package.Position = 0;
        var actualHash = SHA256.HashData(package);
        if (!MatchesHash(actualHash, PackageSha256))
            throw new InvalidDataException(
                $"SHA-256 mismatch for {source}. Expected {PackageSha256}; got {Convert.ToHexStringLower(actualHash)}.");

        package.Position = 0;
        using var archive = new ZipArchive(package, ZipArchiveMode.Read);
        var assets = new Dictionary<string, byte[]>(StringComparer.Ordinal);
        foreach (var (name, hash, expectedLength) in Entries)
        {
            var archiveName = "dictionaries/" + name;
            var entries = archive.Entries.Where(entry => entry.FullName == archiveName).Take(2).ToArray();
            if (entries.Length != 1 || entries[0].Length != expectedLength)
                throw new InvalidDataException($"Missing, duplicated, or wrong-sized XPI entry: {archiveName}");
            await using var content = entries[0].Open();
            var bytes = new byte[expectedLength];
            await content.ReadExactlyAsync(bytes, cancellationToken);
            if (!MatchesHash(SHA256.HashData(bytes), hash))
                throw new InvalidDataException($"Extracted file hash mismatch: {archiveName}.");
            assets.Add(name, bytes);
        }

        return assets;
    }

    private static bool MatchesHash(byte[] actual, string expected) =>
        string.Equals(Convert.ToHexStringLower(actual), expected, StringComparison.Ordinal);
}
