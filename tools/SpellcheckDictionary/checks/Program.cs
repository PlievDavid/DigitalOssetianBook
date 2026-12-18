using System.IO.Compression;
using System.Security.Cryptography;
using IronLanguage.Spellcheck;
using SpellcheckDictionary;

if (args.Length != 1)
{
    Console.Error.WriteLine("Usage: SpellcheckDictionaryChecks <official-local-xpi>");
    return 2;
}

var xpi = Path.GetFullPath(args[0]);
var scratch = Directory.CreateTempSubdirectory("ada-spellcheck-check-");
var output = Path.Combine(scratch.FullName, "installed");
var corruptXpi = Path.Combine(scratch.FullName, "bad.xpi");
try
{
    var corrupted = await File.ReadAllBytesAsync(xpi);
    corrupted[0] ^= 1;
    await File.WriteAllBytesAsync(corruptXpi, corrupted);
    await ExpectHashFailureAsync(output, corruptXpi);
    Assert(!Directory.Exists(output), "Bad XPI created output.");

    var concurrent = await Task.WhenAll(Enumerable.Range(0, 4)
        .Select(_ => Installer.InstallAsync(output, xpi)));
    Assert(concurrent.Count(wrote => wrote) == 1, "Concurrent install has more or fewer than one writer.");
    CheckPair(output, xpi);

    var aff = Path.Combine(output, "os.aff");
    var dic = Path.Combine(output, "os.dic");
    var affWriteTime = File.GetLastWriteTimeUtc(aff);
    var dicWriteTime = File.GetLastWriteTimeUtc(dic);
    Assert(!await Installer.InstallAsync(output), "Healthy cache was rewritten without an override.");
    Assert(!await Installer.InstallAsync(output, xpi), "Healthy cache was rewritten with a verified override.");
    await ExpectHashFailureAsync(output, corruptXpi);
    Assert(File.GetLastWriteTimeUtc(aff) == affWriteTime && File.GetLastWriteTimeUtc(dic) == dicWriteTime,
        "Reading a healthy cache or rejecting the bad XPI changed a file.");
    CheckPair(output, xpi);

    var unrelated = Path.Combine(output, "project-words.txt");
    await File.WriteAllTextAsync(unrelated, "do not replace");
    File.Delete(aff);
    Assert(await Installer.InstallAsync(output, xpi), "A missing output did not trigger repair.");
    CheckPair(output, xpi);

    await File.WriteAllTextAsync(dic, "corrupt");
    Assert(await Installer.InstallAsync(output, xpi), "A damaged output did not trigger repair.");
    CheckPair(output, xpi);
    Assert(await File.ReadAllTextAsync(unrelated) == "do not replace", "Unrelated file was overwritten.");

    var blocked = Path.Combine(scratch.FullName, "blocked");
    Directory.CreateDirectory(Path.Combine(blocked, "os.aff"));
    try
    {
        await Installer.InstallAsync(blocked, xpi);
        throw new Exception("Installer silently accepted a directory in place of an affix file.");
    }
    catch (IOException)
    {
        Assert(!File.Exists(Path.Combine(blocked, "os.dic")), "A rejected output left a staged dictionary.");
        Assert(!Directory.EnumerateFiles(blocked).Any(f => f.EndsWith(".tmp") || f.EndsWith(".bak")),
            "A failed installation left a temporary file.");
    }

    Console.WriteLine("Dictionary provisioning checks passed: exact bytes, concurrent install, cache, corruption, repair.");
    return 0;
}
finally
{
    var parent = Path.GetFullPath(Path.GetTempPath()).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
    var actual = Path.GetFullPath(scratch.FullName);
    if (Path.GetDirectoryName(actual) == parent && Path.GetFileName(actual).StartsWith("ada-spellcheck-check-"))
        Directory.Delete(actual, recursive: true);
}

static async Task ExpectHashFailureAsync(string output, string xpi)
{
    try
    {
        await Installer.InstallAsync(output, xpi);
        throw new Exception("Installer did not reject a bad XPI digest.");
    }
    catch (InvalidDataException error) when (error.Message.Contains("SHA-256 mismatch", StringComparison.Ordinal))
    {
        // Expected.
    }
}

static void CheckPair(string output, string xpi)
{
    using var zip = ZipFile.OpenRead(xpi);
    foreach (var (name, hash) in new[]
    {
        ("os.aff", PinnedSpellcheckDictionary.AffSha256),
        ("os.dic", PinnedSpellcheckDictionary.DicSha256)
    })
    {
        var bytes = File.ReadAllBytes(Path.Combine(output, name));
        Assert(Convert.ToHexStringLower(SHA256.HashData(bytes)) == hash, $"{name} hash mismatch.");
        using var entry = zip.GetEntry($"dictionaries/{name}")!.Open();
        using var original = new MemoryStream();
        entry.CopyTo(original);
        Assert(bytes.AsSpan().SequenceEqual(original.ToArray()), $"{name} changed during extraction.");
    }
}

static void Assert(bool value, string message)
{
    if (!value)
        throw new InvalidOperationException(message);
}
