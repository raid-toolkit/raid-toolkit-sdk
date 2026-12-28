// Deterministic UTC Game Clock & Schedule Engine
// Zero network dependencies — computes every fixed Raid: Shadow Legends timer in UTC

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const DAILY_AFFINITY_MAP = {
  0: { affinity: "Void",   keepOpen: "Void Keep (SUNDAY ONLY!)", itBonus: true,  itNote: "Double / Boosted Soul Coins & Essence — Mandatory 6 Free Keys!" },
  1: { affinity: "Spirit", keepOpen: "Spirit Keep + Arcane",     itBonus: false, itNote: "Standard Spirit Iron Twins (optional if Stage 15 reliable)" },
  2: { affinity: "Force",  keepOpen: "Force Keep + Arcane",      itBonus: false, itNote: "Standard Force Iron Twins" },
  3: { affinity: "Magic",  keepOpen: "Magic Keep + Arcane",      itBonus: false, itNote: "Standard Magic Iron Twins" },
  4: { affinity: "Spirit", keepOpen: "Spirit Keep + Arcane",     itBonus: false, itNote: "Standard Spirit Iron Twins" },
  5: { affinity: "Force",  keepOpen: "Force Keep + Arcane",      itBonus: false, itNote: "Standard Force Iron Twins" },
  6: { affinity: "Magic",  keepOpen: "Magic Keep + Arcane",      itBonus: false, itNote: "Standard Magic Iron Twins" }
};

export function formatDuration(ms) {
  if (ms <= 0) return "0m";
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export function getUtcDateString(date) {
  return date.toISOString().slice(0, 10);
}

function nextOccurrenceUtc(now, targetHour, targetMin = 0, targetDow = null) {
  const d = new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    targetHour,
    targetMin,
    0,
    0
  ));
  if (targetDow === null) {
    if (d.getTime() <= now.getTime()) {
      d.setUTCDate(d.getUTCDate() + 1);
    }
    return d;
  }
  let diff = (targetDow - d.getUTCDay() + 7) % 7;
  if (diff === 0 && d.getTime() <= now.getTime()) {
    diff = 7;
  }
  d.setUTCDate(d.getUTCDate() + diff);
  return d;
}

export function computeLiveArenaStatus(now) {
  // Four 4-hour windows daily (Dec 2026): 00-04, 06-10, 12-16, 18-22 UTC
  const windows = [
    { start: 0, end: 4 },
    { start: 6, end: 10 },
    { start: 12, end: 16 },
    { start: 18, end: 22 }
  ];
  const h = now.getUTCHours();
  for (const w of windows) {
    if (h >= w.start && h < w.end) {
      const endDt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), w.end, 0, 0));
      return {
        isOpen: true,
        label: `OPEN (${String(w.start).padStart(2, "0")}:00–${String(w.end).padStart(2, "0")}:00 UTC)`,
        msRemaining: endDt.getTime() - now.getTime(),
        countdownText: `Closes in ${formatDuration(endDt.getTime() - now.getTime())}`
      };
    }
  }
  // Find next window
  for (const w of windows) {
    if (h < w.start) {
      const startDt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), w.start, 0, 0));
      return {
        isOpen: false,
        label: `CLOSED — Next ${String(w.start).padStart(2, "0")}:00 UTC`,
        msRemaining: startDt.getTime() - now.getTime(),
        countdownText: `Opens in ${formatDuration(startDt.getTime() - now.getTime())}`
      };
    }
  }
  const nextDayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0));
  return {
    isOpen: false,
    label: "CLOSED — Next 00:00 UTC",
    msRemaining: nextDayStart.getTime() - now.getTime(),
    countdownText: `Opens in ${formatDuration(nextDayStart.getTime() - now.getTime())}`
  };
}

export function computeChimeraStatus(now) {
  // Closes Thu 11:30 UTC, Reopens Fri 11:30 UTC
  const dow = now.getUTCDay();
  const hm = now.getUTCHours() * 60 + now.getUTCMinutes();
  const isClosed = (dow === 4 && hm >= 690) || (dow === 5 && hm < 690);
  if (isClosed) {
    const reopen = nextOccurrenceUtc(now, 11, 30, 5);
    return {
      isOpen: false,
      urgent: false,
      label: "CLOSED (24h Reset)",
      countdownText: `Reopens Fri 11:30 UTC (${formatDuration(reopen.getTime() - now.getTime())})`
    };
  }
  const close = nextOccurrenceUtc(now, 11, 30, 4);
  const msLeft = close.getTime() - now.getTime();
  return {
    isOpen: true,
    urgent: msLeft < 24 * 3600 * 1000,
    label: "OPEN (2 Weekly Keys)",
    countdownText: `Closes Thu 11:30 UTC (${formatDuration(msLeft)})`
  };
}

export function computeCvcCycle(now, settings) {
  const anchor = new Date(settings?.cvc_anchor_tuesday_utc || "2026-12-29T09:00:00Z");
  const anchorIsPr = settings?.cvc_anchor_is_pr !== false;
  const twoWeeksMs = 14 * 86400 * 1000;
  const cvcDurationMs = 48 * 3600 * 1000;

  let cycleIndex = Math.floor((now.getTime() - anchor.getTime()) / twoWeeksMs);
  let start = new Date(anchor.getTime() + cycleIndex * twoWeeksMs);
  let end = new Date(start.getTime() + cvcDurationMs);

  if (now.getTime() > end.getTime()) {
    cycleIndex += 1;
    start = new Date(anchor.getTime() + cycleIndex * twoWeeksMs);
    end = new Date(start.getTime() + cvcDurationMs);
  }

  const isPr = Math.abs(cycleIndex) % 2 === 0 ? anchorIsPr : !anchorIsPr;
  const isActive = now.getTime() >= start.getTime() && now.getTime() <= end.getTime();

  return {
    isActive,
    isPr,
    label: isPr ? "Personal Rewards CvC" : "Non-PR CvC",
    startUtc: start.toISOString(),
    endUtc: end.toISOString(),
    countdownText: isActive
      ? `LIVE — Ends in ${formatDuration(end.getTime() - now.getTime())}`
      : `Starts in ${formatDuration(start.getTime() - now.getTime())}`
  };
}

export function computeTwoXCycle(now, settings) {
  // 2x Summon rotates Ancient -> Void -> Sacred every 2 weeks on Friday 08:00 UTC
  const order = ["Ancient", "Void", "Sacred"];
  const anchor = new Date(settings?.two_x_anchor_friday_utc || "2026-12-25T08:00:00Z");
  const anchorIdx = Math.max(0, order.indexOf(settings?.two_x_anchor_type || "Ancient"));
  const twoWeeksMs = 14 * 86400 * 1000;
  const durationMs = 72 * 3600 * 1000; // Fri 08:00 -> Mon 08:00

  let step = Math.floor((now.getTime() - anchor.getTime()) / twoWeeksMs);
  let start = new Date(anchor.getTime() + step * twoWeeksMs);
  let end = new Date(start.getTime() + durationMs);
  if (now.getTime() > end.getTime()) {
    step += 1;
    start = new Date(anchor.getTime() + step * twoWeeksMs);
    end = new Date(start.getTime() + durationMs);
  }

  const shardType = order[((anchorIdx + step) % 3 + 3) % 3];
  const isActive = now.getTime() >= start.getTime() && now.getTime() <= end.getTime();

  return {
    isActive,
    shardType,
    startUtc: start.toISOString(),
    endUtc: end.toISOString(),
    countdownText: isActive
      ? `2x ${shardType} LIVE — Ends in ${formatDuration(end.getTime() - now.getTime())}`
      : `Next 2x ${shardType} in ${formatDuration(start.getTime() - now.getTime())}`
  };
}

export function computeUtcSchedule(now, settings) {
  const dow = now.getUTCDay();
  const dayName = DAY_NAMES[dow];
  const todayAffinity = DAILY_AFFINITY_MAP[dow];

  const nextDailyReset = nextOccurrenceUtc(now, 0, 0);
  const msToDailyReset = nextDailyReset.getTime() - now.getTime();

  const nextCbReset = nextOccurrenceUtc(now, 10, 0);
  const msToCbReset = nextCbReset.getTime() - now.getTime();

  const nextSoulHour = (Math.floor(now.getUTCHours() / 6) + 1) * 6;
  const nextSoulMerchant = new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + (nextSoulHour >= 24 ? 1 : 0),
    nextSoulHour % 24,
    0,
    0
  ));

  const nextClanShop = nextOccurrenceUtc(now, 8, 0, 2); // Tue 08:00 UTC
  const nextHydraReset = nextOccurrenceUtc(now, 8, 0, 3); // Wed 08:00 UTC
  const nextTtaSort = nextOccurrenceUtc(now, 6, 0, 1); // Mon 06:00 UTC
  const nextClassicEnd = nextOccurrenceUtc(now, 8, 0, 1); // Mon 08:00 UTC

  const liveArena = computeLiveArenaStatus(now);
  const chimera = computeChimeraStatus(now);
  const cvc = computeCvcCycle(now, settings);
  const twoX = computeTwoXCycle(now, settings);

  const timers = [
    {
      id: "daily_reset",
      name: "Global Daily Reset",
      schedule: "Daily 00:00 UTC",
      msLeft: msToDailyReset,
      countdown: formatDuration(msToDailyReset),
      urgent: msToDailyReset <= 2 * 3600 * 1000,
      note: "Quests, DT keys, FW, Iron Twins, Cursed City, Grim Forest reset. Unclaimed quests vanish!"
    },
    {
      id: "demon_lord",
      name: "Demon Lord Clan Boss",
      schedule: "Daily 10:00–11:00 UTC",
      msLeft: msToCbReset,
      countdown: formatDuration(msToCbReset),
      urgent: msToCbReset <= 3 * 3600 * 1000,
      note: "Highest shard/book ROI in Raid. Ensure UNM + NM top chests before 10:00 UTC."
    },
    {
      id: "live_arena",
      name: "Live Arena Window",
      schedule: "00-04, 06-10, 12-16, 18-22 UTC",
      msLeft: liveArena.msRemaining,
      countdown: liveArena.countdownText,
      urgent: liveArena.isOpen,
      isOpen: liveArena.isOpen,
      note: liveArena.label
    },
    {
      id: "soul_merchant",
      name: "Soul Merchant Refresh",
      schedule: "00, 06, 12, 18 UTC",
      msLeft: nextSoulMerchant.getTime() - now.getTime(),
      countdown: formatDuration(nextSoulMerchant.getTime() - now.getTime()),
      urgent: false,
      note: "Check wishlist souls for Core CB / Hydra / Scarab champions."
    },
    {
      id: "hydra_reset",
      name: "Hydra Weekly Reset",
      schedule: "Wed 08:00–13:00 UTC",
      msLeft: nextHydraReset.getTime() - now.getTime(),
      countdown: formatDuration(nextHydraReset.getTime() - now.getTime()),
      urgent: dow === 2, // Tuesday is final safe day
      note: dow === 2 ? "FINAL SAFE DAY for unused Hydra keys!" : "3 keys/week — Mithrala, Stoneskin/Protection & Clash."
    },
    {
      id: "chimera_reset",
      name: "Chimera Boss Window",
      schedule: "Closes Thu 11:30 / Opens Fri 11:30 UTC",
      msLeft: 0,
      countdown: chimera.countdownText,
      urgent: chimera.urgent,
      note: chimera.label
    },
    {
      id: "clan_shop",
      name: "Clan Quests & Shop",
      schedule: "Tuesday 08:00 UTC",
      msLeft: nextClanShop.getTime() - now.getTime(),
      countdown: formatDuration(nextClanShop.getTime() - now.getTime()),
      urgent: dow === 2 && now.getUTCHours() >= 8 && now.getUTCHours() <= 14,
      note: "Grab clean quests early; check 1,000 Energy & Void/Relic slots."
    },
    {
      id: "cvc_cycle",
      name: cvc.label,
      schedule: "Bi-weekly Tue 09:00 UTC",
      msLeft: 0,
      countdown: cvc.countdownText,
      urgent: cvc.isActive && cvc.isPr,
      note: cvc.isPr ? "Hold Skill Tomes, Glyphs, Forge & Relic crafts for PR CvC!" : "Non-PR CvC — save books & big dumps for PR CvC."
    },
    {
      id: "two_x_cycle",
      name: `2x ${twoX.shardType} Summon`,
      schedule: "Bi-weekly Fri 08:00 UTC (6-wk rotation)",
      msLeft: 0,
      countdown: twoX.countdownText,
      urgent: twoX.isActive,
      note: "Never pull outside 2x, 1+1, or committed Fusion Summon Rush/Champ Chase."
    },
    {
      id: "arena_weekly",
      name: "TTA / Classic Weekly Reset",
      schedule: "Mon 06:00 TTA / Mon 08:00 Classic",
      msLeft: nextTtaSort.getTime() - now.getTime(),
      countdown: formatDuration(nextTtaSort.getTime() - now.getTime()),
      urgent: dow === 0 && now.getUTCHours() >= 18,
      note: `Classic ends in ${formatDuration(nextClassicEnd.getTime() - now.getTime())}. Check Sunday evening TTA green zone.`
    }
  ];

  const weeklyCadence = [
    { dow: 1, day: "Monday",    keep: "Spirit Keep + Spirit IT", resets: "06:00 TTA sort; 08:00 Classic end; 10:00 CvC 50-star cutoff", focus: "Claim weekly Arena chests; stage resources if CvC starts tomorrow." },
    { dow: 2, day: "Tuesday",   keep: "Force Keep + Force IT",   resets: "08:00 Clan Quests/Shop; 09:00 Bi-weekly CvC; Hydra final day", focus: "Grab 3 clean Clan Quests; inspect 1,000E/Void slots; finish Hydra keys; deploy PR CvC dumps if pushing." },
    { dow: 3, day: "Wednesday", keep: "Magic Keep + Magic IT",   resets: "08:00-13:00 Hydra resets; Chimera final safe evening", focus: "Finish remaining Chimera keys before Thu 11:30 UTC; re-check PR CvC Day 2 competitiveness." },
    { dow: 4, day: "Thursday",  keep: "Spirit Keep + Spirit IT", resets: "11:30 Chimera closes for 24h", focus: "Off-season Minotaur 15 or food staging; inspect Friday's incoming Summon/Fusion launch." },
    { dow: 5, day: "Friday",    keep: "Force Keep + Force IT",   resets: "08:00 2x Summon / SR / CC launch; 11:30 Chimera reopens", focus: "Enforce shard rules: skip 15x-30x Progressive Chance unless deep in Void/Sacred mercy or key Epic." },
    { dow: 6, day: "Saturday",  keep: "Magic Keep + Magic IT",   resets: "Hydra & Chimera both open all day", focus: "Run weekly Hydra/Chimera Quick/Auto + Abyss Devourer co-op, or toggle Weekend Triage." },
    { dow: 0, day: "Sunday",    keep: "VOID KEEP (ONLY DAY) + VOID IT (2x REWARDS)", resets: "21:00 Classic Plat cutoff; TTA defense check", focus: "MANDATORY 6 Void Iron Twins keys + top off Void Potions so future Void fusions never stall." }
  ];

  return {
    nowUtcIso: now.toISOString(),
    dateUtc: getUtcDateString(now),
    dow,
    dayName,
    isSundayVoid: dow === 0,
    isWeekend: dow === 0 || dow === 6,
    todayAffinity,
    msToDailyReset,
    msToCbReset,
    liveArena,
    chimera,
    cvc,
    twoX,
    timers,
    weeklyCadence
  };
}
