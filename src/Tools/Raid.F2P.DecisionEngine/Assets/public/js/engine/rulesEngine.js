// Six-Stage Deterministic Priority Rules Engine + Five-Gate Progression Override Evaluator
// Implements Sections 2.3, 3.1-3.5, 4.1-4.2, and 5.1-5.4 of Raid F2P Decision Engine Design

import {
  GEM_EQ,
  SUMMON_RUSH_POINTS,
  CHAMP_CHASE_EV,
  POTION_TARGETS,
  DT_HARD_ROT1_MILESTONES,
  DT_SECRET_ROOMS,
  BORGOTH_CHAMPS,
  REPEATABLE_CC_FUSIONS,
  MERCY_TABLE
} from "./constants.js";
import { computeUtcSchedule, formatDuration } from "./utcSchedule.js";

export function evaluateRepeatableCcFusions(account, liveCcFusions = null) {
  const pb = account.portal_bank || {};
  const live = liveCcFusions || null;
  const goldBars = Number(account.tta_gold_bars ?? 0);

  const bmMeta = REPEATABLE_CC_FUSIONS.broadmaw;
  const rkMeta = REPEATABLE_CC_FUSIONS.relickeeper;

  const mergeIngs = (metaList, liveList) => metaList.map(m => {
    const found = (liveList || []).find(x => String(x.name || "").toLowerCase() === m.name.toLowerCase());
    return {
      ...m,
      owned: found ? Number(found.owned || 0) : null,
      prepped: found ? Number(found.prepped || 0) : null
    };
  });

  const bmIngredients = mergeIngs(bmMeta.ingredients, live?.broadmaw_ingredients);
  const rkIngredients = mergeIngs(rkMeta.ingredients, live?.relickeeper_ingredients);
  const justSubs = mergeIngs(rkMeta.justiciarSubs, live?.justiciar_sub_ings);

  const bmReady = Math.max(Number(pb.broadmaw_ready || 0), Number(live?.broadmaw_sets_ready || 0));
  const bmOwned = Math.max(bmReady, Number(live?.broadmaw_sets_owned || 0));
  const rkReady = Math.max(Number(pb.relickeeper_ready || 0), Number(live?.relickeeper_sets_ready || 0));
  const rkOwned = Math.max(rkReady, Number(live?.relickeeper_sets_owned || 0));
  const justCraftable = Number(live?.justiciar_craftable || 0);

  const readyPoints = bmReady * bmMeta.ccPoints + rkReady * rkMeta.ccPoints;
  const potentialPoints = bmOwned * bmMeta.ccPoints + rkOwned * rkMeta.ccPoints + justCraftable * 50;

  const missingBm = bmIngredients.filter(i => i.owned === 0).map(i => i.name);
  const missingRk = rkIngredients.filter(i => i.owned === 0 && !(i.name === "Justiciar" && justCraftable > 0)).map(i => i.name);

  let bazaarAdvice = "Farm Tag Arena daily to build Gold Bars for weekly 300 Energy + Huntress/Bloodhorn fragments.";
  if (goldBars >= 1400) {
    bazaarAdvice = `You have ${goldBars.toLocaleString()} TTA Gold Bars! After reserving 1,000 for weekly 300 Energy, buy Huntress / Bloodhorn fragments in Bazaar to stockpile free 350-pt Broadmaw fusions.`;
  } else if (goldBars >= 1000) {
    bazaarAdvice = `You have ${goldBars.toLocaleString()} TTA Gold Bars — save 1,000 for weekly 300 Energy first, then put surplus bars into Huntress & Bloodhorn fragments.`;
  }

  return {
    synced: Boolean(live),
    syncedUtc: live?.synced_utc || null,
    totalRaresScanned: Number(live?.total_rares_scanned || 0),
    broadmaw: {
      ...bmMeta,
      ingredients: bmIngredients,
      setsReady: bmReady,
      setsOwned: bmOwned,
      missing: missingBm
    },
    relickeeper: {
      ...rkMeta,
      ingredients: rkIngredients,
      justiciarSubs: justSubs,
      justiciarCraftable: justCraftable,
      setsReady: rkReady,
      setsOwned: rkOwned,
      missing: missingRk
    },
    readyPoints,
    potentialPoints,
    goldBars,
    bazaarAdvice
  };
}

export function evaluateFusionReadiness(account, settings, liveCcFusions = null) {
  const floors = settings.fusion_floors;
  const srPoints =
    (account.shards_sacred || 0) * SUMMON_RUSH_POINTS.sacred +
    (account.shards_primal || 0) * SUMMON_RUSH_POINTS.primal +
    (account.shards_void || 0) * SUMMON_RUSH_POINTS.void +
    (account.shards_ancient || 0) * SUMMON_RUSH_POINTS.ancient +
    (account.shards_mystery || 0) * SUMMON_RUSH_POINTS.mystery;

  const sacredOnlySr = (account.shards_sacred || 0) * SUMMON_RUSH_POINTS.sacred;

  const pb = account.portal_bank || {};
  const liveBmReady = Number(liveCcFusions?.broadmaw_sets_ready || 0);
  const liveRkReady = Number(liveCcFusions?.relickeeper_sets_ready || 0);
  const effectiveBroadmaw = Math.max(Number(pb.broadmaw_ready || 0), liveBmReady);
  const effectiveRelickeeper = Math.max(Number(pb.relickeeper_ready || 0), liveRkReady);
  const portalCcPoints =
    (pb.leg_affinity || 0) * CHAMP_CHASE_EV.portal.leg_affinity +
    (pb.leg_void || 0) * CHAMP_CHASE_EV.portal.leg_void +
    (pb.epic_affinity || 0) * CHAMP_CHASE_EV.portal.epic_affinity +
    (pb.epic_void || 0) * CHAMP_CHASE_EV.portal.epic_void +
    effectiveBroadmaw * CHAMP_CHASE_EV.portal.broadmaw +
    effectiveRelickeeper * CHAMP_CHASE_EV.portal.relickeeper +
    (pb.prism_crystals_banked || 0) * CHAMP_CHASE_EV.portal.prism_crystal_avg;

  // Estimate Champion Chase using Ancients + Voids + Mysteries on 2x + Portal Bank (keeping Sacreds for SR)
  const ccShardEv2x = Math.round(
    (account.shards_ancient || 0) * CHAMP_CHASE_EV.twoX.ancient +
    (account.shards_void || 0) * CHAMP_CHASE_EV.twoX.void +
    (account.shards_mystery || 0) * CHAMP_CHASE_EV.twoX.mystery
  );
  const ccShardEv1x = Math.round(
    (account.shards_ancient || 0) * CHAMP_CHASE_EV.normal.ancient +
    (account.shards_void || 0) * CHAMP_CHASE_EV.normal.void +
    (account.shards_mystery || 0) * CHAMP_CHASE_EV.normal.mystery
  );
  const ccTotal2x = portalCcPoints + ccShardEv2x;

  const stage20 = account.stage20_dungeons || {};
  const stage20Count = ["dragon", "spider", "fire_knight", "ice_golem"].filter(k => stage20[k]).length;

  // Check potion buffer deficits
  const potionDeficits = [];
  for (const [keep, target] of Object.entries(POTION_TARGETS)) {
    const have = (account.potions && account.potions[keep]) || { lesser: 0, greater: 0, superior: 0 };
    const missing = {
      lesser: Math.max(0, target.lesser - (have.lesser || 0)),
      greater: Math.max(0, target.greater - (have.greater || 0)),
      superior: Math.max(0, target.superior - (have.superior || 0))
    };
    if (missing.lesser > 0 || missing.greater > 0 || missing.superior > 0) {
      potionDeficits.push({ keep, have, target, missing });
    }
  }

  const checks = [
    {
      id: "summon_rush",
      label: "Summon Rush Bank",
      current: srPoints,
      min: floors.summon_rush_min,
      comfort: floors.summon_rush_epic_stretch,
      unit: "pts",
      delta: srPoints - floors.summon_rush_min,
      passed: srPoints >= floors.summon_rush_min,
      comfortable: srPoints >= floors.summon_rush_epic_stretch,
      detail: `${account.shards_sacred} Sacreds (${sacredOnlySr} pts) + ${account.shards_primal || 0} Primals + ${account.shards_void} Voids + ${account.shards_ancient} Ancients + ${account.shards_mystery} Mysteries`
    },
    {
      id: "sacreds_core",
      label: "Sacred Shards (Core SR)",
      current: account.shards_sacred || 0,
      min: 6,
      comfort: 8,
      unit: "Sacreds",
      delta: (account.shards_sacred || 0) - 6,
      passed: (account.shards_sacred || 0) >= 6,
      comfortable: (account.shards_sacred || 0) >= 8,
      detail: "6–7 Sacreds clears standard 3,000–3,500 pt Summon Rush cleanly without draining Voids/Mysteries."
    },
    {
      id: "champ_chase",
      label: "Champion Chase Bank (2x + Portal)",
      current: ccTotal2x,
      min: floors.champ_chase_min,
      comfort: 3800,
      unit: "pts",
      delta: ccTotal2x - floors.champ_chase_min,
      passed: ccTotal2x >= floors.champ_chase_min,
      comfortable: ccTotal2x >= 3800,
      detail: `Portal Bank: ${portalCcPoints} guaranteed pts + ${ccShardEv2x} EV (2x) / ${ccShardEv1x} EV (1x) from Ancients/Voids/Mysteries`
    },
    {
      id: "silver",
      label: "Liquid Silver",
      current: account.silver_m || 0,
      min: floors.silver_min_m,
      comfort: floors.silver_comfort_m,
      unit: "M",
      delta: Number(((account.silver_m || 0) - floors.silver_min_m).toFixed(1)),
      passed: (account.silver_m || 0) >= floors.silver_min_m,
      comfortable: (account.silver_m || 0) >= floors.silver_comfort_m,
      detail: "3x Gear Enhancement (4,775 pts each) costs 30–45M net with +4/+8 junk cleansing."
    },
    {
      id: "gems",
      label: "Liquid Gems (Energy Bank)",
      current: account.gems || 0,
      min: floors.gems_min,
      comfort: floors.gems_comfort,
      unit: "Gems",
      delta: (account.gems || 0) - floors.gems_min,
      passed: (account.gems || 0) >= floors.gems_min,
      comfortable: (account.gems || 0) >= floors.gems_comfort,
      detail: `+ ${account.inbox_refills || 0} Inbox Refills (${(account.inbox_refills || 0) * (account.energy_cap || 130)} E banked).`
    },
    {
      id: "mysteries",
      label: "Mystery Shard Flex Reserve",
      current: account.shards_mystery || 0,
      min: floors.mysteries_min,
      comfort: floors.mysteries_comfort,
      unit: "Shards",
      delta: (account.shards_mystery || 0) - floors.mysteries_min,
      passed: (account.shards_mystery || 0) >= floors.mysteries_min,
      comfortable: (account.shards_mystery || 0) >= floors.mysteries_comfort,
      detail: "1,000 Mysteries = 1,000 SR pts (2 Sacreds) + food fuel."
    },
    {
      id: "stage20",
      label: "Stage 20 Normal Dungeons",
      current: stage20Count,
      min: 4,
      comfort: 4,
      unit: "/ 4",
      delta: stage20Count - 4,
      passed: stage20Count >= 4,
      comfortable: stage20Count >= 4,
      detail: "Stage 20 peaks Dungeon Tourney (1.113 PPE) & ties Stage 16 on Gear Hunters (0.76 PPE) — prefer Stage 20 over Hard 3 / FK 21 in Rebuild Mode."
    },
    ...(account.potions_synced_live || account.manual_bank_verified?.potions ? [{
      id: "potions_and_craft",
      label: "Traditional Fusion Potions + 2.2M Craft Fee",
      current: 5 - potionDeficits.length,
      min: 5,
      comfort: 5,
      unit: "/ 5 keeps",
      delta: -potionDeficits.length,
      passed: potionDeficits.length === 0,
      comfortable: potionDeficits.length === 0,
      detail: potionDeficits.length === 0
        ? "All 5 Potion Keeps at fusion buffer (+ reserve ~2.2M silver for fusion crafting fees)."
        : `Short in: ${potionDeficits.map(d => d.keep.charAt(0).toUpperCase() + d.keep.slice(1)).join(", ")} Keep(s). Traditional fusions also cost ~2.2M silver in crafting fees.`
    }] : [])
  ];

  const failedChecks = checks.filter(c => !c.passed);
  const coreReady =
    checks.find(c => c.id === "summon_rush").passed &&
    checks.find(c => c.id === "silver").passed &&
    checks.find(c => c.id === "gems").passed &&
    checks.find(c => c.id === "stage20").passed;

  const hoardLock = failedChecks.length > 0;
  let verdict = "FUSION READY (GO)";
  let verdictClass = "pass";
  if (!coreReady) {
    verdict = "REBUILD MODE (NO-GO — SKIP FUSION)";
    verdictClass = "fail";
  } else if (failedChecks.length > 0) {
    verdict = "TIGHT / CONDITIONAL GO";
    verdictClass = "warn";
  }

  return {
    srPoints,
    sacredOnlySr,
    portalCcPoints,
    ccShardEv2x,
    ccShardEv1x,
    ccTotal2x,
    checks,
    failedChecks,
    potionDeficits,
    hoardLock,
    coreReady,
    verdict,
    verdictClass
  };
}

export function detectEventOverlaps(events, now) {
  const nowMs = now.getTime();
  const in48hMs = nowMs + 48 * 3600 * 1000;

  const active = [];
  const upcoming48h = [];
  const future = [];

  for (const ev of events || []) {
    const startMs = new Date(ev.start_utc).getTime();
    const endMs = new Date(ev.end_utc).getTime();
    if (isNaN(startMs) || isNaN(endMs)) continue;
    const enriched = {
      ...ev,
      startMs,
      endMs,
      msLeft: endMs - nowMs,
      msUntilStart: startMs - nowMs
    };
    if (nowMs >= startMs && nowMs <= endMs) {
      active.push(enriched);
    } else if (startMs > nowMs && startMs <= in48hMs) {
      upcoming48h.push(enriched);
    } else if (startMs > in48hMs) {
      future.push(enriched);
    }
  }

  const recommendations = [];
  const activeDt = active.filter(e => e.category === "DT_TOURNEY");
  const activeGh = active.filter(e => e.category === "GEAR_HUNTERS");
  const upcomingGh = upcoming48h.filter(e => e.category === "GEAR_HUNTERS");
  const activeCt = active.filter(e => e.category === "CHAMP_TRAIN");
  const activeGe = active.filter(e => e.category === "GEAR_ENHANCE");
  const activeCc = active.filter(e => e.category === "CHAMP_CHASE");
  const upcomingCc = upcoming48h.filter(e => e.category === "CHAMP_CHASE");
  const activeCvcPr = active.filter(e => e.category === "CVC_PR");
  const upcomingCvcPr = upcoming48h.filter(e => e.category === "CVC_PR");

  // 1. Dungeon Tourney + Gear Hunters overlap or HOLD check
  for (const dt of activeDt) {
    const overlappingGh = activeGh.find(gh => gh.endMs > nowMs);
    if (overlappingGh) {
      const remDt = Math.max(0, (dt.target_pts || 2250) - (dt.current_pts || 0));
      const remGh = Math.max(0, (overlappingGh.target_pts || 3700) - (overlappingGh.current_pts || 0));
      const s20EnergyDt = Math.ceil(remDt / 1.113);
      const s20RunsDt = Math.ceil(s20EnergyDt / 16);
      recommendations.push({
        type: "DOUBLE_DIP_LIVE",
        severity: "pass",
        title: `DOUBLE-DIP ACTIVE: ${dt.name} + ${overlappingGh.name}`,
        detail: `Farm Normal Stage 20 now (1.113 DT PPE & 0.76 GH PPE). Remaining DT target (${remDt} pts) = ~${s20EnergyDt.toLocaleString()} E (${s20RunsDt} runs), also crediting ~${Math.round(s20EnergyDt * 0.76).toLocaleString()} GH pts (GH rem: ${remGh}).`
      });
    } else {
      const soonGh = upcomingGh.find(gh => gh.startMs < dt.endMs);
      if (soonGh) {
        recommendations.push({
          type: "HOLD_FOR_OVERLAP",
          severity: "warn",
          title: `HOLD DUNGEON RUNS: Wait for ${soonGh.name}`,
          detail: `${dt.name} is live, but ${soonGh.name} opens in ${formatDuration(soonGh.msUntilStart)} before the tournament ends. Waiting saves ~2,022 Energy (~622 Gems)!`
        });
      }
    }
  }

  // 2. Active CT + GE zero-penalty window
  if (activeCt.length > 0 || activeGe.length > 0) {
    const titles = [...activeCt, ...activeGe].map(e => `${e.name} (ends in ${formatDuration(e.msLeft)})`);
    recommendations.push({
      type: "ZERO_PENALTY_WINDOW",
      severity: "info",
      title: "Zero-Penalty Progression Window Active",
      detail: `${titles.join(" • ")}. Any approved progression rank-up or gear roll executed before close avoids the 30% off-event opportunity-cost penalty and picks up free early milestones.`
    });
  }

  // 3. Champ Chase + Champ Training overlap
  if (activeCt.length > 0 && activeCc.length > 0) {
    recommendations.push({
      type: "TRIPLE_DIP_CC_CT",
      severity: "pass",
      title: "Fuse Epics & Claim Portal Champs NOW",
      detail: "Champion Chase + Champion Training overlap is active — fusing Epics / claiming Portal champs grants Chase points and leveling them grants Training points."
    });
  } else if (activeCt.length > 0 && upcomingCc.length > 0) {
    recommendations.push({
      type: "HOLD_FUSES",
      severity: "warn",
      title: `HOLD Epic Fuses for ${upcomingCc[0].name}`,
      detail: `Champion Chase opens in ${formatDuration(upcomingCc[0].msUntilStart)}. Hold Broadmaw/Relickeeper/fusion Epic fuses until Chase starts for 250–350 free pts each.`
    });
  }

  // 4. PR CvC upcoming hold
  if (upcomingCvcPr.length > 0 && activeCvcPr.length === 0) {
    recommendations.push({
      type: "HOLD_FOR_PR_CVC",
      severity: "warn",
      title: `HOLD Books, Glyphs, Forge & Relic Crafts for ${upcomingCvcPr[0].name}`,
      detail: `Personal Rewards CvC begins in ${formatDuration(upcomingCvcPr[0].msUntilStart)}. Save Legendary Tomes (3,000 pts), Epic Tomes (1,000 pts), Glyphs, and Forge crafts.`
    });
  }

  return {
    active,
    upcoming48h,
    future,
    hasActiveCT: activeCt.length > 0,
    hasActiveGE: activeGe.length > 0,
    hasActiveFusion: active.some(e => e.category === "FUSION"),
    hasActiveCvcPr: activeCvcPr.length > 0,
    recommendations
  };
}

export function computeLiveEnergy(account, now) {
  const cap = Number(account.energy_cap || 130);
  const base = Number(account.energy_curr || 0);
  const snapMs = account.snapshot_utc ? new Date(account.snapshot_utc).getTime() : NaN;
  const elapsedMin = !isNaN(snapMs) ? Math.max(0, (now.getTime() - snapMs) / 60000) : 0;

  // Raid regenerates 1 Energy every 3 minutes (20 E/hr) ONLY while below cap
  let liveEnergy = base;
  let gained = 0;
  if (base < cap && elapsedMin > 0) {
    gained = Math.floor(elapsedMin / 3);
    liveEnergy = Math.min(cap, base + gained);
    gained = liveEnergy - base;
  }

  const isOvercapped = liveEnergy >= cap;
  const energyToCap = Math.max(0, cap - liveEnergy);
  const minutesToCap = energyToCap * 3; // 3 min per energy

  return {
    base,
    cap,
    liveEnergy,
    gained,
    isOvercapped,
    minutesToCap,
    timeToCapText: isOvercapped ? "CAPPED NOW" : formatDuration(minutesToCap * 60000)
  };
}

export function applyAutomaticRollovers(db, now) {
  let mutated = false;
  const acc = db.account_snapshot;
  const todayUtc = now.toISOString().slice(0, 10);

  // 1. Daily 00:00 UTC rollover -> refill DT Gold/Silver Keys to 10/10 & reset daily task state
  if (acc.last_rollover_date_utc && acc.last_rollover_date_utc < todayUtc) {
    acc.dt_gold_keys_today = 10;
    acc.dt_silver_keys_today = 10;
    acc.last_rollover_date_utc = todayUtc;
    db.daily_task_state = {
      date_utc: todayUtc,
      completed_ids: [],
      blocked_ids: [],
      rerolled_ids: [],
      adv_quest_reroll_used: false
    };
    mutated = true;
  } else if (!acc.last_rollover_date_utc) {
    acc.last_rollover_date_utc = todayUtc;
  }

  // 2. Weekly Hydra Reset (Wednesday 13:00 UTC)
  const lastWedReset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 13, 0, 0));
  const daysSinceWed = (now.getUTCDay() - 3 + 7) % 7;
  lastWedReset.setUTCDate(lastWedReset.getUTCDate() - daysSinceWed);
  if (lastWedReset.getTime() > now.getTime()) lastWedReset.setUTCDate(lastWedReset.getUTCDate() - 7);
  const wedKey = lastWedReset.toISOString().slice(0, 10);
  if (acc.last_hydra_rollover_utc && acc.last_hydra_rollover_utc < wedKey) {
    acc.hydra_keys_remaining = 3;
    acc.last_hydra_rollover_utc = wedKey;
    mutated = true;
  } else if (!acc.last_hydra_rollover_utc) {
    acc.last_hydra_rollover_utc = wedKey;
  }

  // 3. Weekly Chimera Reopen (Friday 11:30 UTC)
  const lastFriOpen = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 11, 30, 0));
  const daysSinceFri = (now.getUTCDay() - 5 + 7) % 7;
  lastFriOpen.setUTCDate(lastFriOpen.getUTCDate() - daysSinceFri);
  if (lastFriOpen.getTime() > now.getTime()) lastFriOpen.setUTCDate(lastFriOpen.getUTCDate() - 7);
  const friKey = lastFriOpen.toISOString().slice(0, 10);
  if (acc.last_chimera_rollover_utc && acc.last_chimera_rollover_utc < friKey) {
    acc.chimera_keys_remaining = 2;
    acc.last_chimera_rollover_utc = friKey;
    mutated = true;
  } else if (!acc.last_chimera_rollover_utc) {
    acc.last_chimera_rollover_utc = friKey;
  }

  return mutated;
}

export function computeEnergyWaterfall(account, utcState, mode, overlapState, roster, now = new Date()) {
  const live = computeLiveEnergy(account, now);
  const cap = live.cap;
  const curr = live.liveEnergy;
  const isOvercapped = live.isOvercapped;
  const hoursToSleep = 8; // Standard 8-hour horizon before capping
  const projectedRegen = Math.min(cap, hoursToSleep * 20);
  const expiringEnergy = Math.max(0, curr + projectedRegen - cap);

  const minoQueue = (roster || []).filter(c =>
    c.rank >= 6 && !c.masteries_done || (c.role_tags || []).includes("minotaur_queue")
  );

  const potionsEntered = Boolean(account.potions_synced_live || account.manual_bank_verified?.potions);
  const voidPotion = account.potions?.void || { lesser: 0, greater: 0, superior: 0 };
  const voidDeficit = potionsEntered && (
    voidPotion.lesser < POTION_TARGETS.void.lesser ||
    voidPotion.greater < POTION_TARGETS.void.greater ||
    voidPotion.superior < POTION_TARGETS.void.superior
  );

  const todayKeepKey = utcState.todayAffinity.affinity.toLowerCase();
  const todayKeepHave = account.potions?.[todayKeepKey] || { lesser: 0, greater: 0, superior: 0 };
  const todayKeepTarget = POTION_TARGETS[todayKeepKey] || { lesser: 160, greater: 144, superior: 24 };
  const todayKeepDeficit = potionsEntered && (
    todayKeepHave.lesser < todayKeepTarget.lesser ||
    todayKeepHave.greater < todayKeepTarget.greater ||
    todayKeepHave.superior < todayKeepTarget.superior
  );

  const waterfall = [
    {
      priority: 1,
      title: "Sunday Void Iron Twins (6 Free Keys)",
      activeToday: utcState.isSundayVoid,
      status: utcState.isSundayVoid ? "DO TODAY (2x REWARDS)" : "Inactive (Sunday Only)",
      energyCost: utcState.isSundayVoid ? "120 E (6 keys)" : "0 E",
      reason: "Double/boosted Soul Coins & Essence occur ONLY on Sundays UTC. Skip 150-gem refill unless Gems > 2,000."
    },
    {
      priority: 2,
      title: "Minotaur Stage 15 (Masteries + Passive XP + ~1M Silver)",
      activeToday: minoQueue.length > 0,
      status: minoQueue.length > 0 ? `PRIMARY SINK (${minoQueue.length} champs queued)` : "Queue Clear",
      energyCost: "All leftover natural regen (<130 cap)",
      reason: minoQueue.length > 0
        ? `Zero-conflict farm (never has events/tournaments). Next up: ${minoQueue.slice(0, 3).map(c => c.name).join(", ")}. Completes 1 champ every ~3 days for 0 Gems.`
        : "All priority 6★ champions have masteries — flow down to Priority 3."
    },
    {
      priority: 3,
      title: `Potion Keep Buffer (${utcState.todayAffinity.keepOpen})`,
      activeToday: todayKeepDeficit,
      status: !potionsEntered
        ? "ENTER COUNTS IN BANK TAB"
        : (todayKeepDeficit ? (utcState.isSundayVoid ? "URGENT — VOID KEEP ONLY OPENS SUNDAY" : "Top-Off Needed") : "Buffer Full"),
      energyCost: todayKeepDeficit ? "Until target met" : "0 E",
      reason: !potionsEntered
        ? `Potions aren't synced by RSLTools/Gestal yet — open the Resource Bank tab to enter your real ${utcState.todayAffinity.affinity} & Arcane potion counts so this tracks accurately.`
        : (todayKeepDeficit
            ? `${utcState.todayAffinity.affinity} Keep: ${todayKeepHave.lesser}/${todayKeepTarget.lesser} Lesser, ${todayKeepHave.greater}/${todayKeepTarget.greater} Greater, ${todayKeepHave.superior}/${todayKeepTarget.superior} Superior.`
            : `${utcState.todayAffinity.affinity} potion buffer is fusion-ready.`)
    },
    {
      priority: 4,
      title: "Brutal 12-3 Food Pre-Leveling (HOLD Rank-Ups & Brews!)",
      activeToday: true,
      status: overlapState.hasActiveCT ? "LIVE CT — Freebie Rank-Ups OK" : "Pre-Level Only (HOLD 4★/5★/6★ Ranks)",
      energyCost: "Surplus natural energy",
      reason: "Level 2★->20 & 3★->30 and keep all 5 Sparring Pit slots loaded with 4★ food. Hold rank-ups & brews for Champion Training / CvC."
    },
    {
      priority: 5,
      title: (account.silver_m || 0) < 25 ? "Spider 20 (Silver Recovery — Below 25M Floor)" : "Dragon 20 / Sand Devil / Progression Dungeon",
      activeToday: minoQueue.length === 0 && !todayKeepDeficit,
      status: (account.silver_m || 0) < 25 ? "Silver Rebuild" : "Fallback Sink",
      energyCost: "Only if Priorities 1–4 satisfied",
      reason: "Spider 20 Super Raids average ~100k silver / 32 E (~3,125 silver/E). Never crack Inbox refills or Gems off-season."
    }
  ];

  const topActiveStep = waterfall.find(w => w.activeToday) || waterfall[3];
  const stageMeta = (() => {
    if (topActiveStep.priority === 1) return { stage: "Void Iron Twins 15", cost: 20, maxRuns: 6, note: "6 free keys today (2× Sunday rewards)" };
    if (topActiveStep.priority === 2) return { stage: `Minotaur 15 (${minoQueue[0]?.name || "Queue"})`, cost: 14, maxRuns: 999, note: "Auto-stop when scrolls max" };
    if (topActiveStep.priority === 3) return { stage: `${utcState.todayAffinity.affinity} Potion Keep 20`, cost: 16, maxRuns: 999, note: "Stop once potion buffer target is met" };
    if (topActiveStep.priority === 4) return { stage: "Brutal 12-3 (Food Prep)", cost: 8, maxRuns: 999, note: "2× XP • pre-level 2★/3★ food, hold rank-ups" };
    return { stage: (account.silver_m || 0) < 25 ? "Spider 20" : "Dragon 20", cost: 16, maxRuns: 999, note: "Super Raids = 32 E/run" };
  })();

  const runsNow = Math.min(stageMeta.maxRuns, Math.floor(curr / stageMeta.cost));
  const energyUsedNow = runsNow * stageMeta.cost;
  const leftoverNow = Math.max(0, curr - energyUsedNow);
  const fullBarRuns = Math.min(stageMeta.maxRuns, Math.floor(cap / stageMeta.cost));
  const nearCapThreshold = Math.max(1, cap - 14);
  const isNearCap = curr >= nearCapThreshold;

  const rslRunPlan = {
    priority: topActiveStep.priority,
    stage: stageMeta.stage,
    costPerRun: stageMeta.cost,
    runsNow,
    energyUsedNow,
    leftoverNow,
    fullBarRuns,
    nearCapThreshold,
    isNearCap,
    summaryText: runsNow > 0
      ? `Set RSLTools to ${runsNow}× ${stageMeta.stage} (${energyUsedNow} E, leaves ${leftoverNow} E)`
      : `Low energy (${curr}/${cap} E) — wait for ${stageMeta.cost - curr} E (${(stageMeta.cost - curr) * 3}m) for next ${stageMeta.stage} run (full bar = ${fullBarRuns}×)`,
    shortHudText: runsNow > 0
      ? `RSLTools: ${runsNow}× ${stageMeta.stage} (${energyUsedNow}E)`
      : `Next run in ${(stageMeta.cost - curr) * 3}m (full bar: ${fullBarRuns}× ${stageMeta.stage})`,
    note: stageMeta.note
  };

  return {
    curr,
    base: live.base,
    gainedSinceSnapshot: live.gained,
    cap,
    isOvercapped,
    isNearCap,
    nearCapThreshold,
    minutesToCap: live.minutesToCap,
    timeToCapText: live.timeToCapText,
    expiringEnergy,
    overcapLossGemsPerDay: Math.round((480 * GEM_EQ.GEMS_PER_ENERGY)),
    voidDeficit,
    minoQueue,
    waterfall,
    rslRunPlan
  };
}

export function parseChampionStats(notes) {
  const txt = String(notes || "");
  const get = (label) => {
    const m = txt.match(new RegExp(`\\b${label}\\s+(\\d+(?:\\.\\d+)?)`, "i"));
    return m ? Number(m[1]) : null;
  };
  return {
    spd: get("SPD"),
    hp: get("HP"),
    def: get("DEF"),
    res: get("RES"),
    acc: get("ACC")
  };
}

function champMatchesRoomFilter(champ, filter) {
  if (!filter) return false;
  const tagsLower = (champ.role_tags || []).map(t => String(t).toLowerCase());
  if (filter.rarity && String(champ.rarity || "").toLowerCase() !== filter.rarity.toLowerCase()) return false;
  if (filter.affinity && String(champ.affinity || "").toLowerCase() !== filter.affinity.toLowerCase()) return false;
  if (filter.type && !tagsLower.includes(filter.type.toLowerCase())) return false;
  if (filter.faction && !tagsLower.includes(filter.faction.toLowerCase())) return false;
  return true;
}

function computeRoomEligibility(room, roster, isHard) {
  if (!room.filter) {
    return { supported: false, countTotal: 0, count60: 0, status: "UNKNOWN", badgeClass: "muted", badgeText: "Manual", champions: [] };
  }
  const matches = (roster || [])
    .filter(c => champMatchesRoomFilter(c, room.filter))
    .sort((a, b) => (b.rank || 0) - (a.rank || 0) || (b.level || 0) - (a.level || 0) || (Number(b.masteries_done) - Number(a.masteries_done)));

  const countTotal = matches.length;
  const count60 = matches.filter(c => (c.rank || 0) >= 6).length;

  let status = "BLOCKED";
  let badgeClass = "fail";
  let badgeText = `${countTotal}/5 BLOCKED`;
  if (isHard) {
    if (countTotal >= 5 && count60 >= 4) {
      status = "READY";
      badgeClass = "pass";
      badgeText = `${countTotal}/5 READY (${count60}×6★)`;
    } else if (countTotal >= 5) {
      status = "THIN";
      badgeClass = "warn";
      badgeText = `${countTotal}/5 (${count60}×6★)`;
    } else if (countTotal >= 2) {
      status = "PARTIAL";
      badgeClass = "warn";
      badgeText = `${countTotal}/5 PARTIAL`;
    }
  } else {
    if (countTotal >= 5) {
      status = "READY";
      badgeClass = "pass";
      badgeText = `${countTotal}/5 READY`;
    } else if (countTotal >= 2) {
      status = "PARTIAL";
      badgeClass = "warn";
      badgeText = `${countTotal}/5 PARTIAL`;
    }
  }

  return {
    supported: true,
    countTotal,
    count60,
    status,
    badgeClass,
    badgeText,
    champions: matches.slice(0, 8).map(c => ({
      name: c.name,
      rank: c.rank || 5,
      level: c.level || 50,
      masteries_done: Boolean(c.masteries_done),
      affinity: c.affinity || ""
    }))
  };
}

export function computeDoomTowerSummary(account, roster = []) {
  const rot = account.dt_rotation || 1;
  const rotDef = DT_SECRET_ROOMS[rot] || DT_SECRET_ROOMS[1];
  const normFloor = Number(account.dt_norm_floor ?? 0);
  const hardFloor = Number(account.dt_hard_floor ?? 0);
  const srState = account.doom_tower_secret_rooms || { normal_cleared: [], hard_cleared: [] };
  const normClearedSet = new Set(srState.normal_cleared || []);
  const hardClearedSet = new Set(srState.hard_cleared || []);

  const normalRooms = rotDef.normal.map(r => ({
    ...r,
    unlocked: normFloor >= r.unlockFloor,
    cleared: normClearedSet.has(r.id),
    eligibility: computeRoomEligibility(r, roster, false)
  }));
  const hardRooms = rotDef.hard.map(r => ({
    ...r,
    unlocked: hardFloor >= r.unlockFloor,
    cleared: hardClearedSet.has(r.id),
    eligibility: computeRoomEligibility(r, roster, true)
  }));

  const normUnlocked = normalRooms.filter(r => r.unlocked).length;
  const normCleared = normalRooms.filter(r => r.cleared).length;
  const normRemainingUnlocked = normalRooms.filter(r => r.unlocked && !r.cleared).length;
  const normReadyNow = normalRooms.filter(r => r.unlocked && !r.cleared && r.eligibility.status === "READY").length;

  const hardUnlocked = hardRooms.filter(r => r.unlocked).length;
  const hardCleared = hardRooms.filter(r => r.cleared).length;
  const hardRemainingUnlocked = hardRooms.filter(r => r.unlocked && !r.cleared).length;
  const hardReadyNow = hardRooms.filter(r => r.unlocked && !r.cleared && (r.eligibility.status === "READY" || r.eligibility.status === "THIN")).length;

  return {
    rotation: rot,
    rotationName: rotDef.name,
    normFloor,
    hardFloor,
    normComplete: normFloor >= 120,
    normalRooms,
    hardRooms,
    normUnlocked,
    normCleared,
    normRemainingUnlocked,
    normReadyNow,
    normFragsThisCycle: normCleared * 3,
    hardUnlocked,
    hardCleared,
    hardRemainingUnlocked,
    hardReadyNow,
    hardFragsThisCycle: hardCleared * 3,
    totalRemainingUnlocked: normRemainingUnlocked + hardRemainingUnlocked,
    normalFragChamp: srState.normal_frag_champ || "Normal Secret Room Epic",
    normalFrags: Number(srState.normal_frags || 0),
    hardFragChamp: srState.hard_frag_champ || "Hard Secret Room Legendary",
    hardFrags: Number(srState.hard_frags || 0)
  };
}

export function buildBorgothRecommendations(roster = [], liveAssets = null, blocker = null) {
  const assets = liveAssets || { bloodshield_pieces: 0, has_golden_elixir: false, lifedrain_relics: [] };
  const lifedrainEntries = (assets.lifedrain_relics || []).map(s => String(s));

  // Detect champion name currently holding a Lifedrain relic (e.g. "Thunderbolt Spear on Thor Faehammer")
  const lifedrainCarrierMap = new Map();
  for (const entry of lifedrainEntries) {
    const m = entry.match(/\bon\s+(.+)$/i);
    if (m) lifedrainCarrierMap.set(m[1].trim().toLowerCase(), entry);
  }

  const enriched = (roster || []).map(c => {
    const key = String(c.name || "").trim().toLowerCase();
    const known = BORGOTH_CHAMPS[key] || null;
    const stats = parseChampionStats(c.notes);
    const lifedrainRelic = lifedrainCarrierMap.get(key) || null;
    const roles = new Set(known ? known.roles : []);
    if (lifedrainRelic) roles.add("destroy_hp");
    if (c.has_bloodshield) roles.add("bloodshield_holder");
    if ((stats.res || 0) >= 270) roles.add("res_anchor");
    if ((stats.hp || 0) >= 60000 && (c.rank || 0) >= 6) roles.add("tank_anchor");

    const affinityVsForce =
      c.affinity === "Spirit" ? "STRONG" :
      c.affinity === "Magic" ? "WEAK" :
      "NEUTRAL";

    return {
      ...c,
      stats,
      roles: [...roles],
      kit: known ? known.kit : (lifedrainRelic ? `Equipped with ${lifedrainRelic} (destroys Boss MAX HP)` : "Synced roster candidate"),
      priority: (known ? known.priority : 50) + ((c.rank || 0) >= 6 ? 20 : 0) + (c.masteries_done ? 8 : 0) + (affinityVsForce === "STRONG" ? 6 : 0) + (lifedrainRelic ? 14 : 0),
      lifedrainRelic,
      affinityVsForce
    };
  });

  const pickBest = (role, excludeNames = new Set(), prefer60 = true) => {
    const candidates = enriched
      .filter(c => c.roles.includes(role) && !excludeNames.has(c.name.toLowerCase()))
      .sort((a, b) => {
        if (prefer60 && ((b.rank || 0) >= 6) !== ((a.rank || 0) >= 6)) return (b.rank || 0) - (a.rank || 0);
        return b.priority - a.priority;
      });
    return candidates[0] || null;
  };

  const evaluateMember = (c, roleLabel, relicTip = "", useResAura = false) => {
    const spdTarget = 210;
    const resTarget = useResAura ? 245 : 300;
    const accTarget = 250;
    const needsAcc = c.roles.some(r => ["dr_bypass", "tm_control", "debuff"].includes(r));
    const gaps = [];
    if (c.stats.spd !== null) {
      if (c.stats.spd >= spdTarget) gaps.push({ label: `SPD ${c.stats.spd}`, ok: true });
      else gaps.push({ label: `SPD ${c.stats.spd} (need ${spdTarget}+)`, ok: false });
    }
    if (needsAcc && c.stats.acc !== null) {
      if (c.stats.acc >= accTarget) gaps.push({ label: `ACC ${c.stats.acc}`, ok: true });
      else gaps.push({ label: `ACC ${c.stats.acc} (need ${accTarget}+)`, ok: false });
    }
    if (c.stats.res !== null && (c.roles.includes("res_anchor") || c.roles.includes("sustain") || c.roles.includes("tank_anchor") || c.roles.includes("shielder"))) {
      if (c.stats.res >= resTarget) gaps.push({ label: `RES ${c.stats.res}`, ok: true });
      else gaps.push({ label: `RES ${c.stats.res} (target ${resTarget}+)`, ok: false });
    }
    if (c.has_bloodshield) gaps.unshift({ label: "Bloodshield", ok: true });
    if (c.lifedrainRelic) gaps.unshift({ label: "Lifedrain", ok: true });
    if (!c.masteries_done) gaps.push({ label: "Needs Mino 15", ok: false });
    if ((c.rank || 0) < 6) gaps.push({ label: `${c.rank}★ Lvl ${c.level}`, ok: false });

    return {
      name: c.name,
      rank: c.rank,
      level: c.level,
      affinity: c.affinity,
      affinityVsForce: c.affinityVsForce,
      roleLabel,
      kit: c.kit,
      stats: c.stats,
      has_bloodshield: Boolean(c.has_bloodshield),
      masteries_done: Boolean(c.masteries_done),
      relicTip,
      gaps
    };
  };

  const blueprints = [];

  // BLUEPRINT 1: Zero-Silver Shield + Buff-Extend + DR-Bypass Squad
  {
    const used = new Set();
    const members = [];
    const lead = pickBest("speed_lead", used, true) || pickBest("tm_control", used, true);
    if (lead) { used.add(lead.name.toLowerCase()); members.push(evaluateMember(lead, "Lead / TM Control", "Fastest turn 1 — boosts shielder before Boss acts")); }
    const shielder = pickBest("shielder", used, true);
    if (shielder) { used.add(shielder.name.toLowerCase()); members.push(evaluateMember(shielder, "Core AoE Shielder", assets.bloodshield_pieces > 0 ? "Equip Bloodshield piece (if faction matches) or Shield/Immortal gear" : "Tune to act right after Lead (210+ SPD)")); }
    const extender = pickBest("buff_extender", used, true);
    if (extender) { used.add(extender.name.toLowerCase()); members.push(evaluateMember(extender, "Shield Extender + Heal", "Extends AoE Shield for 100% uptime so Boss never counter-provokes")); }
    const drBypass = pickBest("dr_bypass", used, true);
    if (drBypass) { used.add(drBypass.name.toLowerCase()); members.push(evaluateMember(drBypass, "Burn / Poison Carry", "Bypasses Borgoth's 90% direct-damage reduction")); }
    const fifth = pickBest("destroy_hp", used, true) || pickBest("dr_bypass", used, true) || pickBest("revive", used, true) || pickBest("tank_anchor", used, true);
    if (fifth) {
      used.add(fifth.name.toLowerCase());
      const tip = fifth.lifedrainRelic
        ? `Keep ${fifth.lifedrainRelic} equipped — strips 30% Boss MAX HP with 0 Destroy gear!`
        : "Secondary DR-bypass / sustain slot";
      members.push(evaluateMember(fifth, fifth.lifedrainRelic ? "Lifedrain MAX HP Stripper" : "Flex Damage / Revive", tip));
    }

    if (members.length >= 3) {
      // Live Speed-Gap Detector: check if fast champs or shielder outrun Shield Extender (e.g. Demytha 138 vs MM 214 / Deacon 247)
      const speedGapWarnings = [];
      const spdList = members.filter(m => m.stats && m.stats.spd !== null);
      const fastest = spdList.length ? spdList.reduce((a, b) => (b.stats.spd > a.stats.spd ? b : a)) : null;
      const shM = members.find(m => m.roleLabel.includes("Shielder"));
      const exM = members.find(m => m.roleLabel.includes("Extender"));
      if (exM && exM.stats?.spd !== null && fastest && fastest.stats.spd - exM.stats.spd >= 30) {
        speedGapWarnings.push(
          `SPEED GAP DETECTED: ${fastest.name} (${fastest.stats.spd} SPD)${shM && shM.stats?.spd ? ` & ${shM.name} (${shM.stats.spd} SPD)` : ""} outrun Shield Extender ${exM.name} (${exM.stats.spd} SPD) by +${fastest.stats.spd - exM.stats.spd} SPD! Faster champs drop their shield early and trigger Borgoth's Provoke counterattack — bring ${exM.name} within ~10–15 SPD of ${shM ? shM.name : "your shielder"} or use Bloodshield.`
        );
      }
      if (shM && shM.stats?.spd !== null && fastest && fastest.name !== shM.name && fastest.stats.spd - shM.stats.spd >= 20 && !fastest.has_bloodshield) {
        speedGapWarnings.push(
          `TURN-ORDER GAP: ${fastest.name} (${fastest.stats.spd} SPD) acts ahead of ${shM.name} (${shM.stats.spd} SPD) without Bloodshield — if ${fastest.name} hits Borgoth before shields go up, Borgoth counter-provokes!`
        );
      }

      blueprints.push({
        id: "shield-dr-bypass",
        title: "Blueprint A: Shield-Lock + DR-Bypass Squad (Best Immediate Tier-0 Clear)",
        badge: speedGapWarnings.length > 0 ? "SPEED GAP FLAGGED" : "RECOMMENDED FIRST",
        badgeClass: speedGapWarnings.length > 0 ? "warn" : "pass",
        costTier: "Tier 0 (0 Silver via Free Gear Removal + Gestal Snapshot)",
        summary: "Keeps an active Shield up across every hit (stopping Borgoth's Provoke counterattacks) while HP Burn / Poisons / Lifedrain shred the boss through his 90% damage reduction.",
        members,
        speedGapWarnings,
        turnPlan: [
          "Save a Gestal account snapshot before swapping any gear.",
          "Speed tune Lead -> AoE Shielder -> Buff Extender so every champion hits Borgoth while shielded (keep Extender within ~15 SPD of Shielder!).",
          "In Team AI Setup, prioritize AoE Shield + Buff Extension on Turn 1 of Boss (Wave 3) and save cooldowns at the end of Wave 2.",
          "If Geomancer is in the squad, place HP Burn right after Boss takes a turn or keep shields topped so passive reflect melts him."
        ]
      });
    }
  }

  // BLUEPRINT 2: Lifedrain Stripper + High-RES Revive Anchor (Handles Buff Strips)
  {
    const used = new Set();
    const members = [];
    const resAura = pickBest("res_aura", used, false);
    const useResAura = Boolean(resAura);
    if (resAura) { used.add(resAura.name.toLowerCase()); members.push(evaluateMember(resAura, "RES Lead (+55 RES Aura)", "Cuts Hard F50 RES requirement from 300 down to 245!", true)); }
    const highRes = pickBest("res_anchor", used, true);
    if (highRes) { used.add(highRes.name.toLowerCase()); members.push(evaluateMember(highRes, "High-RES Anchor", "Already resists Borgoth Provoke & buff strips", useResAura)); }
    const reviver = pickBest("revive", used, true) || pickBest("sustain", used, true);
    if (reviver) { used.add(reviver.name.toLowerCase()); members.push(evaluateMember(reviver, "Tanky Reviver / Healer", assets.has_golden_elixir ? "Strong Golden Elixir candidate if kept alive as last stand" : "Stabilizes after buff strips", useResAura)); }
    const lifedrainHolder = enriched.find(c => c.lifedrainRelic && !used.has(c.name.toLowerCase()));
    if (lifedrainHolder) { used.add(lifedrainHolder.name.toLowerCase()); members.push(evaluateMember(lifedrainHolder, "Lifedrain MAX HP Breaker", `Detected live: ${lifedrainHolder.lifedrainRelic}`, useResAura)); }
    const shielder = pickBest("shielder", used, true);
    if (shielder && members.length < 5) { used.add(shielder.name.toLowerCase()); members.push(evaluateMember(shielder, "AoE Shielder", "Prevents counterattacks during MAX HP strip phase", useResAura)); }
    const drBypass = pickBest("dr_bypass", used, true);
    if (drBypass && members.length < 5) { used.add(drBypass.name.toLowerCase()); members.push(evaluateMember(drBypass, "Burn / Poison Closer", "Finishes boss even if waves drag out", useResAura)); }

    if (members.length >= 3) {
      blueprints.push({
        id: "res-lifedrain-anchor",
        title: "Blueprint B: High-RES Sustain + Lifedrain MAX-HP Breaker",
        badge: lifedrainHolder ? "USES LIVE LIFEDRAIN RELIC" : "HIGH-RES CONTROL",
        badgeClass: "info",
        costTier: "Tier 0 (0 Silver — Free Gear Swap)",
        summary: useResAura
          ? "Uses Rector Drath's +55 RES Aura + your highest-RES supports so Borgoth cannot strip shields or provoke-lock your team while Lifedrain breaks his 30% MAX HP shell."
          : "Stacks high-RES anchors with your Lifedrain relic holder so Borgoth cannot provoke-lock your revivers while his MAX HP shield is broken.",
        members,
        turnPlan: [
          "Give your highest-RES reviver/support ~300+ RES (or 245+ with Rector Drath lead) so they never get Provoked.",
          lifedrainHolder
            ? `Let ${lifedrainHolder.name} (${lifedrainHolder.lifedrainRelic}) chip down 30% Boss MAX HP first — once the purple bar is broken, all direct hits deal 10× damage.`
            : "Move your Lifedrain gemstone onto a multi-hit Lvl 60 carry with Free Relic/Gear swaps if needed.",
          "Even if a 5★ Rector Drath dies in Wave 3, her +55 RES Aura remains active for the entire fight!"
        ]
      });
    }
  }

  // BLUEPRINT 3: Golden Elixir + Bloodshield Anchor / Solo Cheese
  {
    const soloists = enriched
      .filter(c => c.roles.includes("solo_poison") || c.roles.includes("solo_tank"))
      .sort((a, b) => b.priority - a.priority);
    const tankAnchors = enriched
      .filter(c => (c.rank || 0) >= 6 && (c.roles.includes("tank_anchor") || c.roles.includes("res_anchor")))
      .sort((a, b) => ((b.stats.hp || 0) + (b.stats.def || 0) * 8) - ((a.stats.hp || 0) + (a.stats.def || 0) * 8));

    const anchorList = (soloists.length > 0 ? soloists : tankAnchors).slice(0, 3).map(c =>
      evaluateMember(
        c,
        soloists.length > 0 ? "Premier Soloer" : `${c.affinityVsForce === "STRONG" ? "Spirit " : ""}Tank Anchor`,
        assets.has_golden_elixir
          ? "Pair Golden Elixir + Regen/Immortal (+ Bloodshield ring if faction matches)"
          : "Regen + Immortal + Bloodshield Ring",
        false
      )
    );

    blueprints.push({
      id: "golden-elixir-cheese",
      title: "Blueprint C: Golden Elixir + Bloodshield Duo/Solo Cheese (Lowest Gear Friction)",
      badge: assets.has_golden_elixir ? "GOLDEN ELIXIR OWNED" : "RELIC FALLBACK",
      badgeClass: assets.has_golden_elixir ? "gold" : "muted",
      costTier: "Tier 0 (Re-gear 1–2 champs only, 0 Silver)",
      summary: assets.has_golden_elixir
        ? "Your account ALREADY owns Golden Elixir + 1 Bloodshield piece! Slotting Golden Elixir onto a 60k+ HP, 3k+ DEF, 300+ RES Regen/Immortal tank lets them out-heal Borgoth F50 while Poison/Burn/Warmaster finishes the boss."
        : "Put Regeneration + Immortal + Bloodshield on one high-HP/high-RES champion (ideally Spirit affinity) so they cannot be provoke-locked.",
      members: anchorList,
      turnPlan: [
        "Move your owned Golden Elixir onto your tankiest Spirit/High-RES anchor (60k+ HP, 3,000+ DEF, 300+ RES, 210+ SPD) in Regeneration + Immortal gear (Level 12+ pieces only = 0 Silver).",
        "Check which faction your 1 owned Bloodshield accessory belongs to — if it matches a Lvl 60 anchor or poisoner, equip it so Borgoth never counterattacks them.",
        "Pair the Golden Elixir anchor with 1 Poison/Burn/Lifedrain partner (e.g., Fayne, Geomancer, or Thor) — even if the partner dies midway, the anchor finishes off Borgoth safely!"
      ]
    });
  }

  return {
    assets,
    rosterCount: roster.length,
    level60Count: roster.filter(c => (c.rank || 0) >= 6).length,
    blueprints
  };
}

export function evaluateProgressionBlocker(blocker, account, settings, overlapState, now) {
  const cycleEnd = new Date(blocker.cycle_end_utc);
  const nowMs = now.getTime();
  const msLeft = Math.max(0, cycleEnd.getTime() - nowMs);

  // Gold Keys are strictly capped at 10/day and NEVER roll over — unused keys vanish at 00:00 UTC!
  const goldKeysCap = 10;
  const goldKeysToday = Math.min(goldKeysCap, Math.max(0, Number(account.dt_gold_keys_today ?? 10)));
  const silverKeysToday = Math.min(10, Math.max(0, Number(account.dt_silver_keys_today ?? 10)));

  // Count full daily 00:00 UTC resets remaining strictly before cycle_end_utc
  const nextMidnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0));
  const fullDaysAfterToday = Math.max(0, Math.floor((cycleEnd.getTime() - nextMidnight.getTime()) / 86400000));
  const keysAfterToday = fullDaysAfterToday * goldKeysCap; // Future 10/day refills (non-stacking)
  const keysIncludingToday = keysAfterToday + goldKeysToday;

  const floorsRemaining = Math.max(0, (blocker.target_floor || 120) - (blocker.current_floor || 50) + 1);
  const daysNeeded = Math.ceil(floorsRemaining / goldKeysCap);
  const keyBuffer = keysAfterToday - floorsRemaining;
  const spareDaysIncludingToday = Math.floor((keysIncludingToday - floorsRemaining) / goldKeysCap);

  // Compute exact cutoff dates for DT Hard Rotation 1 milestones
  const cutoffs = [
    { floor: 120, reward: "Sacred Shard #2 (F120)", keysNeeded: 71 },
    { floor: 110, reward: "Sacred Shard #1 (F110)", keysNeeded: 61 },
    { floor: 100, reward: "Legendary Tome #2 (F100)", keysNeeded: 51 },
    { floor: 90,  reward: "Void Shard #2 (F90)", keysNeeded: 41 },
    { floor: 80,  reward: "Legendary Tome #1 (F80)", keysNeeded: 31 }
  ].map(m => {
    const neededDays = Math.ceil(m.keysNeeded / 10);
    const cutoffDate = new Date(cycleEnd.getTime() - neededDays * 86400000);
    const reachable = keysIncludingToday >= m.keysNeeded;
    const reachableAfterToday = keysAfterToday >= m.keysNeeded;
    return {
      ...m,
      cutoffUtc: cutoffDate.toISOString().slice(0, 10),
      reachable,
      reachableAfterToday,
      status: reachableAfterToday ? "REACHABLE" : (reachable ? "TODAY ONLY" : "LOCKED OUT")
    };
  });

  // Compute unlocked value based on realistic_reachable_floor
  const reachFloor = blocker.realistic_reachable_floor || 120;
  const milestoneVal = DT_HARD_ROT1_MILESTONES
    .filter(m => m.floor >= (blocker.current_floor || 50) && m.floor <= reachFloor)
    .reduce((acc, m) => acc + m.gemEq, 0);
  const nonBossFloors = Math.max(0, reachFloor - (blocker.current_floor || 50));
  const nonBossBonus = Math.round((nonBossFloors / 70) * 500);
  const singleCycleUnlockedGemEq = milestoneVal + nonBossBonus;
  const annualUnlockedGemEq = singleCycleUnlockedGemEq * (blocker.rotations_per_year || 4);

  // DT Normal fallback value (synced with account.dt_norm_floor)
  const dtNormFloor = account.dt_norm_floor || 0;
  const dtNormComplete = dtNormFloor >= 120 || Boolean(blocker.dt_normal_complete);
  const dtNormRemaining = dtNormComplete ? 0 : Math.max(0, 120 - dtNormFloor);
  const dtNormalFallbackGemEq = dtNormRemaining > 0 ? Math.round((dtNormRemaining / 120) * 1140) : 0;

  // Evaluate Tier 0–5 Escalation Matrix
  const ctLive = overlapState.hasActiveCT;
  const geLive = overlapState.hasActiveGE;
  const floorsCfg = settings.fusion_floors;
  const silverOk = (spendM) => (account.silver_m || 0) - spendM >= floorsCfg.silver_min_m;
  const gemsOk = (spendG) => (account.gems || 0) - spendG >= floorsCfg.gems_min;
  const canStillReachF120 = keysIncludingToday >= floorsRemaining;
  const canReachAfter3d = keysAfterToday - 30 >= floorsRemaining;

  const tiers = [
    {
      id: "TIER_0",
      name: "Tier 0: Permanent Free Gear Removal + Existing 60s + Relics/Bloodshield + Gestal Snapshots",
      directCost: 0,
      forgonePenalty: 0,
      silverSpendM: 0,
      gemSpend: 0,
      floorGatePass: true,
      timeGatePass: true,
      verdict: "ALWAYS PASS",
      verdictClass: "pass",
      note: "0 Silver, 0 Gems, 0 Forgone Points. Execute immediately before spending anything."
    },
    {
      id: "TIER_1",
      name: "Tier 1: Natural Daily Regen Minotaur 15 (~2,050 E over 3d on existing 60)",
      directCost: 0,
      forgonePenalty: 0,
      silverSpendM: 0,
      gemSpend: 0,
      floorGatePass: true,
      timeGatePass: canReachAfter3d,
      verdict: canReachAfter3d ? "PASS" : "PASS (F120 CUTOFF CAVEAT)",
      verdictClass: canReachAfter3d ? "pass" : "warn",
      note: canReachAfter3d
        ? "Zero gem/fusion cost with time to spare."
        : "Zero gem/fusion cost, but 3 days of regen misses F120 Sacred cutoff; use for F50-100 or next rotation."
    },
    {
      id: "TIER_2",
      name: "Tier 2: Targeted Silver Roll (~5M Silver to +12/+16 key Regen/Destroy pieces)",
      directCost: Math.round(5 * GEM_EQ.GEMS_PER_MILLION_SILVER), // 492
      forgonePenalty: geLive ? 0 : Math.round(5 * GEM_EQ.GEMS_PER_MILLION_SILVER * 0.3), // 0 if live GE, else 148
      silverSpendM: 5,
      gemSpend: 0,
      floorGatePass: silverOk(5),
      timeGatePass: canStillReachF120 || reachFloor < 120,
      note: geLive
        ? "Live Gear Enhancement window removes the 148 gem-eq off-event penalty! Double-dip before close."
        : "Off-event: incurs ~148 gem-eq forgone Gear Enhancement penalty."
    },
    {
      id: "TIER_3",
      name: "Tier 3: Emergency Gem Refills for Minotaur 15 (~640 Gems instant scrolls)",
      directCost: 640,
      forgonePenalty: 0,
      silverSpendM: 0,
      gemSpend: 640,
      floorGatePass: gemsOk(640),
      timeGatePass: canStillReachF120,
      note: "Only if Tier 0/2 failed, Warmaster/RES masteries are the sole delta, and Gems remain >= 1,500."
    },
    {
      id: "TIER_4",
      name: "Tier 4: Full 6★ Build (~4,500 E Food/Lvl/Mino + 5M Silver, 0 Books)",
      directCost: 1877,
      forgonePenalty: (ctLive && geLive) ? 0 : (ctLive || geLive ? 280 : 560),
      silverSpendM: 5,
      gemSpend: 900,
      floorGatePass: silverOk(5) && gemsOk(900),
      timeGatePass: canStillReachF120,
      note: (ctLive && geLive)
        ? "Live Champion Training + Gear Enhancement eliminates 560 gem-eq forgone penalty!"
        : "Heavy off-event penalty (~560 gem-eq). Fails unless unlocking F110–120 or multi-rotation clears."
    },
    {
      id: "TIER_5",
      name: "Tier 5: Full 6★ Build + 10 Epic or 5 Legendary Skill Tomes Off-Event",
      directCost: 1877,
      forgonePenalty: 1000,
      silverSpendM: 5,
      gemSpend: 900,
      floorGatePass: silverOk(5) && gemsOk(900),
      timeGatePass: canStillReachF120,
      note: "HOLD BOOKS for Personal Rewards CvC (10k–15k pts) or CT Tournament unless 1 cooldown is the sole F110-120 blocker."
    }
  ].map(t => {
    const effectiveCost = t.directCost + t.forgonePenalty;
    const payback1Rot = effectiveCost === 0 ? Infinity : Number((singleCycleUnlockedGemEq / effectiveCost).toFixed(2));
    const paybackAnnual = effectiveCost === 0 ? Infinity : Number((annualUnlockedGemEq / effectiveCost).toFixed(2));

    let verdict = t.verdict;
    let verdictClass = t.verdictClass;
    if (!verdict) {
      if (!blocker.gates?.gate1_zero_cost_exhausted && t.id !== "TIER_0") {
        verdict = "LOCKED (FINISH TIER 0 FIRST)";
        verdictClass = "warn";
      } else if (!t.floorGatePass) {
        verdict = "FAIL (BREACHES FUSION FLOOR)";
        verdictClass = "fail";
      } else if (!t.timeGatePass) {
        verdict = "FAIL (GOLD KEY CUTOFF MISSED)";
        verdictClass = "fail";
      } else if (t.id === "TIER_5") {
        verdict = payback1Rot >= 1.5 ? "HOLD BOOKS FOR PR CvC" : "FAIL (HOLD BOOKS)";
        verdictClass = "fail";
      } else if (payback1Rot >= 1.5) {
        verdict = "PASS";
        verdictClass = "pass";
      } else if (payback1Rot >= 1.0 && paybackAnnual >= 3.0) {
        verdict = "CONDITIONAL PASS (MULTI-ROT)";
        verdictClass = "warn";
      } else {
        verdict = "FAIL (PAYBACK < 1.5x)";
        verdictClass = "fail";
      }
    }
    return {
      ...t,
      effectiveCost,
      payback1Rot,
      paybackAnnual,
      verdict,
      verdictClass
    };
  });

  // Evaluate Five Gates for selected tier
  const selected = tiers.find(t => t.id === (blocker.selected_tier || "TIER_0")) || tiers[0];
  const fiveGates = [
    {
      gate: 1,
      name: "Zero-Cost Exhaustion Gate",
      passed: selected.id === "TIER_0" || Boolean(blocker.gates?.gate1_zero_cost_exhausted),
      detail: "Free Gear Removal + Gestal Snapshot + Bloodshield / Golden Elixir / Lifedrain + HH Solo check tested first."
    },
    {
      gate: 2,
      name: "Fusion Safety Floor Gate",
      passed: selected.floorGatePass,
      detail: `Post-spend Silver >= ${floorsCfg.silver_min_m}M (curr ${account.silver_m}M) & Gems >= ${floorsCfg.gems_min} (curr ${account.gems}).`
    },
    {
      gate: 3,
      name: "Recurring Unlock Gate",
      passed: Boolean(blocker.is_recurring_faucet),
      detail: "Unlocks recurring monthly/daily economic faucet (UNM CB, DT Hard rotations, Stage 20, Hydra/Chimera)."
    },
    {
      gate: 4,
      name: "Payback Ratio (NPV >= 1.5x) Gate",
      passed: selected.payback1Rot >= 1.5 || (selected.payback1Rot >= 1.0 && selected.paybackAnnual >= 3.0),
      detail: `1-Cycle Payback: ${selected.payback1Rot === Infinity ? "∞" : selected.payback1Rot + "x"} (${singleCycleUnlockedGemEq.toLocaleString()} gem-eq / ${selected.effectiveCost.toLocaleString()} eff cost).`
    },
    {
      gate: 5,
      name: "Time-Window Feasibility Gate",
      passed: selected.timeGatePass,
      detail: `Today: ${goldKeysToday}/10 Gold Keys + ${fullDaysAfterToday} future daily resets (10/day max, no rollover) = ${keysIncludingToday} max climbable floors vs ${floorsRemaining} Hard floors left.`
    }
  ];

  const allGatesPass = fiveGates.every(g => g.passed);

  return {
    msLeft,
    daysLeftText: formatDuration(msLeft),
    goldKeysCap,
    goldKeysToday,
    silverKeysToday,
    fullDaysAfterToday,
    keysAfterToday,
    keysIncludingToday,
    spareDaysIncludingToday,
    floorsRemaining,
    daysNeeded,
    keyBuffer,
    cutoffs,
    singleCycleUnlockedGemEq,
    annualUnlockedGemEq,
    dtNormRemaining,
    dtNormalFallbackGemEq,
    tiers,
    selectedTier: selected,
    fiveGates,
    allGatesPass,
    zeroKeyLeakAdvice: !dtNormComplete && dtNormRemaining > 0
      ? `Gold Keys cap at 10/day (no rollover)! Failing Hard F50 costs 0 Gold Keys — dump today's ${goldKeysToday}/10 Gold Keys into DT Normal Background Auto-Climb (${dtNormRemaining} floors left, ~${dtNormalFallbackGemEq} gem-eq).`
      : `Gold Keys cap at 10/day (no rollover) & DT Normal is 120/120 complete — unused keys vanish at 00:00 UTC! Today: ${goldKeysToday}/10 keys left + ${fullDaysAfterToday} future resets × 10/day = ${keysIncludingToday} max climbable floors vs ${floorsRemaining} Hard floors left (${spareDaysIncludingToday >= 0 ? spareDaysIncludingToday + " spare day(s)" : "behind pace"}). Note: Secret Rooms cost 0 Gold Keys!`
  };
}

export function evaluateSpeedTuneGuard(roster = [], speedLocks = []) {
  const alerts = [];
  const rows = (speedLocks || []).map(lock => {
    const ch = (roster || []).find(c => String(c.name || "").trim().toLowerCase() === String(lock.name || "").trim().toLowerCase());
    const stats = ch ? parseChampionStats(ch.notes) : { spd: null };
    const currentSpd = stats.spd;
    const expectedSpd = Number(lock.locked_spd);
    const tol = Number(lock.tolerance ?? 0);
    const drifted = currentSpd !== null && Math.abs(currentSpd - expectedSpd) > tol;
    if (drifted) {
      alerts.push({
        severity: "fail",
        title: `SPEED-TUNE / CORE DRIFT: ${lock.name} (SPD ${expectedSpd} → ${currentSpd})`,
        detail: `${lock.team} lock broken (${currentSpd - expectedSpd > 0 ? "+" : ""}${currentSpd - expectedSpd} SPD). Restore your Gestal gear preset — or click "Lock Current SPD" in Roster if this upgrade was intentional.`
      });
    }
    return {
      ...lock,
      currentSpd,
      delta: currentSpd !== null ? currentSpd - expectedSpd : null,
      drifted
    };
  });
  return { rows, alerts, hasDrift: alerts.length > 0 };
}

export function evaluateSilverForecast(account, settings) {
  const currentM = Number(account.silver_m || 0);
  const floorM = Number(settings?.fusion_floors?.silver_min_m || 25);
  const comfortM = Number(settings?.fusion_floors?.silver_comfort_m || 45);
  const netCostPerGeM = 12; // ~12M net silver per 4,775-pt GE using +4/+8 junk cleanse (~20M raw)
  const fusionCraftFeeM = 2.2;
  const scenarios = [1, 2, 3].map(geCount => {
    const costM = geCount === 3 ? Number((geCount * netCostPerGeM + fusionCraftFeeM).toFixed(1)) : geCount * netCostPerGeM;
    const postSilverM = Number((currentM - costM).toFixed(2));
    const deficitToFloorM = Number(Math.max(0, floorM - currentM).toFixed(2));
    const deficitToCoverM = Number(Math.max(0, costM - currentM).toFixed(2));
    const spider20Energy = Math.ceil(deficitToCoverM * GEM_EQ.ENERGY_PER_MILLION_SILVER);
    const spider20Runs = Math.ceil(spider20Energy / 16);
    return {
      geCount,
      label: geCount === 1 ? "1× Standalone GE (~12M w/ +4/+8 cleanse)" : geCount === 2 ? "2× Mid-Fusion GE Events" : "Full Fusion (3× GE + 2.2M Craft Fee)",
      costM,
      postSilverM,
      canAffordNow: currentM >= costM,
      staysAboveFloor: postSilverM >= floorM,
      deficitToCoverM,
      deficitToFloorM,
      spider20Energy,
      spider20Runs
    };
  });
  const toFloorM = Number(Math.max(0, floorM - currentM).toFixed(2));
  const spider20ToFloorEnergy = Math.ceil(toFloorM * GEM_EQ.ENERGY_PER_MILLION_SILVER);
  const spider20ToFloorRuns = Math.ceil(spider20ToFloorEnergy / 16);
  const brews = Number(account.brews_total || 0);
  // Optimal CT brew efficiency: ~18-24 pts per brew on 3★-5★ food (1-2 / 3-4 / 5-6 brews)
  const brewCtPtsMin = Math.round(brews * 18);
  const brewCtPtsMax = Math.round(brews * 24);
  return {
    currentM,
    floorM,
    comfortM,
    toFloorM,
    spider20ToFloorEnergy,
    spider20ToFloorRuns,
    brews,
    brewCtPtsMin,
    brewCtPtsMax,
    verdict: currentM >= comfortM ? "COMFORTABLE" : currentM >= floorM ? "FUSION SAFE" : "HOLD ROLLS — REBUILD SILVER",
    verdictClass: currentM >= comfortM ? "pass" : currentM >= floorM ? "info" : "fail",
    scenarios
  };
}

export function evaluateMercyPullPlanner(account, utc, readiness) {
  const next2x = utc?.nextTwoX || {};
  const plans = [
    {
      shard: "Sacred",
      owned: Number(account.shards_sacred || 0),
      mercy: Number(account.mercy_sac_leg || 0),
      trigger: 12,
      nearAt: 12,
      srPts: Number(account.shards_sacred || 0) * 500,
      isNext2x: next2x.type === "Sacred",
      rule: "Primary Fusion Summon Rush currency (500 pts). Hold at 12+ mercy for 1+1 Extra Legendary."
    },
    {
      shard: "Void",
      owned: Number(account.shards_void || 0),
      mercy: Number(account.mercy_void_leg || 0),
      trigger: 200,
      nearAt: 170,
      srPts: Number(account.shards_void || 0) * 120,
      isNext2x: next2x.type === "Void",
      rule: "Never pull on 1×. Save for 2× Void or Fusion Champ Chase (109 EV/shard on 2×)."
    },
    {
      shard: "Ancient",
      owned: Number(account.shards_ancient || 0),
      mercy: Number(account.mercy_anc_leg || 0),
      trigger: 200,
      nearAt: 170,
      srPts: Number(account.shards_ancient || 0) * 20,
      isNext2x: next2x.type === "Ancient",
      rule: "Hold for 2× Ancient / Champ Chase; if mercy >= 170, strictly hold for 1+1 Extra Legendary."
    },
    {
      shard: "Primal",
      owned: Number(account.shards_primal || 0),
      mercy: Number(account.mercy_pri_myth || 0),
      trigger: 200,
      nearAt: 170,
      srPts: Number(account.shards_primal || 0) * 200,
      isNext2x: false,
      rule: "Strictly hold for 2× Mythical Primal weekends (never pull on 1× or Lego-only 2×)."
    }
  ].map(p => {
    const pullsToMercy = Math.max(0, p.trigger - p.mercy);
    let action = "HOARD (REBUILD MODE)";
    let badgeClass = "warn";
    if (p.mercy >= p.nearAt) {
      action = p.shard === "Void" ? "NEAR MERCY — HOLD FOR 2× / S-TIER VOID" : "NEAR MERCY — HOLD FOR 1+1 EXTRA LEGO!";
      badgeClass = "gold";
    } else if (p.shard === "Primal") {
      action = "HOLD FOR 2× MYTHICAL ONLY";
      badgeClass = "void";
    } else if (p.shard === "Sacred") {
      action = p.owned < 6 ? `HOARD TO 6+ (${Math.max(0, 6 - p.owned)} needed for Fusion SR)` : "READY FOR FUSION SUMMON RUSH";
      badgeClass = p.owned >= 6 ? "pass" : "warn";
    } else if (!readiness.hoardLock && p.isNext2x && p.owned >= 10) {
      action = `2× ${p.shard.toUpperCase()} UPCOMING (${next2x.countdown || "soon"})`;
      badgeClass = "pass";
    } else {
      action = `HOLD FOR 2× ${p.shard.toUpperCase()} / FUSION CHASE`;
      badgeClass = "muted";
    }
    return { ...p, pullsToMercy, action, badgeClass };
  });

  return {
    nextTwoXLabel: next2x.type ? `Next 2×: ${next2x.type} (${next2x.countdown || ""})` : "Check 2× Calendar",
    plans
  };
}

export function buildDailyPlan(db, nowInput = null) {
  const now = nowInput || (db.settings?.simulated_utc ? new Date(db.settings.simulated_utc) : new Date());
  const account = db.account_snapshot;
  const settings = db.settings;

  const utc = computeUtcSchedule(now, settings);
  const ccFusions = evaluateRepeatableCcFusions(account, db.live_cc_fusions);
  const readiness = evaluateFusionReadiness(account, settings, db.live_cc_fusions);
  const overlaps = detectEventOverlaps(db.calendar_events, now);
  const availMinutes = Number(settings.available_minutes || 90);

  // Determine Operating Mode (Stage 2)
  let operatingMode = "OFF_SEASON_BUILD";
  let modeLabel = "OFF-SEASON BUILD & REBUILD MODE";
  let modeDescription = "Drain natural daily energy below 130 cap on zero-conflict sinks while protecting hoardable reserves.";
  if (availMinutes <= 25) {
    operatingMode = "WEEKEND_TRIAGE";
    modeLabel = "WEEKEND TRIAGE MODE (15–25 MIN)";
    modeDescription = "Protect Demon Lord, Monthly Sacred streak, DT Gold Keys & Sunday Void IT. Drop low-ROI chores guilt-free.";
  } else if (account.fusion_committed && overlaps.hasActiveFusion) {
    operatingMode = "FUSION_EXECUTION";
    modeLabel = "FUSION EXECUTION MODE";
    modeDescription = "Execute strictly during double-dip overlap windows on Stage 20 Normal; stop the instant milestone is claimed.";
  } else if (readiness.hoardLock) {
    operatingMode = "REBUILD_HOARD_LOCK";
    modeLabel = "REBUILD MODE (HOARD-LOCK ACTIVE)";
    modeDescription = `One or more Fusion Readiness Floors are below minimum (${readiness.failedChecks.map(f => f.label).join(", ")}). Spend ZERO shards, gems, inbox refills, or off-event silver.`;
  }

  const energy = computeEnergyWaterfall(account, utc, operatingMode, overlaps, db.roster_champions, now);
  const doomTower = computeDoomTowerSummary(account, db.roster_champions);
  const liveCbKeys = (() => {
    const rawFloat = account.cb_keys_float;
    const snapMs = account.snapshot_utc ? new Date(account.snapshot_utc).getTime() : NaN;
    if (rawFloat === undefined || rawFloat === null || isNaN(Number(rawFloat))) {
      return { keys: Number(account.cb_keys_remaining ?? 0), nextInText: "" };
    }
    const elapsedHrs = !isNaN(snapMs) ? Math.max(0, (now.getTime() - snapMs) / 3600000) : 0;
    const est = Math.min(2, Number(rawFloat) + elapsedHrs / 6);
    const keys = Math.floor(est);
    if (keys >= 2) return { keys: 2, nextInText: "FULL" };
    const msToNext = Math.max(0, (1 - (est - keys)) * 6 * 3600000);
    return { keys, nextInText: `next in ${formatDuration(msToNext)}` };
  })();
  const blockerReports = (db.progression_blockers || []).map(b => ({
    blocker: b,
    eval: evaluateProgressionBlocker(b, account, settings, overlaps, now)
  }));
  const borgothPlan = buildBorgothRecommendations(db.roster_champions, db.live_borgoth_assets, blockerReports[0]?.blocker);
  const speedGuard = evaluateSpeedTuneGuard(db.roster_champions, db.speed_locks || []);
  const silverForecast = evaluateSilverForecast(account, settings);
  const pullPlanner = evaluateMercyPullPlanner(account, utc, readiness);

  // Critical Alerts (Stage 1 Time-Decay + Trap Guards + Speed-Tune Drift + Arbiter Mission Holds + Live MCP Alerts)
  const criticalAlerts = [...speedGuard.alerts];

  for (const mh of (db.mission_holds || [])) {
    if (!mh.active) continue;
    criticalAlerts.push({
      severity: "info",
      title: `ARBITER / MISSION HOLD: ${mh.title}`,
      detail: mh.detail
    });
  }

  if (db.live_quests && Array.isArray(db.live_quests.groups)) {
    const dailyQ = db.live_quests.groups.find(g => g.group === "daily");
    if (dailyQ && dailyQ.readyToClaim > 0) {
      criticalAlerts.push({
        severity: "warn",
        title: `LIVE QUEST READY TO CLAIM (${dailyQ.readyToClaim} unclaimed daily reward)`,
        detail: `Collect in-game before 00:00 UTC: ${(dailyQ.readyToClaimQuests || []).join(", ")}. (${dailyQ.completed}/${dailyQ.total} done, ${dailyQ.remaining} remaining: ${(dailyQ.remainingQuests || []).join(", ") || "none"}).`
      });
    }
  }
  if ((account.account_level || 60) < 60 || (account.energy_cap || 130) < 130) {
    criticalAlerts.push({
      severity: "info",
      title: `ACCOUNT LEVEL ${account.account_level || "<60"} (${account.energy_cap || 128} ENERGY CAP)`,
      detail: "Per F2P Playbook Module 2: avoid spending 40-gem energy refills until Level 60 (130 cap) so you get full 130 E value per refill."
    });
  }

  if (utc.msToDailyReset <= 2 * 3600 * 1000) {
    criticalAlerts.push({
      severity: "fail",
      title: `DAILY RESET IN ${formatDuration(utc.msToDailyReset)} (00:00 UTC)`,
      detail: "Claim all completed Daily/Advanced Quest rewards and spend remaining Doom Tower Gold Keys before they vanish!"
    });
  }
  if (energy.isOvercapped) {
    criticalAlerts.push({
      severity: "fail",
      title: `ENERGY OVERCAPPED (${energy.curr}/${energy.cap}) — Passive Regen Stopped!`,
      detail: `Sitting over ${energy.cap} forfeits 20 Energy/hr (~480 E/day = ${energy.overcapLossGemsPerDay} Gems/day). Drain active bar immediately via Mino 15 or Super Raids.`
    });
  }
  if (utc.isSundayVoid) {
    criticalAlerts.push({
      severity: "warn",
      title: "SUNDAY VOID DAY — Void Iron Twins (2x Rewards) & Void Keep ONLY Open Today!",
      detail: `Run all 6 free Void Iron Twins keys. ${energy.voidDeficit ? "Your Void Potion buffer is below target — farm Void Keep with expiring natural energy today!" : "Void Potion buffer looks healthy."}`
    });
  }
  const aqCap = settings.adv_quest_cap || 275;
  if ((account.adv_quest_cumulative || 0) >= aqCap - 10) {
    criticalAlerts.push({
      severity: "warn",
      title: `ADVANCED QUEST RESET TRAP ALERT (${account.adv_quest_cumulative}/${aqCap})`,
      detail: `Any completions above ${aqCap} are PERMANENTLY ERASED when the Legendary Tome bar resets! Claim the final milestone immediately upon hitting ${aqCap} before turning in extra quests.`
    });
  }
  if (utc.dow === 2 && (account.hydra_keys_remaining || 0) > 0) {
    criticalAlerts.push({
      severity: "warn",
      title: `HYDRA FINAL SAFE DAY (${account.hydra_keys_remaining} keys left)`,
      detail: "Hydra resets Wednesday 08:00–13:00 UTC. Spend remaining keys today."
    });
  }
  if (utc.chimera.urgent && (account.chimera_keys_remaining || 0) > 0) {
    criticalAlerts.push({
      severity: "warn",
      title: `CHIMERA CLOSING SOON (${account.chimera_keys_remaining} keys left)`,
      detail: utc.chimera.countdownText
    });
  }
  for (const br of blockerReports) {
    if (br.blocker.status === "WAIT" || br.blocker.status === "SOLVED") continue;
    const f120 = br.eval.cutoffs.find(c => c.floor === 120);
    if (f120 && f120.reachable) {
      criticalAlerts.push({
        severity: "info",
        title: `BLOCKER CUTOFF: ${br.blocker.stage_name}`,
        detail: `Clear on or before ${f120.cutoffUtc} UTC to preserve F120 Sacred Shard #2. ${br.eval.zeroKeyLeakAdvice}`
      });
    }
  }

  // Build Candidate Daily Tasks (Stage 1 + Stage 5 Knapsack)
  const completedSet = new Set(db.daily_task_state?.date_utc === utc.dateUtc ? (db.daily_task_state.completed_ids || []) : []);
  const candidateTasks = [
    {
      id: "task-demon-lord",
      title: `Demon Lord Clan Boss (${account.cb_tier || "UNM + NM"} Quick Battles)`,
      tier: "A_CORE",
      estMinutes: 2,
      gemEqValue: 520,
      resetLabel: `Resets in ${formatDuration(utc.msToCbReset)}`,
      reason: "Highest shard & tome return per minute in the game (~11.86 Sacreds & ~12.76 Voids/mo)."
    },
    {
      id: "task-daily-7",
      title: (() => {
        const dq = db.live_quests?.groups?.find(g => g.group === "daily");
        if (!dq) return "7 Basic Daily Quests (Fast Sequence)";
        return `Daily Quests (${dq.completed}/${dq.total} done${dq.readyToClaim > 0 ? ` • ${dq.readyToClaim} CLAIM NOW` : ""})`;
      })(),
      tier: "A_CORE",
      estMinutes: 5,
      gemEqValue: 185,
      resetLabel: `Resets in ${formatDuration(utc.msToDailyReset)}`,
      reason: (() => {
        const dq = db.live_quests?.groups?.find(g => g.group === "daily");
        if (!dq) return "Protects 30-day Monthly Sacred + Void streak + 10 Gems + 130 E Arena refill.";
        const rem = (dq.remainingQuests || []).join(", ") || "All complete!";
        const claim = (dq.readyToClaimQuests || []).join(", ");
        return `Live from RSLTools — Remaining: ${rem}.${claim ? ` Ready to claim: ${claim}.` : ""}`;
      })()
    },
    {
      id: "task-bastion-sweep",
      title: "Bastion Sweep: Gem Mine, Free Shop Pack, Market Shards & Sparring Pit",
      tier: "A_CORE",
      estMinutes: 2,
      gemEqValue: 65,
      resetLabel: "Daily + Market hourly",
      reason: "Collect 15 Gems/day (Lvl 3 Mine), sweep all 5 monthly Market Ancients & Mystery Shards, click 5x 4★ Sparring Pit slots."
    },
    {
      id: "task-dt-gold-keys",
      title: blockerReports.length > 0
        ? (doomTower.normComplete
            ? `Doom Tower Hard F${doomTower.hardFloor} Attempt (DT Normal 120/120 Done — Push Hard Before Cutoff!)`
            : "Doom Tower Background Auto-Climb (10 Gold Keys — Use Normal Fallback if Stuck on Hard 50!)")
        : "Doom Tower Background Auto-Climb (10 Gold Keys)",
      tier: "A_CORE",
      estMinutes: 2,
      gemEqValue: 150,
      resetLabel: `Resets in ${formatDuration(utc.msToDailyReset)}`,
      reason: doomTower.normComplete
        ? `DT Normal is 120/120 complete, so Gold Keys can only advance Hard F${doomTower.hardFloor}–F120 (failed attempts cost 0 keys).`
        : "Zero-energy passive climb. Failing Hard F50 costs 0 keys; dump unused keys into DT Normal so zero keys vanish."
    },
    ...(doomTower.totalRemainingUnlocked > 0 ? [{
      id: "task-dt-secret-rooms",
      title: `Doom Tower Secret Rooms (0 Gold Keys — ${doomTower.normRemainingUnlocked} Normal & ${doomTower.hardRemainingUnlocked} Hard unlocked left)`,
      tier: "B_WEEKEND",
      estMinutes: 8,
      gemEqValue: 95,
      resetLabel: `Rotation ends ${(account.dt_cycle_end_utc || "").slice(0, 10)} UTC`,
      reason: `Normal SR: ${doomTower.normCleared}/12 done (${doomTower.normFragsThisCycle}/36 frags). Hard SR unlocked: ${doomTower.hardCleared}/${doomTower.hardUnlocked}. Zero Gold Keys used — feeds Free Champion Chase Portal Bank!`
    }] : []),
    {
      id: "task-drain-energy",
      title: energy.isOvercapped
        ? `URGENT: Drain Active Energy Below ${energy.cap} Cap (Super Raids / Mino 15)`
        : `Drain Natural Energy Below ${energy.cap} Cap (${energy.minoQueue.length > 0 ? "Minotaur 15: " + energy.minoQueue[0].name : "Brutal 12-3 / Spider 20"})`,
      tier: "A_CORE",
      estMinutes: 2,
      gemEqValue: 148,
      resetLabel: "20 E/hr continuous regen",
      reason: "Keeps 480 E/day passive regen ticking (~148 Gems/day value). Launch Background Multi-Battles."
    },
    ...(utc.isSundayVoid ? [{
      id: "task-sunday-void-it",
      title: "SUNDAY ONLY: 6 Free Void Iron Twins Keys (Double Rewards) + Void Keep Check",
      tier: "A_CORE",
      estMinutes: 5,
      gemEqValue: 220,
      resetLabel: `Ends in ${formatDuration(utc.msToDailyReset)}`,
      reason: "Void Iron Twins pays double/boosted Soul Essence ONLY on Sundays UTC. Void Keep also ONLY opens Sundays."
    }] : []),
    {
      id: "task-fw-super",
      title: "Faction Wars Crypts (3x Super Raids = 12 Keys)",
      tier: "B_WEEKEND",
      estMinutes: 4,
      gemEqValue: 85,
      resetLabel: `Resets in ${formatDuration(utc.msToDailyReset)}`,
      reason: "Maintains maxed Forge material buffer for Perception/Resilience silver generation during fusions + Glyphs for PR CvC."
    },
    {
      id: "task-dt-silver-keys",
      title: "Doom Tower 10 Silver Keys (Auto Highest Cleared Hard Boss / Dark Fae Lethal)",
      tier: "B_WEEKEND",
      estMinutes: 3,
      gemEqValue: 70,
      resetLabel: `Resets in ${formatDuration(utc.msToDailyReset)}`,
      reason: "Farms Lethal / Guardian / Untouchable Forge materials and satisfies Silver Key Advanced Quest."
    },
    ...(utc.dow === 2 ? [{
      id: "task-clan-quests",
      title: "Tuesday Clan Quests & Clan Shop Check (1,000 Energy / Void / Relics)",
      tier: "B_WEEKEND",
      estMinutes: 2,
      gemEqValue: 140,
      resetLabel: "Refreshed Tue 08:00 UTC",
      reason: "Grab 3 clean Clan Quests early and check Clan Shop for 1,000 Energy."
    }] : []),
    {
      id: "task-hydra-chimera",
      title: `Weekly Clan Bosses: Hydra (${account.hydra_keys_remaining || 0} keys) & Chimera Quick Battle (${account.chimera_keys_remaining || 0} keys)`,
      tier: "B_WEEKEND",
      estMinutes: 8,
      gemEqValue: 180,
      resetLabel: utc.chimera.isOpen ? utc.chimera.countdownText : "Hydra open",
      reason: "Hold 1 key late-week if needed for Advanced Quest; secures Mithrala/Embrys/Relics/Stoneskin."
    },
    {
      id: "task-adv-quests-fast",
      title: "Fast Advanced Quests + 1/Day Free Reroll (Enforce 40-Gem Abort Rule)",
      tier: "B_WEEKEND",
      estMinutes: 8,
      gemEqValue: 85,
      resetLabel: `Resets in ${formatDuration(utc.msToDailyReset)}`,
      reason: "Collect easy individual rewards (5 Gems, 50 E) & 130 E completion bonus. Abort cleanly at 9/10 if final quest costs >40 Gems."
    },
    {
      id: "task-live-arena",
      title: "Live Arena (~3 Quick Wins/Day for Primal Quartz Chest)",
      tier: "C_FULL",
      estMinutes: 15,
      gemEqValue: 95,
      resetLabel: utc.liveArena.countdownText,
      reason: "35 wins/chest nets ~3–4 Primal Shards/month. Skip guilt-free on busy weekends."
    },
    {
      id: "task-tta-bazaar",
      title: "Tag Team Arena Tokens (Maintain Silver+ for Weekly 300 Bazaar Energy & Void)",
      tier: "C_FULL",
      estMinutes: 10,
      gemEqValue: 55,
      resetLabel: "Weekly Mon 06:00 UTC",
      reason: "Funds 300 Energy/week & Void Shard every 14 days. Skip grind on busy weekends once safe in yellow/green."
    },
    {
      id: "task-cursed-city-grim",
      title: "Cursed City (Sintranos) & Grim Forest (Park Energy Tiles for Fusions!)",
      tier: "C_FULL",
      estMinutes: 25,
      gemEqValue: 75,
      resetLabel: "Monthly cycle",
      reason: "Leave stage-clear energy tiles unclaimed off-season as an on-demand fusion battery. First item dropped in Weekend Triage."
    }
  ].map(t => ({
    ...t,
    gemEqPerMin: Number((t.gemEqValue / Math.max(1, t.estMinutes)).toFixed(1)),
    completed: completedSet.has(t.id)
  }));

  // Stage 5: Time-Budget Knapsack sorted by tier priority then Gem-Eq / min
  const tierRank = { A_CORE: 1, B_WEEKEND: 2, C_FULL: 3 };
  const sortedTasks = [...candidateTasks].sort((a, b) => {
    if (tierRank[a.tier] !== tierRank[b.tier]) return tierRank[a.tier] - tierRank[b.tier];
    return b.gemEqPerMin - a.gemEqPerMin;
  });

  const selectedTasks = [];
  const deferredTasks = [];
  let usedMinutes = 0;

  for (const task of sortedTasks) {
    if (usedMinutes + task.estMinutes <= availMinutes) {
      selectedTasks.push(task);
      usedMinutes += task.estMinutes;
    } else {
      deferredTasks.push(task);
    }
  }

  // Determine single crisp "DO THIS RIGHT NOW" action for One-Screen Sidekick HUD
  const firstUnfinished = selectedTasks.find(t => !t.completed);
  let nextBestAction = {
    label: "ALL DAILY PRIORITIES COMPLETE",
    detail: "Burn any spare natural energy below 130 cap in Minotaur 15 or Brutal 12-3 food prep.",
    urgency: "pass"
  };
  if (energy.isOvercapped) {
    nextBestAction = {
      label: `DRAIN ENERGY NOW (${energy.curr}/${energy.cap} E)`,
      detail: utc.isSundayVoid
        ? "Run Sunday Void Iron Twins (6 keys) or Void Keep immediately so 20 E/hr regen resumes."
        : (energy.minoQueue.length > 0
            ? `Launch Minotaur 15 Super Raids (${energy.minoQueue[0].name}) to resume 20 E/hr regen.`
            : "Run Super Raids to drop below 130 cap and resume passive regen."),
      urgency: "fail"
    };
  } else if (firstUnfinished) {
    nextBestAction = {
      label: firstUnfinished.title,
      detail: `${firstUnfinished.estMinutes}m • ${firstUnfinished.resetLabel} — ${firstUnfinished.reason}`,
      urgency: firstUnfinished.tier === "A_CORE" ? "gold" : "info"
    };
  }

  return {
    nowIso: now.toISOString(),
    utc,
    operatingMode,
    modeLabel,
    modeDescription,
    availMinutes,
    usedMinutes,
    readiness,
    ccFusions,
    overlaps,
    energy,
    liveCbKeys,
    doomTower,
    blockerReports,
    borgothPlan,
    speedGuard,
    silverForecast,
    pullPlanner,
    criticalAlerts,
    selectedTasks,
    deferredTasks,
    allTasks: sortedTasks,
    nextBestAction
  };
}
