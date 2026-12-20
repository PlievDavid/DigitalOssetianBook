using IronLanguage.Spellcheck;
using SpellcheckDictionary;

if (args.Length is < 1 or > 2 || args[0] is "-h" or "--help")
{
    Console.Error.WriteLine("Usage: SpellcheckDictionary <output-directory> [<local-xpi>]");
    return args.Length == 1 && args[0] is ("-h" or "--help") ? 0 : 2;
}

using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(3));
Console.CancelKeyPress += (_, evt) =>
{
    evt.Cancel = true;
    timeout.Cancel();
};

try
{
    var changed = await Installer.InstallAsync(args[0], args.Length == 2 ? args[1] : null, timeout.Token);
    Console.WriteLine(changed
        ? $"Installed verified Ossetic spellchecking {PinnedSpellcheckDictionary.Version}: {Path.GetFullPath(args[0])}"
        : $"Verified cached Ossetic spellchecking {PinnedSpellcheckDictionary.Version}: {Path.GetFullPath(args[0])}");
    return 0;
}
catch (Exception error)
{
    Console.Error.WriteLine($"Ossetic dictionary provisioning failed: {error.Message}");
    return 1;
}
