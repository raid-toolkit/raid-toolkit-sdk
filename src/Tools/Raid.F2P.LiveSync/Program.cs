using System.Diagnostics;
using System.Net.Http.Headers;
using System.Text;
using Newtonsoft.Json;
using Raid.Toolkit.Loader;

namespace Raid.F2P.LiveSync;

internal static class Program
{
    private static async Task<int> Main(string[] args)
    {
        string? pushUrl = null;
        string? pushToken = null;
        string? gasmOverride = null;
        string? metaOverride = null;
        bool once = false;
        bool selfTest = false;
        int intervalSeconds = 60;

        for (int i = 0; i < args.Length; i++)
        {
            switch (args[i])
            {
                case "--push" when i + 1 < args.Length: pushUrl = args[++i]; break;
                case "--token" when i + 1 < args.Length: pushToken = args[++i]; break;
                case "--interval" when i + 1 < args.Length && int.TryParse(args[++i], out int iv): intervalSeconds = Math.Max(10, iv); break;
                case "--once": once = true; break;
                case "--self-test" when i + 2 < args.Length:
                    selfTest = true;
                    gasmOverride = args[++i];
                    metaOverride = args[++i];
                    break;
                case "--game-dir" when i + 1 < args.Length:
                    string dir = args[++i];
                    gasmOverride = Path.Combine(dir, "GameAssembly.dll");
                    metaOverride = Path.Combine(dir, "Raid_Data", "il2cpp_data", "Metadata", "global-metadata.dat");
                    break;
            }
        }

        try
        {
            var (gasmPath, metaPath, version) = ResolveGameFiles(gasmOverride, metaOverride);
            Console.WriteLine("============================================================");
            Console.WriteLine("  Raid F2P Direct LiveSync (Unity 6 / IL2CPP v39 Read-Only)");
            Console.WriteLine($"  Game Version : {version ?? "unknown"}");
            Console.WriteLine($"  GameAssembly : {gasmPath}");
            Console.WriteLine("============================================================");

            Console.Write("Inspecting GameAssembly.dll PE exports... ");
            var peLayout = PeIl2CppInspector.Inspect(gasmPath);
            Console.WriteLine($"OK (static_fields=+0x{peLayout.ClassStaticFieldsOffset:X}, parent=+0x{peLayout.ClassParentOffset:X}, TypeInfoTable=0x{peLayout.TypeInfoDefinitionTableRva:X})");

            Console.Write("Resolving Raid metadata field offsets... ");
            var offsets = RaidMetadataOffsets.Resolve(gasmPath, metaPath);
            Console.WriteLine($"OK (AppModel TypeIndex={offsets.AppModelTypeDefIndex}, _userWrapper=+0x{offsets.AppModel_UserWrapper:X})");

            if (selfTest)
            {
                Console.WriteLine("\nSELF-TEST PASSED! All Unity 6 runtime & metadata offsets verified cleanly.");
                return 0;
            }

            if (string.IsNullOrEmpty(pushUrl))
                once = true;

            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
            if (!string.IsNullOrEmpty(pushToken))
                http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", pushToken);

            while (true)
            {
                var proc = Process.GetProcessesByName("Raid").FirstOrDefault();
                if (proc == null)
                {
                    Console.WriteLine($"[{DateTime.Now:HH:mm:ss}] Waiting for Raid.exe to launch...");
                    if (once) return 2;
                    await Task.Delay(TimeSpan.FromSeconds(10));
                    continue;
                }

                try
                {
                    using var mem = new ExternalMemoryReader(proc);
                    var snap = RaidLiveExtractor.ReadSnapshot(mem, peLayout, offsets);
                    PrintSnapshotSummary(snap);

                    if (!string.IsNullOrEmpty(pushUrl))
                    {
                        await PushToDecisionEngineAsync(http, pushUrl, snap);
                    }
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[{DateTime.Now:HH:mm:ss}] Read error: {ex.Message}");
                    if (once) return 1;
                }

                if (once) break;
                await Task.Delay(TimeSpan.FromSeconds(intervalSeconds));
            }

            return 0;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"FATAL: {ex}");
            return 1;
        }
    }

    private static (string GasmPath, string MetaPath, string? Version) ResolveGameFiles(string? gasmOverride, string? metaOverride)
    {
        if (!string.IsNullOrEmpty(gasmOverride) && !string.IsNullOrEmpty(metaOverride))
            return (gasmOverride, metaOverride, "custom");

        var gameInfo = ModelLoader.GetGameInfo();
        string binDir = gameInfo.ResolveBinaryDirectory();
        string gasm = Path.Combine(binDir, "GameAssembly.dll");
        string meta = Path.Combine(binDir, "Raid_Data", "il2cpp_data", "Metadata", "global-metadata.dat");
        if (!File.Exists(gasm) || !File.Exists(meta))
            throw new FileNotFoundException($"Could not locate GameAssembly.dll or global-metadata.dat under '{binDir}'.");
        return (gasm, meta, gameInfo.Version);
    }

    private static int GetBm(LiveRaidSnapshot s, int id) => s.BlackMarketCounts.GetValueOrDefault(id, 0);
    private static double GetRes(LiveRaidSnapshot s, int id) => s.RawResources.GetValueOrDefault(id, 0);

    private static void PrintSnapshotSummary(LiveRaidSnapshot s)
    {
        int brewsMagic = GetBm(s, 5501), brewsForce = GetBm(s, 5502), brewsSpirit = GetBm(s, 5503), brewsVoid = GetBm(s, 5504);
        int brewsTotal = brewsMagic + brewsForce + brewsSpirit + brewsVoid;
        int xpBarrels = GetBm(s, 5506);
        int c2 = GetBm(s, 6501), c3 = GetBm(s, 6502), c4 = GetBm(s, 6503), c5 = GetBm(s, 6504), feasts = GetBm(s, 6505);
        int bRare = GetBm(s, 5001), bEpic = GetBm(s, 5002), bLeg = GetBm(s, 5003), bMyth = GetBm(s, 5004);
        int inboxEnergyRefills = s.InboxItems.Where(i => i.Kind == "energy_refill").Sum(i => i.Amount);
        var earliestEnergy = s.InboxItems.Where(i => i.Kind == "energy_refill" && i.HoursRemaining.HasValue).OrderBy(i => i.HoursRemaining).FirstOrDefault();

        Console.WriteLine($"\n[{DateTime.Now:HH:mm:ss}] LIVE SNAPSHOT — {s.AccountName} (Lvl {s.AccountLevel}, Power {s.AccountPower:N0})");
        Console.WriteLine($"  Core      : Energy {(int)Math.Floor(GetRes(s, 1))} | Silver {GetRes(s, 2) / 1_000_000.0:F2}M | Gems {(int)GetRes(s, 4):N0} | Multi-Battles {(int)GetRes(s, 400)}");
        Console.WriteLine($"  Shards    : Mystery {s.Shards.GetValueOrDefault(1)} | Ancient {s.Shards.GetValueOrDefault(3)} | Void {s.Shards.GetValueOrDefault(6)} | Sacred {s.Shards.GetValueOrDefault(5)} | Primal {s.Shards.GetValueOrDefault(7)}");
        Console.WriteLine($"  Brews     : Total {brewsTotal} (Magic {brewsMagic}, Force {brewsForce}, Spirit {brewsSpirit}, Void {brewsVoid}) | XP Barrels {xpBarrels}");
        Console.WriteLine($"  Chickens  : 2*={c2} | 3*={c3} | 4*={c4} | 5*={c5} | Feasts={feasts}");
        Console.WriteLine($"  Tomes     : Rare {bRare} | Epic {bEpic} | Legendary {bLeg} | Mythical {bMyth}");
        Console.WriteLine($"  Keys      : CB {GetRes(s, 300):F2} | Hydra {(int)GetRes(s, 1000)} | Chimera {(int)GetRes(s, 1050)} | IT {(int)GetRes(s, 1101)} | DT Gold {(int)GetRes(s, 700)}/Sil {(int)GetRes(s, 701)} | CC {(int)GetRes(s, 1301)} | Forest {(int)GetRes(s, 10000)} | Abyss {(int)GetRes(s, 8)}");
        Console.WriteLine($"  Inbox     : {s.InboxItems.Count} total items | {inboxEnergyRefills} Energy Refills{(earliestEnergy != null ? $" (earliest expires in {earliestEnergy.HoursRemaining:F1}h)" : "")}");
    }

    private static async Task PushToDecisionEngineAsync(HttpClient http, string pushUrl, LiveRaidSnapshot s)
    {
        int brewsMagic = GetBm(s, 5501), brewsForce = GetBm(s, 5502), brewsSpirit = GetBm(s, 5503), brewsVoid = GetBm(s, 5504);
        int brewsTotal = brewsMagic + brewsForce + brewsSpirit + brewsVoid;
        int inboxEnergyRefills = s.InboxItems.Where(i => i.Kind == "energy_refill").Sum(i => i.Amount);
        var expiringSoon = s.InboxItems
            .Where(i => i.HoursRemaining.HasValue && i.HoursRemaining.Value > 0 && i.HoursRemaining.Value <= 168)
            .OrderBy(i => i.HoursRemaining)
            .Take(25)
            .Select(i => new
            {
                id = i.Id,
                kind = i.Kind,
                label = i.Label,
                amount = i.Amount,
                hours_remaining = i.HoursRemaining,
                valid_till_utc = i.ValidTillUtc?.ToString("o"),
            })
            .ToList();

        var payload = new
        {
            source_label = "Raid.F2P.LiveSync (Direct Unity 6 Memory)",
            db = new
            {
                meta = new
                {
                    profile_name = $"{s.AccountName} (Lvl {s.AccountLevel} Direct Live)",
                },
                account_snapshot = new
                {
                    account_level = s.AccountLevel,
                    account_power = s.AccountPower,
                    energy_curr = (int)Math.Floor(GetRes(s, 1)),
                    energy_cap = Math.Min(130, 70 + s.AccountLevel),
                    silver_m = Math.Round(GetRes(s, 2) / 1_000_000.0, 2),
                    gems = (int)Math.Round(GetRes(s, 4)),
                    auto_battle_tickets = (int)Math.Round(GetRes(s, 400)),
                    arena_tokens = (int)Math.Round(GetRes(s, 3)),
                    tta_tokens = (int)Math.Round(GetRes(s, 6)),
                    live_arena_tokens = (int)Math.Round(GetRes(s, 7)),
                    tta_gold_bars = (int)Math.Round(GetRes(s, 5)),
                    arena_medals_gold = (int)Math.Round(GetRes(s, 203)),
                    cb_keys_float = Math.Round(GetRes(s, 300), 2),
                    cb_keys_remaining = (int)Math.Floor(GetRes(s, 300)),
                    hydra_keys_remaining = (int)Math.Round(GetRes(s, 1000)),
                    chimera_keys_remaining = (int)Math.Round(GetRes(s, 1050)),
                    iron_twins_keys = (int)Math.Round(GetRes(s, 1101)),
                    dt_gold_keys_today = (int)Math.Round(GetRes(s, 700)),
                    dt_silver_keys_today = (int)Math.Round(GetRes(s, 701)),
                    cursed_city_keys = (int)Math.Round(GetRes(s, 1301)),
                    distorted_energy = (int)Math.Round(GetRes(s, 10000)),
                    abyss_keys = (int)Math.Round(GetRes(s, 8)),
                    magisteel = (int)Math.Round(GetRes(s, 601)),
                    corehammer = (int)Math.Round(GetRes(s, 602)),
                    mythical_dust = (int)Math.Round(GetRes(s, 3000)),
                    alliance_coin = (int)Math.Round(GetRes(s, 800)),
                    soul_coins_mortal = (int)Math.Round(GetRes(s, 1111)),
                    soul_coins_immortal = (int)Math.Round(GetRes(s, 1112)),
                    soul_coins_eternal = (int)Math.Round(GetRes(s, 1113)),
                    essence_immortal = (int)Math.Round(GetRes(s, 1121)),
                    essence_eternal = (int)Math.Round(GetRes(s, 1122)),
                    oil_lesser = (int)Math.Round(GetRes(s, 7001)),
                    oil_greater = (int)Math.Round(GetRes(s, 7002)),
                    oil_superior = (int)Math.Round(GetRes(s, 7003)),
                    extract_lesser = (int)Math.Round(GetRes(s, 7011)),
                    extract_greater = (int)Math.Round(GetRes(s, 7012)),
                    extract_superior = (int)Math.Round(GetRes(s, 7013)),
                    shards_mystery = s.Shards.GetValueOrDefault(1),
                    mysteries_synced_live = true,
                    shards_ancient = s.Shards.GetValueOrDefault(3),
                    shards_sacred = s.Shards.GetValueOrDefault(5),
                    shards_void = s.Shards.GetValueOrDefault(6),
                    shards_primal = s.Shards.GetValueOrDefault(7),
                    potions_synced_live = true,
                    potions = new
                    {
                        magic = new { lesser = (int)GetRes(s, 101), greater = (int)GetRes(s, 102), superior = (int)GetRes(s, 103) },
                        force = new { lesser = (int)GetRes(s, 111), greater = (int)GetRes(s, 112), superior = (int)GetRes(s, 113) },
                        spirit = new { lesser = (int)GetRes(s, 121), greater = (int)GetRes(s, 122), superior = (int)GetRes(s, 123) },
                        void_keep = new { lesser = (int)GetRes(s, 131), greater = (int)GetRes(s, 132), superior = (int)GetRes(s, 133) },
                        arcane = new { lesser = (int)GetRes(s, 141), greater = (int)GetRes(s, 142), superior = (int)GetRes(s, 143) },
                    },
                    // Direct BlackMarket inventory (Brews, Chickens, Skill Tomes)
                    brews_synced_live = true,
                    brews_total = brewsTotal,
                    brews_magic = brewsMagic,
                    brews_force = brewsForce,
                    brews_spirit = brewsSpirit,
                    brews_void = brewsVoid,
                    xp_barrels = GetBm(s, 5506),
                    chickens_2 = GetBm(s, 6501),
                    chickens_3 = GetBm(s, 6502),
                    chickens_4 = GetBm(s, 6503),
                    chickens_5 = GetBm(s, 6504),
                    feasts = GetBm(s, 6505),
                    tomes_synced_live = true,
                    books_rare = GetBm(s, 5001),
                    books_epic = GetBm(s, 5002),
                    books_leg = GetBm(s, 5003),
                    books_myth = GetBm(s, 5004),
                    // Direct Inbox inventory + expiry countdowns
                    inbox_synced_live = true,
                    inbox_refills = inboxEnergyRefills,
                    inbox_total_items = s.InboxItems.Count,
                    inbox_expiring_soon = expiringSoon,
                    snapshot_utc = s.SnapshotUtc.ToString("o"),
                }
            }
        };

        string json = JsonConvert.SerializeObject(payload);
        using var resp = await http.PostAsync(pushUrl, new StringContent(json, Encoding.UTF8, "application/json"));
        string body = await resp.Content.ReadAsStringAsync();
        if (resp.IsSuccessStatusCode)
            Console.WriteLine($"  -> Pushed to Decision Engine OK ({pushUrl})");
        else
            Console.WriteLine($"  -> Push failed HTTP {(int)resp.StatusCode}: {body}");
    }
}
