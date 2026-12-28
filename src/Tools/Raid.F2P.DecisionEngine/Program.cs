using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Raid.F2P.LiveSync;
using Raid.Toolkit.Loader;

namespace Raid.F2P.DecisionEngine;

internal static class Program
{
    private static readonly object DbLock = new();
    private static readonly Dictionary<string, byte[]> EmbeddedAssets = new(StringComparer.OrdinalIgnoreCase);

    private static string DataDir = "";
    private static string DbPath = "";
    private static string HistoryPath = "";
    private static string YamlPath = "";
    private static string? LinuxPushUrl;
    private static string? LinuxPushToken;
    private static int SyncIntervalSeconds = 60;

    private static Il2CppRuntimeLayout? PeLayout;
    private static RaidMetadataOffsets? MetaOffsets;
    private static string? GameInitError;
    private static DateTime? LastLiveSyncUtc;
    private static string LastSyncNote = "Waiting for Raid.exe...";
    private static readonly HttpClient SharedHttp = new() { Timeout = TimeSpan.FromSeconds(15) };

    private static async Task<int> Main(string[] args)
    {
        int port = 8765;
        bool openBrowser = RuntimeInformation.IsOSPlatform(OSPlatform.Windows);
        bool selfTest = false;
        string? gasmOverride = null;
        string? metaOverride = null;

        for (int i = 0; i < args.Length; i++)
        {
            switch (args[i])
            {
                case "--port" when i + 1 < args.Length && int.TryParse(args[++i], out int p): port = p; break;
                case "--no-browser": openBrowser = false; break;
                case "--interval" when i + 1 < args.Length && int.TryParse(args[++i], out int iv): SyncIntervalSeconds = Math.Max(15, iv); break;
                case "--linux-push" when i + 1 < args.Length: LinuxPushUrl = args[++i]; break;
                case "--token" when i + 1 < args.Length: LinuxPushToken = args[++i]; break;
                case "--self-test": selfTest = true; break;
                case "--game-dir" when i + 1 < args.Length:
                    string gd = args[++i];
                    gasmOverride = Path.Combine(gd, "GameAssembly.dll");
                    metaOverride = Path.Combine(gd, "Raid_Data", "il2cpp_data", "Metadata", "global-metadata.dat");
                    break;
            }
        }

        LoadEmbeddedAssets();
        InitDataDirectory();

        Console.WriteLine("============================================================");
        Console.WriteLine("  Raid F2P Daily Decision Engine — Standalone All-in-One");
        Console.WriteLine($"  Dashboard : http://127.0.0.1:{port}/");
        Console.WriteLine($"  HUD Mode  : http://127.0.0.1:{port}/?hud=1");
        Console.WriteLine($"  Data Dir  : {DataDir}");
        Console.WriteLine($"  Assets    : {EmbeddedAssets.Count} embedded web files");
        if (!string.IsNullOrEmpty(LinuxPushUrl))
            Console.WriteLine($"  Mirror    : {LinuxPushUrl}");
        Console.WriteLine("============================================================");

        if (selfTest)
        {
            var db = LoadDb();
            Console.WriteLine($"Self-test: loaded db.json (profile={db["meta"]?["profile_name"]}, embedded index.html={EmbeddedAssets.ContainsKey("public/index.html")})");
            if (!EmbeddedAssets.ContainsKey("public/index.html") || !EmbeddedAssets.ContainsKey("public/js/app.js"))
            {
                Console.Error.WriteLine("ERROR: Missing embedded web assets!");
                return 1;
            }
            Console.WriteLine("STANDALONE SELF-TEST PASSED!");
            return 0;
        }

        // Start background Raid 12.x Live Memory Reader (100% read-only, zero injection)
        using var cts = new CancellationTokenSource();
        Console.CancelKeyPress += (_, e) => { e.Cancel = true; cts.Cancel(); };

        _ = Task.Run(() => InitAndRunLiveSyncLoopAsync(gasmOverride, metaOverride, cts.Token));

        // Start local HTTP server
        string prefix = $"http://127.0.0.1:{port}/";
        using var listener = new HttpListener();
        listener.Prefixes.Add(prefix);
        listener.Start();
        Console.WriteLine($"[{DateTime.Now:HH:mm:ss}] Server listening on {prefix} (Press Ctrl+C to stop)");

        if (openBrowser)
        {
            try
            {
                Process.Start(new ProcessStartInfo { FileName = prefix, UseShellExecute = true });
            }
            catch { }
        }

        while (!cts.IsCancellationRequested)
        {
            HttpListenerContext ctx;
            try
            {
                var getCtxTask = listener.GetContextAsync();
                var completed = await Task.WhenAny(getCtxTask, Task.Delay(Timeout.Infinite, cts.Token));
                if (completed != getCtxTask) break;
                ctx = await getCtxTask;
            }
            catch (HttpListenerException) { break; }
            catch (OperationCanceledException) { break; }

            _ = Task.Run(() => HandleRequestAsync(ctx));
        }

        return 0;
    }

    private static void LoadEmbeddedAssets()
    {
        var asm = Assembly.GetExecutingAssembly();
        foreach (string resName in asm.GetManifestResourceNames())
        {
            string norm = resName.Replace('\\', '/');
            if (!norm.StartsWith("Assets/", StringComparison.OrdinalIgnoreCase))
                continue;
            string rel = norm["Assets/".Length..];
            using var s = asm.GetManifestResourceStream(resName);
            if (s == null) continue;
            using var ms = new MemoryStream();
            s.CopyTo(ms);
            EmbeddedAssets[rel] = ms.ToArray();
        }
    }

    private static void InitDataDirectory()
    {
        string appData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if (string.IsNullOrEmpty(appData))
            appData = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".raid-f2p-decision-engine");
        DataDir = Path.Combine(appData, "RaidF2PDecisionEngine");
        Directory.CreateDirectory(DataDir);

        DbPath = Path.Combine(DataDir, "db.json");
        HistoryPath = Path.Combine(DataDir, "history.json");
        YamlPath = Path.Combine(DataDir, "active_events.yaml");

        if (!File.Exists(DbPath) && EmbeddedAssets.TryGetValue("data/seed_db.json", out var seedBytes))
            File.WriteAllBytes(DbPath, seedBytes);
        if (!File.Exists(YamlPath) && EmbeddedAssets.TryGetValue("data/active_events.yaml", out var yamlBytes))
            File.WriteAllBytes(YamlPath, yamlBytes);

        // Optional sync_config.json for Linux Mint dual-mirroring without CLI flags
        string cfgPath = Path.Combine(DataDir, "sync_config.json");
        if (File.Exists(cfgPath))
        {
            try
            {
                var cfg = JObject.Parse(File.ReadAllText(cfgPath));
                LinuxPushUrl ??= cfg.Value<string>("linux_push_url");
                LinuxPushToken ??= cfg.Value<string>("linux_push_token");
            }
            catch { }
        }
    }

    private static JObject LoadDb()
    {
        lock (DbLock)
        {
            if (File.Exists(DbPath))
                return JObject.Parse(File.ReadAllText(DbPath, Encoding.UTF8));
            if (EmbeddedAssets.TryGetValue("data/seed_db.json", out var seed))
                return JObject.Parse(Encoding.UTF8.GetString(seed));
            return new JObject();
        }
    }

    private static void SaveDbAtomic(JObject db, string historySource, bool recordHistory)
    {
        lock (DbLock)
        {
            string tmp = DbPath + ".tmp";
            File.WriteAllText(tmp, db.ToString(Formatting.Indented), Encoding.UTF8);
            File.Move(tmp, DbPath, overwrite: true);

            if (recordHistory)
                AppendHistory(db, historySource);
        }
    }

    private static void AppendHistory(JObject db, string source)
    {
        try
        {
            var acc = db["account_snapshot"] as JObject;
            if (acc == null) return;
            var rows = File.Exists(HistoryPath)
                ? JArray.Parse(File.ReadAllText(HistoryPath, Encoding.UTF8))
                : new JArray();

            int sacred = acc.Value<int?>("shards_sacred") ?? 0;
            int primal = acc.Value<int?>("shards_primal") ?? 0;
            int voidSh = acc.Value<int?>("shards_void") ?? 0;
            int ancient = acc.Value<int?>("shards_ancient") ?? 0;
            int mystery = acc.Value<int?>("shards_mystery") ?? 0;
            int srPoints = sacred * 500 + primal * 200 + voidSh * 120 + ancient * 20 + mystery;

            var row = new JObject
            {
                ["id"] = rows.Count + 1,
                ["recorded_utc"] = DateTime.UtcNow.ToString("o"),
                ["ts_utc"] = DateTime.UtcNow.ToString("o"),
                ["source"] = source,
                ["energy_curr"] = acc["energy_curr"] ?? 0,
                ["energy_cap"] = acc["energy_cap"] ?? 130,
                ["silver_m"] = acc["silver_m"] ?? 0,
                ["gems"] = acc["gems"] ?? 0,
                ["shards_ancient"] = ancient,
                ["shards_void"] = voidSh,
                ["shards_sacred"] = sacred,
                ["shards_primal"] = primal,
                ["shards_mystery"] = mystery,
                ["sr_points"] = srPoints,
                ["cb_keys"] = acc["cb_keys_float"] ?? acc["cb_keys_remaining"] ?? 0,
                ["account_power"] = acc["account_power"] ?? 0,
            };

            // Throttle duplicate identical samples within 5 minutes
            if (rows.Count > 0 && rows[^1] is JObject prev)
            {
                if (DateTime.TryParse(prev.Value<string>("ts_utc"), out var prevTs)
                    && (DateTime.UtcNow - prevTs.ToUniversalTime()).TotalMinutes < 5
                    && prev["energy_curr"]?.ToString() == row["energy_curr"]?.ToString()
                    && prev["silver_m"]?.ToString() == row["silver_m"]?.ToString()
                    && prev["gems"]?.ToString() == row["gems"]?.ToString())
                {
                    return;
                }
            }

            rows.Add(row);
            while (rows.Count > 2000) rows.RemoveAt(0);
            File.WriteAllText(HistoryPath, rows.ToString(Formatting.None), Encoding.UTF8);
        }
        catch { }
    }

    private static bool EnsureGameMetadataLoaded(string? gasmOverride, string? metaOverride)
    {
        if (PeLayout != null && MetaOffsets != null) return true;
        try
        {
            string gasm, meta;
            if (!string.IsNullOrEmpty(gasmOverride) && !string.IsNullOrEmpty(metaOverride))
            {
                gasm = gasmOverride;
                meta = metaOverride;
            }
            else
            {
                var info = ModelLoader.GetGameInfo();
                string binDir = info.ResolveBinaryDirectory();
                gasm = Path.Combine(binDir, "GameAssembly.dll");
                meta = Path.Combine(binDir, "Raid_Data", "il2cpp_data", "Metadata", "global-metadata.dat");
            }

            if (!File.Exists(gasm) || !File.Exists(meta))
            {
                GameInitError = $"Raid files not found at {gasm}";
                return false;
            }

            PeLayout = PeIl2CppInspector.Inspect(gasm);
            MetaOffsets = RaidMetadataOffsets.Resolve(gasm, meta);
            GameInitError = null;
            Console.WriteLine($"[{DateTime.Now:HH:mm:ss}] Unity 6 IL2CPP v39 metadata ready (AppModel={MetaOffsets.AppModelTypeDefIndex}, TypeInfoTable=0x{PeLayout.TypeInfoDefinitionTableRva:X})");
            return true;
        }
        catch (Exception ex)
        {
            GameInitError = ex.Message;
            return false;
        }
    }

    private static async Task<(bool Ok, string Message)> RunDirectLiveSyncOnceAsync(string? gasmOverride = null, string? metaOverride = null)
    {
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            return (false, "Live memory sync requires Windows with Raid.exe running.");

        if (!EnsureGameMetadataLoaded(gasmOverride, metaOverride))
            return (false, $"Game metadata not ready: {GameInitError}");

        var proc = Process.GetProcessesByName("Raid").FirstOrDefault();
        if (proc == null)
        {
            LastSyncNote = "Waiting for Raid.exe to launch...";
            return (false, LastSyncNote);
        }

        try
        {
            LiveRaidSnapshot snap;
            using (var mem = new ExternalMemoryReader(proc))
            {
                snap = RaidLiveExtractor.ReadSnapshot(mem, PeLayout!, MetaOffsets!);
            }

            var payloadObj = JObject.FromObject(DecisionEnginePayloadBuilder.BuildPushPayload(snap));
            var db = LoadDb();
            DecisionEnginePayloadBuilder.MergeIntoDb(db, payloadObj);
            SaveDbAtomic(db, "Direct Raid Live Sync", recordHistory: true);

            LastLiveSyncUtc = DateTime.UtcNow;
            int brews = snap.BlackMarketCounts.GetValueOrDefault(5501) + snap.BlackMarketCounts.GetValueOrDefault(5502)
                      + snap.BlackMarketCounts.GetValueOrDefault(5503) + snap.BlackMarketCounts.GetValueOrDefault(5504);
            int refills = snap.InboxItems.Where(i => i.Kind == "energy_refill").Sum(i => i.Amount);
            LastSyncNote = $"Live Direct Sync OK — {snap.AccountName} Lvl {snap.AccountLevel} | {snap.Heroes.Count} champs | {brews} brews | {refills} inbox refills";
            Console.WriteLine($"[{DateTime.Now:HH:mm:ss}] {LastSyncNote}");

            // Optional mirror push to Linux Mint 24/7 server
            if (!string.IsNullOrEmpty(LinuxPushUrl))
            {
                try
                {
                    using var req = new HttpRequestMessage(HttpMethod.Post, LinuxPushUrl)
                    {
                        Content = new StringContent(payloadObj.ToString(Formatting.None), Encoding.UTF8, "application/json")
                    };
                    if (!string.IsNullOrEmpty(LinuxPushToken))
                        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", LinuxPushToken);
                    await SharedHttp.SendAsync(req);
                }
                catch { }
            }

            return (true, LastSyncNote);
        }
        catch (Exception ex)
        {
            LastSyncNote = $"Live sync waiting: {ex.Message}";
            return (false, LastSyncNote);
        }
    }

    private static async Task InitAndRunLiveSyncLoopAsync(string? gasmOverride, string? metaOverride, CancellationToken ct)
    {
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows)) return;
        EnsureGameMetadataLoaded(gasmOverride, metaOverride);

        while (!ct.IsCancellationRequested)
        {
            await RunDirectLiveSyncOnceAsync(gasmOverride, metaOverride);
            try { await Task.Delay(TimeSpan.FromSeconds(SyncIntervalSeconds), ct); }
            catch (OperationCanceledException) { break; }
        }
    }

    private static async Task HandleRequestAsync(HttpListenerContext ctx)
    {
        var req = ctx.Request;
        var resp = ctx.Response;
        string path = req.Url?.AbsolutePath ?? "/";

        try
        {
            if (req.HttpMethod == "GET")
            {
                if (path == "/api/health")
                {
                    await WriteJsonAsync(resp, 200, new
                    {
                        status = "ok",
                        host_os = "windows-standalone",
                        storage = "local-json",
                        server_utc = DateTime.UtcNow.ToString("o"),
                        db_path = DbPath,
                        last_live_sync_utc = LastLiveSyncUtc?.ToString("o"),
                        last_sync_note = LastSyncNote,
                        push_auth_enabled = false,
                    });
                    return;
                }

                if (path == "/api/state")
                {
                    await WriteJsonAsync(resp, 200, LoadDb());
                    return;
                }

                if (path == "/api/history")
                {
                    string range = req.QueryString["range"] ?? "7d";
                    JArray rows = File.Exists(HistoryPath)
                        ? JArray.Parse(File.ReadAllText(HistoryPath, Encoding.UTF8))
                        : new JArray();
                    await WriteJsonAsync(resp, 200, new
                    {
                        ok = true,
                        storage = "local-json",
                        range,
                        count = rows.Count,
                        total_rows = rows.Count,
                        summary = new { },
                        rows,
                    });
                    return;
                }

                if (path == "/api/sync/mcp-status")
                {
                    await WriteJsonAsync(resp, 200, new
                    {
                        ok = true,
                        mode = "windows-standalone",
                        direct_raid_configured = true,
                        rsltools_configured = false,
                        gestal_configured = false,
                        last_live_sync_utc = LastLiveSyncUtc?.ToString("o"),
                        last_sync_note = LastSyncNote,
                    });
                    return;
                }

                if (path == "/api/sync/detect")
                {
                    await WriteJsonAsync(resp, 200, new
                    {
                        ok = true,
                        mode = "windows-standalone",
                        sources = new[]
                        {
                            new { id = "direct_raid", name = "Direct Raid 12.x Memory (Built-in)", available = true, note = LastSyncNote }
                        }
                    });
                    return;
                }

                if (path == "/api/sync/auto-poll")
                {
                    string sinceStr = req.QueryString["since"] ?? "";
                    var db = LoadDb();
                    string curIso = db["meta"]?.Value<string>("last_updated_utc") ?? "";
                    bool changed = !string.IsNullOrEmpty(curIso)
                        && (!DateTime.TryParse(sinceStr, out var sinceDt)
                            || (DateTime.TryParse(curIso, out var curDt) && curDt.ToUniversalTime() > sinceDt.ToUniversalTime()));
                    if (changed)
                    {
                        await WriteJsonAsync(resp, 200, new
                        {
                            ok = true,
                            changed = true,
                            watched_count = 1,
                            last_updated_utc = curIso,
                            db,
                        });
                    }
                    else
                    {
                        await WriteJsonAsync(resp, 200, new
                        {
                            ok = true,
                            changed = false,
                            watched_count = 1,
                            last_updated_utc = curIso,
                        });
                    }
                    return;
                }

                if (path == "/api/events-yaml")
                {
                    string yaml = File.Exists(YamlPath) ? File.ReadAllText(YamlPath, Encoding.UTF8) : "";
                    await WriteBytesAsync(resp, 200, Encoding.UTF8.GetBytes(yaml), "text/yaml; charset=utf-8");
                    return;
                }

                if (path == "/api/ai-snapshot")
                {
                    var db = LoadDb();
                    var acc = db["account_snapshot"] as JObject ?? new JObject();
                    var md = $"# Raid F2P Live Account Snapshot ({DateTime.UtcNow:yyyy-MM-dd HH:mm} UTC)\n"
                           + $"- **Account:** {db["meta"]?["profile_name"]} | Power: {acc["account_power"]}\n"
                           + $"- **Energy:** {acc["energy_curr"]}/{acc["energy_cap"]} | **Inbox Refills:** {acc["inbox_refills"]}\n"
                           + $"- **Silver:** {acc["silver_m"]}M | **Gems:** {acc["gems"]}\n"
                           + $"- **Shards:** {acc["shards_sacred"]}S / {acc["shards_primal"]}P / {acc["shards_void"]}V / {acc["shards_ancient"]}A / {acc["shards_mystery"]}M\n"
                           + $"- **Brews:** {acc["brews_total"]} | **Chickens:** {acc["chickens_5"]}x5*, {acc["chickens_4"]}x4*, {acc["chickens_3"]}x3* | **Tomes:** {acc["books_myth"]}M/{acc["books_leg"]}L/{acc["books_epic"]}E/{acc["books_rare"]}R\n";
                    await WriteJsonAsync(resp, 200, new { ok = true, markdown = md });
                    return;
                }

                // Static embedded web UI files
                string rel = path == "/" ? "public/index.html" : "public/" + path.TrimStart('/');
                if (EmbeddedAssets.TryGetValue(rel, out byte[]? bytes))
                {
                    await WriteBytesAsync(resp, 200, bytes, GuessContentType(rel));
                    return;
                }

                await WriteJsonAsync(resp, 404, new { ok = false, error = $"Not found: {path}" });
                return;
            }

            if (req.HttpMethod == "POST")
            {
                using var reader = new StreamReader(req.InputStream, Encoding.UTF8);
                string body = await reader.ReadToEndAsync();

                if (path == "/api/state")
                {
                    var incoming = JObject.Parse(body);
                    SaveDbAtomic(incoming, "UI Update", recordHistory: true);
                    await WriteJsonAsync(resp, 200, new { ok = true, saved_utc = DateTime.UtcNow.ToString("o") });
                    return;
                }

                if (path == "/api/events-yaml")
                {
                    File.WriteAllText(YamlPath, body, Encoding.UTF8);
                    await WriteJsonAsync(resp, 200, new { ok = true, saved_utc = DateTime.UtcNow.ToString("o") });
                    return;
                }

                if (path == "/api/reset-seed")
                {
                    if (EmbeddedAssets.TryGetValue("data/seed_db.json", out var seedBytes))
                    {
                        var seedObj = JObject.Parse(Encoding.UTF8.GetString(seedBytes));
                        SaveDbAtomic(seedObj, "Reset Seed", recordHistory: false);
                        await WriteJsonAsync(resp, 200, seedObj);
                        return;
                    }
                    await WriteJsonAsync(resp, 404, new { ok = false, error = "seed_db.json not embedded" });
                    return;
                }

                if (path == "/api/sync/mcp")
                {
                    var (ok, msg) = await RunDirectLiveSyncOnceAsync();
                    var db = LoadDb();
                    await WriteJsonAsync(resp, 200, new
                    {
                        ok = true,
                        live_triggered = ok,
                        summary = new[] { msg },
                        errors = ok ? Array.Empty<string>() : new[] { msg },
                        db,
                    });
                    return;
                }

                if (path == "/api/sync/push")
                {
                    var pushed = JObject.Parse(body);
                    var db = LoadDb();
                    DecisionEnginePayloadBuilder.MergeIntoDb(db, pushed);
                    SaveDbAtomic(db, pushed.Value<string>("source_label") ?? "External Push", recordHistory: true);
                    await WriteJsonAsync(resp, 200, new { ok = true, synced_utc = DateTime.UtcNow.ToString("o") });
                    return;
                }

                await WriteJsonAsync(resp, 404, new { ok = false, error = $"Unknown endpoint: {path}" });
            }
        }
        catch (Exception ex)
        {
            try { await WriteJsonAsync(resp, 500, new { ok = false, error = ex.Message }); }
            catch { }
        }
    }

    private static string GuessContentType(string path) => Path.GetExtension(path).ToLowerInvariant() switch
    {
        ".html" => "text/html; charset=utf-8",
        ".css" => "text/css; charset=utf-8",
        ".js" or ".mjs" => "application/javascript; charset=utf-8",
        ".json" => "application/json; charset=utf-8",
        ".svg" => "image/svg+xml",
        ".png" => "image/png",
        ".ico" => "image/x-icon",
        ".yaml" or ".yml" => "text/yaml; charset=utf-8",
        _ => "application/octet-stream",
    };

    private static async Task WriteJsonAsync(HttpListenerResponse resp, int status, object payload)
    {
        string json = payload is JToken jt ? jt.ToString(Formatting.None) : JsonConvert.SerializeObject(payload);
        await WriteBytesAsync(resp, status, Encoding.UTF8.GetBytes(json), "application/json; charset=utf-8");
    }

    private static async Task WriteBytesAsync(HttpListenerResponse resp, int status, byte[] bytes, string contentType)
    {
        resp.StatusCode = status;
        resp.ContentType = contentType;
        resp.Headers["Cache-Control"] = "no-store";
        resp.ContentLength64 = bytes.Length;
        await resp.OutputStream.WriteAsync(bytes);
        resp.OutputStream.Close();
    }
}
