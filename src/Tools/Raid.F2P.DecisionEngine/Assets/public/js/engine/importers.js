// Zero-Dependency Data Importers for Tier-0 & Local Read-Only Sync Pipelines
// Supports: HellHades Tier-List CSV, Raid Toolkit JSON, RSL Helper / RSLTools CSV & JSON,
//           active_events.yaml, and raid-calendar.com JSON

function parseCsvLines(text) {
  const rows = [];
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").filter(l => l.trim().length > 0);
  for (const line of lines) {
    const cols = [];
    let curr = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && line[i + 1] === '"') {
        curr += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = !inQuotes;
      } else if ((ch === "," || ch === ";" || ch === "\t") && !inQuotes) {
        cols.push(curr.trim());
        curr = "";
      } else {
        curr += ch;
      }
    }
    cols.push(curr.trim());
    rows.push(cols);
  }
  return rows;
}

function slugify(str) {
  return String(str || "champ").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function normalizeRarity(raw) {
  const s = String(raw || "").toLowerCase();
  if (s.includes("myth")) return "Mythical";
  if (s.includes("leg") || s === "5") return "Legendary";
  if (s.includes("epic") || s === "4") return "Epic";
  if (s.includes("rare") || s === "3") return "Rare";
  if (s.includes("uncommon") || s === "2") return "Uncommon";
  return "Epic";
}

function normalizeAffinity(raw) {
  const s = String(raw || "").toLowerCase();
  if (s.includes("void") || s === "4") return "Void";
  if (s.includes("spirit") || s === "3") return "Spirit";
  if (s.includes("force") || s === "2") return "Force";
  if (s.includes("magic") || s === "1") return "Magic";
  return "Magic";
}

export function parseRosterCsv(text) {
  const rows = parseCsvLines(text);
  if (rows.length === 0) return [];

  // Check if numbered plain text list from HellHades Champion Extractor ("1. Mithrala Lifebane")
  if (rows[0].length === 1 && /^\d+\.\s+/.test(rows[0][0])) {
    return rows.map((r, idx) => {
      const name = r[0].replace(/^\d+\.\s+/, "").trim();
      return {
        champ_id: `${slugify(name)}-${idx}`,
        name,
        rarity: "Epic",
        affinity: "Magic",
        rank: 6,
        level: 60,
        ascension: 6,
        masteries_done: false,
        booked_pct: 0,
        has_bloodshield: false,
        role_tags: [],
        locked_core: false,
        notes: "Imported from HellHades list"
      };
    });
  }

  const headers = rows[0].map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const hasHeader = headers.some(h => ["name", "champion", "hero", "rarity", "affinity", "grade", "rank", "level"].includes(h));
  const dataRows = hasHeader ? rows.slice(1) : rows;

  const findCol = (...candidates) => {
    if (!hasHeader) return -1;
    for (const c of candidates) {
      const idx = headers.findIndex(h => h === c || h.includes(c));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const nameIdx = findCol("name", "champion", "hero");
  const rarityIdx = findCol("rarity", "tier");
  const affinityIdx = findCol("affinity", "element");
  const rankIdx = findCol("rank", "grade", "stars");
  const levelIdx = findCol("level", "lvl");
  const ascIdx = findCol("ascension", "ascended");
  const mastIdx = findCol("masteries", "mastery", "scrolls");
  const bookIdx = findCol("books", "booked", "skills");

  const champions = [];
  for (let i = 0; i < dataRows.length; i++) {
    const cols = dataRows[i];
    const name = (nameIdx >= 0 ? cols[nameIdx] : cols[0])?.trim();
    if (!name) continue;
    const rank = Number(rankIdx >= 0 ? cols[rankIdx] : 6) || 6;
    const level = Number(levelIdx >= 0 ? cols[levelIdx] : rank * 10) || rank * 10;
    const asc = Number(ascIdx >= 0 ? cols[ascIdx] : rank) || 0;
    const mastRaw = mastIdx >= 0 ? String(cols[mastIdx] || "").toLowerCase() : "";
    const masteriesDone = mastRaw === "true" || mastRaw === "yes" || mastRaw === "1" || Number(mastRaw) >= 15;
    const bookedPct = Number(bookIdx >= 0 ? String(cols[bookIdx]).replace("%", "") : 0) || 0;

    champions.push({
      champ_id: slugify(name),
      name,
      rarity: normalizeRarity(rarityIdx >= 0 ? cols[rarityIdx] : "Epic"),
      affinity: normalizeAffinity(affinityIdx >= 0 ? cols[affinityIdx] : "Magic"),
      rank: Math.min(6, Math.max(1, rank)),
      level: Math.min(60, Math.max(1, level)),
      ascension: Math.min(6, Math.max(0, asc)),
      masteries_done: masteriesDone,
      booked_pct: Math.min(100, Math.max(0, bookedPct)),
      has_bloodshield: false,
      role_tags: rank >= 6 && !masteriesDone ? ["minotaur_queue"] : [],
      locked_core: false,
      notes: "Imported via CSV"
    });
  }
  return champions;
}

// Parse Raid Toolkit JSON or RSLTools / RSL Helper JSON account dump
export function parseAccountDumpJson(rawText) {
  const data = JSON.parse(rawText);
  const patch = {};
  const importedChamps = [];
  const summary = [];

  // 1. Direct Raid Toolkit AccountDump structure (resources / shards / heroes)
  const resources = data.resources || data.Resources || data.account?.resources || data.inventory || data;
  const pickNum = (obj, keys) => {
    if (!obj || typeof obj !== "object") return undefined;
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== null && !isNaN(Number(obj[k]))) {
        return Number(obj[k]);
      }
    }
    return undefined;
  };

  const silver = pickNum(resources, ["Silver", "silver", "silver_raw"]);
  if (silver !== undefined) {
    patch.silver_m = silver > 10000 ? Number((silver / 1_000_000).toFixed(2)) : Number(silver);
    summary.push(`Silver: ${patch.silver_m}M`);
  }
  const gems = pickNum(resources, ["Gems", "gems", "Gem"]);
  if (gems !== undefined) {
    patch.gems = Math.round(gems);
    summary.push(`Gems: ${patch.gems}`);
  }
  const energy = pickNum(resources, ["Energy", "energy", "energy_curr"]);
  if (energy !== undefined) {
    patch.energy_curr = Math.round(energy);
    summary.push(`Energy: ${patch.energy_curr}`);
  }

  // Shards (nested object or flat keys)
  const shardsObj = data.shards || data.Shards || resources.shards || resources.Shards || resources;
  const mapShards = [
    ["shards_mystery", ["Mystery", "mystery", "MysteryShard", "shards_mystery"]],
    ["shards_ancient", ["Ancient", "ancient", "AncientShard", "shards_ancient"]],
    ["shards_void",    ["Void", "void", "VoidShard", "shards_void"]],
    ["shards_primal",  ["Primal", "primal", "PrimalShard", "shards_primal"]],
    ["shards_sacred",  ["Sacred", "sacred", "SacredShard", "shards_sacred"]]
  ];
  for (const [targetKey, aliases] of mapShards) {
    const val = pickNum(shardsObj, aliases);
    if (val !== undefined) {
      patch[targetKey] = Math.round(val);
      summary.push(`${targetKey.replace("shards_", "")}: ${patch[targetKey]}`);
    }
  }

  // Mercy counters (if exported by RSLTools / RSL Helper)
  const mercyObj = data.mercy || data.Mercy || data.pity || data.Pity || {};
  const mapMercy = [
    ["mercy_anc_leg",  ["ancientLegendary", "ancient_leg", "AncientLegendary", "mercy_anc_leg"]],
    ["mercy_void_leg", ["voidLegendary", "void_leg", "VoidLegendary", "mercy_void_leg"]],
    ["mercy_sac_leg",  ["sacredLegendary", "sacred_leg", "SacredLegendary", "mercy_sac_leg"]],
    ["mercy_pri_myth", ["primalMythical", "primal_myth", "PrimalMythical", "mercy_pri_myth"]]
  ];
  for (const [targetKey, aliases] of mapMercy) {
    const val = pickNum(mercyObj, aliases);
    if (val !== undefined) {
      patch[targetKey] = Math.round(val);
      summary.push(`${targetKey}: ${patch[targetKey]}`);
    }
  }

  // Heroes / Champions array (Raid Toolkit / RSLTools / HH JSON)
  const heroesRaw = data.heroes || data.Heroes || data.champions || data.Champions || (Array.isArray(data) ? data : null);
  if (heroesRaw) {
    const list = Array.isArray(heroesRaw) ? heroesRaw : Object.values(heroesRaw);
    for (const h of list) {
      if (!h || typeof h !== "object") continue;
      const name = h.name || h.Name || h.typeName || h.championName;
      if (!name) continue;
      const rank = Number(h.rank ?? h.Rank ?? h.grade ?? h.Grade ?? 6) || 6;
      if (rank < 5) continue; // Keep 5★ and 6★ champions for strategic dashboard clarity
      const level = Number(h.level ?? h.Level ?? rank * 10) || rank * 10;
      const masteriesCount = Array.isArray(h.masteries) ? h.masteries.length : (Array.isArray(h.Masteries) ? h.Masteries.length : 0);
      const masteriesDone = Boolean(h.masteries_done) || masteriesCount >= 14;
      importedChamps.push({
        champ_id: slugify(name),
        name,
        rarity: normalizeRarity(h.rarity ?? h.Rarity),
        affinity: normalizeAffinity(h.affinity ?? h.Affinity ?? h.element ?? h.Element),
        rank: Math.min(6, Math.max(1, rank)),
        level: Math.min(60, Math.max(1, level)),
        ascension: Number(h.ascension ?? h.Ascension ?? h.awakened ?? 0) || 0,
        masteries_done: masteriesDone,
        booked_pct: Number(h.booked_pct ?? 0) || 0,
        has_bloodshield: Boolean(h.has_bloodshield),
        role_tags: rank >= 6 && !masteriesDone ? ["minotaur_queue"] : [],
        locked_core: Boolean(h.locked || h.locked_core),
        notes: "Synced from local JSON export"
      });
    }
    if (importedChamps.length > 0) {
      summary.push(`Champions (5★-6★): ${importedChamps.length}`);
    }
  }

  return { patch, importedChamps, summary };
}

// Parse lightweight active_events.yaml OR JSON (including raid-calendar.com format)
export function parseEventsInput(rawText) {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  // JSON path (direct array, { events: [...] }, or raid-calendar.com export)
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed);
    const list = Array.isArray(parsed)
      ? parsed
      : (parsed.events || parsed.items || parsed.schedule || parsed.tournaments || []);
    return list.map((e, idx) => normalizeEventObject(e, idx)).filter(Boolean);
  }

  // Lightweight YAML parser for active_events.yaml
  const events = [];
  let current = null;
  const lines = trimmed.replace(/\r\n/g, "\n").split("\n");
  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+#.*$/, "");
    if (!line.trim() || line.trim().startsWith("#") || line.trim() === "events:") continue;

    if (/^\s*-\s+/.test(line)) {
      if (current) events.push(normalizeEventObject(current, events.length));
      current = {};
      const rest = line.replace(/^\s*-\s+/, "");
      const sep = rest.indexOf(":");
      if (sep !== -1) {
        const k = rest.slice(0, sep).trim();
        const v = stripQuotes(rest.slice(sep + 1).trim());
        current[k] = v;
      }
    } else if (current) {
      const sep = line.indexOf(":");
      if (sep !== -1) {
        const k = line.slice(0, sep).trim();
        const v = stripQuotes(line.slice(sep + 1).trim());
        current[k] = v;
      }
    }
  }
  if (current) events.push(normalizeEventObject(current, events.length));
  return events.filter(Boolean);
}

function stripQuotes(v) {
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1);
  }
  if (v === "null" || v === "~") return null;
  if (v === "true") return true;
  if (v === "false") return false;
  if (v !== "" && !isNaN(Number(v)) && !v.includes("-")) return Number(v);
  return v;
}

function inferCategory(name, rawCat) {
  if (rawCat) return String(rawCat).toUpperCase();
  const s = String(name || "").toLowerCase();
  if (s.includes("gear hunter") || s.includes("dungeon diver")) return "GEAR_HUNTERS";
  if (s.includes("dragon") || s.includes("spider") || s.includes("fire knight") || s.includes("ice golem")) return "DT_TOURNEY";
  if (s.includes("training")) return "CHAMP_TRAIN";
  if (s.includes("enhancement") || s.includes("artifact")) return "GEAR_ENHANCE";
  if (s.includes("summon rush")) return "SUMMON_RUSH";
  if (s.includes("champion chase")) return "CHAMP_CHASE";
  if (s.includes("cvc")) return s.includes("non") ? "CVC_NONPR" : "CVC_PR";
  if (s.includes("2x")) return "BOOST_2X";
  if (s.includes("titan")) return "TITAN";
  return "FUSION";
}

function normalizeEventObject(e, idx) {
  if (!e || typeof e !== "object") return null;
  const name = e.name || e.title || e.eventName;
  if (!name) return null;
  const start = e.start_utc || e.start || e.startDate || e.from;
  const end = e.end_utc || e.end || e.endDate || e.to;
  if (!start || !end) return null;

  const toIso = (val) => {
    const s = String(val);
    return s.includes("T") ? s : `${s}T08:00:00Z`;
  };

  return {
    event_id: e.event_id || e.id || `ev-${slugify(name)}-${idx}`,
    name,
    category: inferCategory(name, e.category || e.type),
    start_utc: toIso(start),
    end_utc: toIso(end),
    target_pts: Number(e.target_pts ?? e.target ?? e.points ?? 0) || 0,
    current_pts: Number(e.current_pts ?? e.current ?? 0) || 0,
    parent_id: e.parent_id || null,
    priority_tag: e.priority_tag || "IMPORTED",
    reward_label: e.reward_label || e.reward || e.notes || ""
  };
}

export function eventsToYaml(events) {
  const lines = [
    "# Raid F2P Decision Engine — Dynamic Event Calendar (active_events.yaml)",
    "# Categories: FUSION, TITAN, DT_TOURNEY, GEAR_HUNTERS, CHAMP_TRAIN, GEAR_ENHANCE, SUMMON_RUSH, CHAMP_CHASE, CVC_PR, CVC_NONPR, BOOST_2X",
    "",
    "events:"
  ];
  for (const ev of events || []) {
    lines.push(`  - event_id: ${ev.event_id}`);
    lines.push(`    name: "${String(ev.name).replace(/"/g, '\\"')}"`);
    lines.push(`    category: ${ev.category}`);
    lines.push(`    start_utc: "${ev.start_utc}"`);
    lines.push(`    end_utc: "${ev.end_utc}"`);
    lines.push(`    target_pts: ${ev.target_pts || 0}`);
    lines.push(`    current_pts: ${ev.current_pts || 0}`);
    lines.push(`    priority_tag: ${ev.priority_tag || "ACTIVE"}`);
    lines.push(`    reward_label: "${String(ev.reward_label || "").replace(/"/g, '\\"')}"`);
    lines.push("");
  }
  return lines.join("\n");
}
