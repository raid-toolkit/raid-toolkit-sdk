using Il2CppToolkit.Model;

namespace Raid.F2P.LiveSync;

public sealed class RaidMetadataOffsets
{
    public int AppModelTypeDefIndex { get; init; }
    public ulong AppModel_UserWrapper { get; init; }

    public ulong UserWrapper_Social { get; init; }
    public ulong UserWrapper_Account { get; init; }
    public ulong UserWrapper_BlackMarket { get; init; }
    public ulong UserWrapper_Shards { get; init; }
    public ulong UserWrapper_Inbox { get; init; }
    public ulong UserWrapper_UserGameSettings { get; init; }

    public ulong SocialWrapper_SocialData { get; init; }
    public ulong UserSocialData_PlariumGlobalId { get; init; }

    public ulong GameSettingsWrapper_GameSettings { get; init; }
    public ulong UserGameSettings_Name { get; init; }

    public ulong AccountWrapper_AccountData { get; init; }
    public ulong UserAccount_Level { get; init; }
    public ulong UserAccount_TotalPower { get; init; }
    public ulong UserAccount_Resources { get; init; }
    public ulong Resources_RawValues { get; init; }

    public ulong BlackMarketWrapper_BlackMarketData { get; init; }
    public ulong UserBlackMarketData_Items { get; init; }
    public ulong BmiBox_Count { get; init; }

    public ulong ShardWrapper_ShardData { get; init; }
    public ulong UserShardData_Shards { get; init; }
    public ulong Shard_TypeId { get; init; }
    public ulong Shard_Count { get; init; }

    public ulong InboxWrapper_InboxData { get; init; }
    public ulong UserInboxData_Items { get; init; }
    public ulong InboxItem_Id { get; init; }
    public ulong InboxItem_TypeId { get; init; }
    public ulong InboxItem_ValidTill { get; init; }
    public ulong InboxItem_Prize { get; init; }
    public ulong UserPrize_Resources { get; init; }
    public ulong UserPrize_BlackMarketItems { get; init; }
    public ulong UserPrize_Artifacts { get; init; }
    public ulong UserPrize_Heroes { get; init; }

    public static RaidMetadataOffsets Resolve(string gameAssemblyPath, string metadataPath)
    {
        var loader = new Il2CppToolkit.Model.Loader();
        loader.Init(gameAssemblyPath, metadataPath);
        var model = new TypeModel(loader);

        var byName = new Dictionary<string, TypeDescriptor>(StringComparer.Ordinal);
        foreach (var td in model.TypeDescriptors)
        {
            if (!string.IsNullOrEmpty(td.Name) && !byName.ContainsKey(td.Name))
                byName[td.Name] = td;
        }

        ulong FieldOffset(string typeName, string fieldName)
        {
            string? cur = typeName;
            for (int depth = 0; depth < 8 && !string.IsNullOrEmpty(cur); depth++)
            {
                if (!byName.TryGetValue(cur, out var td))
                    break;
                var field = td.Fields.FirstOrDefault(f => f.Name == fieldName);
                if (field != null)
                    return field.Offset;
                cur = td.Base?.Name;
            }
            throw new KeyNotFoundException($"Field '{fieldName}' not found on type '{typeName}' (or its base types).");
        }

        var appModelTd = byName["Client.Model.AppModel"];
        int appModelIndex = Array.IndexOf(loader.Metadata.typeDefs, appModelTd.TypeDef);
        if (appModelIndex < 0)
            throw new InvalidOperationException("Client.Model.AppModel TypeDefinitionIndex not found.");

        return new RaidMetadataOffsets
        {
            AppModelTypeDefIndex = appModelIndex,
            AppModel_UserWrapper = FieldOffset("Client.Model.AppModel", "_userWrapper"),

            UserWrapper_Social = FieldOffset("Client.Model.Guard.UserWrapper", "Social"),
            UserWrapper_Account = FieldOffset("Client.Model.Guard.UserWrapper", "Account"),
            UserWrapper_BlackMarket = FieldOffset("Client.Model.Guard.UserWrapper", "BlackMarket"),
            UserWrapper_Shards = FieldOffset("Client.Model.Guard.UserWrapper", "Shards"),
            UserWrapper_Inbox = FieldOffset("Client.Model.Guard.UserWrapper", "Inbox"),
            UserWrapper_UserGameSettings = FieldOffset("Client.Model.Guard.UserWrapper", "UserGameSettings"),

            SocialWrapper_SocialData = FieldOffset("Client.Model.Gameplay.Social.SocialWrapper", "SocialData"),
            UserSocialData_PlariumGlobalId = FieldOffset("Client.Model.Gameplay.Social.Data.UserSocialData", "PlariumGlobalId"),

            GameSettingsWrapper_GameSettings = FieldOffset("Client.Model.Gameplay.GameSettings.UserGameSettingsWrapper", "GameSettings"),
            UserGameSettings_Name = FieldOffset("SharedModel.Meta.Settings.UserGameSettings", "Name"),

            AccountWrapper_AccountData = FieldOffset("Client.Model.Gameplay.Account.AccountWrapper", "AccountData"),
            UserAccount_Level = FieldOffset("SharedModel.Meta.Account.UserAccount", "Level"),
            UserAccount_TotalPower = FieldOffset("SharedModel.Meta.Account.UserAccount", "TotalPower"),
            UserAccount_Resources = FieldOffset("SharedModel.Meta.Account.UserAccount", "Resources"),
            Resources_RawValues = FieldOffset("SharedModel.Meta.Account.Resources", "RawValues"),

            BlackMarketWrapper_BlackMarketData = FieldOffset("Client.Model.Gameplay.BlackMarket.BlackMarketWrapper", "BlackMarketData"),
            UserBlackMarketData_Items = FieldOffset("SharedModel.Meta.BlackMarket.UserBlackMarketData", "Items"),
            BmiBox_Count = FieldOffset("SharedModel.Meta.BlackMarket.BmiBox", "Count"),

            ShardWrapper_ShardData = FieldOffset("Client.Model.Gameplay.Shards.ShardWrapper", "ShardData"),
            UserShardData_Shards = FieldOffset("SharedModel.Meta.Shards.UserShardData", "Shards"),
            Shard_TypeId = FieldOffset("SharedModel.Meta.Shards.Shard", "TypeId"),
            Shard_Count = FieldOffset("SharedModel.Meta.Shards.Shard", "Count"),

            InboxWrapper_InboxData = FieldOffset("Client.Model.Gameplay.Inbox.InboxWrapper", "InboxData"),
            UserInboxData_Items = FieldOffset("Client.Model.Gameplay.Inbox.Data.UpdatableUserInboxData", "Items"),
            InboxItem_Id = FieldOffset("SharedModel.Meta.Inbox.InboxItem", "Id"),
            InboxItem_TypeId = FieldOffset("SharedModel.Meta.Inbox.InboxItem", "TypeId"),
            InboxItem_ValidTill = FieldOffset("SharedModel.Meta.Inbox.InboxItem", "ValidTill"),
            InboxItem_Prize = FieldOffset("SharedModel.Meta.Inbox.InboxItem", "Prize"),
            UserPrize_Resources = FieldOffset("SharedModel.Meta.UserPrizes.UserPrize", "Resources"),
            UserPrize_BlackMarketItems = FieldOffset("SharedModel.Meta.UserPrizes.UserPrize", "BlackMarketItems"),
            UserPrize_Artifacts = FieldOffset("SharedModel.Meta.UserPrizes.UserPrize", "Artifacts"),
            UserPrize_Heroes = FieldOffset("SharedModel.Meta.UserPrizes.UserPrize", "Heroes"),
        };
    }
}

public sealed class LiveInboxEntry
{
    public int Id { get; set; }
    public int TypeId { get; set; }
    public string Kind { get; set; } = "other";
    public string Label { get; set; } = "";
    public int Amount { get; set; } = 1;
    public DateTime? ValidTillUtc { get; set; }
    public double? HoursRemaining { get; set; }
}

public sealed class LiveRaidSnapshot
{
    public string AccountName { get; set; } = "";
    public long PlariumGlobalId { get; set; }
    public int AccountLevel { get; set; }
    public long AccountPower { get; set; }
    public DateTime SnapshotUtc { get; set; } = DateTime.UtcNow;

    public Dictionary<int, double> RawResources { get; set; } = new();
    public Dictionary<int, int> BlackMarketCounts { get; set; } = new();
    public Dictionary<int, int> Shards { get; set; } = new();
    public List<LiveInboxEntry> InboxItems { get; set; } = new();
}

public static class RaidLiveExtractor
{
    public static LiveRaidSnapshot ReadSnapshot(ExternalMemoryReader mem, Il2CppRuntimeLayout layout, RaidMetadataOffsets off)
    {
        // 1. Read s_TypeInfoDefinitionTable pointer in GameAssembly.dll
        ulong tablePtr = mem.ReadUInt64(mem.GameAssemblyBase + layout.TypeInfoDefinitionTableRva);
        if (tablePtr < 0x10000)
            throw new InvalidOperationException("s_TypeInfoDefinitionTable is null (is Raid still loading?).");

        // 2. Get Client.Model.AppModel Il2CppClass*
        ulong appModelKlass = mem.ReadUInt64(tablePtr + (ulong)off.AppModelTypeDefIndex * 8UL);
        if (appModelKlass < 0x10000)
            throw new InvalidOperationException("AppModel Il2CppClass* not initialized yet (wait until Bastion loads).");

        // Sanity-verify class name matches "AppModel"
        string klassName = mem.ReadCString(mem.ReadUInt64(appModelKlass + (ulong)layout.ClassNameOffset));
        if (klassName != "AppModel")
            throw new InvalidOperationException($"TypeInfo sanity check failed: expected 'AppModel', got '{klassName}'.");

        // 3. Walk parent -> SingleInstance<AppModel> -> static_fields -> find _instance where *(ptr) == appModelKlass
        ulong singleInstKlass = mem.ReadUInt64(appModelKlass + (ulong)layout.ClassParentOffset);
        ulong staticFieldsPtr = mem.ReadUInt64(singleInstKlass + (ulong)layout.ClassStaticFieldsOffset);
        if (staticFieldsPtr < 0x10000)
            throw new InvalidOperationException("SingleInstance<AppModel>.static_fields is null.");

        ulong appModelInstance = 0;
        for (ulong probe = 0; probe <= 0x20; probe += 8)
        {
            if (mem.TryReadUInt64(staticFieldsPtr + probe, out ulong candidate)
                && candidate >= 0x10000
                && mem.TryReadUInt64(candidate, out ulong objKlass)
                && objKlass == appModelKlass)
            {
                appModelInstance = candidate;
                break;
            }
        }
        if (appModelInstance == 0)
            throw new InvalidOperationException("AppModel._instance not found in SingleInstance<AppModel> static fields.");

        ulong userWrapper = mem.ReadUInt64(appModelInstance + off.AppModel_UserWrapper);
        if (userWrapper < 0x10000)
            throw new InvalidOperationException("AppModel._userWrapper is null (not logged into account yet).");

        var snap = new LiveRaidSnapshot { SnapshotUtc = DateTime.UtcNow };

        // Identity
        ulong socialWrapper = mem.ReadUInt64(userWrapper + off.UserWrapper_Social);
        if (socialWrapper >= 0x10000)
        {
            ulong socialData = mem.ReadUInt64(socialWrapper + off.SocialWrapper_SocialData);
            if (socialData >= 0x10000)
                snap.PlariumGlobalId = mem.ReadInt64(socialData + off.UserSocialData_PlariumGlobalId);
        }

        ulong settingsWrapper = mem.ReadUInt64(userWrapper + off.UserWrapper_UserGameSettings);
        if (settingsWrapper >= 0x10000)
        {
            ulong gameSettings = mem.ReadUInt64(settingsWrapper + off.GameSettingsWrapper_GameSettings);
            if (gameSettings >= 0x10000)
                snap.AccountName = mem.ReadManagedString(mem.ReadUInt64(gameSettings + off.UserGameSettings_Name));
        }

        // Account & Resources
        ulong accountWrapper = mem.ReadUInt64(userWrapper + off.UserWrapper_Account);
        if (accountWrapper >= 0x10000)
        {
            ulong accData = mem.ReadUInt64(accountWrapper + off.AccountWrapper_AccountData);
            if (accData >= 0x10000)
            {
                snap.AccountLevel = mem.ReadInt32(accData + off.UserAccount_Level);
                snap.AccountPower = (long)Math.Round(mem.ReadDouble(accData + off.UserAccount_TotalPower));
                ulong resObj = mem.ReadUInt64(accData + off.UserAccount_Resources);
                if (resObj >= 0x10000)
                {
                    ulong rawDict = mem.ReadUInt64(resObj + off.Resources_RawValues);
                    snap.RawResources = mem.ReadDictionaryIntDouble(rawDict);
                }
            }
        }

        // BlackMarket (Brews, Chickens, Tomes, XP Barrels, Feasts)
        ulong bmWrapper = mem.ReadUInt64(userWrapper + off.UserWrapper_BlackMarket);
        if (bmWrapper >= 0x10000)
        {
            ulong bmData = mem.ReadUInt64(bmWrapper + off.BlackMarketWrapper_BlackMarketData);
            if (bmData >= 0x10000)
            {
                ulong itemsDict = mem.ReadUInt64(bmData + off.UserBlackMarketData_Items);
                var boxes = mem.ReadDictionaryIntPointer(itemsDict);
                foreach (var (itemId, boxPtr) in boxes)
                {
                    int cnt = mem.ReadInt32(boxPtr + off.BmiBox_Count);
                    if (cnt > 0) snap.BlackMarketCounts[itemId] = cnt;
                }
            }
        }

        // Shards
        ulong shardWrapper = mem.ReadUInt64(userWrapper + off.UserWrapper_Shards);
        if (shardWrapper >= 0x10000)
        {
            ulong shardData = mem.ReadUInt64(shardWrapper + off.ShardWrapper_ShardData);
            if (shardData >= 0x10000)
            {
                ulong shardList = mem.ReadUInt64(shardData + off.UserShardData_Shards);
                foreach (ulong shardPtr in mem.ReadListPointers(shardList))
                {
                    int typeId = mem.ReadInt32(shardPtr + off.Shard_TypeId);
                    int cnt = mem.ReadInt32(shardPtr + off.Shard_Count);
                    snap.Shards[typeId] = cnt;
                }
            }
        }

        // Inbox (items + exact expiration countdown!)
        ulong inboxWrapper = mem.ReadUInt64(userWrapper + off.UserWrapper_Inbox);
        if (inboxWrapper >= 0x10000)
        {
            ulong inboxData = mem.ReadUInt64(inboxWrapper + off.InboxWrapper_InboxData);
            if (inboxData >= 0x10000)
            {
                ulong itemsList = mem.ReadUInt64(inboxData + off.UserInboxData_Items);
                DateTime now = DateTime.UtcNow;
                foreach (ulong itemPtr in mem.ReadListPointers(itemsList))
                {
                    int id = mem.ReadInt32(itemPtr + off.InboxItem_Id);
                    int typeId = mem.ReadInt32(itemPtr + off.InboxItem_TypeId);
                    DateTime? validTill = mem.ReadManagedDateTimeUtc(itemPtr + off.InboxItem_ValidTill);
                    double? hoursLeft = validTill.HasValue ? Math.Round((validTill.Value - now).TotalHours, 1) : null;

                    var entry = new LiveInboxEntry
                    {
                        Id = id,
                        TypeId = typeId,
                        ValidTillUtc = validTill,
                        HoursRemaining = hoursLeft,
                    };

                    ulong prizePtr = mem.ReadUInt64(itemPtr + off.InboxItem_Prize);
                    if (prizePtr >= 0x10000)
                    {
                        ulong bmDict = mem.ReadUInt64(prizePtr + off.UserPrize_BlackMarketItems);
                        var bmItems = mem.ReadDictionaryIntInt(bmDict);
                        if (bmItems.TryGetValue(1, out int eRefills) && eRefills > 0)
                        {
                            entry.Kind = "energy_refill";
                            entry.Label = "Energy Refill";
                            entry.Amount = eRefills;
                        }
                        else if (bmItems.TryGetValue(2, out int aRefills) && aRefills > 0)
                        {
                            entry.Kind = "arena_refill";
                            entry.Label = "Classic Arena Refill";
                            entry.Amount = aRefills;
                        }
                        else if (bmItems.TryGetValue(3, out int ttaRefills) && ttaRefills > 0)
                        {
                            entry.Kind = "tta_refill";
                            entry.Label = "Tag Arena Refill";
                            entry.Amount = ttaRefills;
                        }
                        else if (bmItems.Count > 0)
                        {
                            var first = bmItems.First();
                            entry.Kind = first.Key is >= 3001 and <= 3004 ? "xp_boost" : "black_market";
                            entry.Label = $"BMI #{first.Key}";
                            entry.Amount = first.Value;
                        }
                        else
                        {
                            ulong resPtr = mem.ReadUInt64(prizePtr + off.UserPrize_Resources);
                            if (resPtr >= 0x10000)
                            {
                                var resMap = mem.ReadDictionaryIntDouble(mem.ReadUInt64(resPtr + off.Resources_RawValues));
                                if (resMap.TryGetValue(1, out double eAmt) && eAmt > 0)
                                {
                                    entry.Kind = "energy_flat";
                                    entry.Label = $"{(int)Math.Round(eAmt)} Energy";
                                    entry.Amount = (int)Math.Round(eAmt);
                                }
                                else if (resMap.TryGetValue(400, out double mbAmt) && mbAmt > 0)
                                {
                                    entry.Kind = "multi_battle";
                                    entry.Label = $"{(int)Math.Round(mbAmt)} Multi-Battles";
                                    entry.Amount = (int)Math.Round(mbAmt);
                                }
                                else if (resMap.Count > 0)
                                {
                                    var first = resMap.First();
                                    entry.Kind = "resource";
                                    entry.Label = $"Res #{first.Key} x{(int)Math.Round(first.Value)}";
                                    entry.Amount = (int)Math.Round(first.Value);
                                }
                            }

                            if (entry.Kind == "other")
                            {
                                var arts = mem.ReadListPointers(mem.ReadUInt64(prizePtr + off.UserPrize_Artifacts), 100);
                                var heroes = mem.ReadListPointers(mem.ReadUInt64(prizePtr + off.UserPrize_Heroes), 100);
                                if (arts.Count > 0) { entry.Kind = "artifact"; entry.Label = $"{arts.Count}x Artifact"; entry.Amount = arts.Count; }
                                else if (heroes.Count > 0) { entry.Kind = "champion"; entry.Label = $"{heroes.Count}x Champion"; entry.Amount = heroes.Count; }
                            }
                        }
                    }

                    snap.InboxItems.Add(entry);
                }
            }
        }

        return snap;
    }
}
