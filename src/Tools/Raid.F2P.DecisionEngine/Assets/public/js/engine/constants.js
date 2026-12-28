// Core F2P Resource Economy Constants & Verified 2026 Benchmarks
// Grounded in Raid F2P Decision Engine Design & Non-Spender Resource Management Playbook

export const GEM_EQ = {
  ENERGY_PER_REFILL: 130,
  GEMS_PER_REFILL: 40,
  GEMS_PER_ENERGY: 40 / 130,          // 0.3077 Gems / Energy
  ENERGY_PER_MILLION_SILVER: 320,      // Spider 20 Super Raid ~100k silver / 32E -> 3,125 silver/E
  GEMS_PER_MILLION_SILVER: (320 * 40) / 130, // ~98.46 Gems / 1M Silver
  ANCIENT_SHARD: 81.8,                 // 900 / 11 shop rate
  VOID_SHARD: 220,                     // ~2.7x Ancient scarcity
  SACRED_SHARD: 800,                   // Conservative F2P floor (500 SR pts)
  PRIMAL_SHARD: 320,                   // Conservative F2P estimate
  LEG_TOME: 650,                       // Conservative vs 770-1,077 gem CT cost
  EPIC_TOME: 150,
  CHICKEN_5: 400,                      // ~1,300 E saved in Brutal 12-3
  OFF_EVENT_PENALTY_RATE: 0.30         // Conservative 30% forgone event penalty
};

export const SUMMON_RUSH_POINTS = {
  sacred: 500,
  primal: 200,
  void: 120,
  ancient: 20,
  mystery: 1
};

export const CHAMP_CHASE_EV = {
  // Expected Champion Chase points per shard from published drop rates
  // Ancient/Void: 1x (91.5% R=10, 8% E=250, 0.5% L=500) -> ~31.65 (Void higher: R=50, E=350, L=650 -> ~77.0)
  // Sacred: 1x (94% E=250, 6% L=500 -> 265), 2x (88% E=250, 12% L=500 -> 280)
  // Mystery: 1.4% Rare(10), rest 1 -> ~1.126
  normal: {
    ancient: 31.7,
    void: 77.0,
    sacred: 265.0,
    primal: 58.0,
    mystery: 1.126
  },
  twoX: {
    ancient: 54.1,
    void: 109.0,
    sacred: 280.0,
    primal: 102.0,
    mystery: 1.126
  },
  portal: {
    leg_affinity: 500,
    leg_void: 650,
    epic_affinity: 250,
    epic_void: 350,
    broadmaw: 350,
    relickeeper: 250,
    prism_crystal_avg: 300
  }
};

export const MERCY_TABLE = [
  {
    id: "anc_epic",
    label: "Ancient — Epic",
    field: "mercy_anc_epic",
    baseRate: 8,
    twoXRate: 16,
    trigger: 20,
    bonusPerShard: 2,
    guaranteed1x: 66,
    guaranteed2x: 62,
    alertAt: 18,
    rule: "Tracked independently from Legendary mercy."
  },
  {
    id: "anc_leg",
    label: "Ancient — Legendary",
    field: "mercy_anc_leg",
    baseRate: 0.5,
    twoXRate: 1.0,
    trigger: 200,
    bonusPerShard: 5,
    guaranteed1x: 220,
    guaranteed2x: 220,
    alertAt: 170,
    rule: "Hold near mercy (170+) for 1+1 Extra Legendary events."
  },
  {
    id: "void_epic",
    label: "Void — Epic",
    field: "mercy_void_epic",
    baseRate: 8,
    twoXRate: 16,
    trigger: 20,
    bonusPerShard: 2,
    guaranteed1x: 66,
    guaranteed2x: 62,
    alertAt: 18,
    rule: "Tracked independently from Void Legendary mercy."
  },
  {
    id: "void_leg",
    label: "Void — Legendary",
    field: "mercy_void_leg",
    baseRate: 0.5,
    twoXRate: 1.0,
    trigger: 200,
    bonusPerShard: 5,
    guaranteed1x: 220,
    guaranteed2x: 220,
    alertAt: 170,
    rule: "Hold near mercy (170+) for 2x Void or S-tier Void Progressive (smaller pool ~25% at 30x)."
  },
  {
    id: "sac_leg",
    label: "Sacred — Legendary",
    field: "mercy_sac_leg",
    baseRate: 6,
    twoXRate: 12,
    trigger: 12,
    bonusPerShard: 2,
    guaranteed1x: 59,
    guaranteed2x: 56,
    alertAt: 12,
    rule: "Primary Summon Rush currency (500 pts). Hold at 12+ for 1+1 Sacred between fusions."
  },
  {
    id: "pri_leg",
    label: "Primal — Legendary",
    field: "mercy_pri_leg",
    baseRate: 1,
    twoXRate: 2,
    trigger: 75,
    bonusPerShard: 1,
    guaranteed1x: 174,
    guaranteed2x: 173,
    alertAt: 65,
    rule: "Pulling a Primal Legendary does NOT reset your Primal Mythical mercy."
  },
  {
    id: "pri_myth",
    label: "Primal — Mythical",
    field: "mercy_pri_myth",
    baseRate: 0.5,
    twoXRate: 1.0,
    trigger: 200,
    bonusPerShard: 10,
    guaranteed1x: 210,
    guaranteed2x: 210,
    alertAt: 170,
    rule: "Strictly hold for 2x Mythical Primal weekends (verify Mythical rate is boosted). Note: Ayumilove lists +10%/shard (210 cap); early HH guides noted +1%/shard."
  }
];

export const DUNGEON_STAGES = [
  {
    stage: "Normal Stage 16",
    energy: 14,
    dtPPE: 0.97,
    ghPPE: 0.76,
    note: "Early fallback: eliminates Mystery Shard drops; ties Stage 20 on Gear Hunters PPE."
  },
  {
    stage: "Normal Stage 20",
    energy: 16,
    dtPPE: 1.113,
    ghPPE: 0.76,
    recommended: true,
    note: "Default F2P Fusion Standard: best overall PPE, 5-6* gear only (~27% 6*), supports solo+food."
  },
  {
    stage: "Normal Stage 24",
    energy: 18,
    dtPPE: 1.00,
    ghPPE: 0.71,
    note: "Only if needing better gear than Stage 20 while unable to clear Hard."
  },
  {
    stage: "Normal Stage 25",
    energy: 20,
    dtPPE: 0.92,
    ghPPE: 0.64,
    avoid: true,
    note: "Avoid for fusions: worst Gear Hunters efficiency (+913 E more per event vs Stage 20)."
  },
  {
    stage: "Hard Stage 10",
    energy: 20,
    dtPPE: 0.947,
    ghPPE: 0.675,
    note: "Surplus energy only (+13-18% energy surcharge): Mythical gear, Marius missions, 400 CvC pts/run, Turn Attack."
  }
];

export const CHAMP_TRAINING_BREAKPOINTS = [
  { rank: "1★ / 2★ Food", brews: "0 Brews (preserve)", brutal12_3: "0–1 Run", targetLvl: "Lvl 1 (or 6)", note: "Brewing 1★–2★ drains brews & silver unsustainably." },
  { rank: "3★ Food", brews: "1–2 Brews", brutal12_3: "2–3 Runs (2 runs 12-6 -> Lvl 10)", targetLvl: "Lvl 10–15", note: "Best points-per-brew before XP curve steepens." },
  { rank: "4★ Food", brews: "3–4 Brews", brutal12_3: "7 Runs", targetLvl: "Lvl 18–21", note: "1st brew = 24 pts, 2nd = 15, 3rd = 12, 4th = 9; 5th+ falls to 6 pts." },
  { rank: "5★ Food", brews: "5–6 Brews + 1 Common", brutal12_3: "12–13 Runs + 1 Common", targetLvl: "Lvl 23–25", note: "Yields ~132–144 bonus pts per 5★ food (~660–720 extra pts per 6★)." }
];

export const POTION_TARGETS = {
  arcane: { lesser: 80, greater: 108, superior: 12 },
  magic:  { lesser: 160, greater: 144, superior: 24 },
  spirit: { lesser: 160, greater: 144, superior: 24 },
  force:  { lesser: 160, greater: 144, superior: 24 },
  void:   { lesser: 160, greater: 144, superior: 24 }
};

export const BANK_CATALOG = {
  currencies: [
    { key: "gems", label: "Gems", source: "live_gestal", min: 1500, target: 2000, unit: "", why: "Fusion energy bank (avoid 40-gem refills until Lvl 60 / 130 cap)" },
    { key: "silver_m", label: "Liquid Silver", source: "live_gestal", min: 25, target: 45, unit: "M", why: "Covers 3× Gear Enhancement events during a fusion" },
    { key: "auto_battle_tickets", label: "Multi-Battle Attempts", source: "live_gestal", min: 50, target: 200, unit: "", why: "Background Minotaur 15 / Dungeon Tournament runs" },
    { key: "inbox_refills", label: "Inbox Energy Refills", source: "manual", section: "inbox", min: 5, target: 15, unit: " pots", why: "Banked 130E refills in Inbox (not exposed by Gestal — enter manually)" }
  ],
  shards: [
    { key: "shards_sacred", label: "Sacred Shards", source: "live_gestal", min: 6, target: 8, unit: "", why: "Core Summon Rush currency (500 SR pts each)" },
    { key: "shards_void", label: "Void Shards", source: "live_gestal", min: 15, target: 30, unit: "", why: "Hold for 2× Void or Fusion Champ Chase (120 SR pts)" },
    { key: "shards_ancient", label: "Ancient Shards", source: "live_gestal", min: 40, target: 80, unit: "", why: "Hold for 2× Ancient or 1+1 near mercy (20 SR pts)" },
    { key: "shards_primal", label: "Primal Shards", source: "live_gestal", min: 5, target: 15, unit: "", why: "Hold strictly for 2× Mythical Primal weekends (200 SR pts)" },
    { key: "shards_mystery", label: "Mystery Shards", source: "hybrid_mysteries", section: "mysteries", min: 1000, target: 1500, unit: "", why: "Flex Summon Rush points (1 pt each) + food fuel" },
    { key: "remnant_fragments", label: "Remnant Summon Fragments", source: "live_gestal_opt", min: 100, target: 100, unit: "/100", why: "100 fragments = 1 Cursed City Remnant Summon (save for Champ Chase!)" }
  ],
  upgradeVault: [
    { key: "books_myth", label: "Mythical Skill Tomes", source: "manual", section: "tomes", min: 2, target: 6, unit: "", why: "Hold for Personal Rewards CvC or core Mythicals" },
    { key: "books_leg", label: "Legendary Skill Tomes", source: "manual", section: "tomes", min: 10, target: 18, unit: "", why: "1 full Legendary = ~10–14 books (3,000 PR CvC pts each)" },
    { key: "books_epic", label: "Epic Skill Tomes", source: "manual", section: "tomes", min: 12, target: 24, unit: "", why: "1 full Epic = ~10–14 books (1,000 PR CvC pts each)" },
    { key: "books_rare", label: "Rare Skill Tomes", source: "manual", section: "tomes", min: 20, target: 40, unit: "", why: "Secret Room / Faction Wars Rares" },
    { key: "chickens_5", label: "5★ Chickens", source: "manual", section: "brews_chickens", min: 5, target: 10, unit: "", why: "5× 5★ Chickens = 1 instant 6★ during Champion Training" },
    { key: "chickens_4", label: "4★ Chickens", source: "manual", section: "brews_chickens", min: 12, target: 25, unit: "", why: "Builds 5★ food rapidly during Champion Training" },
    { key: "chickens_3", label: "3★ Chickens", source: "manual", section: "brews_chickens", min: 20, target: 40, unit: "", why: "Level 3★ food to 10–15 before ranking up for CT points" },
    { key: "brews_total", label: "XP Brews (All Affinities)", source: "manual", section: "brews_chickens", min: 250, target: 500, unit: "", why: "Food leveling fuel during Champion Training events" }
  ],
  foodPipeline: [
    { key: "food_2_max", label: "Maxed 2★ Food (Lvl 20)", source: "hybrid_gestal", section: "food", min: 12, target: 24, unit: "", why: "Ready to rank up to 3★ food (needs 2× 2★ fodder each)" },
    { key: "food_3_max", label: "Maxed 3★ Food (Lvl 30)", source: "hybrid_gestal", section: "food", min: 8, target: 15, unit: "", why: "Ready to rank up to 4★ food during Champion Training (needs 3× 3★ fodder)" },
    { key: "food_4_max", label: "Maxed 4★ Food (Lvl 40)", source: "hybrid_gestal", section: "food", min: 5, target: 10, unit: "", why: "Ready to rank up to 5★ food — keep all 5 Sparring Pit slots running 4★s!" },
    { key: "food_5_ready", label: "5★ Food Champs Ready", source: "hybrid_gestal", section: "food", min: 5, target: 10, unit: "", why: "Combine with 5★ Chickens (5 total = 1 instant 6★; level to 23–25 before feeding in CT)" }
  ],
  keys: [
    { key: "cb_keys_remaining", label: "Demon Lord CB Keys", source: "live_gestal", min: 0, target: 2, unit: "/2", why: "Regenerates 1 every 6h — spend daily for UNM+NM double chests" },
    { key: "hydra_keys_remaining", label: "Hydra Keys (Weekly)", source: "live_gestal", min: 0, target: 3, unit: "/3", why: "Resets Wednesday 13:00 UTC — save 1 late-week for Adv Quest" },
    { key: "chimera_keys_remaining", label: "Chimera Keys (Weekly)", source: "live_gestal", min: 0, target: 2, unit: "/2", why: "Opens Friday 11:30 UTC — supports Quick Battle" },
    { key: "dt_gold_keys_today", label: "Doom Tower Gold Keys", source: "live_gestal", min: 0, target: 10, unit: "/10", why: "Strictly 10/day max (no rollover; vanish at 00:00 UTC)" },
    { key: "dt_silver_keys_today", label: "Doom Tower Silver Keys", source: "live_gestal", min: 0, target: 10, unit: "/10", why: "Strictly 10/day max (farm cleared Hard Boss / Lethal mats)" },
    { key: "iron_twins_keys", label: "Fortress (Iron Twins) Keys", source: "live_gestal_opt", min: 0, target: 6, unit: "/6", why: "6 free keys daily — NEVER miss Sunday Void 2× rewards!" },
    { key: "cursed_city_keys", label: "Cursed City Keys", source: "live_gestal_opt", min: 0, target: 8, unit: "/8", why: "Daily Sintranos keys — park stage-clear Energy tiles for fusions!" },
    { key: "distorted_energy", label: "Distorted Energy (Grim Forest)", source: "live_gestal_opt", min: 0, target: 30, unit: "/30", why: "Grim Forest exploration energy (safe Weekend Triage skip)" },
    { key: "abyss_keys", label: "Abyss Keys (Grim Forest)", source: "live_gestal_opt", min: 0, target: 3, unit: "/3", why: "Grim Forest boss keys (3 max)" },
    { key: "arena_tokens", label: "Classic Arena Tokens", source: "live_gestal_opt", min: 0, target: 10, unit: "/10", why: "Stay in Gold V for weekly chests & Great Hall medals" },
    { key: "tta_tokens", label: "Tag Arena Tokens", source: "live_gestal_opt", min: 0, target: 10, unit: "/10", why: "Funds weekly 300 Energy & biweekly Void Shard in Bazaar" },
    { key: "live_arena_tokens", label: "Live Arena Tokens", source: "live_gestal_opt", min: 0, target: 5, unit: "/5", why: "35 wins/chest = ~3–4 Primal Shards/month" }
  ],
  soulsAndAscension: [
    { key: "soulstone_mortal", label: "Mortal Soulstones", source: "live_gestal_opt", min: 30, target: 80, unit: "", why: "Hold for 2× Soulstone or Soul Chase / Deck of Fate events" },
    { key: "soulstone_immortal", label: "Immortal Soulstones", source: "live_gestal_opt", min: 5, target: 15, unit: "", why: "High Soul Chase & Deck of Fate point value — never pull off-event" },
    { key: "soulstone_eternal", label: "Eternal Soulstones", source: "live_gestal_opt", min: 1, target: 3, unit: "", why: "Massive event currency (hold strictly for 2× / guaranteed Deck events)" },
    { key: "soul_coins_mortal", label: "Mortal Soul Coins", source: "live_gestal_opt", min: 1000, target: 5000, unit: "", why: "1,000 coins = 1 Mortal Soulstone in Soul Merchant" },
    { key: "soul_coins_immortal", label: "Immortal Soul Coins", source: "live_gestal_opt", min: 1000, target: 3000, unit: "", why: "1,000 coins = 1 Immortal Soulstone or Soul Essence" },
    { key: "soul_coins_eternal", label: "Eternal Soul Coins", source: "live_gestal_opt", min: 1000, target: 2000, unit: "", why: "Save for Eternal Soulstones or 5★–6★ Split Souls in Merchant" },
    { key: "essence_immortal", label: "Immortal Soul Essence", source: "live_gestal_opt", min: 40, target: 100, unit: "", why: "Buy 1★–4★ Split Souls for key Clan Boss / Hydra / Arena champs" },
    { key: "essence_eternal", label: "Eternal Soul Essence", source: "live_gestal_opt", min: 100, target: 300, unit: "", why: "Buy 5★–6★ Split Souls (huge Brimstone / Crushing Rend spike)" },
    { key: "oil_lesser", label: "Sand Devil Lesser Oil", source: "live_gestal_opt", min: 200, target: 500, unit: "", why: "Gear Ascension (save for Gear Ascension Tournaments)" },
    { key: "oil_greater", label: "Sand Devil Greater Oil", source: "live_gestal_opt", min: 50, target: 150, unit: "", why: "Mid-tier Artifact Ascension" },
    { key: "oil_superior", label: "Sand Devil Superior Oil", source: "live_gestal_opt", min: 20, target: 60, unit: "", why: "Rank 6 Artifact Ascension" },
    { key: "extract_lesser", label: "Shogun Lesser Extract", source: "live_gestal_opt", min: 200, target: 500, unit: "", why: "Accessory Ascension (Rings/Amulets/Banners)" },
    { key: "extract_greater", label: "Shogun Greater Extract", source: "live_gestal_opt", min: 50, target: 150, unit: "", why: "Mid-tier Accessory Ascension" },
    { key: "extract_superior", label: "Shogun Superior Extract", source: "live_gestal_opt", min: 20, target: 60, unit: "", why: "Max-tier Accessory Ascension" }
  ],
  forgeAndClan: [
    { key: "magisteel", label: "Magisteel", source: "live_gestal_opt", min: 1000, target: 5000, unit: "", why: "Craft Perception/Resilience during PR CvC & silver crunches" },
    { key: "mythical_dust", label: "Mythical Dust / Chaos Powder", source: "live_gestal_opt", min: 50, target: 200, unit: "", why: "Rerolling top-tier Ascended gear bonuses" },
    { key: "alliance_coin", label: "Clan Gold", source: "live_gestal_opt", min: 1000, target: 3000, unit: "", why: "Buy weekly 1,000 Energy, Void Shards & Relic mats on Tuesday" },
    { key: "tta_gold_bars", label: "Tag Arena Gold Bars", source: "live_gestal_opt", min: 1200, target: 4000, unit: "", why: "Buy weekly 300 Energy (1,000 bars) & biweekly Void Shard / Ancient" },
    { key: "arena_medals_gold", label: "Classic Arena Gold Medals", source: "live_gestal_opt", min: 400, target: 1000, unit: "", why: "Upgrade Great Hall ACC / RES / C.DMG nodes (massive account-wide stats!)" },
    { key: "corehammer", label: "Corehammers", source: "live_rsl_opt", min: 10, target: 30, unit: "", why: "High-tier Forge crafting & PR CvC points (syncs if RSLTools is open)" }
  ]
};

export const ADVANCED_QUEST_PLAYBOOK = [
  {
    id: "aq-live-arena",
    quest: "Win 1 Live Arena Battle",
    bypass: "Queue during open 4h UTC windows (00-04, 06-10, 12-16, 18-22 UTC). Matchmaking trends ~50% and serves bots after losses; Friendly Battles count for participation quests.",
    rerollPriority: "#1 Reroll Target on busy days or conflicting schedules",
    estMinutes: 6
  },
  {
    id: "aq-silver-keys",
    quest: "Use 5 Silver Keys in Doom Tower",
    bypass: "Only victories consume Silver Keys. If blocked on Hard bosses, drop to DT Normal Floor 10 and Super-Raid 5 times effortlessly.",
    rerollPriority: "Never reroll (<2 min solve)",
    estMinutes: 2
  },
  {
    id: "aq-cb-rare",
    quest: "Fight Demon Lord with a Rare",
    bypass: "Never break UNM/NM speed tunes. After top chests are secured, spend 4th daily key on Easy/Normal Clan Boss with one Level 1 Rare.",
    rerollPriority: "Reroll only if all 4 keys are needed for UNM+NM",
    estMinutes: 2
  },
  {
    id: "aq-fw-rare",
    quest: "Beat FW Stage w/ Rare / Use 12 Crypt Keys",
    bypass: "Clear Stage 1 of any open crypt with 1 carry + 1 Level 1 Rare (1 key). 'Use 12 Crypt Keys' even counts defeats.",
    rerollPriority: "Never reroll (1 min solve)",
    estMinutes: 2
  },
  {
    id: "aq-autosell-trap",
    quest: "Win 3 Artifacts / Sell 5 Artifacts",
    bypass: "WARNING: Multi-Battle Auto-Sell does NOT count! Toggle Auto-Sell OFF for 3 quick dungeon runs, then manually sell 5 junk pieces.",
    rerollPriority: "Never reroll — just pause Auto-Sell",
    estMinutes: 2
  },
  {
    id: "aq-tta-affinity",
    quest: "Tag Team Arena (Single / 4 Affinities)",
    bypass: "You only need to FIGHT, not win. Slot throwaway champs matching the affinity condition into Round 1 of a 3v3 match.",
    rerollPriority: "Never reroll (30s solve)",
    estMinutes: 1
  },
  {
    id: "aq-sd-hydra-chimera",
    quest: "Sand Devil / Shogun 15+ (3 Wins) or Hydra/Chimera Key",
    bypass: "Save 1 Hydra & 1 Chimera key until late week specifically for this slot; Chimera supports Quick Battle. SD/Shogun 15 costs ~48-60E (net positive vs 130E completion bonus).",
    rerollPriority: "#2 Reroll Target if unable to clear Stage 15 or holding Clash keys",
    estMinutes: 6
  }
];

export const DT_HARD_ROT1_MILESTONES = [
  { floor: 50,  label: "F50 Borgoth — Epic Skill Tome",        gemEq: 150, type: "epic_tome" },
  { floor: 60,  label: "F60 Agreth — Void Shard",              gemEq: 220, type: "void" },
  { floor: 70,  label: "F70 Ethlen — Epic Skill Tome",         gemEq: 150, type: "epic_tome" },
  { floor: 80,  label: "F80 Gryphon — Legendary Skill Tome",   gemEq: 650, type: "leg_tome" },
  { floor: 90,  label: "F90 Nether Spider — Void Shard",       gemEq: 220, type: "void" },
  { floor: 100, label: "F100 Borgoth — Legendary Skill Tome",  gemEq: 650, type: "leg_tome" },
  { floor: 110, label: "F110 Eternal — Sacred Shard #1",       gemEq: 800, type: "sacred" },
  { floor: 119, label: "F119 Wave — 5★ Chicken",               gemEq: 400, type: "chicken5" },
  { floor: 120, label: "F120 Sorath — Sacred Shard #2",        gemEq: 800, type: "sacred" }
];

// Rotation 1 (Frost Spider / Sorath) Secret Rooms — 0 Gold Keys required!
// Each Rotation 1 room includes structured filter rules for live roster eligibility badges.
export const DT_SECRET_ROOMS = {
  1: {
    name: "Rotation 1: Frost Spider (Sorath)",
    normal: [
      { id: "n1",  room: 1,  unlockFloor: 14,  condition: "Rare Champions Only", filter: { rarity: "Rare" } },
      { id: "n2",  room: 2,  unlockFloor: 24,  condition: "Banner Lords Faction Only", filter: { faction: "Banner Lords" } },
      { id: "n3",  room: 3,  unlockFloor: 34,  condition: "Attack Champions Only", filter: { type: "attack" } },
      { id: "n4",  room: 4,  unlockFloor: 44,  condition: "Magic Affinity Champions Only", filter: { affinity: "Magic" } },
      { id: "n5",  room: 5,  unlockFloor: 54,  condition: "Epic Champions Only", filter: { rarity: "Epic" } },
      { id: "n6",  room: 6,  unlockFloor: 64,  condition: "Spirit Affinity Champions Only", filter: { affinity: "Spirit" } },
      { id: "n7",  room: 7,  unlockFloor: 74,  condition: "Skinwalkers Faction Only", filter: { faction: "Skinwalkers" } },
      { id: "n8",  room: 8,  unlockFloor: 84,  condition: "HP Champions Only", filter: { type: "hp" } },
      { id: "n9",  room: 9,  unlockFloor: 94,  condition: "Dwarves Faction Only", filter: { faction: "Dwarves" } },
      { id: "n10", room: 10, unlockFloor: 104, condition: "Force Affinity Champions Only", filter: { affinity: "Force" } },
      { id: "n11", room: 11, unlockFloor: 114, condition: "Sacred Order Faction Only", filter: { faction: "Sacred Order" } },
      { id: "n12", room: 12, unlockFloor: 119, condition: "Void Affinity Champions Only", filter: { affinity: "Void" } }
    ],
    hard: [
      { id: "h1",  room: 1,  unlockFloor: 14,  condition: "Epic Champions Only", filter: { rarity: "Epic" } },
      { id: "h2",  room: 2,  unlockFloor: 24,  condition: "Dark Elves Faction Only", filter: { faction: "Dark Elves" } },
      { id: "h3",  room: 3,  unlockFloor: 34,  condition: "Defense Champions Only", filter: { type: "defense" } },
      { id: "h4",  room: 4,  unlockFloor: 44,  condition: "Epic Lizardmen Champions Only", filter: { rarity: "Epic", faction: "Lizardmen" } },
      { id: "h5",  room: 5,  unlockFloor: 54,  condition: "Rare Attack Champions Only", filter: { rarity: "Rare", type: "attack" } },
      { id: "h6",  room: 6,  unlockFloor: 64,  condition: "Support Champions Only", filter: { type: "support" } },
      { id: "h7",  room: 7,  unlockFloor: 74,  condition: "High Elves Faction Only", filter: { faction: "High Elves" } },
      { id: "h8",  room: 8,  unlockFloor: 84,  condition: "Epic Spirit Affinity Champions Only", filter: { rarity: "Epic", affinity: "Spirit" } },
      { id: "h9",  room: 9,  unlockFloor: 94,  condition: "Demonspawn Faction Only", filter: { faction: "Demonspawn" } },
      { id: "h10", room: 10, unlockFloor: 104, condition: "HP Champions Only", filter: { type: "hp" } },
      { id: "h11", room: 11, unlockFloor: 114, condition: "Epic Undead Hordes Champions Only", filter: { rarity: "Epic", faction: "Undead Hordes" } },
      { id: "h12", room: 12, unlockFloor: 119, condition: "Void Champions Only", filter: { affinity: "Void" } }
    ]
  },
  2: {
    name: "Rotation 2: Eternal Dragon (Iragoth)",
    normal: Array.from({ length: 12 }, (_, i) => ({ id: `n${i + 1}`, room: i + 1, unlockFloor: i === 11 ? 119 : (i + 1) * 10 + 4, condition: `Normal Secret Room ${i + 1}` })),
    hard:   Array.from({ length: 12 }, (_, i) => ({ id: `h${i + 1}`, room: i + 1, unlockFloor: i === 11 ? 119 : (i + 1) * 10 + 4, condition: `Hard Secret Room ${i + 1}` }))
  },
  3: {
    name: "Rotation 3: Dark Fae (Astranyx)",
    normal: Array.from({ length: 12 }, (_, i) => ({ id: `n${i + 1}`, room: i + 1, unlockFloor: i === 11 ? 119 : (i + 1) * 10 + 4, condition: `Normal Secret Room ${i + 1}` })),
    hard:   Array.from({ length: 12 }, (_, i) => ({ id: `h${i + 1}`, room: i + 1, unlockFloor: i === 11 ? 119 : (i + 1) * 10 + 4, condition: `Hard Secret Room ${i + 1}` }))
  }
};

// Known Borgoth (Scarab King) specialist roles for roster-backed team building
export const BORGOTH_CHAMPS = {
  "miscreated monster": { roles: ["shielder"], kit: "Huge 3-turn AoE Shield (A2) + Ally Protect + Continuous Heal", priority: 100 },
  "valkyrie":           { roles: ["shielder"], kit: "Massive DEF-based AoE Shield + Counterattack", priority: 100 },
  "melga steelgirdle":  { roles: ["shielder", "revive"], kit: "AoE Shield + Continuous Heal + Revive", priority: 95 },
  "lodric falconheart": { roles: ["shielder"], kit: "2-turn cooldown AoE Shield (100% uptime)", priority: 95 },
  "metalshaper":        { roles: ["shielder"], kit: "2-turn cooldown AoE Shield (100% uptime)", priority: 92 },
  "tagoar":             { roles: ["shielder", "revive"], kit: "AoE Shield + Increase SPD + Heal + Full Revive", priority: 88 },
  "demytha":            { roles: ["buff_extender", "sustain"], kit: "Extends Shields by +1 turn (A2) + Continuous Heal + Block Damage", priority: 98 },
  "geomancer":          { roles: ["dr_bypass", "tm_control"], kit: "HP Burn + Passive Reflect bypasses Borgoth 90% DR + Turn Meter steal (A3)", priority: 100 },
  "fayne":              { roles: ["dr_bypass", "debuff"], kit: "Spirit (Strong vs Force) • Poisons bypass 90% DR + Dec ATK/DEF + Weaken", priority: 94 },
  "fahrakin the fat":   { roles: ["dr_bypass"], kit: "Spirit (Strong vs Force) • HP Burn + Poisons + Ally Attack (only when shielded!)", priority: 86 },
  "kael":               { roles: ["dr_bypass"], kit: "Poisons bypass 90% direct-damage reduction", priority: 72 },
  "erinyes":            { roles: ["dr_bypass"], kit: "Poisons + Debuff Extension (5★ Lvl 50 backup)", priority: 60 },
  "deacon armstrong":   { roles: ["tm_control", "speed_lead"], kit: "Spirit • 19% SPD Aura + AoE TM Boost/Drop + Leech + Dec DEF", priority: 98 },
  "high khatun":        { roles: ["tm_control", "speed_lead"], kit: "Spirit • 19% SPD Aura + Decrease SPD + TM Control", priority: 80 },
  "alure":              { roles: ["tm_control"], kit: "A1 3-hit 75% Turn Meter Lock", priority: 100 },
  "armiger":            { roles: ["tm_control", "destroy_hp"], kit: "A1 30% TM drop + Enemy MAX HP A2 (Destroy set classic)", priority: 94 },
  "coldheart":          { roles: ["tm_control", "destroy_hp"], kit: "100% TM deplete + Enemy MAX HP nuke", priority: 96 },
  "dorothy gale":       { roles: ["sustain", "revive", "tank_anchor"], kit: "Spirit • Massive HP/DEF anchor + Revive + Heal + Support", priority: 95 },
  "mavara the web diviner": { roles: ["sustain", "res_anchor"], kit: "High-RES support anchor (resists Borgoth Provoke/Buff Strip)", priority: 92 },
  "pelops the victor":  { roles: ["tank_anchor"], kit: "Spirit (Strong vs Force) • High-HP tank anchor for Golden Elixir/Bloodshield", priority: 90 },
  "valeria":            { roles: ["sustain", "tank_anchor"], kit: "Fast, high-RES/ACC Legendary Support anchor", priority: 88 },
  "rector drath":       { roles: ["res_aura", "revive", "sustain"], kit: "+55 RES Aura in all battles (cuts RES target from 300 to 245!) + Veil + Heal + Revive", priority: 96 },
  "warcaster":          { roles: ["sustain"], kit: "Block Damage protection", priority: 70 },
  "mithrala lifebane":  { roles: ["solo_poison", "shielder", "sustain"], kit: "Premier Scarab Soloer (A1 Poison + Self-Shield + High RES via ACC)", priority: 100 },
  "vergis":             { roles: ["solo_tank"], kit: "Premier Scarab Soloer (Self-Shield + Passive Heal in Destroy set)", priority: 100 },
  "urost the soulcage": { roles: ["solo_poison"], kit: "Premier Scarab Soloer (Passive Poisons when hit)", priority: 100 },
  "orn":                { roles: ["solo_poison"], kit: "Regen/Immortal Poison Soloer", priority: 98 },
  "venomage":           { roles: ["solo_poison", "dr_bypass"], kit: "Poisons + Heal Reduction + Passive Damage Mitigation", priority: 96 },
  "toragi the frog":    { roles: ["solo_poison", "shielder"], kit: "Shield + Passive Poisons when hit", priority: 95 },
  "thor faehammer":     { roles: ["destroy_hp", "nuker"], kit: "High multi-hit damage dealer (ideal carrier for Lifedrain gemstone to shred Boss MAX HP)", priority: 92 }
};

export const REPEATABLE_CC_FUSIONS = {
  broadmaw: {
    name: "Broadmaw",
    affinity: "Void",
    ccPoints: 350,
    reqLabel: "4× 3★ Lvl 30 Ascended Rares",
    efficiencyNote: "BEST F2P Champ Chase farm: +100 more pts than Relickeeper AND cheaper (3★ Lvl 30 vs 4★ Lvl 40)!",
    ingredients: [
      { name: "Huntress",   source: "TTA Bazaar (Gold Bars) / Void Shards" },
      { name: "Bloodhorn",  source: "TTA Bazaar (Gold Bars) / Void Shards" },
      { name: "Arbalester", source: "Uncommon Sub-Fusion (+50 CC pts) / Void Shards" },
      { name: "Rockbeast",  source: "Uncommon Sub-Fusion (+50 CC pts) / Void Shards" }
    ]
  },
  relickeeper: {
    name: "Relickeeper",
    affinity: "Force",
    ccPoints: 250,
    reqLabel: "4× 4★ Lvl 40 Ascended Rares",
    efficiencyNote: "100% Campaign-farmable (Ch 4, 6, 8, 9, 11, 12). Fusing Justiciar during Champ Chase adds +50 bonus pts (300 total)!",
    ingredients: [
      { name: "Justiciar",  source: "Sub-Fusion (Executioner/Templar/Sorceress/Heiress) = +50 CC pts" },
      { name: "Warmaiden",  source: "Campaign Ch. 9 (Deadlands)" },
      { name: "Diabolist",  source: "Campaign Ch. 12 (Brimstone Path — drops while farming 12-3!)" },
      { name: "Spirithost", source: "Campaign Ch. 4 (Durham Forest)" }
    ],
    justiciarSubs: [
      { name: "Executioner", source: "Campaign Ch. 11 (Hallowed Halls)" },
      { name: "Templar",     source: "Campaign Ch. 8 (Valdemar Strait)" },
      { name: "Sorceress",   source: "Campaign Ch. 9 (Deadlands)" },
      { name: "Heiress",     source: "Campaign Ch. 6 (Palace of Aravia)" }
    ]
  }
};

export const GEM_HIERARCHY = [
  { step: 1, title: "First 6★ Starter Masteries (800 Gems)", detail: "Unlocks Warmaster/Giant Slayer for Clan Boss & fast Brutal 12-3 solo farming." },
  { step: 2, title: "Max Gem Mine to Level 3 (1,500 Gems total)", detail: "Breaks even at Day 100, then prints 450 free gems/month indefinitely." },
  { step: 3, title: "Unlock All Market & All 5 Sparring Pit Slots", detail: "Guarantees all 5 monthly Market Ancients (200k silver each) + passive 4★->5★ food factory." },
  { step: 4, title: "Farm Minotaur 15 Instead of 800-Gem Buyouts", detail: "~2,050 E (~630 Gems in refills) saves ~160-180 Gems per champ + ~1M silver + XP 50->60. Free if done with off-season natural regen!" },
  { step: 5, title: "Energy Refills Exclusively During Committed Fusions (Lvl 60+)", detail: "Never buy Silver packs or 900-gem 11-Ancient packs (900 Gems = 2,925 E = 60.1% of Gear Hunters vs 220 SR pts)." }
];
