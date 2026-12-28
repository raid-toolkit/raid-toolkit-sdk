// Main SPA Controller & View Renderer for Raid F2P Daily Decision Engine

import { DataStore } from "./store.js";
import {
  MERCY_TABLE,
  DUNGEON_STAGES,
  CHAMP_TRAINING_BREAKPOINTS,
  ADVANCED_QUEST_PLAYBOOK,
  GEM_HIERARCHY,
  POTION_TARGETS,
  BANK_CATALOG,
  GEM_EQ,
  SUMMON_RUSH_POINTS
} from "./engine/constants.js";
import { buildDailyPlan, applyAutomaticRollovers } from "./engine/rulesEngine.js";
import { formatDuration } from "./engine/utcSchedule.js";
import {
  parseRosterCsv,
  parseAccountDumpJson,
  parseEventsInput,
  eventsToYaml
} from "./engine/importers.js";

const store = new DataStore();
let activeTab = "dashboard";
let activeBlockerIdx = 0;
let hudMode = new URLSearchParams(window.location.search).get("hud") === "1";
let hudSubTab = "queue"; // "queue" | "keys" | "sr" | "sync"
let autoSyncState = { watchedCount: 0, lastMtimeUtc: "", lastFileName: "", enabled: true };
let mcpStatus = { rsltools_configured: false, gestal_configured: false, lastLiveUtc: "", syncing: false };
let historyRange = "7d";
let historyData = null;
let selectedBorgothBp = 0;
let bankFilter = "all"; // "all" | "attention" | "goal" | "manual"
let capAlertEnabled = localStorage.getItem("raid_f2p_cap_alert_v1") !== "0";
let capAlertFired = false;
let rosterFilter = "all";
let rosterSearch = "";
let dungeonCalcDtPts = 2250;
let dungeonCalcGhPts = 3700;
let detectedSources = null;
let folderFiles = [];

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

function showToast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove("show"), 3200);
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.left = "-9999px";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch {}
  document.body.removeChild(ta);
  return ok;
}

function buildAiSnapshotMarkdown(plan) {
  const db = store.db;
  const acc = db.account_snapshot || {};
  const prof = acc.progression_profile || {};
  const hhUrl = prof.hh_shared_url || "https://raidoptimiser.hellhades.com/shared/oMQEVnlfAI";
  const roster = db.roster_champions || [];
  const sixStars = roster.filter(c => (c.rank || 0) >= 6);
  const fiveStars = roster.filter(c => (c.rank || 0) === 5);
  const dt = plan.doomTower;
  const blk = plan.blockerReports?.[0];
  const bp0 = plan.borgothPlan?.blueprints?.[0];
  const assets = db.live_borgoth_assets || {};
  const activeEvs = (plan.overlaps?.active || []).map(e => `${e.name} (ends ${String(e.end_utc || "").slice(5, 16).replace("T", " ")} UTC)`);
  const upEvs = (plan.overlaps?.upcoming48h || []).map(e => `${e.name} (starts ${String(e.start_utc || "").slice(5, 16).replace("T", " ")} UTC)`);
  const total5Food = Number(acc.chickens_5 || 0) + Number(acc.food_5_ready || 0);

  const lines = [
    `# Raid: Shadow Legends — Live F2P Account Snapshot`,
    `- **Account:** ${db.meta?.profile_name || "ThanoryTheDad"} | **Level:** ${acc.account_level || "?"} | **Snapshot UTC:** ${plan.nowIso.slice(0, 19)}Z`,
    `- **HellHades Shared Profile:** ${hhUrl}`,
    `- **Operating Mode:** ${plan.modeLabel} | **Fusion Verdict:** ${plan.readiness.verdict}`,
    ``,
    `## Resources & Currencies`,
    `- **Energy:** ${plan.energy.curr} / ${plan.energy.cap} (caps in ${plan.energy.timeToCapText}) | **Inbox Refills:** ${acc.inbox_refills || 0}`,
    `- **Gems:** ${Number(acc.gems || 0).toLocaleString()} (floor 1,500) | **Silver:** ${acc.silver_m}M (floor 25M)`,
    `- **Extras:** Multi-Battles: ${acc.auto_battle_tickets ?? "?"} | Magisteel: ${acc.magisteel ?? "?"} | Corehammers: ${acc.corehammer ?? "?"} | Mythical Dust: ${acc.mythical_dust ?? "?"} | Clan Gold: ${acc.alliance_coin ?? "?"}`,
    ``,
    `## Shards, Mercy & Fusion Bank`,
    `- **Owned Shards:** ${acc.shards_sacred || 0} Sacred | ${acc.shards_primal || 0} Primal | ${acc.shards_void || 0} Void | ${acc.shards_ancient || 0} Ancient | ${acc.shards_mystery || 0} Mystery`,
    `- **Summon Rush Bank:** ${plan.readiness.srPoints.toLocaleString()} / 3,500 pts | **Champ Chase (2x EV + Portal):** ${plan.readiness.ccTotal2x.toLocaleString()} / 3,000 pts`,
    `- **Mercy Counters:** Ancient Lego ${acc.mercy_anc_leg || 0}/200 | Void Lego ${acc.mercy_void_leg || 0}/200 | Sacred Lego ${acc.mercy_sac_leg || 0}/12 | Primal Lego ${acc.mercy_pri_leg || 0}/75 | Primal Myth ${acc.mercy_pri_myth || 0}/200`,
    ``,
    `## Food Pipeline, Chickens, Brews & Tomes`,
    `- **Maxed Food:** ${acc.food_2_max || 0}× 2★(20) | ${acc.food_3_max || 0}× 3★(30) | ${acc.food_4_max || 0}× 4★(40) | ${acc.food_5_ready || 0}× 5★ Food`,
    `- **Chickens:** ${acc.chickens_5 || 0}× 5★ | ${acc.chickens_4 || 0}× 4★ | ${acc.chickens_3 || 0}× 3★ (**Instant 6★ ready:** ${Math.floor(total5Food / 5)}, total 5★ pool: ${total5Food})`,
    `- **XP Brews:** ${acc.brews_total || 0} | **Tomes:** ${acc.books_myth || 0} Myth / ${acc.books_leg || 0} Leg / ${acc.books_epic || 0} Epic / ${acc.books_rare || 0} Rare`,
    ``,
    `## Daily / Weekly Keys & Active Events`,
    `- **Keys:** Demon Lord CB: ${acc.cb_keys_remaining ?? "?"} | Hydra: ${acc.hydra_keys_remaining ?? "?"}/3 | Chimera: ${acc.chimera_keys_remaining ?? "?"}/2 | DT Gold: ${acc.dt_gold_keys_today ?? "?"}/10 | DT Silver: ${acc.dt_silver_keys_today ?? "?"}/10`,
    `- **Active Events:** ${activeEvs.length ? activeEvs.join("; ") : "None"}`,
    `- **Upcoming 48h Events:** ${upEvs.length ? upEvs.join("; ") : "None"}`,
    ``,
    `## Doom Tower, Secret Rooms & Active Blocker`,
    `- **Doom Tower (${dt.rotationName}):** Normal ${dt.normFloor}/120 (SR ${dt.normCleared}/12 cleared, ${dt.normReadyNow} ready now) | Hard F${dt.hardFloor}/120 (SR ${dt.hardCleared}/${dt.hardUnlocked} unlocked, ${dt.hardReadyNow} ready/viable)`,
    `- **Active Blocker:** ${blk ? `${blk.blocker.stage_name} (Cycle ends ${String(blk.blocker.cycle_end_utc || "").slice(0, 10)} UTC, ${blk.eval.daysLeftText} left)` : "None"}`,
    `- **Detected Scarab Relics/Gear:** Golden Elixir: ${assets.has_golden_elixir ? "OWNED" : "No"} | Lifedrain: ${(assets.lifedrain_relics || []).join(", ") || "None"} | Bloodshield pieces: ${assets.bloodshield_pieces || 0}`,
    ...(bp0 ? [`- **Top Recommended F50 Squad:** ${bp0.members.map(m => `${m.name} (${m.roleLabel})`).join(", ")}`] : []),
    ``,
    `## Minotaur 15 Queue & Synced Roster (${roster.length} Lvl 50+ Champs: ${sixStars.length}× 6★, ${fiveStars.length}× 5★)`,
    `- **Minotaur 15 Queue (${plan.energy.minoQueue.length}):** ${plan.energy.minoQueue.map(c => c.name).join(", ") || "Clear"}`,
    `### 6★ Champions`,
    ...sixStars.map(c => `- **${c.name}** (${c.rarity} ${c.affinity}, Lvl ${c.level}, Mast: ${c.masteries_done ? "Done" : "Mino"}, Booked: ${c.booked_pct}%${c.has_bloodshield ? ", Bloodshield" : ""}) — ${c.notes || ""}`),
    `### 5★ Level 50 Champions`,
    ...fiveStars.map(c => `- **${c.name}** (${c.rarity} ${c.affinity}, 5★ Lvl ${c.level}) — ${c.notes || ""}`)
  ];

  if (prof.account_notes) {
    lines.push("", `## Account Notes`, prof.account_notes);
  }
  return lines.join("\n");
}

function getEffectiveNow() {
  const sim = store.db?.settings?.simulated_utc;
  return sim ? new Date(sim) : new Date();
}

function updateTopClock() {
  const now = getEffectiveNow();
  const isSim = Boolean(store.db?.settings?.simulated_utc);
  const utcStr = now.toISOString().replace("T", " ").slice(0, 19) + " UTC";
  const topClock = $("#utc-clock");
  if (topClock) topClock.textContent = (isSim ? "[SIM] " : "") + utcStr;
  const hudClock = $("#hud-utc-clock");
  if (hudClock) hudClock.textContent = utcStr.slice(11, 19) + " UTC";
}

function playEnergyPingChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    [587.33, 880].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.3);
    });
  } catch {}
}

function checkNearCapEnergyAlert(plan) {
  const en = plan.energy;
  if (!en) return;
  if (en.isOvercapped) {
    document.title = `⚡ ${en.curr}/${en.cap} OVERCAP! — Raid F2P`;
  } else if (en.isNearCap) {
    document.title = `⚡ ${en.curr}/${en.cap} Drain Soon — Raid F2P`;
  } else {
    document.title = "Raid F2P Daily Decision Engine";
  }

  if (en.curr < en.cap - 20) {
    capAlertFired = false;
    return;
  }
  if (capAlertEnabled && en.isNearCap && !capAlertFired) {
    capAlertFired = true;
    playEnergyPingChime();
    const msg = `⚡ Energy at ${en.curr}/${en.cap}! ${en.rslRunPlan?.summaryText || "Drain energy soon."}`;
    showToast(msg);
    if ("Notification" in window && Notification.permission === "granted") {
      try { new Notification("Raid F2P — Energy Near Cap!", { body: en.rslRunPlan?.summaryText || msg }); } catch {}
    }
  }
}

function render() {
  if (!store.db) return;
  const now = getEffectiveNow();
  const plan = buildDailyPlan(store.db, now);
  updateTopClock();
  checkNearCapEnergyAlert(plan);

  document.body.classList.toggle("hud-mode", hudMode);

  $("#profile-label").textContent = store.db.meta?.profile_name || "Raid F2P Account";
  const badge = $("#storage-badge");
  if (store.mode === "local_server") {
    badge.className = "badge pass";
    badge.textContent = mcpStatus.rsltools_configured
      ? `LIVE SQLITE + MCP SYNC`
      : (autoSyncState.watchedCount > 0 ? `Auto-Sync Active (${autoSyncState.watchedCount} files)` : "Local Server (SQLite)");
  } else {
    badge.className = "badge warn";
    badge.textContent = "Browser LocalStorage";
  }

  const slider = $("#playtime-slider");
  slider.value = plan.availMinutes;
  $("#playtime-value").textContent = `${plan.availMinutes}m`;

  const root = $("#app-root");
  if (hudMode) {
    root.innerHTML = renderSidekickHud(plan);
  } else if (activeTab === "dashboard") root.innerHTML = renderDashboard(plan);
  else if (activeTab === "bank") root.innerHTML = renderBank(plan);
  else if (activeTab === "readiness") root.innerHTML = renderReadiness(plan);
  else if (activeTab === "blockers") root.innerHTML = renderBlockers(plan);
  else if (activeTab === "schedule") root.innerHTML = renderSchedule(plan);
  else if (activeTab === "roster") root.innerHTML = renderRoster(plan);
  else if (activeTab === "playbook") root.innerHTML = renderPlaybook(plan);
  else if (activeTab === "sync") root.innerHTML = renderSyncHub(plan);

  bindViewEvents(plan);
}

// =========================================================================
// ONE-SCREEN SIDEKICK HUD (360-420px Companion Rail Beside Raid)
// =========================================================================
function renderSidekickHud(plan) {
  const acc = store.db.account_snapshot;
  const en = plan.energy;
  const enPct = Math.min(100, Math.round((en.curr / Math.max(1, en.cap)) * 100));
  const dt = plan.doomTower;
  const ev = plan.blockerReports[0]?.eval;
  const openTasks = plan.selectedTasks.filter(t => !t.completed);
  const doneTasks = plan.selectedTasks.filter(t => t.completed);

  let subBody = "";
  if (hudSubTab === "queue") {
    subBody = `
      <div class="hud-card">
        <div class="flex-between" style="margin-bottom:6px;">
          <strong style="font-size:12px;">Remaining Today (${openTasks.length}/${plan.selectedTasks.length})</strong>
          <span class="badge ${plan.availMinutes <= 25 ? "void" : "muted"}">${plan.usedMinutes}/${plan.availMinutes}m</span>
        </div>
        ${openTasks.length === 0
          ? `<div class="alert pass" style="padding:8px;"><div class="alert-title">All queued tasks done!</div><div class="alert-body">Spend leftover natural regen on Mino 15 or Brutal 12-3.</div></div>`
          : openTasks.map(t => `
              <label class="hud-task" style="cursor:pointer;">
                <input type="checkbox" data-toggle-task="${esc(t.id)}" />
                <div style="flex:1;min-width:0;">
                  <div style="font-weight:700;line-height:1.25;">${esc(t.title)}</div>
                  <div class="muted-text" style="font-size:10px;margin-top:2px;">
                    ${t.estMinutes}m • ${esc(t.resetLabel)}
                  </div>
                </div>
              </label>
            `).join("")}

        ${doneTasks.length > 0 ? `
          <details style="margin-top:6px;">
            <summary class="muted-text" style="cursor:pointer;font-size:11px;">Completed (${doneTasks.length})</summary>
            <div style="margin-top:5px;">
              ${doneTasks.map(t => `
                <label class="hud-task done" style="cursor:pointer;">
                  <input type="checkbox" data-toggle-task="${esc(t.id)}" checked />
                  <div style="flex:1;text-decoration:line-through;">${esc(t.title)}</div>
                </label>
              `).join("")}
            </div>
          </details>
        ` : ""}
      </div>

      <div class="hud-card">
        <div class="flex-between" style="margin-bottom:5px;">
          <strong style="font-size:11px;color:var(--text-secondary);">1-Click Daily Claim Credits (No Typing)</strong>
          <span class="mono" style="font-size:11px;color:var(--accent-gold);">${acc.gems} Gems • ${acc.silver_m}M Ag</span>
        </div>
        <div class="hud-quick-btns">
          <button class="btn btn-xs" data-quick-delta="gems" data-val="10">+10G Daily</button>
          <button class="btn btn-xs" data-quick-delta="gems" data-val="15">+15G Mine</button>
          <button class="btn btn-xs" data-quick-delta="shards_sacred" data-val="1">+1 Sacred</button>
          <button class="btn btn-xs" data-quick-delta="shards_void" data-val="1">+1 Void</button>
          <button class="btn btn-xs" data-quick-delta="shards_ancient" data-val="1">+1 Ancient</button>
        </div>
      </div>
    `;
  } else if (hudSubTab === "keys") {
    subBody = `
      <div class="hud-card">
        <div class="flex-between" style="margin-bottom:6px;">
          <strong style="font-size:12px;">Keys &amp; Live Clocks (Auto-Resets at UTC)</strong>
          <span class="badge ${plan.utc.liveArena.isOpen ? "pass" : "muted"}">LA: ${plan.utc.liveArena.isOpen ? "OPEN" : "CLOSED"}</span>
        </div>
        <div class="hud-keys-grid">
          <div class="hud-key-pill">
            <div><div class="muted-text" style="font-size:10px;">Demon Lord CB</div><strong class="mono">${plan.liveCbKeys?.keys ?? acc.cb_keys_remaining ?? 0}/2</strong></div>
            <span class="muted-text" style="font-size:10px;">${esc(plan.liveCbKeys?.nextInText || "6h/key")}</span>
          </div>
          <div class="hud-key-pill">
            <div><div class="muted-text" style="font-size:10px;">Iron Twins</div><strong class="mono">${acc.iron_twins_keys ?? 6}/6</strong></div>
            <span class="muted-text" style="font-size:10px;">${plan.utc.isSundayVoid ? "2× SUN" : "Daily"}</span>
          </div>
          <div class="hud-key-pill">
            <div><div class="muted-text" style="font-size:10px;">DT Gold (Max 10)</div><strong class="mono">${Math.min(10, acc.dt_gold_keys_today ?? 10)}/10</strong></div>
            <button class="btn btn-xs" data-quick-delta="dt_gold_keys_today" data-val="-1">-1</button>
          </div>
          <div class="hud-key-pill">
            <div><div class="muted-text" style="font-size:10px;">DT Silver (Max 10)</div><strong class="mono">${Math.min(10, acc.dt_silver_keys_today ?? 10)}/10</strong></div>
            <button class="btn btn-xs" data-quick-delta="dt_silver_keys_today" data-val="-1">-1</button>
          </div>
          <div class="hud-key-pill">
            <div><div class="muted-text" style="font-size:10px;">Hydra (Wed Reset)</div><strong class="mono">${acc.hydra_keys_remaining || 0}/3</strong></div>
            <button class="btn btn-xs" data-quick-delta="hydra_keys_remaining" data-val="-1">-1</button>
          </div>
          <div class="hud-key-pill">
            <div><div class="muted-text" style="font-size:10px;">Chimera (Fri Open)</div><strong class="mono">${acc.chimera_keys_remaining || 0}/2</strong></div>
            <button class="btn btn-xs" data-quick-delta="chimera_keys_remaining" data-val="-1">-1</button>
          </div>
          <div class="hud-key-pill">
            <div><div class="muted-text" style="font-size:10px;">Cursed City</div><strong class="mono">${acc.cursed_city_keys ?? "—"}/8</strong></div>
            <span class="muted-text" style="font-size:10px;">Daily</span>
          </div>
          <div class="hud-key-pill">
            <div><div class="muted-text" style="font-size:10px;">Grim Forest</div><strong class="mono">${acc.distorted_energy ?? "—"}/30 • ${acc.abyss_keys ?? "—"}/3</strong></div>
            <span class="muted-text" style="font-size:10px;">Abyss</span>
          </div>
        </div>
        <div style="margin-top:8px;font-size:11px;" class="muted-text">
          Daily Reset: <strong class="mono" style="color:var(--accent-gold);">${esc(plan.utc.timers[0].countdown)}</strong> •
          Demon Lord: <strong class="mono" style="color:var(--text-primary);">${esc(plan.utc.timers[1].countdown)}</strong>
        </div>
        <div style="margin-top:4px;font-size:11px;" class="muted-text">
          Today's Keep: <strong style="color:${plan.utc.isSundayVoid ? "var(--accent-void)" : "var(--text-primary)"};">${esc(plan.utc.todayAffinity.keepOpen)}</strong>
        </div>
      </div>

      ${ev ? `
        <div class="hud-card">
          <strong style="font-size:12px;">Borgoth Hard F50 Cutoff &amp; Top Team</strong>
          <div class="muted-text" style="font-size:11px;margin-top:3px;">${esc(ev.zeroKeyLeakAdvice)}</div>
          ${plan.borgothPlan?.blueprints?.[0] ? `
            <div style="margin-top:6px;padding-top:6px;border-top:1px solid var(--border);font-size:11px;">
              <strong style="color:var(--status-pass);">Tier-0 Lineup:</strong>
              ${plan.borgothPlan.blueprints[0].members.map(m => esc(m.name)).join(" • ")}
            </div>
          ` : ""}
        </div>
      ` : ""}
    `;
  } else if (hudSubTab === "sr") {
    subBody = `
      <div class="hud-card">
        <div class="flex-between" style="margin-bottom:6px;">
          <strong style="font-size:12px;">Normal SR (${dt.normCleared}/12) • ${dt.normReadyNow} Ready Now</strong>
          <span class="badge gold">${dt.normFragsThisCycle}/36 frags</span>
        </div>
        ${dt.normalRooms.map(r => `
          <label class="hud-task ${r.cleared ? "done" : ""}" style="cursor:pointer;padding:5px 7px;">
            <input type="checkbox" data-sr-toggle="normal" data-sr-id="${r.id}" ${r.cleared ? "checked" : ""} />
            <div style="flex:1;min-width:0;">
              <div class="flex-between">
                <span><strong>SR ${r.room}</strong> <span class="muted-text">(F${r.unlockFloor})</span></span>
                ${r.eligibility?.supported ? `<span class="badge ${r.eligibility.badgeClass}" style="font-size:9px;padding:1px 5px;">${esc(r.eligibility.badgeText)}</span>` : ""}
              </div>
              <div class="muted-text" style="font-size:10px;">${esc(r.condition)}</div>
            </div>
          </label>
        `).join("")}
      </div>
      <div class="hud-card">
        <div class="flex-between" style="margin-bottom:6px;">
          <strong style="font-size:12px;">Hard SR Unlocked (${dt.hardCleared}/${dt.hardUnlocked})</strong>
          <span class="badge void">F${dt.hardFloor}/120</span>
        </div>
        ${dt.hardRooms.filter(r => r.unlocked).map(r => `
          <label class="hud-task ${r.cleared ? "done" : ""}" style="cursor:pointer;padding:5px 7px;">
            <input type="checkbox" data-sr-toggle="hard" data-sr-id="${r.id}" ${r.cleared ? "checked" : ""} />
            <div style="flex:1;min-width:0;">
              <div class="flex-between">
                <span><strong>SR ${r.room}</strong> <span class="muted-text">(F${r.unlockFloor})</span></span>
                ${r.eligibility?.supported ? `<span class="badge ${r.eligibility.badgeClass}" style="font-size:9px;padding:1px 5px;">${esc(r.eligibility.badgeText)}</span>` : ""}
              </div>
              <div class="muted-text" style="font-size:10px;">${esc(r.condition)}</div>
            </div>
          </label>
        `).join("")}
      </div>
    `;
  } else {
    const dq = store.db.live_quests?.groups?.find(g => g.group === "daily");
    const wq = store.db.live_quests?.groups?.find(g => g.group === "weekly");
    const mq = store.db.live_quests?.groups?.find(g => g.group === "monthly");
    subBody = `
      <div class="hud-card">
        <div class="flex-between" style="margin-bottom:6px;">
          <strong style="font-size:12px;">Live MCP Bridge Auto-Sync</strong>
          <span class="badge ${mcpStatus.rsltools_configured ? "pass" : "muted"}">
            ${mcpStatus.rsltools_configured ? "RSLTools Live (60s)" : "Not Configured"}
          </span>
        </div>
        <div class="muted-text" style="font-size:11px;margin-bottom:8px;">
          RSLTools MCP auto-refreshes Energy, Silver, Gems, DT/CB/Hydra/Chimera Keys, Quests &amp; Events every 60s.
          ${mcpStatus.gestal_configured ? "<br/>Gestal Headless MCP syncs Shards, Mercy, Roster &amp; Relics (no heavy UI)." : ""}
          ${mcpStatus.lastLiveUtc ? `<br/>Last live sync: <strong class="mono">${mcpStatus.lastLiveUtc.slice(11, 19)} UTC</strong>` : ""}
        </div>
        <div class="flex-row">
          <button class="btn btn-sm btn-primary" id="btn-hud-mcp-all">Sync All Live</button>
          <button class="btn btn-sm" id="btn-hud-mcp-rsl">RSLTools Only</button>
          <button class="btn btn-sm" id="btn-hud-open-sync">Settings</button>
        </div>
      </div>

      ${dq ? `
        <div class="hud-card">
          <strong style="font-size:12px;">Live Quests (RSLTools)</strong>
          <div style="margin-top:6px;font-size:11px;display:grid;gap:4px;">
            <div class="flex-between"><span>Daily Quests</span><strong class="mono">${dq.completed}/${dq.total} ${dq.readyToClaim > 0 ? `(${dq.readyToClaim} CLAIM!)` : ""}</strong></div>
            ${wq ? `<div class="flex-between"><span>Weekly Quests</span><strong class="mono">${wq.completed}/${wq.total}</strong></div>` : ""}
            ${mq ? `<div class="flex-between"><span>Monthly Quests</span><strong class="mono">${mq.completed}/${mq.total}</strong></div>` : ""}
          </div>
        </div>
      ` : ""}

      <div class="hud-card">
        <strong style="font-size:12px;">Fusion Readiness Snapshot</strong>
        <div style="margin-top:6px;font-size:11px;display:grid;gap:4px;">
          <div class="flex-between"><span>Summon Rush</span><strong class="mono">${plan.readiness.srPoints.toLocaleString()} / 3,500</strong></div>
          <div class="flex-between"><span>Sacreds / Voids / Anc</span><strong class="mono">${acc.shards_sacred} / ${acc.shards_void} / ${acc.shards_ancient}</strong></div>
          <div class="flex-between"><span>Silver</span><strong class="mono">${acc.silver_m}M / 25M</strong></div>
          <div class="flex-between"><span>Gems</span><strong class="mono">${acc.gems.toLocaleString()} / 1,500</strong></div>
        </div>
      </div>
    `;
  }

  return `
    <div class="hud-header">
      <div class="flex-row" style="gap:6px;">
        <span class="sync-dot ${mcpStatus.rsltools_configured || autoSyncState.watchedCount > 0 ? "" : "idle"}" title="Live MCP Auto-Sync Active"></span>
        <strong class="mono" id="hud-utc-clock" style="font-size:12px;color:var(--accent-gold);">${plan.utc.nowUtcIso.slice(11, 19)} UTC</strong>
      </div>
      <div class="flex-row" style="gap:4px;">
        <button class="btn btn-xs" id="btn-hud-mcp-quick" ${mcpStatus.syncing ? "disabled" : ""} title="Trigger full live RSLTools + Gestal sync">${mcpStatus.syncing ? "Syncing..." : "Sync All"}</button>
        <button class="btn btn-xs" id="btn-hud-weekend" title="Toggle 20m Weekend / 90m Standard">${plan.availMinutes <= 25 ? "90m" : "20m"}</button>
        <button class="btn btn-xs btn-primary" id="btn-exit-hud">Full</button>
      </div>
    </div>

    <div class="hud-hero ${plan.nextBestAction.urgency}">
      <div class="kpi-label" style="font-size:10px;">DO THIS RIGHT NOW • ${esc(plan.utc.dayName)}</div>
      <div style="font-weight:800;font-size:13px;margin:2px 0;">${esc(plan.nextBestAction.label)}</div>
      <div class="muted-text" style="font-size:11px;color:var(--text-secondary);">${esc(plan.nextBestAction.detail)}</div>
    </div>

    <div class="hud-card">
      <div class="flex-between">
        <span style="font-size:11px;font-weight:700;color:var(--text-secondary);">AUTO-REGEN ENERGY (20/hr)</span>
        <strong class="mono" style="font-size:13px;color:${en.isOvercapped ? "var(--status-fail)" : "var(--status-pass)"};">${en.curr} / ${en.cap} E</strong>
      </div>
      <div class="progress-track" style="margin:5px 0;">
        <div class="progress-fill ${en.isOvercapped ? "fail" : enPct > 85 ? "warn" : "pass"}" style="width:${enPct}%"></div>
      </div>
      <div class="flex-between muted-text" style="font-size:10px;">
        <span>${en.gainedSinceSnapshot > 0 ? `+${en.gainedSinceSnapshot} E auto-regened` : "Live estimate"}</span>
        <span>${en.isOvercapped ? "OVERCAPPED — DRAIN NOW!" : `Caps in ${en.timeToCapText}`}</span>
      </div>
      ${en.rslRunPlan ? `
        <div style="margin-top:6px;padding:5px 7px;border-radius:5px;background:rgba(52,211,153,0.1);border:1px solid rgba(52,211,153,0.3);font-size:11px;display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <strong style="color:var(--status-pass);">${esc(en.rslRunPlan.shortHudText)}</strong>
          <button class="btn btn-xs" data-toggle-cap-alert title="Alert when energy nears cap (${en.nearCapThreshold}/${en.cap})">${capAlertEnabled ? "🔔 On" : "🔕 Off"}</button>
        </div>
      ` : ""}
      <div class="hud-quick-btns">
        <button class="btn btn-xs" data-energy-delta="-14">-14 Mino</button>
        <button class="btn btn-xs" data-energy-delta="-16">-16 S20</button>
        <button class="btn btn-xs" data-energy-delta="-32">-32 Super</button>
        <button class="btn btn-xs" data-energy-set="0">Set 0</button>
        <button class="btn btn-xs" data-energy-delta="130">+130</button>
      </div>
    </div>

    <div class="hud-subnav">
      <button class="hud-subtab ${hudSubTab === "queue" ? "active" : ""}" data-hud-sub="queue">Queue (${openTasks.length})</button>
      <button class="hud-subtab ${hudSubTab === "keys" ? "active" : ""}" data-hud-sub="keys">Keys</button>
      <button class="hud-subtab ${hudSubTab === "sr" ? "active" : ""}" data-hud-sub="sr">SR (${dt.normCleared}/12)</button>
      <button class="hud-subtab ${hudSubTab === "sync" ? "active" : ""}" data-hud-sub="sync">Sync</button>
    </div>

    ${subBody}
  `;
}

// =========================================================================
// VIEW 1: COMMAND CENTER (TODAY'S PLAN)
// =========================================================================
function renderDashboard(plan) {
  const modeClass =
    plan.operatingMode === "FUSION_EXECUTION" ? "pass" :
    plan.operatingMode === "WEEKEND_TRIAGE" ? "void" :
    plan.operatingMode === "REBUILD_HOARD_LOCK" ? "warn" : "info";

  const alertsHtml = plan.criticalAlerts.length > 0
    ? `<div class="alerts-stack">
        ${plan.criticalAlerts.map(a => `
          <div class="alert ${a.severity}">
            <div class="alert-title">${esc(a.title)}</div>
            <div class="alert-body">${esc(a.detail)}</div>
          </div>
        `).join("")}
      </div>`
    : "";

  const overlapHtml = plan.overlaps.recommendations.length > 0
    ? plan.overlaps.recommendations.map(r => `
        <div class="alert ${r.severity}" style="margin-bottom:8px;">
          <div class="alert-title">${esc(r.title)}</div>
          <div class="alert-body">${esc(r.detail)}</div>
        </div>
      `).join("")
    : `<div class="muted-text">No active event overlaps detected in the next 48 hours. Follow the Off-Season Energy Waterfall below.</div>`;

  const completedCount = plan.selectedTasks.filter(t => t.completed).length;
  const orderedTasks = [
    ...plan.selectedTasks.filter(t => !t.completed),
    ...plan.selectedTasks.filter(t => t.completed)
  ];
  const topActiveWf = plan.energy.waterfall.find(w => w.activeToday);

  return `
    ${alertsHtml}

    <div class="grid-4">
      <div class="kpi-card">
        <div class="kpi-label">Operating Mode (Stage 2)</div>
        <div style="margin:6px 0;"><span class="badge ${modeClass}">${esc(plan.modeLabel)}</span></div>
        <div class="kpi-foot">${esc(plan.modeDescription)}</div>
      </div>

      <div class="kpi-card">
        <div class="flex-between">
          <div class="kpi-label">Live Auto-Regen Energy (20 E/hr)</div>
          <div class="flex-row" style="gap:4px;">
            <button class="btn btn-xs" data-toggle-cap-alert title="Chime + alert when Energy reaches ${plan.energy.nearCapThreshold}/${plan.energy.cap}">${capAlertEnabled ? "🔔 Cap Alert: ON" : "🔕 Cap Alert: OFF"}</button>
            <button class="btn btn-xs" id="btn-test-cap-ping" title="Test the near-cap chime">Test</button>
          </div>
        </div>
        <div class="kpi-value num" style="color:${plan.energy.isOvercapped ? "var(--status-fail)" : plan.energy.isNearCap ? "var(--status-warn)" : "var(--status-pass)"}">
          ${plan.energy.curr} / ${plan.energy.cap} E
        </div>
        <div class="kpi-foot">
          ${plan.energy.isOvercapped
            ? `OVERCAPPED! Losing 20 E/hr (~${plan.energy.overcapLossGemsPerDay} Gems/day)`
            : `Caps in ${plan.energy.timeToCapText} ${plan.energy.gainedSinceSnapshot > 0 ? `(+${plan.energy.gainedSinceSnapshot} auto)` : ""} • Alert at ${plan.energy.nearCapThreshold}+ E`}
        </div>
        <div class="hud-quick-btns">
          <button class="btn btn-xs" data-energy-delta="-14">-14</button>
          <button class="btn btn-xs" data-energy-delta="-16">-16</button>
          <button class="btn btn-xs" data-energy-delta="-32">-32</button>
          <button class="btn btn-xs" data-energy-set="0">0</button>
          <button class="btn btn-xs" data-energy-delta="130">+130</button>
        </div>
      </div>

      <div class="kpi-card">
        <div class="kpi-label">Fusion Readiness Gate</div>
        <div style="margin:6px 0;"><span class="badge ${plan.readiness.verdictClass}">${esc(plan.readiness.verdict)}</span></div>
        <div class="kpi-foot">
          SR: <strong class="mono">${plan.readiness.srPoints.toLocaleString()}</strong>/3,500 •
          Silver: <strong class="mono">${store.db.account_snapshot.silver_m}M</strong>/25M •
          Gems: <strong class="mono">${store.db.account_snapshot.gems.toLocaleString()}</strong>/1,500
        </div>
      </div>

      <div class="kpi-card">
        <div class="kpi-label">Today's UTC Affinity (${esc(plan.utc.dayName)})</div>
        <div class="kpi-value" style="font-size:18px;color:${plan.utc.isSundayVoid ? "var(--accent-void)" : "var(--accent-gold)"}">
          ${esc(plan.utc.todayAffinity.keepOpen)}
        </div>
        <div class="kpi-foot">${esc(plan.utc.todayAffinity.itNote)}</div>
      </div>
    </div>

    <div class="grid-main section-gap">
      <div>
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Today's Priority Queue (Time-Budget Knapsack: ${plan.usedMinutes}m / ${plan.availMinutes}m)</h2>
              <p class="card-subtitle">Ranked by Irreversible Decay (Stage 1) &amp; Gem-Equivalent Value per Minute (Stage 5) • ${completedCount}/${plan.selectedTasks.length} completed</p>
            </div>
            <div class="flex-row">
              <button class="btn btn-sm" data-preset-min="20">Weekend (20m)</button>
              <button class="btn btn-sm" data-preset-min="90">Standard (90m)</button>
            </div>
          </div>

          ${orderedTasks.map(t => `
            <div class="task-item ${t.completed ? "done" : ""}">
              <input type="checkbox" data-toggle-task="${esc(t.id)}" ${t.completed ? "checked" : ""} />
              <div class="task-body">
                <div class="task-title">${esc(t.title)}</div>
                <div class="task-meta">
                  <span class="badge ${t.tier === "A_CORE" ? "gold" : t.tier === "B_WEEKEND" ? "info" : "muted"}">
                    ${t.tier === "A_CORE" ? "TIER A: NEVER SKIP" : t.tier === "B_WEEKEND" ? "TIER B: HIGH ROI" : "TIER C: FULL SESSION"}
                  </span>
                  <span class="badge muted mono">${t.estMinutes}m</span>
                  <span class="badge pass mono">~${t.gemEqPerMin} gem-eq/m</span>
                  <span class="muted-text">${esc(t.resetLabel)}</span>
                </div>
                <div class="task-reason">${esc(t.reason)}</div>
              </div>
            </div>
          `).join("")}

          ${plan.deferredTasks.length > 0 ? `
            <div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border);">
              <div class="flex-between" style="margin-bottom:8px;">
                <strong style="font-size:13px;color:var(--text-secondary);">Safe to Skip Guilt-Free Today (Outside ${plan.availMinutes}m Budget)</strong>
                <span class="badge void">${plan.deferredTasks.length} deferred</span>
              </div>
              ${plan.deferredTasks.map(t => `
                <div class="task-item" style="opacity:0.7;background:var(--bg-root);">
                  <div class="task-body">
                    <div class="flex-between">
                      <span style="font-weight:600;font-size:12px;">${esc(t.title)}</span>
                      <span class="muted-text mono">${t.estMinutes}m • ~${t.gemEqValue} gem-eq</span>
                    </div>
                    <div class="muted-text">${esc(t.reason)}</div>
                  </div>
                </div>
              `).join("")}
            </div>
          ` : ""}
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:16px;">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Event Overlap &amp; Double-Dip Radar (Stage 3)</h2>
              <p class="card-subtitle">Live and next-48h fusion / tournament windows</p>
            </div>
            <button class="btn btn-sm" data-goto-tab="schedule">Edit Events</button>
          </div>
          ${overlapHtml}
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Expiring Natural Energy Waterfall (Stage 4)</h2>
              <p class="card-subtitle">Route leftover daily energy (<130 cap) in strict zero-conflict order</p>
            </div>
          </div>
          ${plan.energy.waterfall.map(w => {
            const isTopSink = topActiveWf && topActiveWf.priority === w.priority;
            return `
            <div class="waterfall-step ${isTopSink ? "active" : ""}" style="${isTopSink ? "border-color:var(--status-pass);background:rgba(52,211,153,0.08);" : ""}">
              <div class="wf-num" style="${isTopSink ? "background:var(--status-pass);color:#0b0e14;border-color:var(--status-pass);" : ""}">${w.priority}</div>
              <div style="flex:1;">
                <div class="flex-between">
                  <strong style="font-size:13px;">${esc(w.title)}</strong>
                  <div class="flex-row" style="gap:5px;">
                    ${isTopSink ? `<span class="badge pass">DO THIS NOW</span>` : ""}
                    <span class="badge ${isTopSink ? "gold" : w.activeToday ? "info" : "muted"}">${esc(w.status)}</span>
                  </div>
                </div>
                <div class="muted-text" style="margin-top:3px;">${esc(w.reason)}</div>
                ${isTopSink && plan.energy.rslRunPlan ? `
                  <div style="margin-top:6px;padding:6px 9px;border-radius:6px;background:var(--bg-root);border:1px solid rgba(52,211,153,0.4);font-size:12px;">
                    <strong style="color:var(--status-pass);">RSLTools Run Plan:</strong> ${esc(plan.energy.rslRunPlan.summaryText)}
                    <span class="muted-text"> • ${esc(plan.energy.rslRunPlan.note)}</span>
                  </div>
                ` : ""}
              </div>
            </div>
          `;
          }).join("")}
        </div>

        ${plan.blockerReports.length > 0 ? `
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Doom Tower &amp; Active Blocker (Stage 6)</h2>
                <p class="card-subtitle">Normal: <strong>${plan.doomTower.normFloor}/120</strong> (SR ${plan.doomTower.normCleared}/12) • Hard: <strong>F${plan.doomTower.hardFloor}/120</strong> (SR ${plan.doomTower.hardCleared}/${plan.doomTower.hardUnlocked} unlocked)</p>
              </div>
              <button class="btn btn-primary btn-sm" data-goto-tab="blockers">Track Secret Rooms &amp; Gates</button>
            </div>
            <div class="alert info">
              <div class="alert-title">${esc(plan.blockerReports[0].blocker.stage_name)} — ${esc(plan.blockerReports[0].eval.selectedTier.id)}</div>
              <div class="alert-body">${esc(plan.blockerReports[0].eval.zeroKeyLeakAdvice)}</div>
            </div>
          </div>
        ` : ""}
      </div>
    </div>
  `;
}

function renderTrendChartSvg(rows, field, opts) {
  const { label, unit, color, floorVal, floorLabel } = opts;
  const pts = (rows || [])
    .map(r => ({ t: r.recorded_utc, v: r[field] }))
    .filter(p => p.v !== null && p.v !== undefined && !isNaN(Number(p.v)));

  if (pts.length === 0) {
    return `
      <div class="trend-card">
        <div class="flex-between"><strong style="font-size:13px;">${esc(label)}</strong><span class="badge muted">No points yet</span></div>
        <div class="muted-text" style="padding:26px 0;text-align:center;">Waiting for live Windows pushes to record history...</div>
      </div>
    `;
  }

  const values = pts.map(p => Number(p.v));
  const firstVal = values[0];
  const lastVal = values[values.length - 1];
  const delta = Number((lastVal - firstVal).toFixed(2));
  const maxBase = Math.max(...values, floorVal || 0);
  const minBase = Math.min(...values, floorVal !== null && floorVal !== undefined ? Math.min(...values) : 0);
  const pad = Math.max(1, (maxBase - minBase) * 0.14);
  const yMin = Math.max(0, minBase - pad);
  const yMax = maxBase + pad;

  const W = 320;
  const H = 100;
  const xFor = (i) => pts.length === 1 ? W / 2 : 8 + (i / (pts.length - 1)) * (W - 16);
  const yFor = (v) => H - 8 - ((v - yMin) / Math.max(0.001, yMax - yMin)) * (H - 18);

  const coords = pts.map((p, i) => `${xFor(i).toFixed(1)},${yFor(Number(p.v)).toFixed(1)}`);
  const linePath = pts.length > 1 ? `M ${coords.join(" L ")}` : "";
  const areaPath = pts.length > 1
    ? `M ${xFor(0).toFixed(1)},${H - 8} L ${coords.join(" L ")} L ${xFor(pts.length - 1).toFixed(1)},${H - 8} Z`
    : "";
  const floorY = floorVal !== null && floorVal !== undefined ? yFor(floorVal) : null;
  const gradId = `grad-${field}-${Math.random().toString(36).slice(2, 7)}`;

  const deltaCls = delta > 0 ? "pass" : delta < 0 ? "fail" : "muted";
  const deltaStr = `${delta > 0 ? "+" : ""}${delta.toLocaleString()}${unit}`;
  const fmtTime = (iso) => String(iso || "").slice(5, 16).replace("T", " ");

  return `
    <div class="trend-card">
      <div class="flex-between">
        <div>
          <strong style="font-size:13px;">${esc(label)}</strong>
          <div class="muted-text" style="font-size:11px;">Latest: <strong class="mono" style="color:var(--text-primary);">${lastVal.toLocaleString()}${esc(unit)}</strong></div>
        </div>
        <span class="badge ${deltaCls} mono">${esc(deltaStr)}</span>
      </div>

      <svg class="trend-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)} trend chart">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${color}" stop-opacity="0.32" />
            <stop offset="100%" stop-color="${color}" stop-opacity="0.02" />
          </linearGradient>
        </defs>
        ${floorY !== null && floorY >= 4 && floorY <= H - 4 ? `
          <line x1="6" y1="${floorY.toFixed(1)}" x2="${W - 6}" y2="${floorY.toFixed(1)}" stroke="#fbbf24" stroke-width="1" stroke-dasharray="4 3" opacity="0.7" />
          <text x="${W - 8}" y="${Math.max(11, floorY - 3).toFixed(1)}" fill="#fbbf24" font-size="9" text-anchor="end" font-family="monospace">${esc(floorLabel || "")}</text>
        ` : ""}
        ${areaPath ? `<path d="${areaPath}" fill="url(#${gradId})" />` : ""}
        ${linePath ? `<path d="${linePath}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />` : ""}
        ${pts.map((p, i) => `
          <circle cx="${xFor(i).toFixed(1)}" cy="${yFor(Number(p.v)).toFixed(1)}" r="${i === pts.length - 1 ? 3.5 : 2.3}" fill="${color}" stroke="#0b0e14" stroke-width="1">
            <title>${esc(fmtTime(p.t))} UTC — ${Number(p.v).toLocaleString()}${esc(unit)}</title>
          </circle>
        `).join("")}
      </svg>

      <div class="trend-footer mono">
        <span>${esc(fmtTime(pts[0].t))}</span>
        <span>Min ${Math.min(...values).toLocaleString()} • Max ${Math.max(...values).toLocaleString()}</span>
        <span>${esc(fmtTime(pts[pts.length - 1].t))}</span>
      </div>
    </div>
  `;
}

function renderResourceTrendsCard(plan) {
  const rows = historyData?.rows || [];
  const totalRows = historyData?.total_rows || rows.length;
  const storageTag = historyData?.storage === "sqlite" ? `SQLite (${totalRows} snapshots)` : "Local History";
  const cap = store.db.account_snapshot?.energy_cap || 130;

  return `
    <div class="card section-gap">
      <div class="card-header">
        <div>
          <h2 class="card-title">Resource History &amp; Rebuild Trend Charts</h2>
          <p class="card-subtitle">Automatically recorded by Linux Mint SQLite on every significant resource change or 15-minute live push • <strong>${esc(storageTag)}</strong></p>
        </div>
        <div class="flex-row">
          ${["24h", "7d", "30d", "all"].map(rk => `
            <button class="btn btn-sm ${historyRange === rk ? "btn-primary" : ""}" data-history-range="${rk}">
              ${rk === "all" ? "All Time" : rk.toUpperCase()}
            </button>
          `).join("")}
        </div>
      </div>

      <div class="trend-grid">
        ${renderTrendChartSvg(rows, "gems", { label: "Liquid Gems", unit: " G", color: "#f5b942", floorVal: 1500, floorLabel: "1,500 Floor" })}
        ${renderTrendChartSvg(rows, "silver_m", { label: "Liquid Silver", unit: "M", color: "#60a5fa", floorVal: 25, floorLabel: "25M Floor" })}
        ${renderTrendChartSvg(rows, "sr_points", { label: "Summon Rush Bank", unit: " pts", color: "#b37bff", floorVal: 3500, floorLabel: "3,500 SR Min" })}
        ${renderTrendChartSvg(rows, "energy_curr", { label: "Active Energy", unit: " E", color: "#34d399", floorVal: cap, floorLabel: `${cap} Cap` })}
      </div>
    </div>
  `;
}

function renderRepeatableCcFusionsCard(plan) {
  const cf = plan.ccFusions;
  if (!cf) return "";
  const bm = cf.broadmaw;
  const rk = cf.relickeeper;

  const renderIngRow = (ing) => {
    const hasLive = ing.owned !== null;
    const cls = !hasLive ? "muted" : (ing.prepped > 0 ? "pass" : ing.owned > 0 ? "warn" : "fail");
    const status = !hasLive
      ? "Update mcp-sync.ps1"
      : (ing.prepped > 0 ? `${ing.owned} owned (${ing.prepped} ready)` : ing.owned > 0 ? `${ing.owned} owned (level/ascend)` : "0 owned");
    return `
      <div class="flex-between" style="padding:5px 0;border-bottom:1px solid rgba(38,50,72,0.5);font-size:12px;">
        <div>
          <strong>${esc(ing.name)}</strong>
          <div class="muted-text" style="font-size:10px;">${esc(ing.source)}</div>
        </div>
        <span class="badge ${cls}" style="font-size:10px;">${esc(status)}</span>
      </div>
    `;
  };

  return `
    <div class="card section-gap">
      <div class="card-header">
        <div>
          <h2 class="card-title">Repeatable Champ Chase Fusion Prep (Broadmaw 350 pts &amp; Relickeeper 250 pts)</h2>
          <p class="card-subtitle">
            ${cf.synced
              ? `Live Rare vault scan (${cf.totalRaresScanned} Rares checked) • Ready to Fuse Now: <strong class="mono" style="color:var(--status-pass);">${cf.readyPoints.toLocaleString()} pts</strong> • Potential w/ Pre-Leveling: <strong class="mono" style="color:var(--accent-gold);">${cf.potentialPoints.toLocaleString()} pts</strong>`
              : "Pre-level &amp; ascend ingredients off-season, then click Fuse ONLY during Champion Chase! Update mcp-sync.ps1 to auto-scan all Rares in your vault."}
          </p>
        </div>
        <span class="badge ${cf.synced ? (store.db.account_snapshot?.brews_synced_live ? "pass" : "void") : "muted"}">${cf.synced ? (store.db.account_snapshot?.brews_synced_live ? "LIVE • DIRECT RAID" : "LIVE • GESTAL RARES") : "AWAITING SYNC UPDATE"}</span>
      </div>

      <div class="alert info" style="margin-bottom:12px;">
        <div class="alert-title">Tag Arena Bazaar Tip (Gold Bars: ${cf.goldBars.toLocaleString()})</div>
        <div class="alert-body">${esc(cf.bazaarAdvice)}</div>
      </div>

      <div class="grid-2">
        <div style="background:var(--bg-root);border:1px solid var(--border);border-radius:var(--radius-sm);padding:12px;">
          <div class="flex-between" style="margin-bottom:6px;">
            <div>
              <strong style="font-size:14px;">Broadmaw (Void Epic — +350 CC pts)</strong>
              <div class="muted-text" style="font-size:11px;">${esc(bm.reqLabel)} • ${esc(bm.efficiencyNote)}</div>
            </div>
            <span class="badge ${bm.setsReady > 0 ? "pass" : bm.setsOwned > 0 ? "gold" : "muted"}">
              ${bm.setsReady} ready / ${bm.setsOwned} owned
            </span>
          </div>
          ${bm.ingredients.map(renderIngRow).join("")}
        </div>

        <div style="background:var(--bg-root);border:1px solid var(--border);border-radius:var(--radius-sm);padding:12px;">
          <div class="flex-between" style="margin-bottom:6px;">
            <div>
              <strong style="font-size:14px;">Relickeeper (Force Epic — +250 CC pts)</strong>
              <div class="muted-text" style="font-size:11px;">${esc(rk.reqLabel)} • ${esc(rk.efficiencyNote)}</div>
            </div>
            <span class="badge ${rk.setsReady > 0 ? "pass" : rk.setsOwned > 0 ? "gold" : "muted"}">
              ${rk.setsReady} ready / ${rk.setsOwned} owned
            </span>
          </div>
          ${rk.ingredients.map(renderIngRow).join("")}
          <details style="margin-top:8px;">
            <summary class="muted-text" style="cursor:pointer;font-size:11px;">Justiciar Sub-Fusion Ingredients (${rk.justiciarCraftable} craftable for +50 bonus CC pts)</summary>
            <div style="margin-top:4px;">
              ${rk.justiciarSubs.map(renderIngRow).join("")}
            </div>
          </details>
        </div>
      </div>
    </div>
  `;
}

// =========================================================================
// VIEW 1B: UNIFIED RESOURCE BANK & TARGET INVENTORY
// =========================================================================
function renderBank(plan) {
  const acc = store.db.account_snapshot;
  const verified = acc.manual_bank_verified || {};
  const pb = acc.portal_bank || {};

  const isDirectLive = Boolean(acc.brews_synced_live || acc.tomes_synced_live || acc.inbox_synced_live);
  const isItemLiveDirect = (item) => {
    if (item.section === "tomes" && acc.tomes_synced_live) return true;
    if (item.section === "inbox" && acc.inbox_synced_live) return true;
    if (item.section === "brews_chickens" && acc.brews_synced_live) return true;
    return false;
  };

  const renderSourceBadge = (item, rawVal) => {
    if (isItemLiveDirect(item)) return `<span class="badge pass" style="font-size:10px;">LIVE • Direct Raid</span>`;
    if (item.source === "live_rsl") return `<span class="badge pass" style="font-size:10px;">${isDirectLive ? "LIVE • Direct Raid" : "LIVE • RSLTools"}</span>`;
    if (item.source === "live_gestal") return `<span class="badge ${isDirectLive ? "pass" : "void"}" style="font-size:10px;">${isDirectLive ? "LIVE • Direct Raid" : "LIVE • Gestal"}</span>`;
    if (item.source === "live_gestal_opt") {
      return (rawVal !== undefined && rawVal !== null)
        ? `<span class="badge ${isDirectLive ? "pass" : "void"}" style="font-size:10px;">${isDirectLive ? "LIVE • Direct Raid" : "LIVE • Gestal"}</span>`
        : `<span class="badge muted" style="font-size:10px;">SYNC OPTIONAL</span>`;
    }
    if (item.source === "hybrid_gestal") {
      if (acc.food_synced_live) return `<span class="badge ${isDirectLive ? "pass" : "void"}" style="font-size:10px;">${isDirectLive ? "LIVE • Direct Raid" : "LIVE • Gestal"}</span>`;
      return verified[item.section]
        ? `<span class="badge info" style="font-size:10px;">MANUAL</span>`
        : `<span class="badge warn" style="font-size:10px;">ENTER / SYNC</span>`;
    }
    if (item.source === "hybrid_mysteries") {
      if (acc.mysteries_synced_live) return `<span class="badge ${isDirectLive ? "pass" : "void"}" style="font-size:10px;">${isDirectLive ? "LIVE • Direct Raid" : "LIVE • Gestal"}</span>`;
      return verified[item.section]
        ? `<span class="badge info" style="font-size:10px;">MANUAL</span>`
        : `<span class="badge warn" style="font-size:10px;">ENTER / SYNC</span>`;
    }
    if (item.source === "live_rsl_opt") {
      return (rawVal !== undefined && rawVal !== null)
        ? `<span class="badge pass" style="font-size:10px;">${isDirectLive ? "LIVE • Direct Raid" : "LIVE • RSLTools"}</span>`
        : `<span class="badge muted" style="font-size:10px;">OPTIONAL</span>`;
    }
    const isVer = Boolean(verified[item.section] || (item.section === "brews_chickens" && verified.vault));
    return isVer
      ? `<span class="badge info" style="font-size:10px;">MANUAL (SAVED)</span>`
      : `<span class="badge warn" style="font-size:10px;">ENTER REAL #</span>`;
  };

  const renderBankSection = (title, subtitle, items) => {
    const visibleItems = items.filter(item => {
      const rawVal = acc[item.key];
      const isLiveHybrid = isItemLiveDirect(item) || (item.source === "hybrid_gestal" && Boolean(acc.food_synced_live)) || (item.source === "hybrid_mysteries" && Boolean(acc.mysteries_synced_live));
      const isManual = !isLiveHybrid && (item.source === "manual" || item.source === "hybrid_gestal" || item.source === "hybrid_mysteries");
      const isUnsetOpt = (item.source === "live_rsl_opt" || item.source === "live_gestal_opt") && (rawVal === undefined || rawVal === null);
      const val = isUnsetOpt ? 0 : Number(rawVal ?? 0);
      const isUnverifiedManual = isManual && !(verified[item.section] || (item.section === "brews_chickens" && verified.vault));
      if (bankFilter === "manual") return isManual;
      if (bankFilter === "goal") return !isUnsetOpt && !isUnverifiedManual && item.target > 0 && val >= item.target;
      if (bankFilter === "attention") return isUnverifiedManual || (!isUnsetOpt && item.min > 0 && val < item.min);
      return true;
    });
    if (visibleItems.length === 0) return "";

    return `
    <div class="card section-gap">
      <div class="card-header">
        <div>
          <h2 class="card-title">${esc(title)}</h2>
          <p class="card-subtitle">${esc(subtitle)}</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Resource</th>
              <th>Source</th>
              <th>You Have</th>
              <th>Min Floor</th>
              <th>Goal Target</th>
              <th>Gap vs Goal</th>
              <th>Progress</th>
            </tr>
          </thead>
          <tbody>
            ${visibleItems.map(item => {
              const rawVal = acc[item.key];
              const isLiveHybrid = isItemLiveDirect(item) || (item.source === "hybrid_gestal" && Boolean(acc.food_synced_live)) || (item.source === "hybrid_mysteries" && Boolean(acc.mysteries_synced_live));
              const isManual = !isLiveHybrid && (item.source === "manual" || item.source === "hybrid_gestal" || item.source === "hybrid_mysteries");
              const isUnsetOpt = (item.source === "live_rsl_opt" || item.source === "live_gestal_opt") && (rawVal === undefined || rawVal === null);
              const val = isUnsetOpt ? 0 : (item.key === "cb_keys_remaining" && plan.liveCbKeys ? plan.liveCbKeys.keys : Number(rawVal ?? 0));
              const isUnverifiedManual = isManual && !(verified[item.section] || (item.section === "brews_chickens" && verified.vault));
              const pct = item.target > 0 ? Math.min(100, Math.round((val / item.target) * 100)) : 100;
              const deltaGoal = Number((val - item.target).toFixed(2));
              const cls = isUnsetOpt || isUnverifiedManual ? "muted" : (val >= item.target ? "pass" : val >= item.min ? "info" : "fail");
              const extraNote = (item.key === "cb_keys_remaining" && plan.liveCbKeys?.nextInText)
                ? ` (${plan.liveCbKeys.nextInText})`
                : (item.key === "brews_total" && acc.brews_synced_live)
                  ? ` (M:${acc.brews_magic || 0} F:${acc.brews_force || 0} S:${acc.brews_spirit || 0} V:${acc.brews_void || 0}${acc.xp_barrels ? ` • ${acc.xp_barrels} Barrel` : ""})`
                  : (item.key === "chickens_5" && acc.feasts)
                    ? ` (+${acc.feasts} Feast)`
                    : "";
              return `
                <tr>
                  <td>
                    <strong>${esc(item.label)}</strong>
                    <div class="muted-text" style="font-size:11px;">${esc(item.why)}</div>
                  </td>
                  <td>${renderSourceBadge(item, rawVal)}</td>
                  <td class="num">
                    ${isManual
                      ? `<input type="number" min="0" step="${item.key === "silver_m" ? "0.1" : "1"}" class="bank-input" data-bank-field="${esc(item.key)}" data-bank-section="${esc(item.section || "vault")}" value="${val}" />`
                      : (isUnsetOpt
                          ? `<span class="muted-text">—</span>`
                          : `<strong>${val.toLocaleString()}${esc(item.unit)}</strong><span class="muted-text" style="font-size:10px;">${esc(extraNote)}</span>`)}
                  </td>
                  <td class="num muted-text">${item.min.toLocaleString()}${esc(item.unit)}</td>
                  <td class="num"><strong>${item.target.toLocaleString()}${esc(item.unit)}</strong></td>
                  <td class="num" style="color:${isUnsetOpt || isUnverifiedManual ? "var(--text-muted)" : (deltaGoal >= 0 ? "var(--status-pass)" : "var(--status-warn)")}">
                    ${isUnsetOpt ? "Optional" : (isUnverifiedManual ? "Enter count" : (deltaGoal >= 0 ? `+${deltaGoal.toLocaleString()}${esc(item.unit)}` : `Need ${Math.abs(deltaGoal).toLocaleString()}${esc(item.unit)}`))}
                  </td>
                  <td style="min-width:110px;">
                    <div class="progress-track"><div class="progress-fill ${cls === "info" ? "gold" : cls}" style="width:${isUnsetOpt ? 0 : pct}%"></div></div>
                  </td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
  };

  const potionsVerified = Boolean(acc.potions_synced_live || verified.potions);
  const allBankItems = [
    ...BANK_CATALOG.currencies,
    ...BANK_CATALOG.shards,
    ...BANK_CATALOG.foodPipeline,
    ...BANK_CATALOG.upgradeVault,
    ...BANK_CATALOG.soulsAndAscension,
    ...BANK_CATALOG.forgeAndClan
  ];
  const atGoalCount = allBankItems.filter(it => {
    if (it.source === "manual" && !isItemLiveDirect(it) && !(verified[it.section] || (it.section === "brews_chickens" && verified.vault))) return false;
    if (it.source === "hybrid_gestal" && !acc.food_synced_live && !verified[it.section]) return false;
    if (it.source === "hybrid_mysteries" && !acc.mysteries_synced_live && !verified[it.section]) return false;
    if ((it.source === "live_rsl_opt" || it.source === "live_gestal_opt") && acc[it.key] == null) return false;
    return Number(acc[it.key] ?? 0) >= it.target;
  }).length;
  const unverifiedSections = [
    ...(!acc.potions_synced_live && !verified.potions ? ["Potions"] : []),
    ...(!acc.tomes_synced_live && !verified.tomes ? ["Skill Tomes"] : []),
    ...(!acc.inbox_synced_live && !verified.inbox ? ["Inbox Refills"] : []),
    ...(!acc.brews_synced_live && !(verified.brews_chickens || verified.vault) ? ["Brews & Chickens"] : []),
    ...(!verified.portal_bank ? ["Portal Bank"] : [])
  ];
  const unverifiedCount = unverifiedSections.length;

  const total5StarFoodPool = Number(acc.chickens_5 || 0) + Number(acc.food_5_ready || 0);
  const ready6StarsNow = Math.floor(total5StarFoodPool / 5);
  const rem5StarNeed = total5StarFoodPool % 5 === 0 ? 0 : (5 - (total5StarFoodPool % 5));
  const foodSummaryNote = `Instant 6★ Ready Now: ${ready6StarsNow} (${total5StarFoodPool} total 5★ food + 5★ chickens${rem5StarNeed > 0 ? `, need ${rem5StarNeed} more for next 6★` : ""}) • Maxed Pipeline: ${Number(acc.food_4_max || 0)}× 4★(40), ${Number(acc.food_3_max || 0)}× 3★(30), ${Number(acc.food_2_max || 0)}× 2★(20)`;

  const showPotionsCard = bankFilter === "all" || bankFilter === "attention" || bankFilter === "goal" || (bankFilter === "manual" && !acc.potions_synced_live);
  const showPortalCard = bankFilter === "all" || bankFilter === "manual" || (bankFilter === "attention" && !verified.portal_bank);

  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Complete F2P Resource Bank &amp; Target Goals</h2>
          <p class="card-subtitle">${isDirectLive
            ? "Powered by <strong>Direct Raid 12.x Live Sync</strong> — Brews, Chickens, Skill Tomes, Inbox Refills, Potions, Shards, Food &amp; Keys all sync directly from live Raid!"
            : "Powered by <strong>Gestal Live Sync</strong> — only Skill Tomes, Brews/Chickens, Inbox Refills &amp; Portal Bank are manual."}</p>
        </div>
        <div class="flex-row">
          <button class="btn btn-sm" id="btn-bank-sync-now" ${mcpStatus.syncing ? "disabled" : ""}>${mcpStatus.syncing ? "Syncing..." : "Sync Live Resources"}</button>
          <button class="btn btn-primary" id="btn-save-bank-all">Save Manual Bank Counts</button>
        </div>
      </div>

      <div class="flex-row" style="margin-bottom:12px;">
        <span class="muted-text" style="font-size:12px;">Filter:</span>
        <button class="btn btn-sm ${bankFilter === "all" ? "btn-primary" : ""}" data-bank-filter="all">All Resources</button>
        <button class="btn btn-sm ${bankFilter === "attention" ? "btn-primary" : ""}" data-bank-filter="attention">Below Min / Unentered</button>
        <button class="btn btn-sm ${bankFilter === "goal" ? "btn-primary" : ""}" data-bank-filter="goal">At Goal ✓</button>
        <button class="btn btn-sm ${bankFilter === "manual" ? "btn-primary" : ""}" data-bank-filter="manual">Manual Items Only</button>
      </div>

      ${unverifiedCount > 0 ? `
        <div class="alert info" style="margin-bottom:12px;">
          <div class="alert-title">Only ${unverifiedCount} manual section(s) left to enter: ${esc(unverifiedSections.join(", "))}</div>
          <div class="alert-body">Click <strong>Manual Items Only</strong> above to quickly fill in those few items Gestal doesn't save to disk, then click <strong>Save Manual Bank Counts</strong>. Everything else syncs live automatically!</div>
        </div>
      ` : ""}

      <div class="grid-4">
        <div class="kpi-card">
          <div class="kpi-label">Live Energy &amp; Power</div>
          <div class="kpi-value num" style="color:${plan.energy.isOvercapped ? "var(--status-fail)" : "var(--status-pass)"}">${plan.energy.curr} / ${plan.energy.cap} E</div>
          <div class="kpi-foot">${plan.energy.isOvercapped ? "Drain below cap!" : `Caps in ${plan.energy.timeToCapText}`}${acc.account_power ? ` • ${(acc.account_power / 1000000).toFixed(2)}M Power` : ""}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Summon Rush Bank</div>
          <div class="kpi-value num">${plan.readiness.srPoints.toLocaleString()} <span style="font-size:12px;color:var(--text-muted);">/ 3,500</span></div>
          <div class="kpi-foot">${acc.shards_sacred}S • ${acc.shards_primal || 0}P • ${acc.shards_void}V • ${acc.shards_ancient}A • ${acc.shards_mystery || 0}M</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Liquid Silver / Gems</div>
          <div class="kpi-value num">${acc.silver_m}M <span style="font-size:13px;color:var(--accent-gold);">• ${Number(acc.gems || 0).toLocaleString()} G</span></div>
          <div class="kpi-foot">Floors: 25M Silver • 1,500 Gems</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Items At Goal</div>
          <div class="kpi-value num">${atGoalCount} / ${allBankItems.length}</div>
          <div class="kpi-foot">${acc.potions_synced_live ? "Potions & Shards LIVE" : (potionsVerified ? "Potions verified" : "Potions not entered")}</div>
        </div>
      </div>
    </div>

    ${renderBankSection("Core Currencies & Energy", "Live from Gestal (Gems, Silver, Multi-Battles) + Inbox Energy Refills (manual)", BANK_CATALOG.currencies)}
    ${renderBankSection("Summoning Shards", "All 5 shard types + Remnant Fragments synced live from Gestal", BANK_CATALOG.shards)}

    ${showPotionsCard ? `
    <div class="card section-gap">
      <div class="card-header">
        <div>
          <h2 class="card-title">Ascension Potions Bank (All 5 Keeps)</h2>
          <p class="card-subtitle">Fusion-ready buffer = enough potions to ascend 4 fusion Epics + 1 Legendary immediately (<strong>Void Keep ONLY opens Sundays</strong>)</p>
        </div>
        <span class="badge ${acc.potions_synced_live ? (isDirectLive ? "pass" : "void") : potionsVerified ? "pass" : "warn"}">${acc.potions_synced_live ? (isDirectLive ? "LIVE • DIRECT RAID" : "LIVE • GESTAL") : potionsVerified ? "USER VERIFIED" : "NOT ENTERED YET"}</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Keep</th>
              <th>Lesser (Have / Want)</th>
              <th>Greater (Have / Want)</th>
              <th>Superior (Have / Want)</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${Object.entries(POTION_TARGETS).map(([k, t]) => {
              const have = (acc.potions && acc.potions[k]) || { lesser: 0, greater: 0, superior: 0 };
              const ok = potionsVerified && have.lesser >= t.lesser && have.greater >= t.greater && have.superior >= t.superior;
              if (bankFilter === "goal" && !ok) return "";
              if (bankFilter === "attention" && ok) return "";
              const statusBadge = !potionsVerified
                ? `<span class="badge warn">ENTER REAL #</span>`
                : (ok ? `<span class="badge pass">AT GOAL</span>` : `<span class="badge ${k === "void" ? "fail" : "warn"}">NEED MORE</span>`);
              const cell = (tier, target) => acc.potions_synced_live
                ? `<strong style="color:${(have[tier] || 0) >= target ? "var(--status-pass)" : "var(--status-warn)"};">${have[tier] || 0}</strong> <span class="muted-text">/ ${target}</span>`
                : `<input type="number" min="0" class="bank-potion-input" data-bank-potion-keep="${k}" data-bank-potion-tier="${tier}" value="${have[tier] || 0}" /> <span class="muted-text">/ ${target}</span>`;
              return `
                <tr class="${k === "void" ? "highlight-row" : ""}">
                  <td><strong style="text-transform:capitalize;">${k} Keep</strong>${k === "void" ? ` <span class="badge void" style="font-size:9px;">SUN ONLY</span>` : ""}</td>
                  <td class="num">${cell("lesser", t.lesser)}</td>
                  <td class="num">${cell("greater", t.greater)}</td>
                  <td class="num">${cell("superior", t.superior)}</td>
                  <td>${statusBadge}</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>
    ` : ""}

    ${acc.inbox_synced_live ? `
    <div class="card section-gap">
      <div class="card-header">
        <div>
          <h2 class="card-title">Live Inbox &amp; Expiration Watch (${Number(acc.inbox_total_items || 0)} Items)</h2>
          <p class="card-subtitle">Synced directly from Raid 12.x memory — Energy Refills: <strong>${Number(acc.inbox_refills || 0)}</strong></p>
        </div>
        <span class="badge pass">LIVE • DIRECT RAID</span>
      </div>
      ${Array.isArray(acc.inbox_expiring_soon) && acc.inbox_expiring_soon.length > 0 ? `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Item</th><th>Qty</th><th>Expires In</th><th>Status</th></tr></thead>
            <tbody>
              ${acc.inbox_expiring_soon.slice(0, 10).map(it => {
                const hrs = Number(it.hours_remaining || 0);
                const cls = hrs <= 24 ? "fail" : hrs <= 72 ? "warn" : "info";
                const timeTxt = hrs < 48 ? `${hrs.toFixed(1)}h` : `${(hrs / 24).toFixed(1)}d`;
                return `<tr><td><strong>${esc(it.label || it.kind)}</strong></td><td class="num">${it.amount || 1}</td><td class="num mono">${timeTxt}</td><td><span class="badge ${cls}">${hrs <= 24 ? "CLAIM TODAY" : hrs <= 72 ? "EXPIRING SOON" : "SAFE"}</span></td></tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>
      ` : `<div class="muted-text" style="font-size:12px;">No inbox items expiring within the next 10 days.</div>`}
    </div>
    ` : ""}

    ${renderBankSection("Food Available & Rank-Up Pipeline (Maxed 2★, 3★, 4★ & 5★ Food)", foodSummaryNote, BANK_CATALOG.foodPipeline)}
    ${renderBankSection("Skill Tomes, Chickens & Brews (Champion Upgrade Vault)", acc.brews_synced_live ? "Synced live directly from Raid 12.x BlackMarket — hold Skill Tomes for Personal Rewards CvC (3,000 pts / Leg, 1,000 pts / Epic)" : "Manual counts — hold Skill Tomes for Personal Rewards CvC (3,000 pts / Leg, 1,000 pts / Epic)", BANK_CATALOG.upgradeVault)}

    ${showPortalCard ? `
    <div class="card section-gap">
      <div class="card-header">
        <div>
          <h2 class="card-title">Free Champion Chase "Portal Bank" (Unclaimed Fragment &amp; Fusion Champs)</h2>
          <p class="card-subtitle">Guaranteed 0-shard Champion Chase points waiting in your Portal: <strong class="mono" style="color:var(--status-pass);">${plan.readiness.portalCcPoints.toLocaleString()} pts</strong> (Goal: 1,500+ pts)</p>
        </div>
        <span class="badge ${verified.portal_bank ? "info" : "warn"}">${verified.portal_bank ? "MANUAL (SAVED)" : "ENTER REAL #"}</span>
      </div>
      <div class="form-grid">
        <div class="field"><label>Affinity Frag Legos (500 pts)</label><input type="number" min="0" data-bank-pb="leg_affinity" value="${pb.leg_affinity || 0}" /></div>
        <div class="field"><label>Void Frag Legos (650 pts)</label><input type="number" min="0" data-bank-pb="leg_void" value="${pb.leg_void || 0}" /></div>
        <div class="field"><label>Affinity Frag Epics (250 pts)</label><input type="number" min="0" data-bank-pb="epic_affinity" value="${pb.epic_affinity || 0}" /></div>
        <div class="field"><label>Void Frag Epics (350 pts)</label><input type="number" min="0" data-bank-pb="epic_void" value="${pb.epic_void || 0}" /></div>
        <div class="field"><label>Broadmaw Ready (350 pts)</label><input type="number" min="0" data-bank-pb="broadmaw_ready" value="${pb.broadmaw_ready || 0}" /></div>
        <div class="field"><label>Relickeeper Ready (250 pts)</label><input type="number" min="0" data-bank-pb="relickeeper_ready" value="${pb.relickeeper_ready || 0}" /></div>
        <div class="field"><label>Prism Crystals Banked (~300 pts)</label><input type="number" min="0" data-bank-pb="prism_crystals_banked" value="${pb.prism_crystals_banked || 0}" /></div>
      </div>
    </div>
    ${renderRepeatableCcFusionsCard(plan)}
    ` : ""}

    ${renderBankSection("Daily & Weekly Keys", "All 12 keys & tokens synced live from Gestal — Doom Tower keys strictly cap at 10/day with no rollover", BANK_CATALOG.keys)}
    ${renderBankSection("Soulstones, Soul Essence, Oils & Extracts", "Live from Gestal — hold Soulstones & Oils for 2× / Soul Chase / Gear Ascension events", BANK_CATALOG.soulsAndAscension)}
    ${renderBankSection("Forge, Clan & Arena Materials", "Live from Gestal (Magisteel, Mythical Dust, Clan Gold, Tag Arena Gold Bars, Classic Arena Gold Medals)", BANK_CATALOG.forgeAndClan)}

    <div class="flex-between section-gap">
      <span class="muted-text">Tip: Click <strong>Save Manual Bank Counts</strong> anytime after updating Tomes, Chickens, Brews, Inbox Refills, or Portal Bank.</span>
      <button class="btn btn-primary" id="btn-save-bank-bottom">Save Manual Bank Counts</button>
    </div>
  `;
}

// =========================================================================
// VIEW 2: FUSION READINESS AUDIT & MERCY TRACKER
// =========================================================================
function renderReadiness(plan) {
  const acc = store.db.account_snapshot;
  const pb = acc.portal_bank || {};
  const r = plan.readiness;

  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Day-1 Fusion Readiness Gatekeeper (Go / No-Go Audit)</h2>
          <p class="card-subtitle">Never start a fusion gambling on Clan Boss RNG — finishing 8/16 rares yields zero copies while wiping reserves.</p>
        </div>
        <div class="flex-row">
          <label class="flex-row" style="font-size:12px;cursor:pointer;">
            <input type="checkbox" id="chk-fusion-committed" ${acc.fusion_committed ? "checked" : ""} />
            Committed to Current Fusion
          </label>
          <span class="badge ${r.verdictClass}" style="font-size:12px;padding:5px 12px;">${esc(r.verdict)}</span>
        </div>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Resource Category</th>
              <th>Current Bank</th>
              <th>Minimum Viable</th>
              <th>Comfortable Target</th>
              <th>Delta vs Min</th>
              <th>Progress</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${r.checks.map(c => {
              const pct = Math.min(100, Math.round((c.current / Math.max(1, c.min)) * 100));
              const cls = c.comfortable ? "pass" : c.passed ? "info" : "fail";
              return `
                <tr>
                  <td>
                    <strong>${esc(c.label)}</strong>
                    <div class="muted-text">${esc(c.detail)}</div>
                  </td>
                  <td class="num"><strong>${c.current.toLocaleString()} ${esc(c.unit)}</strong></td>
                  <td class="num">${c.min.toLocaleString()} ${esc(c.unit)}</td>
                  <td class="num">${c.comfort.toLocaleString()} ${esc(c.unit)}</td>
                  <td class="num" style="color:${c.delta >= 0 ? "var(--status-pass)" : "var(--status-fail)"}">
                    ${c.delta >= 0 ? "+" : ""}${c.delta.toLocaleString()}
                  </td>
                  <td style="min-width:120px;">
                    <div class="progress-track"><div class="progress-fill ${cls}" style="width:${pct}%"></div></div>
                  </td>
                  <td><span class="badge ${cls}">${c.comfortable ? "COMFORTABLE" : c.passed ? "PASS (TIGHT)" : "BELOW FLOOR"}</span></td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>

    ${renderResourceTrendsCard(plan)}

    <div class="grid-2 section-gap">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Silver Burn Forecast vs. ${plan.silverForecast.floorM}M Floor</h2>
            <p class="card-subtitle">Current: <strong class="mono">${plan.silverForecast.currentM}M</strong> • Need <strong class="mono">${plan.silverForecast.toFloorM}M</strong> (${plan.silverForecast.spider20ToFloorRuns.toLocaleString()} Spider 20 runs / ${plan.silverForecast.spider20ToFloorEnergy.toLocaleString()} E) to reach 25M floor</p>
          </div>
          <span class="badge ${plan.silverForecast.verdictClass}">${esc(plan.silverForecast.verdict)}</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Gear Enhancement Plan</th><th>Est. Net Burn</th><th>After Event</th><th>Status / Spider 20 Need</th></tr></thead>
            <tbody>
              ${plan.silverForecast.scenarios.map(s => `
                <tr>
                  <td><strong>${esc(s.label)}</strong></td>
                  <td class="num">~${s.costM}M</td>
                  <td class="num" style="color:${s.postSilverM >= plan.silverForecast.floorM ? "var(--status-pass)" : s.postSilverM >= 0 ? "var(--status-warn)" : "var(--status-fail)"}">${s.postSilverM}M</td>
                  <td>
                    ${s.staysAboveFloor
                      ? `<span class="badge pass">SAFE ABOVE FLOOR</span>`
                      : s.canAffordNow
                        ? `<span class="badge warn">BREACHES 25M FLOOR</span>`
                        : `<span class="badge fail">SHORT ${s.deficitToCoverM}M (${s.spider20Runs} S20 runs)</span>`}
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
          <div class="muted-text" style="margin-top:8px;font-size:11px;">
            <strong>Brew Efficiency (${plan.silverForecast.brews} Brews):</strong> Following 1–2 (3★) / 3–4 (4★) / 5–6 (5★) brew breakpoints yields ~<strong class="mono">${plan.silverForecast.brewCtPtsMin.toLocaleString()}–${plan.silverForecast.brewCtPtsMax.toLocaleString()}</strong> Champion Training pts. In Rebuild Mode, prefer <strong>Normal Stage 20</strong> (0.76 GH PPE) over Dragon Hard 3 / FK 21 (~0.68 PPE).
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Mercy + 2× / 1+1 Extra Legendary Pull Planner</h2>
            <p class="card-subtitle">${esc(plan.pullPlanner.nextTwoXLabel)} • Combines live shard inventory, mercy distance &amp; hoard rules</p>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Shard</th><th>Owned</th><th>Mercy</th><th>Recommended Action</th></tr></thead>
            <tbody>
              ${plan.pullPlanner.plans.map(p => `
                <tr>
                  <td><strong>${esc(p.shard)}</strong></td>
                  <td class="num"><strong>${p.owned}</strong></td>
                  <td class="num">${p.mercy}/${p.trigger}</td>
                  <td><span class="badge ${p.badgeClass}">${esc(p.action)}</span></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="grid-2 section-gap">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Free Champion Chase "Portal Bank"</h2>
            <p class="card-subtitle">Guaranteed zero-shard CC points banked in Portal &amp; Vault: <strong class="mono" style="color:var(--status-pass);">${r.portalCcPoints.toLocaleString()} pts</strong></p>
          </div>
        </div>
        <div class="form-grid">
          <div class="field">
            <label>Affinity Fragment Legos (500 pts)</label>
            <input type="number" min="0" data-pb-field="leg_affinity" value="${pb.leg_affinity || 0}" />
          </div>
          <div class="field">
            <label>Void Fragment Legos (650 pts)</label>
            <input type="number" min="0" data-pb-field="leg_void" value="${pb.leg_void || 0}" />
          </div>
          <div class="field">
            <label>Affinity Fragment Epics (250 pts)</label>
            <input type="number" min="0" data-pb-field="epic_affinity" value="${pb.epic_affinity || 0}" />
          </div>
          <div class="field">
            <label>Void Fragment Epics (350 pts)</label>
            <input type="number" min="0" data-pb-field="epic_void" value="${pb.epic_void || 0}" />
          </div>
          <div class="field">
            <label>Broadmaw Ready to Fuse (350 pts)</label>
            <input type="number" min="0" data-pb-field="broadmaw_ready" value="${pb.broadmaw_ready || 0}" />
          </div>
          <div class="field">
            <label>Relickeeper Ready to Fuse (250 pts)</label>
            <input type="number" min="0" data-pb-field="relickeeper_ready" value="${pb.relickeeper_ready || 0}" />
          </div>
          <div class="field">
            <label>Auto-Pulled Prism Crystals (~300 pts)</label>
            <input type="number" min="0" data-pb-field="prism_crystals_banked" value="${pb.prism_crystals_banked || 0}" />
          </div>
        </div>
        <div class="muted-text" style="margin-top:10px;">
          Tip: Let expiring Prism Crystals auto-summon and DO NOT open the Summon Pool tab until Champion Chase opens!
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Fusion Potion Buffer Audit</h2>
            <p class="card-subtitle">${(acc.potions_synced_live || acc.manual_bank_verified?.potions) ? "Void Keep ONLY opens Sundays — maintain permanent buffers off-season" : "Not entered yet — open Resource Bank tab to enter your real potion counts"}</p>
          </div>
          <button class="btn btn-sm" data-goto-tab="bank">Edit in Bank</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>Keep</th><th>Lesser</th><th>Greater</th><th>Superior</th><th>Status</th></tr>
            </thead>
            <tbody>
              ${Object.entries(POTION_TARGETS).map(([k, t]) => {
                const have = (acc.potions && acc.potions[k]) || { lesser: 0, greater: 0, superior: 0 };
                const entered = Boolean(acc.potions_synced_live || acc.manual_bank_verified?.potions);
                const ok = entered && have.lesser >= t.lesser && have.greater >= t.greater && have.superior >= t.superior;
                return `
                  <tr class="${k === "void" && !ok && entered ? "highlight-row" : ""}">
                    <td><strong style="text-transform:capitalize;">${k}</strong></td>
                    <td class="num">${entered ? have.lesser : "—"} / ${t.lesser}</td>
                    <td class="num">${entered ? have.greater : "—"} / ${t.greater}</td>
                    <td class="num">${entered ? have.superior : "—"} / ${t.superior}</td>
                    <td><span class="badge ${!entered ? "muted" : ok ? "pass" : (k === "void" ? "fail" : "warn")}">${!entered ? "NOT ENTERED" : ok ? "READY" : "FARM OFF-SEASON"}</span></td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    ${renderRepeatableCcFusionsCard(plan)}

    <div class="card section-gap">
      <div class="card-header">
        <div>
          <h2 class="card-title">Hidden Shard Mercy Tracker &amp; Progressive Chance Reality Check</h2>
          <p class="card-subtitle">Raid hides mercy counters in-game — increment after every summoning session or import from RSLTools/Gestal.</p>
        </div>
        <span class="badge warn">30x Progressive in ~300 Lego pool = only ~9–10% conditional (~1% / Sacred)</span>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Shard &amp; Rarity</th>
              <th>Pulls Since Hit</th>
              <th>Mercy Trigger</th>
              <th>Current 1x / 2x Odds</th>
              <th>Quick Log</th>
              <th>F2P Deployment Rule</th>
            </tr>
          </thead>
          <tbody>
            ${MERCY_TABLE.map(m => {
              const count = acc[m.field] || 0;
              const over = Math.max(0, count - m.trigger);
              const bonus = over * m.bonusPerShard;
              const curr1x = Math.min(100, Number((m.baseRate + bonus).toFixed(2)));
              const curr2x = Math.min(100, Number((m.twoXRate + bonus).toFixed(2)));
              const pct = Math.min(100, Math.round((count / m.guaranteed1x) * 100));
              const inMercy = count >= m.trigger;
              const nearMercy = count >= m.alertAt;
              return `
                <tr class="${nearMercy ? "highlight-row" : ""}">
                  <td><strong>${esc(m.label)}</strong></td>
                  <td class="num" style="min-width:140px;">
                    <strong>${count}</strong> / ${m.guaranteed1x}
                    <div class="progress-track" style="margin-top:4px;">
                      <div class="progress-fill ${inMercy ? "gold" : nearMercy ? "warn" : "void"}" style="width:${pct}%"></div>
                    </div>
                  </td>
                  <td class="num">${m.trigger} (+${m.bonusPerShard}%/pull)</td>
                  <td class="num">
                    <span class="badge ${inMercy ? "gold" : "muted"}">${curr1x}% / ${curr2x}%</span>
                  </td>
                  <td>
                    <div class="flex-row">
                      <button class="btn btn-sm" data-mercy-add="${m.field}" data-delta="1">+1</button>
                      <button class="btn btn-sm" data-mercy-add="${m.field}" data-delta="10">+10</button>
                      <button class="btn btn-sm btn-danger" data-mercy-reset="${m.field}">Reset</button>
                    </div>
                  </td>
                  <td class="muted-text">${esc(m.rule)}</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

// =========================================================================
// VIEW 3: DOOM TOWER SECRET ROOMS & PROGRESSION OVERRIDE EVALUATOR
// =========================================================================
function renderBlockers(plan) {
  const dt = plan.doomTower;
  const acc = store.db.account_snapshot;
  const reports = plan.blockerReports || [];
  if (activeBlockerIdx >= reports.length) activeBlockerIdx = 0;
  const report = reports[activeBlockerIdx];

  const secretRoomsCard = `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Doom Tower Progress &amp; Secret Rooms Tracker (${esc(dt.rotationName)})</h2>
          <p class="card-subtitle">Secret Rooms cost <strong>0 Gold Keys</strong> and earn Champion Fragments (3/room) for your Free Champion Chase Portal Bank.</p>
        </div>
        <div class="flex-row">
          <span class="badge ${dt.normComplete ? "pass" : "info"}">Normal: ${dt.normFloor}/120</span>
          <span class="badge gold">Normal SR: ${dt.normCleared}/12 (${dt.normFragsThisCycle}/36 frags)</span>
          <span class="badge void">Hard: F${dt.hardFloor}/120 • SR: ${dt.hardCleared}/${dt.hardUnlocked} unlocked</span>
        </div>
      </div>

      <div class="form-grid" style="margin-bottom:14px;">
        <div class="field">
          <label>DT Rotation</label>
          <select id="sel-dt-rotation">
            <option value="1" ${dt.rotation === 1 ? "selected" : ""}>Rotation 1: Frost Spider (Sorath)</option>
            <option value="2" ${dt.rotation === 2 ? "selected" : ""}>Rotation 2: Eternal Dragon (Iragoth)</option>
            <option value="3" ${dt.rotation === 3 ? "selected" : ""}>Rotation 3: Dark Fae (Astranyx)</option>
          </select>
        </div>
        <div class="field">
          <label>Normal Floor Cleared (0–120)</label>
          <input type="number" id="inp-dt-norm-floor" min="0" max="120" value="${dt.normFloor}" />
        </div>
        <div class="field">
          <label>Hard Current Floor (0–120)</label>
          <input type="number" id="inp-dt-hard-floor" min="0" max="120" value="${dt.hardFloor}" />
        </div>
        <div class="field">
          <label>Today's Keys Left (Max 10/day)</label>
          <div class="flex-row" style="flex-wrap:nowrap;">
            <input type="number" id="inp-dt-gold-today" min="0" max="10" value="${Math.min(10, Math.max(0, acc.dt_gold_keys_today ?? 10))}" title="Gold Keys today (max 10, no rollover)" />
            <input type="number" id="inp-dt-silver-today" min="0" max="10" value="${Math.min(10, Math.max(0, acc.dt_silver_keys_today ?? 10))}" title="Silver Keys today (max 10, no rollover)" />
          </div>
        </div>
        <div class="field">
          <label>Normal SR Champ &amp; Frags (/100)</label>
          <div class="flex-row" style="flex-wrap:nowrap;">
            <input type="text" id="inp-sr-norm-champ" value="${esc(dt.normalFragChamp)}" placeholder="e.g. Archmage Hellmut" />
            <input type="number" id="inp-sr-norm-frags" min="0" max="100" value="${dt.normalFrags}" style="width:72px;" />
          </div>
        </div>
        <div class="field">
          <label>Hard SR Champ &amp; Frags (/100)</label>
          <div class="flex-row" style="flex-wrap:nowrap;">
            <input type="text" id="inp-sr-hard-champ" value="${esc(dt.hardFragChamp)}" placeholder="e.g. Urost the Soulcage" />
            <input type="number" id="inp-sr-hard-frags" min="0" max="100" value="${dt.hardFrags}" style="width:72px;" />
          </div>
        </div>
        <div class="field" style="display:flex;align-items:flex-end;">
          <button class="btn btn-primary" id="btn-save-dt-meta" style="width:100%;">Save DT Progress</button>
        </div>
      </div>

      <div class="grid-2">
        <div style="background:var(--bg-root);border:1px solid var(--border);border-radius:var(--radius-sm);padding:12px;">
          <div class="flex-between" style="margin-bottom:8px;">
            <div>
              <strong>Normal Secret Rooms (${dt.normCleared} / 12 Cleared)</strong>
              <div class="muted-text">${dt.normUnlocked}/12 unlocked • <strong style="color:var(--status-pass);">${dt.normReadyNow} ready to clear now</strong> (from synced roster)</div>
            </div>
            <div class="flex-row">
              <button class="btn btn-sm" data-sr-bulk="normal" data-sr-action="all">Check All</button>
              <button class="btn btn-sm" data-sr-bulk="normal" data-sr-action="none">Reset</button>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;">
            ${dt.normalRooms.map(r => {
              const el = r.eligibility;
              const champList = (el?.champions || []).slice(0, 5).map(c => `${c.name} (${c.rank}★)`).join(", ");
              return `
              <label class="task-item ${r.cleared ? "done" : ""}" style="margin:0;padding:7px 9px;cursor:pointer;${!r.unlocked ? "opacity:0.45;" : ""}">
                <input type="checkbox" data-sr-toggle="normal" data-sr-id="${r.id}" ${r.cleared ? "checked" : ""} />
                <div class="task-body">
                  <div class="flex-between">
                    <span style="font-weight:700;font-size:12px;">SR ${r.room} (F${r.unlockFloor})</span>
                    <div class="flex-row" style="gap:4px;">
                      ${el?.supported ? `<span class="badge ${el.badgeClass}" style="font-size:9px;padding:1px 5px;" title="${esc(champList || "No Lvl 50+ champions match")}">${esc(el.badgeText)}</span>` : ""}
                      <span class="badge ${r.cleared ? "pass" : r.unlocked ? "gold" : "muted"}" style="font-size:9px;padding:1px 5px;">
                        ${r.cleared ? "DONE" : r.unlocked ? "OPEN" : "LOCKED"}
                      </span>
                    </div>
                  </div>
                  <div class="muted-text" style="font-size:11px;">${esc(r.condition)}</div>
                  ${el?.supported ? `<div class="sr-elig-champs">${champList ? `<strong>Roster:</strong> ${esc(champList)}${el.countTotal > 5 ? ` +${el.countTotal - 5} more` : ""}` : "<em>0 synced Lvl 50+ champs match</em>"}</div>` : ""}
                </div>
              </label>
            `;
            }).join("")}
          </div>
        </div>

        <div style="background:var(--bg-root);border:1px solid var(--border);border-radius:var(--radius-sm);padding:12px;">
          <div class="flex-between" style="margin-bottom:8px;">
            <div>
              <strong>Hard Secret Rooms (${dt.hardCleared} / 12 Cleared)</strong>
              <div class="muted-text">${dt.hardUnlocked}/12 unlocked (up to F${dt.hardFloor}) • <strong style="color:var(--status-pass);">${dt.hardReadyNow} ready/viable now</strong></div>
            </div>
            <div class="flex-row">
              <button class="btn btn-sm" data-sr-bulk="hard" data-sr-action="unlocked">Check Unlocked</button>
              <button class="btn btn-sm" data-sr-bulk="hard" data-sr-action="none">Reset</button>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;">
            ${dt.hardRooms.map(r => {
              const el = r.eligibility;
              const champList = (el?.champions || []).slice(0, 5).map(c => `${c.name} (${c.rank}★)`).join(", ");
              return `
              <label class="task-item ${r.cleared ? "done" : ""}" style="margin:0;padding:7px 9px;cursor:pointer;${!r.unlocked ? "opacity:0.45;" : ""}">
                <input type="checkbox" data-sr-toggle="hard" data-sr-id="${r.id}" ${r.cleared ? "checked" : ""} />
                <div class="task-body">
                  <div class="flex-between">
                    <span style="font-weight:700;font-size:12px;">SR ${r.room} (F${r.unlockFloor})</span>
                    <div class="flex-row" style="gap:4px;">
                      ${el?.supported ? `<span class="badge ${el.badgeClass}" style="font-size:9px;padding:1px 5px;" title="${esc(champList || "No Lvl 50+ champions match")}">${esc(el.badgeText)}</span>` : ""}
                      <span class="badge ${r.cleared ? "pass" : r.unlocked ? "void" : "muted"}" style="font-size:9px;padding:1px 5px;">
                        ${r.cleared ? "DONE" : r.unlocked ? "OPEN" : `F${r.unlockFloor}+`}
                      </span>
                    </div>
                  </div>
                  <div class="muted-text" style="font-size:11px;">${esc(r.condition)}</div>
                  ${el?.supported ? `<div class="sr-elig-champs">${champList ? `<strong>Roster:</strong> ${esc(champList)}${el.countTotal > 5 ? ` +${el.countTotal - 5} more` : ""}` : "<em>0 synced Lvl 50+ champs match</em>"}</div>` : ""}
                </div>
              </label>
            `;
            }).join("")}
          </div>
        </div>
      </div>
    </div>
  `;

  if (!report) return secretRoomsCard + `<div class="card section-gap">No active progression blockers configured.</div>`;
  const b = report.blocker;
  const ev = report.eval;
  const bpData = plan.borgothPlan;
  const bps = bpData?.blueprints || [];
  if (selectedBorgothBp >= bps.length) selectedBorgothBp = 0;
  const activeBp = bps[selectedBorgothBp];

  const gestalSyncLocal = bpData?.assets?.synced_utc
    ? new Date(bpData.assets.synced_utc).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : "Unknown";

  const borgothRecommenderCard = bpData && bps.length > 0 ? `
    <div class="card section-gap">
      <div class="card-header">
        <div>
          <h2 class="card-title">Live Borgoth Hard F50 Team Recommender (${bpData.rosterCount} Synced Champs • ${bpData.level60Count}×6★)</h2>
          <p class="card-subtitle">Gear &amp; stats last synced from Gestal at <strong>${esc(gestalSyncLocal)}</strong> (auto-refreshes every 5 min, or click <strong>Sync Now (All)</strong> anytime)</p>
        </div>
        <div class="flex-row">
          <button class="btn btn-primary btn-sm" id="btn-borgoth-sync-now" ${mcpStatus.syncing ? "disabled" : ""}>${mcpStatus.syncing ? "Syncing..." : "Sync Gear & Stats Now"}</button>
          <span class="badge ${bpData.assets.has_golden_elixir ? "gold" : "muted"}">Golden Elixir: ${bpData.assets.has_golden_elixir ? "OWNED" : "No"}</span>
          <span class="badge ${(bpData.assets.lifedrain_relics || []).length > 0 ? "pass" : "muted"}">Lifedrain: ${(bpData.assets.lifedrain_relics || []).length > 0 ? esc(bpData.assets.lifedrain_relics[0]) : "None"}</span>
          <span class="badge ${(bpData.assets.bloodshield_pieces || 0) > 0 ? "info" : "muted"}">Bloodshield: ${bpData.assets.bloodshield_pieces || 0} pc</span>
        </div>
      </div>

      <div class="flex-row" style="margin-bottom:12px;">
        ${bps.map((bp, idx) => `
          <button class="btn btn-sm ${idx === selectedBorgothBp ? "btn-primary" : ""}" data-select-bp="${idx}">
            ${esc(bp.title.split(":")[0])} — ${esc(bp.badge)}
          </button>
        `).join("")}
      </div>

      ${activeBp ? `
        <div class="blueprint-card ${selectedBorgothBp === 0 ? "recommended" : ""}">
          <div class="flex-between" style="margin-bottom:6px;">
            <div>
              <strong style="font-size:14px;">${esc(activeBp.title)}</strong>
              <div class="muted-text" style="margin-top:2px;">${esc(activeBp.summary)}</div>
            </div>
            <span class="badge ${activeBp.badgeClass}">${esc(activeBp.costTier)}</span>
          </div>

          ${(activeBp.speedGapWarnings || []).map(w => `
            <div class="alert fail" style="margin:8px 0;">
              <div class="alert-title">Speed-Gap Detector Alert</div>
              <div class="alert-body">${esc(w)}</div>
            </div>
          `).join("")}

          <div class="member-grid">
            ${activeBp.members.map(m => `
              <div class="member-card">
                <div class="flex-between">
                  <strong style="font-size:13px;">${esc(m.name)}</strong>
                  <span class="badge ${m.affinityVsForce === "STRONG" ? "pass" : m.affinityVsForce === "WEAK" ? "warn" : "muted"}" style="font-size:10px;padding:1px 6px;">
                    ${esc(m.affinity)} ${m.affinityVsForce === "STRONG" ? "▲" : m.affinityVsForce === "WEAK" ? "▼" : ""}
                  </span>
                </div>
                <div style="font-size:11px;color:var(--accent-gold);font-weight:700;">${esc(m.roleLabel)} • ${m.rank}★ Lvl ${m.level}</div>
                ${m.stats && m.stats.spd !== null ? `<div class="mono muted-text" style="font-size:10px;">SPD ${m.stats.spd} • HP ${Number(m.stats.hp || 0).toLocaleString()} • DEF ${Number(m.stats.def || 0).toLocaleString()} • RES ${m.stats.res ?? "-"} • ACC ${m.stats.acc ?? "-"}</div>` : ""}
                <div class="muted-text" style="font-size:11px;">${esc(m.kit)}</div>
                ${m.relicTip ? `<div style="font-size:11px;color:var(--status-info);">Tip: ${esc(m.relicTip)}</div>` : ""}
                <div class="flex-row" style="gap:4px;margin-top:3px;">
                  ${m.gaps.map(g => `<span class="stat-chip ${g.ok ? "ok" : "gap"}">${g.ok ? "✓ " : "△ "}${esc(g.label)}</span>`).join("")}
                </div>
              </div>
            `).join("")}
          </div>

          <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border);">
            <strong style="font-size:12px;color:var(--text-secondary);">Step-by-Step Execution Checklist:</strong>
            <ol style="margin:6px 0 0;padding-left:18px;font-size:12px;color:var(--text-secondary);">
              ${activeBp.turnPlan.map(step => `<li style="margin-bottom:3px;">${esc(step)}</li>`).join("")}
            </ol>
          </div>
        </div>
      ` : ""}
    </div>
  ` : "";

  const wallTrackerCard = (store.db.account_walls || []).length > 0 ? `
    <div class="card section-gap">
      <div class="card-header">
        <div>
          <h2 class="card-title">Account Progression Wall Tracker (Attempts, Teams &amp; Missing Pieces)</h2>
          <p class="card-subtitle">Track every active or waiting wall — marking a wall <strong>WAIT</strong> silences urgent push alerts while you build depth</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Wall / Content</th>
              <th>Status</th>
              <th>Current / Test Team</th>
              <th>Missing Stat / Piece</th>
              <th>Attempts</th>
            </tr>
          </thead>
          <tbody>
            ${(store.db.account_walls || []).map((w, idx) => `
              <tr>
                <td><strong>${esc(w.name)}</strong><div class="muted-text" style="font-size:11px;">${esc(w.notes || "")}</div></td>
                <td>
                  <button class="btn btn-sm" data-wall-status="${idx}">
                    <span class="badge ${w.status === "SOLVED" ? "pass" : w.status === "WAIT" ? "muted" : "warn"}">${esc(w.status)}</span>
                  </button>
                </td>
                <td style="font-size:12px;">${esc(w.team)}</td>
                <td style="font-size:12px;color:var(--text-secondary);">${esc(w.missing)}</td>
                <td class="num">
                  <div class="flex-row" style="gap:4px;">
                    <strong>${w.attempts || 0}</strong>
                    <button class="btn btn-xs" data-wall-attempt="${idx}">+1</button>
                  </div>
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>
  ` : "";

  return `
    ${secretRoomsCard}
    ${wallTrackerCard}
    ${borgothRecommenderCard}

    ${reports.length > 1 ? `
      <div class="flex-row section-gap">
        ${reports.map((rep, idx) => `
          <button class="btn btn-sm ${idx === activeBlockerIdx ? "btn-primary" : ""}" data-switch-blocker="${idx}">
            ${esc(rep.blocker.mode)}: ${esc(rep.blocker.stage_name)}
          </button>
        `).join("")}
      </div>
    ` : ""}

    <div class="card section-gap">
      <div class="card-header">
        <div>
          <h2 class="card-title">Progression Blocker Evaluator: ${esc(b.stage_name)}</h2>
          <p class="card-subtitle">Affinity: ${esc(b.affinity || "N/A")} • Cycle ends ${esc((b.cycle_end_utc || "").slice(0, 10))} UTC (${esc(ev.daysLeftText)} left)</p>
        </div>
        <span class="badge ${ev.allGatesPass ? "pass" : "warn"}" style="font-size:12px;padding:5px 12px;">
          ${ev.allGatesPass ? "ALL 5 GATES PASS — AUTHORIZED" : "GATE BLOCKED — EXHAUST TIER 0 FIRST"}
        </span>
      </div>

      <div class="alert ${dt.normComplete ? "fail" : "warn"}" style="margin-bottom:14px;">
        <div class="alert-title">${dt.normComplete ? "DT Normal Complete (120/120) — Gold Keys Cannot Divert to Normal" : "Zero-Gold-Key-Leak Protocol"}</div>
        <div class="alert-body">${esc(ev.zeroKeyLeakAdvice)}</div>
      </div>

      <div class="grid-4">
        <div class="kpi-card">
          <div class="kpi-label">Today's Gold Keys (Max 10 — No Rollover)</div>
          <div class="kpi-value num">${ev.goldKeysToday} / 10 <span style="font-size:12px;color:var(--text-muted);">(${ev.keysIncludingToday} max climbable)</span></div>
          <div class="kpi-foot">+ ${ev.fullDaysAfterToday} future resets × 10/day vs ${ev.floorsRemaining} Hard floors left (F${b.current_floor}–F${b.target_floor})</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Unlocked Value (1 Cycle)</div>
          <div class="kpi-value num" style="color:var(--status-pass);">${ev.singleCycleUnlockedGemEq.toLocaleString()} gem-eq</div>
          <div class="kpi-foot">Annual (${b.rotations_per_year || 4} Rotations): ${ev.annualUnlockedGemEq.toLocaleString()} gem-eq</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Realistic Reachable Floor</div>
          <div style="margin-top:6px;">
            <select id="sel-reachable-floor">
              <option value="50" ${b.realistic_reachable_floor === 50 ? "selected" : ""}>F50 Only (Stall at F60 Agreth — 150 gem-eq)</option>
              <option value="99" ${b.realistic_reachable_floor === 99 ? "selected" : ""}>F50–F99 (Stall at F100 Borgoth — 1,730 gem-eq)</option>
              <option value="120" ${b.realistic_reachable_floor === 120 ? "selected" : ""}>F50–F120 Full Clear (4,540 gem-eq incl. 2 Sacreds)</option>
            </select>
          </div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Live Event Tailwind</div>
          <div style="margin:6px 0;">
            <span class="badge ${plan.overlaps.hasActiveGE ? "pass" : "muted"}">GE: ${plan.overlaps.hasActiveGE ? "LIVE (0% Penalty)" : "OFF"}</span>
            <span class="badge ${plan.overlaps.hasActiveCT ? "pass" : "muted"}">CT: ${plan.overlaps.hasActiveCT ? "LIVE (0% Penalty)" : "OFF"}</span>
          </div>
          <div class="kpi-foot">Active CT/GE cancels off-event forgone penalty!</div>
        </div>
      </div>
    </div>

    <div class="grid-2 section-gap">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Step-by-Step Tier 0 Workflow (0 Silver — Gate 1)</h2>
            <p class="card-subtitle">Complete all zero-cost checks using Permanent Free Gear Removal + Gestal Snapshots</p>
          </div>
        </div>

        <div class="task-item">
          <input type="checkbox" data-gate-chk="gestal_snapshot_saved" ${b.gates?.gestal_snapshot_saved ? "checked" : ""} />
          <div class="task-body">
            <div class="task-title">1. Save Account-Wide Safety Snapshot in Gestal Desktop (Free)</div>
            <div class="task-reason">Save "Pre-Borgoth-H50" so every artifact across Clan Boss, Hydra, and Arena restores in 1 click.</div>
          </div>
        </div>
        <div class="task-item">
          <input type="checkbox" data-gate-chk="hh_solo_checked" ${b.gates?.hh_solo_checked ? "checked" : ""} />
          <div class="task-body">
            <div class="task-title">2. Query HellHades Team Suggestions ("Solo Only" + "6★ Ascended")</div>
            <div class="task-reason">Check existing 6★ soloers: Mithrala (A1-only), Orn, Toragi, Venomage, Vergis, Urost, Teodor.</div>
          </div>
        </div>
        <div class="task-item">
          <input type="checkbox" data-gate-chk="bloodshield_relics_checked" ${b.gates?.bloodshield_relics_checked ? "checked" : ""} />
          <div class="task-body">
            <div class="task-title">3. Equip Bloodshield Ring + Golden Elixir / Lifedrain Gemstone (Min Gear Lvl 12)</div>
            <div class="task-reason">
              Set Include Equipped = ON, Min Level = 12 (0 silver spent). Targets: ${esc(b.benchmarks?.spd || "")}, ${esc(b.benchmarks?.res || "")}, ${esc(b.benchmarks?.ehp || "")}.
              ${store.db.live_borgoth_assets ? `<br/><strong style="color:var(--status-pass);">Live Detected Assets:</strong> Bloodshield pieces: <strong>${store.db.live_borgoth_assets.bloodshield_pieces}</strong> • Golden Elixir: <strong>${store.db.live_borgoth_assets.has_golden_elixir ? "OWNED" : "No"}</strong> • Lifedrain: <strong>${(store.db.live_borgoth_assets.lifedrain_relics || []).join(", ") || "None"}</strong>` : ""}
            </div>
          </div>
        </div>
        <div class="task-item">
          <input type="checkbox" data-gate-chk="gate1_zero_cost_exhausted" ${b.gates?.gate1_zero_cost_exhausted ? "checked" : ""} />
          <div class="task-body">
            <div class="task-title">4. Confirm Zero-Cost Attempts Exhausted (Unlocks Tiers 2–5 Evaluation)</div>
            <div class="task-reason">Check only after confirming existing 6★ swaps fell short. Remember: failed attempts cost 0 Gold Keys!</div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Five-Gate Verdict &amp; Hard Gold Key Cutoffs</h2>
            <p class="card-subtitle">Selected Spend Tier: <strong>${esc(ev.selectedTier.id)}</strong></p>
          </div>
          <label class="flex-row" style="font-size:12px;">
            <input type="checkbox" id="chk-dt-norm-done" ${dt.normComplete ? "checked" : ""} />
            DT Normal 120/120 Done
          </label>
        </div>

        ${ev.fiveGates.map(g => `
          <div class="gate-row">
            <div>
              <strong>Gate ${g.gate}: ${esc(g.name)}</strong>
              <div class="muted-text">${esc(g.detail)}</div>
            </div>
            <span class="badge ${g.passed ? "pass" : "fail"}">${g.passed ? "PASS" : "FAIL"}</span>
          </div>
        `).join("")}

        <div style="margin-top:14px;">
          <strong style="font-size:12px;color:var(--text-secondary);">Rotation 1 Hard Floor Cutoffs (from Floor ${b.current_floor || 50}):</strong>
          <div class="table-wrap" style="margin-top:6px;">
            <table>
              <thead><tr><th>Milestone</th><th>Keys Needed</th><th>Last Clear Date (UTC)</th><th>Status</th></tr></thead>
              <tbody>
                ${ev.cutoffs.map(c => `
                  <tr>
                    <td>${esc(c.reward)}</td>
                    <td class="num">${c.keysNeeded}</td>
                    <td class="num">${esc(c.cutoffUtc)}</td>
                    <td><span class="badge ${c.status === "REACHABLE" ? "pass" : c.status === "TODAY ONLY" ? "warn" : "fail"}">${esc(c.status)}</span></td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>

    <div class="card section-gap">
      <div class="card-header">
        <div>
          <h2 class="card-title">Tier 0–5 Escalation Payback Matrix (Click a Row to Evaluate)</h2>
          <p class="card-subtitle">Conservative F2P Gem-Equivalents: 130 E = 40 Gems • 1M Silver = 98.5 Gems • Sacred = 800 • Void = 220 • Leg Tome = 650 • 5★ Chicken = 400</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Spend Tier</th>
              <th>Direct Cost</th>
              <th>Forgone Penalty</th>
              <th>Effective Cost</th>
              <th>1-Cycle Payback</th>
              <th>Annual Payback</th>
              <th>Five-Gate Verdict</th>
            </tr>
          </thead>
          <tbody>
            ${ev.tiers.map(t => `
              <tr class="${t.id === ev.selectedTier.id ? "highlight-row" : ""}" style="cursor:pointer;" data-select-tier="${t.id}">
                <td>
                  <strong>${esc(t.name)}</strong>
                  <div class="muted-text">${esc(t.note)}</div>
                </td>
                <td class="num">${t.directCost.toLocaleString()}</td>
                <td class="num">${t.forgonePenalty.toLocaleString()}</td>
                <td class="num"><strong>${t.effectiveCost.toLocaleString()}</strong></td>
                <td class="num"><strong>${t.payback1Rot === Infinity ? "∞" : t.payback1Rot + "x"}</strong></td>
                <td class="num">${t.paybackAnnual === Infinity ? "∞" : t.paybackAnnual + "x"}</td>
                <td><span class="badge ${t.verdictClass}">${esc(t.verdict)}</span></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card section-gap">
      <div class="card-header">
        <div>
          <h2 class="card-title">Log Another Progression Blocker</h2>
          <p class="card-subtitle">Track additional bottlenecks (e.g., Hydra Brutal, Iron Twins 15, Fire Knight Hard, Secret Room wall)</p>
        </div>
      </div>
      <div class="form-grid">
        <div class="field"><label>Game Mode</label><input type="text" id="new-blk-mode" placeholder="e.g. Hydra / Sand Devil / DT SR" /></div>
        <div class="field"><label>Blocker Stage / Boss</label><input type="text" id="new-blk-stage" placeholder="e.g. Iron Twins Void Stage 15" /></div>
        <div class="field"><label>Cycle End UTC (Optional)</label><input type="text" id="new-blk-end" value="${esc(acc.dt_cycle_end_utc || "2027-01-05T00:00:00Z")}" /></div>
        <div class="field"><label>Notes / Missing Piece</label><input type="text" id="new-blk-notes" placeholder="e.g. Need Geomancer booked or higher RES" /></div>
        <div class="field" style="display:flex;align-items:flex-end;">
          <button class="btn btn-primary" id="btn-add-blocker" style="width:100%;">+ Add Blocker</button>
        </div>
      </div>
    </div>
  `;
}

// =========================================================================
// VIEW 4: UTC CLOCKS & DYNAMIC EVENTS
// =========================================================================
function renderSchedule(plan) {
  const simVal = store.db.settings?.simulated_utc || "";
  const yamlStr = eventsToYaml(store.db.calendar_events);

  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Deterministic UTC Reset &amp; Deadline Engine</h2>
          <p class="card-subtitle">100% locally computed from UTC — zero external API dependency</p>
        </div>
        <div class="flex-row">
          <span class="muted-text">Preview / Time-Travel UTC:</span>
          <input type="text" id="inp-sim-utc" style="width:210px;" placeholder="YYYY-MM-DDTHH:MM:SSZ (blank=live)" value="${esc(simVal)}" />
          <button class="btn btn-sm" id="btn-apply-sim">Apply</button>
          <button class="btn btn-sm" id="btn-sim-dec26">Dec 26 23:40Z</button>
          <button class="btn btn-sm" id="btn-sim-live">Live Clock</button>
        </div>
      </div>

      <div class="grid-3">
        ${plan.utc.timers.map(t => `
          <div class="kpi-card" style="border-color:${t.urgent ? "rgba(245,185,66,0.55)" : "var(--border)"}">
            <div class="flex-between">
              <span class="kpi-label">${esc(t.name)}</span>
              ${t.urgent ? `<span class="badge gold">ACTIVE / URGENT</span>` : ""}
            </div>
            <div class="kpi-value num" style="font-size:17px;color:${t.urgent ? "var(--accent-gold)" : "var(--text-primary)"}">${esc(t.countdown)}</div>
            <div class="muted-text">${esc(t.schedule)}</div>
            <div class="kpi-foot" style="margin-top:4px;">${esc(t.note)}</div>
          </div>
        `).join("")}
      </div>
    </div>

    <div class="grid-2 section-gap">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">7-Day Weekly UTC Cadence</h2>
            <p class="card-subtitle">Today (${esc(plan.utc.dayName)} UTC) is highlighted</p>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Day</th><th>Keep &amp; Iron Twins</th><th>Resets &amp; Strategic Focus</th></tr></thead>
            <tbody>
              ${plan.utc.weeklyCadence.map(d => `
                <tr class="${d.dow === plan.utc.dow ? "highlight-row" : ""}">
                  <td><strong>${esc(d.day)}</strong></td>
                  <td><span class="badge ${d.dow === 0 ? "void" : "muted"}">${esc(d.keep)}</span></td>
                  <td>
                    <div style="font-size:12px;">${esc(d.resets)}</div>
                    <div class="muted-text">${esc(d.focus)}</div>
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Dynamic Events YAML / raid-calendar.com JSON</h2>
            <p class="card-subtitle">Update every ~2 weeks from hellhades.com/raid/event-calendar/ or paste raid-calendar.com JSON</p>
          </div>
          <button class="btn btn-primary btn-sm" id="btn-save-events">Parse &amp; Save Events</button>
        </div>
        <textarea class="code-area" id="txt-events-editor">${esc(yamlStr)}</textarea>
        <div class="muted-text" style="margin-top:8px;">
          Active now: <strong>${plan.overlaps.active.length}</strong> • Upcoming 48h: <strong>${plan.overlaps.upcoming48h.length}</strong> • Future: <strong>${plan.overlaps.future.length}</strong>
        </div>
      </div>
    </div>
  `;
}

// =========================================================================
// VIEW 5: ROSTER & MINOTAUR QUEUE
// =========================================================================
function renderRoster(plan) {
  const all = store.db.roster_champions || [];
  const filtered = all.filter(c => {
    if (rosterSearch && !c.name.toLowerCase().includes(rosterSearch.toLowerCase())) return false;
    if (rosterFilter === "mino") return (c.rank >= 6 && !c.masteries_done) || (c.role_tags || []).includes("minotaur_queue");
    if (rosterFilter === "scarab") return (c.role_tags || []).some(t => t.includes("scarab") || t === "destroy_hp" || t === "shield");
    if (rosterFilter === "bloodshield") return Boolean(c.has_bloodshield);
    return true;
  });

  const roadmap = store.db.account_roadmap || null;
  const bookQueue = store.db.book_roi_queue || [];
  const lockedTeams = store.db.locked_teams || [];
  const sg = plan.speedGuard;

  const roadmapAndBooksHtml = (roadmap || bookQueue.length > 0 || lockedTeams.length > 0) ? `
    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Book ROI Breakpoint Tracker (Cooldowns First!)</h2>
            <p class="card-subtitle">Stop booking once key cooldown breakpoints hit • Spend in PR CvC (3,000 pts/Leg, 1,000 pts/Epic) unless unlocking UNM CB/IT</p>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Champion</th><th>Tier</th><th>Target Breakpoint</th><th>Progress</th><th>Action</th></tr></thead>
            <tbody>
              ${bookQueue.map((bk, idx) => `
                <tr class="${bk.done ? "" : (idx === 0 ? "highlight-row" : "")}">
                  <td><strong>${esc(bk.champion)}</strong><div class="muted-text" style="font-size:11px;">${esc(bk.reason)}</div></td>
                  <td><span class="badge ${bk.tier === "Legendary" ? "gold" : "void"}">${esc(bk.tier)}</span></td>
                  <td style="font-size:12px;">${esc(bk.breakpoint)}</td>
                  <td class="num">${bk.done ? `<span class="badge pass">DONE</span>` : `<strong>${bk.spent || 0} / ${bk.needed}</strong>`}</td>
                  <td>
                    <div class="flex-row" style="gap:4px;">
                      <button class="btn btn-xs" data-book-inc="${idx}">+1</button>
                      <button class="btn btn-xs" data-book-done="${idx}">${bk.done ? "Undo" : "Done"}</button>
                    </div>
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Speed-Tune &amp; Core-Lock Guard</h2>
            <p class="card-subtitle">Monitors live Gestal SPDs on your Demon Lord &amp; Arena core — alerts immediately if a gear swap isn't restored</p>
          </div>
          <span class="badge ${sg?.hasDrift ? "fail" : "pass"}">${sg?.hasDrift ? "DRIFT DETECTED!" : "ALL LOCKS INTACT"}</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Locked Champion</th><th>Team</th><th>Locked SPD</th><th>Live SPD</th><th>Status</th></tr></thead>
            <tbody>
              ${(sg?.rows || []).map((r, idx) => `
                <tr class="${r.drifted ? "highlight-row" : ""}">
                  <td><strong>${esc(r.name)}</strong></td>
                  <td class="muted-text" style="font-size:11px;">${esc(r.team)}</td>
                  <td class="num">${r.locked_spd}</td>
                  <td class="num"><strong>${r.currentSpd ?? "—"}</strong></td>
                  <td>
                    ${r.drifted
                      ? `<button class="btn btn-xs btn-danger" data-relock-spd="${idx}">DRIFT (${r.delta > 0 ? "+" : ""}${r.delta}) • Lock New</button>`
                      : `<span class="badge pass">OK</span>`}
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    ${roadmap ? `
    <div class="grid-2 section-gap">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Account Roadmap &amp; Strict Rules</h2>
            <p class="card-subtitle">Next 6★, Masteries (1 at a time), Great Hall &amp; Area Bonus priorities</p>
          </div>
        </div>
        <div style="display:grid;gap:8px;font-size:12px;">
          <div><strong>Next 6★ Order:</strong> ${esc((roadmap.next_6_star || []).join(" → "))}</div>
          <div><strong>Minotaur Order (1 at a time):</strong> ${esc((roadmap.mastery_order || []).join(" → "))}</div>
          <div><strong>Great Hall Goal:</strong> ${esc(roadmap.great_hall_goal || "")}</div>
          <div><strong>Live Arena Area Bonus:</strong> ${esc(roadmap.area_bonus_goal || "")}</div>
          <div><strong>Roster Lock Rules:</strong> ${esc(roadmap.roster_rules || "")}</div>
          ${(store.db.mission_holds || []).filter(m => m.active).map(m => `
            <div class="alert warn" style="margin:2px 0;padding:7px 10px;">
              <div class="alert-title">Mission Hold: ${esc(m.title)}</div>
              <div class="alert-body">${esc(m.detail)}</div>
            </div>
          `).join("")}
          <div><strong>Gear Priority (1–16):</strong> <span class="muted-text">${esc((roadmap.gear_priority || []).join(" → "))}</span></div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Locked Core Teams (Do Not Break)</h2>
            <p class="card-subtitle">Presets borrow vault gear; relics stay fixed; never break Deacon Arena speed build</p>
          </div>
        </div>
        <div style="display:grid;gap:6px;font-size:12px;">
          ${lockedTeams.map(t => `
            <div style="padding:6px 8px;background:var(--bg-root);border:1px solid var(--border);border-radius:6px;">
              <strong>${esc(t.mode)}:</strong> <span style="color:var(--text-secondary);">${esc(t.lineup)}</span>
              ${t.note ? `<div class="muted-text" style="font-size:11px;">${esc(t.note)}</div>` : ""}
            </div>
          `).join("")}
        </div>
      </div>
    </div>
    ` : ""}
  ` : "";

  return `
    ${roadmapAndBooksHtml}
    <div class="card ${roadmapAndBooksHtml ? "section-gap" : ""}">
      <div class="card-header">
        <div>
          <h2 class="card-title">Strategic Champion Roster &amp; Minotaur 15 Queue (${all.length} Champions)</h2>
          <p class="card-subtitle">Feeds Minotaur off-season farming (${plan.energy.minoQueue.length} needing scrolls) and Scarab/Boss blocker checks</p>
        </div>
        <div class="flex-row">
          <input type="text" id="inp-roster-search" placeholder="Search champion..." value="${esc(rosterSearch)}" style="width:180px;" />
          <select id="sel-roster-filter" style="width:170px;">
            <option value="all" ${rosterFilter === "all" ? "selected" : ""}>All Champions</option>
            <option value="mino" ${rosterFilter === "mino" ? "selected" : ""}>Minotaur 15 Queue</option>
            <option value="scarab" ${rosterFilter === "scarab" ? "selected" : ""}>Scarab Candidates</option>
            <option value="bloodshield" ${rosterFilter === "bloodshield" ? "selected" : ""}>Has Bloodshield</option>
          </select>
          <button class="btn btn-primary btn-sm" data-goto-tab="sync">Import HellHades CSV</button>
          ${store.db.account_snapshot?.progression_profile?.hh_shared_url ? `<a class="btn btn-sm" href="${esc(store.db.account_snapshot.progression_profile.hh_shared_url)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">Open HH Shared Profile ↗</a>` : ""}
        </div>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Champion</th>
              <th>Rarity / Affinity</th>
              <th>Rank / Lvl</th>
              <th>Masteries</th>
              <th>Bloodshield</th>
              <th>Role Tags &amp; Notes</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map(c => `
              <tr>
                <td><strong>${esc(c.name)}</strong> ${c.locked_core ? `<span class="badge gold">CORE</span>` : ""}</td>
                <td>
                  <span class="badge ${c.rarity === "Legendary" ? "gold" : c.rarity === "Mythical" ? "fail" : c.rarity === "Epic" ? "void" : "info"}">${esc(c.rarity)}</span>
                  <span class="badge muted">${esc(c.affinity)}</span>
                </td>
                <td class="num">${c.rank}★ Lvl ${c.level}</td>
                <td>
                  <button class="btn btn-sm" data-toggle-champ-field="${esc(c.champ_id)}" data-field="masteries_done">
                    ${c.masteries_done ? "✅ Done" : "⏳ Needs Mino 15"}
                  </button>
                </td>
                <td>
                  <button class="btn btn-sm" data-toggle-champ-field="${esc(c.champ_id)}" data-field="has_bloodshield">
                    ${c.has_bloodshield ? "🛡️ Yes" : "— No"}
                  </button>
                </td>
                <td>
                  <div class="flex-row" style="margin-bottom:3px;">
                    ${(c.role_tags || []).map(t => `<span class="badge muted">${esc(t)}</span>`).join("")}
                  </div>
                  <div class="muted-text">${esc(c.notes)}</div>
                </td>
                <td><button class="btn btn-sm btn-danger" data-delete-champ="${esc(c.champ_id)}">Remove</button></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card section-gap">
      <div class="card-header">
        <h2 class="card-title">Add Champion Manually</h2>
      </div>
      <div class="form-grid">
        <div class="field"><label>Champion Name</label><input type="text" id="new-champ-name" placeholder="e.g., Urost the Soulcage" /></div>
        <div class="field"><label>Rarity</label>
          <select id="new-champ-rarity"><option>Legendary</option><option selected>Epic</option><option>Rare</option><option>Mythical</option><option>Uncommon</option></select>
        </div>
        <div class="field"><label>Affinity</label>
          <select id="new-champ-affinity"><option>Spirit</option><option>Force</option><option>Magic</option><option>Void</option></select>
        </div>
        <div class="field"><label>Rank (1-6)</label><input type="number" id="new-champ-rank" min="1" max="6" value="6" /></div>
        <div class="field"><label>Role Tags (comma separated)</label><input type="text" id="new-champ-tags" placeholder="scarab_solo, minotaur_queue" /></div>
        <div class="field" style="display:flex;align-items:flex-end;">
          <button class="btn btn-primary" id="btn-add-champ" style="width:100%;">+ Add Champion</button>
        </div>
      </div>
    </div>
  `;
}

// =========================================================================
// VIEW 6: PLAYBOOK & CALCULATORS
// =========================================================================
function renderPlaybook(plan) {
  const acc = store.db.account_snapshot;
  const aqCap = store.db.settings?.adv_quest_cap || 275;
  const aqPct = Math.min(100, Math.round(((acc.adv_quest_cumulative || 0) / aqCap) * 100));

  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Advanced Quest Triage &amp; Reset Trap Guard (40-Gem Abort Rule)</h2>
          <p class="card-subtitle">Update 10.55 gives 1 free refresh/day. If final quest costs >40 Gems (130 E) after refresh, abort cleanly at 9/10.</p>
        </div>
        <div class="flex-row">
          <label class="flex-row" style="font-size:12px;">
            <input type="checkbox" id="chk-adv-reroll" ${store.db.daily_task_state?.adv_quest_reroll_used ? "checked" : ""} />
            Today's Free Reroll Used
          </label>
          <span class="badge ${(acc.adv_quest_cumulative || 0) >= aqCap - 10 ? "warn" : "pass"}">
            Cumulative: ${acc.adv_quest_cumulative || 0} / ${aqCap}
          </span>
          <button class="btn btn-sm" id="btn-aq-inc">+10 Today</button>
          <button class="btn btn-sm" id="btn-aq-reset">Claimed Tome (Reset 0)</button>
        </div>
      </div>

      <div class="progress-track" style="height:11px;margin-bottom:14px;">
        <div class="progress-fill ${(acc.adv_quest_cumulative || 0) >= aqCap - 10 ? "warn" : "pass"}" style="width:${aqPct}%"></div>
      </div>

      <div class="table-wrap">
        <table>
          <thead><tr><th>Blocked Advanced Quest</th><th>Zero-Friction Practical Bypass</th><th>Reroll / Abort Rule</th></tr></thead>
          <tbody>
            ${ADVANCED_QUEST_PLAYBOOK.map(q => `
              <tr>
                <td><strong>${esc(q.quest)}</strong></td>
                <td style="font-size:12px;color:var(--text-secondary);">${esc(q.bypass)}</td>
                <td><span class="badge ${q.rerollPriority.startsWith("#") ? "warn" : "muted"}">${esc(q.rerollPriority)}</span></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card section-gap">
      <div class="card-header">
        <div>
          <h2 class="card-title">Interactive Dungeon Stage Energy &amp; Gem Efficiency Comparator</h2>
          <p class="card-subtitle">Enter remaining event points to see exact runs, energy, and gem-refill cost across stages</p>
        </div>
        <div class="flex-row">
          <span class="muted-text">DT Target Pts:</span>
          <input type="number" id="inp-calc-dt" value="${dungeonCalcDtPts}" style="width:90px;" />
          <span class="muted-text">GH Target Pts:</span>
          <input type="number" id="inp-calc-gh" value="${dungeonCalcGhPts}" style="width:90px;" />
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Stage</th>
              <th>E / Run</th>
              <th>DT PPE</th>
              <th>DT Energy (Runs)</th>
              <th>GH PPE</th>
              <th>GH Energy (Runs)</th>
              <th>GH Gem-Eq</th>
              <th>F2P Guidance</th>
            </tr>
          </thead>
          <tbody>
            ${DUNGEON_STAGES.map(s => {
              const dtE = Math.ceil(dungeonCalcDtPts / s.dtPPE);
              const dtRuns = Math.ceil(dtE / s.energy);
              const ghE = Math.ceil(dungeonCalcGhPts / s.ghPPE);
              const ghRuns = Math.ceil(ghE / s.energy);
              const ghGems = Math.round(ghE * GEM_EQ.GEMS_PER_ENERGY);
              return `
                <tr class="${s.recommended ? "highlight-row" : ""}">
                  <td>
                    <strong>${esc(s.stage)}</strong>
                    ${s.recommended ? `<span class="badge pass">F2P STANDARD</span>` : ""}
                    ${s.avoid ? `<span class="badge fail">AVOID</span>` : ""}
                  </td>
                  <td class="num">${s.energy}</td>
                  <td class="num">${s.dtPPE}</td>
                  <td class="num">${dtE.toLocaleString()} E (${dtRuns})</td>
                  <td class="num">${s.ghPPE}</td>
                  <td class="num"><strong>${ghE.toLocaleString()} E</strong> (${ghRuns})</td>
                  <td class="num">${ghGems.toLocaleString()} Gems</td>
                  <td class="muted-text">${esc(s.note)}</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>

    <div class="grid-2 section-gap">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Champion Training Food-Leveling Breakpoints</h2>
            <p class="card-subtitle">Never feed Level 1 Rank 3–5 food! Reminder: Skill Books count in CT Tournaments &amp; CvC, NOT CT Events.</p>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Food Rank</th><th>Recommended Brews</th><th>Brutal 12-3 (2x XP)</th><th>Target Lvl</th></tr></thead>
            <tbody>
              ${CHAMP_TRAINING_BREAKPOINTS.map(b => `
                <tr>
                  <td><strong>${esc(b.rank)}</strong></td>
                  <td>${esc(b.brews)}</td>
                  <td>${esc(b.brutal12_3)}</td>
                  <td class="num">${esc(b.targetLvl)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Strict F2P Gem Allocation Hierarchy</h2>
            <p class="card-subtitle">Never buy Silver packs or routine 900-gem 11-Ancient packs (900 Gems = 2,925 E = 60.1% of Gear Hunters!)</p>
          </div>
        </div>
        ${GEM_HIERARCHY.map(g => `
          <div class="waterfall-step">
            <div class="wf-num">${g.step}</div>
            <div>
              <strong style="font-size:13px;">${esc(g.title)}</strong>
              <div class="muted-text">${esc(g.detail)}</div>
            </div>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

// =========================================================================
// VIEW 7: LIVE SYNC HUB & 60-SECOND CHECK-IN
// =========================================================================
function renderSyncHub(plan) {
  const acc = store.db.account_snapshot;
  const syncPaths = store.db.settings?.sync_paths || {};
  const prof = acc.progression_profile || {};
  const dng = prof.dungeons || {};

  return `
    <div class="alert info" style="margin-bottom:16px;">
      <div class="alert-title">Tier-0 Safe Architecture + Local Extractor Sync Connectors</div>
      <div class="alert-body">
        Per Plarium ToS Section 3, this engine never injects into <code>Raid.exe</code> memory or proxies your Plarium login. Instead, it syncs directly from local read-only files exported by companion extractors you already trust (<strong>Raid Toolkit</strong>, <strong>RSL Helper</strong>, <strong>RSLTools</strong>, or <strong>HellHades Tier-List CSV</strong>), plus the full Progression Profile &amp; 60-Second Check-In below.
      </div>
    </div>

    <div class="card" style="margin-bottom:16px;">
      <div class="card-header">
        <div>
          <h2 class="card-title">Live MCP Auto-Sync Bridges (Zero 60-Second Check-In!)</h2>
          <p class="card-subtitle">Reads official local read-only MCP endpoints — RSLTools auto-syncs every 60s; Gestal Headless pulls Shards, Mercy, Roster &amp; Relics without launching its heavy UI.</p>
        </div>
        <div class="flex-row">
          <button class="btn btn-primary" id="btn-sync-mcp-all">Sync All Live (RSLTools + Gestal)</button>
          <button class="btn" id="btn-sync-mcp-rsl">Sync RSLTools Only</button>
          <button class="btn" id="btn-sync-mcp-gestal">Sync Gestal Headless</button>
        </div>
      </div>
      <div class="grid-2">
        <div class="gate-row">
          <div>
            <strong>RSLTools HTTP MCP (Live Daily Engine)</strong>
            <div class="muted-text">Energy, Silver, Gems, DT/CB/Hydra/Chimera Keys, Live Quests &amp; Active Events</div>
          </div>
          <span class="badge ${mcpStatus.rsltools_configured ? "pass" : "muted"}">${mcpStatus.rsltools_configured ? "CONNECTED" : "UNCONFIGURED"}</span>
        </div>
        <div class="gate-row">
          <div>
            <strong>Gestal Headless MCP (No Heavy UI)</strong>
            <div class="muted-text">Shards Owned, All Mercy Counters, Full Lvl 50–60 Roster, Bloodshield &amp; Relics</div>
          </div>
          <span class="badge ${mcpStatus.gestal_configured ? "pass" : "muted"}">${mcpStatus.gestal_configured ? "READY" : "NOT FOUND"}</span>
        </div>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px;">
      <div class="card-header">
        <div>
          <h2 class="card-title">Account Progression &amp; Context Profile (Relay Your Full State)</h2>
          <p class="card-subtitle">Saved directly to <code>data/db.json</code> — feeds dungeon readiness, Clan Boss status, Doom Tower logic, and your personal account notes</p>
        </div>
        <button class="btn btn-primary" id="btn-save-profile">Save Progression Profile</button>
      </div>
      <div class="form-grid">
        <div class="field"><label>Demon Lord Clan Boss</label><input type="text" data-prof-field="cb_keys_per_day" value="${esc(prof.cb_keys_per_day || "")}" placeholder="e.g. 2-key UNM + 1-key NM" /></div>
        <div class="field"><label>Dragon Stage</label><input type="text" data-dng-field="dragon" value="${esc(dng.dragon || "")}" placeholder="e.g. Stage 20 Normal / Hard 5" /></div>
        <div class="field"><label>Spider Stage</label><input type="text" data-dng-field="spider" value="${esc(dng.spider || "")}" placeholder="e.g. Stage 20 Normal / Hard 10" /></div>
        <div class="field"><label>Fire Knight Stage</label><input type="text" data-dng-field="fire_knight" value="${esc(dng.fire_knight || "")}" placeholder="e.g. Stage 20 Normal" /></div>
        <div class="field"><label>Ice Golem Stage</label><input type="text" data-dng-field="ice_golem" value="${esc(dng.ice_golem || "")}" placeholder="e.g. Stage 20 Normal" /></div>
        <div class="field"><label>Iron Twins Stage</label><input type="text" data-dng-field="iron_twins" value="${esc(dng.iron_twins || "")}" placeholder="e.g. Stage 15 Void" /></div>
        <div class="field"><label>Sand Devil Stage</label><input type="text" data-dng-field="sand_devil" value="${esc(dng.sand_devil || "")}" placeholder="e.g. Stage 15 / 25" /></div>
        <div class="field"><label>Phantom Shogun Stage</label><input type="text" data-dng-field="phantom_shogun" value="${esc(dng.phantom_shogun || "")}" placeholder="e.g. Stage 15 / 25" /></div>
        <div class="field"><label>Hydra Progress</label><input type="text" data-prof-field="hydra_status" value="${esc(prof.hydra_status || "")}" placeholder="e.g. Normal + Hard top chests" /></div>
        <div class="field"><label>Chimera Progress</label><input type="text" data-prof-field="chimera_status" value="${esc(prof.chimera_status || "")}" placeholder="e.g. Normal / Hard Quick Battle" /></div>
        <div class="field"><label>Faction Wars Stars (/945)</label><input type="number" min="0" max="945" data-prof-field="faction_wars_stars" value="${prof.faction_wars_stars || 0}" /></div>
        <div class="field"><label>Cursed City (Sintranos)</label><input type="text" data-prof-field="cursed_city_status" value="${esc(prof.cursed_city_status || "")}" placeholder="e.g. Normal 60 stages, energy parked" /></div>
        <div class="field"><label>Grim Forest Status</label><input type="text" data-prof-field="grim_forest_status" value="${esc(prof.grim_forest_status || "")}" placeholder="e.g. Casual / Weekend Skip" /></div>
        <div class="field"><label>Arena / TTA Tier</label><input type="text" id="inp-arena-tier" value="${esc(acc.arena_tier || "Gold V")}" placeholder="Gold V" /></div>
        <div class="field" style="grid-column:span 2;"><label>HellHades Shared Profile URL (for Muse / Gemini)</label><input type="text" data-prof-field="hh_shared_url" value="${esc(prof.hh_shared_url || "")}" placeholder="https://raidoptimiser.hellhades.com/shared/..." /></div>
      </div>
      <div class="flex-row" style="margin-top:10px;">
        <button class="btn btn-sm" id="btn-profile-copy-ai">Copy AI Snapshot for Muse / Gemini</button>
        ${prof.hh_shared_url ? `<a class="btn btn-sm" href="${esc(prof.hh_shared_url)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">Open HellHades Shared Profile ↗</a>` : ""}
        <a class="btn btn-sm" href="/api/ai-snapshot" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">View Raw AI Snapshot ↗</a>
      </div>
      <div class="field" style="margin-top:12px;">
        <label>Account Context, Goals &amp; Custom Notes</label>
        <textarea id="txt-account-notes" style="min-height:70px;" placeholder="Write any specific account state, team tunes, Secret Room bottlenecks, or fusion plans...">${esc(prof.account_notes || "")}</textarea>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">60-Second Daily Resource &amp; State Check-In</h2>
            <p class="card-subtitle">Updates Readiness Deltas, Hoard-Lock, Energy Overcap, and Snapshot History</p>
          </div>
          <button class="btn btn-primary" id="btn-save-checkin">Save Daily Snapshot</button>
        </div>

        <div class="form-grid">
          <div class="field"><label>Active Energy</label><input type="number" data-acc-field="energy_curr" value="${acc.energy_curr}" /></div>
          <div class="field"><label>Energy Cap</label><input type="number" data-acc-field="energy_cap" value="${acc.energy_cap}" /></div>
          <div class="field"><label>Inbox Refill Pots</label><input type="number" data-acc-field="inbox_refills" value="${acc.inbox_refills}" /></div>
          <div class="field"><label>Gems</label><input type="number" data-acc-field="gems" value="${acc.gems}" /></div>
          <div class="field"><label>Silver (Millions, e.g. 19.5)</label><input type="number" step="0.1" data-acc-field="silver_m" value="${acc.silver_m}" /></div>
          <div class="field"><label>Sacred Shards</label><input type="number" data-acc-field="shards_sacred" value="${acc.shards_sacred}" /></div>
          <div class="field"><label>Primal Shards</label><input type="number" data-acc-field="shards_primal" value="${acc.shards_primal}" /></div>
          <div class="field"><label>Void Shards</label><input type="number" data-acc-field="shards_void" value="${acc.shards_void}" /></div>
          <div class="field"><label>Ancient Shards</label><input type="number" data-acc-field="shards_ancient" value="${acc.shards_ancient}" /></div>
          <div class="field"><label>Mystery Shards</label><input type="number" data-acc-field="shards_mystery" value="${acc.shards_mystery}" /></div>
          <div class="field"><label>DT Normal Floor (0-120)</label><input type="number" min="0" max="120" data-acc-field="dt_norm_floor" value="${acc.dt_norm_floor}" /></div>
          <div class="field"><label>DT Hard Floor (0-120)</label><input type="number" min="0" max="120" data-acc-field="dt_hard_floor" value="${acc.dt_hard_floor}" /></div>
          <div class="field"><label>DT Gold Keys Today (0-10 max)</label><input type="number" min="0" max="10" data-acc-field="dt_gold_keys_today" value="${Math.min(10, Math.max(0, acc.dt_gold_keys_today ?? 10))}" /></div>
          <div class="field"><label>DT Silver Keys Today (0-10 max)</label><input type="number" min="0" max="10" data-acc-field="dt_silver_keys_today" value="${Math.min(10, Math.max(0, acc.dt_silver_keys_today ?? 10))}" /></div>
          <div class="field"><label>Hydra Keys Left (0-3)</label><input type="number" min="0" max="3" data-acc-field="hydra_keys_remaining" value="${acc.hydra_keys_remaining}" /></div>
          <div class="field"><label>Chimera Keys Left (0-2)</label><input type="number" min="0" max="2" data-acc-field="chimera_keys_remaining" value="${acc.chimera_keys_remaining}" /></div>
          <div class="field"><label>Adv Quest Bar (0-275)</label><input type="number" min="0" max="275" data-acc-field="adv_quest_cumulative" value="${acc.adv_quest_cumulative}" /></div>
          <div class="field"><label>XP Brews Total</label><input type="number" data-acc-field="brews_total" value="${acc.brews_total}" /></div>
        </div>

        <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border);">
          <strong style="font-size:12px;color:var(--text-secondary);">Void Potion Quick-Check (Sunday Keep):</strong>
          <div class="form-grid" style="margin-top:6px;">
            <div class="field"><label>Void Lesser</label><input type="number" data-void-pot="lesser" value="${acc.potions?.void?.lesser || 0}" /></div>
            <div class="field"><label>Void Greater</label><input type="number" data-void-pot="greater" value="${acc.potions?.void?.greater || 0}" /></div>
            <div class="field"><label>Void Superior</label><input type="number" data-void-pot="superior" value="${acc.potions?.void?.superior || 0}" /></div>
          </div>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:16px;">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Local Companion Sync (Raid Toolkit / RSL Helper / RSLTools)</h2>
              <p class="card-subtitle">Reads local JSON/CSV export files directly from disk via local server</p>
            </div>
            <button class="btn btn-sm" id="btn-scan-local">Scan Local Exports</button>
          </div>

          <div class="flex-row" style="margin-bottom:10px;">
            <input type="text" id="inp-rsl-folder" style="flex:1;" placeholder="Optional RSL Helper / RSLTools export folder path (e.g. C:\RSLHelper\Export)" value="${esc(syncPaths.rsl_export_dir || "")}" />
            <button class="btn btn-sm" id="btn-list-folder">Browse Folder</button>
          </div>

          ${detectedSources ? `
            <div style="margin-bottom:10px;">
              ${detectedSources.map(s => `
                <div class="gate-row">
                  <div>
                    <strong>${esc(s.label)}</strong>
                    <div class="muted-text mono">${esc(s.path)}</div>
                  </div>
                  <span class="badge ${s.found ? "pass" : "muted"}">${s.found ? `${s.files.length} files` : "Not found"}</span>
                </div>
                ${(s.files || []).map(f => `
                  <div class="flex-between" style="padding:5px 8px;font-size:12px;">
                    <span class="mono">${esc(f.name)} (${f.size_kb} KB)</span>
                    <button class="btn btn-sm" data-import-local-file="${esc(f.full_path)}">Import</button>
                  </div>
                `).join("")}
              `).join("")}
            </div>
          ` : `<div class="muted-text" style="margin-bottom:10px;">Click <strong>Scan Local Exports</strong> to detect Raid Toolkit JSON dumps or enter your RSL Helper/RSLTools CSV export folder.</div>`}

          ${folderFiles.length > 0 ? `
            <div style="border-top:1px solid var(--border);padding-top:8px;">
              <strong style="font-size:12px;">Files in Configured Folder:</strong>
              ${folderFiles.map(f => `
                <div class="flex-between" style="padding:5px 0;font-size:12px;">
                  <span class="mono">${esc(f.name)} (${f.size_kb} KB)</span>
                  <button class="btn btn-sm" data-import-local-file="${esc(f.full_path)}">Import File</button>
                </div>
              `).join("")}
            </div>
          ` : ""}
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">File &amp; Paste Importer (HellHades CSV / JSON / Events)</h2>
              <p class="card-subtitle">Drop or paste HellHades Tier-List CSV, RSL Helper CSV, Raid Toolkit JSON, or Full DB Backup</p>
            </div>
            <input type="file" id="inp-file-upload" accept=".csv,.json,.yaml,.yml,.txt" style="width:auto;" />
          </div>
          <textarea class="code-area" id="txt-paste-import" style="min-height:110px;" placeholder="Paste HellHades Champion Extractor CSV/list (e.g. Name,Rarity,Affinity,Rank,Level) or Raid Toolkit/RSLTools JSON here..."></textarea>
          <div class="flex-between" style="margin-top:8px;">
            <div class="flex-row">
              <button class="btn btn-primary btn-sm" id="btn-import-roster-paste">Import as Roster CSV</button>
              <button class="btn btn-sm" id="btn-import-json-paste">Import as Account JSON</button>
            </div>
            <div class="flex-row">
              <button class="btn btn-sm" id="btn-export-db">Export Full JSON Backup</button>
              <button class="btn btn-sm btn-danger" id="btn-reset-seed">Reset Dec 2026 Seed</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

// =========================================================================
// EVENT BINDING
// =========================================================================
function bindViewEvents(plan) {
  // Sidekick HUD controls & 1-click zero-typing micro-actions
  const btnExitHud = $("#btn-exit-hud");
  if (btnExitHud) {
    btnExitHud.addEventListener("click", () => { hudMode = false; render(); });
  }
  const btnHudWeekend = $("#btn-hud-weekend");
  if (btnHudWeekend) {
    btnHudWeekend.addEventListener("click", async () => {
      store.db.settings.available_minutes = plan.availMinutes <= 25 ? 90 : 20;
      await store.save(store.db);
      render();
    });
  }
  const btnHudOpenSync = $("#btn-hud-open-sync");
  if (btnHudOpenSync) {
    btnHudOpenSync.addEventListener("click", () => { hudMode = false; switchTab("sync"); });
  }
  const btnHudPollNow = $("#btn-hud-poll-now");
  if (btnHudPollNow) {
    btnHudPollNow.addEventListener("click", () => runAutoSyncPoll(true));
  }
  const btnHudMcpAll = $("#btn-hud-mcp-all");
  if (btnHudMcpAll) btnHudMcpAll.addEventListener("click", () => triggerLiveMcpSync("all", true));
  const btnHudMcpRsl = $("#btn-hud-mcp-rsl");
  if (btnHudMcpRsl) btnHudMcpRsl.addEventListener("click", () => triggerLiveMcpSync("rsltools", true));
  const btnHudMcpQuick = $("#btn-hud-mcp-quick");
  if (btnHudMcpQuick) btnHudMcpQuick.addEventListener("click", () => triggerLiveMcpSync("all", true));
  const btnBorgothSync = $("#btn-borgoth-sync-now");
  if (btnBorgothSync) btnBorgothSync.addEventListener("click", () => triggerLiveMcpSync("all", true));

  // Near-Cap Energy Alert Toggle & Test Ping
  document.querySelectorAll("[data-toggle-cap-alert]").forEach(btn => {
    btn.addEventListener("click", async () => {
      capAlertEnabled = !capAlertEnabled;
      try { localStorage.setItem("raid_f2p_cap_alert_v1", capAlertEnabled ? "1" : "0"); } catch {}
      if (capAlertEnabled && "Notification" in window && Notification.permission === "default") {
        try { await Notification.requestPermission(); } catch {}
      }
      render();
      showToast(capAlertEnabled ? "Near-Cap Energy Alert enabled (pings at 115+ E)" : "Near-Cap Energy Alert muted on this device");
    });
  });
  const btnTestPing = $("#btn-test-cap-ping");
  if (btnTestPing) {
    btnTestPing.addEventListener("click", () => {
      playEnergyPingChime();
      showToast(`Test ping! Alert triggers automatically at ${plan.energy.nearCapThreshold}/${plan.energy.cap} E.`);
    });
  }
  const btnBankSync = $("#btn-bank-sync-now");
  if (btnBankSync) btnBankSync.addEventListener("click", () => triggerLiveMcpSync("all", true));
  document.querySelectorAll("[data-bank-filter]").forEach(btn => {
    btn.addEventListener("click", () => {
      bankFilter = btn.dataset.bankFilter;
      render();
    });
  });
  const btnProfileCopyAi = $("#btn-profile-copy-ai");
  if (btnProfileCopyAi) {
    btnProfileCopyAi.addEventListener("click", async () => {
      const ok = await copyTextToClipboard(buildAiSnapshotMarkdown(plan));
      showToast(ok ? "Copied live AI Snapshot (with HH link) — ready to paste into Muse or Gemini!" : "Copy failed — try View Raw AI Snapshot instead.");
    });
  }

  const saveBankAll = async () => {
    const acc = store.db.account_snapshot;
    acc.manual_bank_verified = acc.manual_bank_verified || {};
    document.querySelectorAll("[data-bank-field]").forEach(inp => {
      const f = inp.dataset.bankField;
      const sec = inp.dataset.bankSection;
      acc[f] = Math.max(0, Number(inp.value) || 0);
      if (sec) acc.manual_bank_verified[sec] = true;
    });
    acc.potions = acc.potions || {};
    let touchedPotions = false;
    document.querySelectorAll("[data-bank-potion-keep]").forEach(inp => {
      const keep = inp.dataset.bankPotionKeep;
      const tier = inp.dataset.bankPotionTier;
      acc.potions[keep] = acc.potions[keep] || { lesser: 0, greater: 0, superior: 0 };
      acc.potions[keep][tier] = Math.max(0, Number(inp.value) || 0);
      touchedPotions = true;
    });
    if (touchedPotions) acc.manual_bank_verified.potions = true;

    acc.portal_bank = acc.portal_bank || {};
    let touchedPb = false;
    document.querySelectorAll("[data-bank-pb]").forEach(inp => {
      acc.portal_bank[inp.dataset.bankPb] = Math.max(0, Number(inp.value) || 0);
      touchedPb = true;
    });
    if (touchedPb) acc.manual_bank_verified.portal_bank = true;

    await store.save(store.db);
    render();
    showToast("Saved Resource Bank counts! All Fusion Audit & Energy Waterfall advice updated.");
  };
  const btnSaveBankAll = $("#btn-save-bank-all");
  if (btnSaveBankAll) btnSaveBankAll.addEventListener("click", saveBankAll);
  const btnSaveBankBottom = $("#btn-save-bank-bottom");
  if (btnSaveBankBottom) btnSaveBankBottom.addEventListener("click", saveBankAll);
  const btnSyncAll = $("#btn-sync-mcp-all");
  if (btnSyncAll) btnSyncAll.addEventListener("click", () => triggerLiveMcpSync("all", true));
  const btnSyncRsl = $("#btn-sync-mcp-rsl");
  if (btnSyncRsl) btnSyncRsl.addEventListener("click", () => triggerLiveMcpSync("rsltools", true));
  const btnSyncGestal = $("#btn-sync-mcp-gestal");
  if (btnSyncGestal) btnSyncGestal.addEventListener("click", () => triggerLiveMcpSync("gestal", true));
  document.querySelectorAll("[data-hud-sub]").forEach(btn => {
    btn.addEventListener("click", () => { hudSubTab = btn.dataset.hudSub; render(); });
  });

  // 1-Click Energy Adjustments (re-anchors live regen clock to now)
  document.querySelectorAll("[data-energy-delta]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const delta = Number(btn.dataset.energyDelta) || 0;
      store.db.account_snapshot.energy_curr = Math.max(0, plan.energy.curr + delta);
      store.db.account_snapshot.snapshot_utc = getEffectiveNow().toISOString();
      await store.save(store.db);
      render();
    });
  });
  document.querySelectorAll("[data-energy-set]").forEach(btn => {
    btn.addEventListener("click", async () => {
      store.db.account_snapshot.energy_curr = Math.max(0, Number(btn.dataset.energySet) || 0);
      store.db.account_snapshot.snapshot_utc = getEffectiveNow().toISOString();
      await store.save(store.db);
      render();
    });
  });

  // 1-Click Keys / Gems / Shards Micro-Deltas (zero typing!)
  document.querySelectorAll("[data-quick-delta]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const field = btn.dataset.quickDelta;
      const val = Number(btn.dataset.val) || 0;
      const curr = Number(store.db.account_snapshot[field] ?? 0);
      let next = Math.max(0, curr + val);
      if (field === "dt_gold_keys_today" || field === "dt_silver_keys_today") next = Math.min(10, next);
      if (field === "hydra_keys_remaining") next = Math.min(3, next);
      if (field === "chimera_keys_remaining") next = Math.min(2, next);
      store.db.account_snapshot[field] = next;
      await store.save(store.db);
      render();
      showToast(`Updated ${field.replace(/_/g, " ")} -> ${next}`);
    });
  });

  // Navigation jump buttons inside views
  document.querySelectorAll("[data-goto-tab]").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.gotoTab));
  });

  // Quick playtime presets
  document.querySelectorAll("[data-preset-min]").forEach(btn => {
    btn.addEventListener("click", async () => {
      store.db.settings.available_minutes = Number(btn.dataset.presetMin);
      await store.save(store.db);
      render();
      showToast(`Playtime budget set to ${btn.dataset.presetMin} minutes`);
    });
  });

  // Daily task checkboxes
  document.querySelectorAll("[data-toggle-task]").forEach(chk => {
    chk.addEventListener("change", async () => {
      const id = chk.dataset.toggleTask;
      const dateUtc = plan.utc.dateUtc;
      if (!store.db.daily_task_state || store.db.daily_task_state.date_utc !== dateUtc) {
        store.db.daily_task_state = { date_utc: dateUtc, completed_ids: [], blocked_ids: [], rerolled_ids: [], adv_quest_reroll_used: false };
      }
      const set = new Set(store.db.daily_task_state.completed_ids || []);
      if (chk.checked) set.add(id); else set.delete(id);
      store.db.daily_task_state.completed_ids = [...set];
      await store.save(store.db);
      render();
    });
  });

  // Readiness: fusion committed toggle & portal bank inputs
  const chkFusion = $("#chk-fusion-committed");
  if (chkFusion) {
    chkFusion.addEventListener("change", async () => {
      store.db.account_snapshot.fusion_committed = chkFusion.checked;
      await store.save(store.db);
      render();
      showToast(chkFusion.checked ? "Switched to Fusion Execution Mode" : "Switched to Off-Season / Rebuild Mode");
    });
  }
  document.querySelectorAll("[data-pb-field]").forEach(inp => {
    inp.addEventListener("change", async () => {
      store.db.account_snapshot.portal_bank = store.db.account_snapshot.portal_bank || {};
      store.db.account_snapshot.portal_bank[inp.dataset.pbField] = Math.max(0, Number(inp.value) || 0);
      await store.save(store.db);
      render();
    });
  });

  // Mercy quick log
  document.querySelectorAll("[data-mercy-add]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const f = btn.dataset.mercyAdd;
      const d = Number(btn.dataset.delta);
      store.db.account_snapshot[f] = (store.db.account_snapshot[f] || 0) + d;
      await store.save(store.db);
      render();
    });
  });
  document.querySelectorAll("[data-mercy-reset]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const f = btn.dataset.mercyReset;
      store.db.account_snapshot[f] = 0;
      await store.save(store.db);
      render();
      showToast(`Reset ${f} mercy counter to 0`);
    });
  });

  // Resource History range buttons
  document.querySelectorAll("[data-history-range]").forEach(btn => {
    btn.addEventListener("click", async () => {
      historyRange = btn.dataset.historyRange;
      historyData = await store.getHistory(historyRange);
      render();
    });
  });

  // Borgoth Blueprint switcher
  document.querySelectorAll("[data-select-bp]").forEach(btn => {
    btn.addEventListener("click", () => {
      selectedBorgothBp = Number(btn.dataset.selectBp) || 0;
      render();
    });
  });

  // Wall Tracker controls (Status cycle & +1 Attempt)
  document.querySelectorAll("[data-wall-status]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const idx = Number(btn.dataset.wallStatus);
      const w = store.db.account_walls?.[idx];
      if (!w) return;
      const next = w.status === "ACTIVE" ? "WAIT" : w.status === "WAIT" ? "SOLVED" : "ACTIVE";
      w.status = next;
      if (w.blocker_id) {
        const blk = (store.db.progression_blockers || []).find(b => b.blocker_id === w.blocker_id);
        if (blk) blk.status = next;
      }
      await store.save(store.db);
      render();
      showToast(`${w.name} marked ${next}`);
    });
  });
  document.querySelectorAll("[data-wall-attempt]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const idx = Number(btn.dataset.wallAttempt);
      const w = store.db.account_walls?.[idx];
      if (!w) return;
      w.attempts = (Number(w.attempts) || 0) + 1;
      await store.save(store.db);
      render();
    });
  });

  // Book ROI Tracker & Speed-Tune Re-Lock controls
  document.querySelectorAll("[data-book-inc]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const b = store.db.book_roi_queue?.[Number(btn.dataset.bookInc)];
      if (!b) return;
      b.spent = (Number(b.spent) || 0) + 1;
      if (b.spent >= Number(b.needed || 1)) b.done = true;
      await store.save(store.db);
      render();
    });
  });
  document.querySelectorAll("[data-book-done]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const b = store.db.book_roi_queue?.[Number(btn.dataset.bookDone)];
      if (!b) return;
      b.done = !b.done;
      await store.save(store.db);
      render();
    });
  });
  document.querySelectorAll("[data-relock-spd]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const idx = Number(btn.dataset.relockSpd);
      const lock = store.db.speed_locks?.[idx];
      const row = plan.speedGuard?.rows?.[idx];
      if (!lock || !row || row.currentSpd === null) return;
      lock.locked_spd = row.currentSpd;
      await store.save(store.db);
      render();
      showToast(`Locked ${lock.name} new baseline SPD = ${row.currentSpd}`);
    });
  });

  // Doom Tower Progress & Secret Rooms controls
  const btnSaveDtMeta = $("#btn-save-dt-meta");
  if (btnSaveDtMeta) {
    btnSaveDtMeta.addEventListener("click", async () => {
      const acc = store.db.account_snapshot;
      acc.dt_rotation = Number($("#sel-dt-rotation").value) || 1;
      acc.dt_norm_floor = Math.min(120, Math.max(0, Number($("#inp-dt-norm-floor").value) || 0));
      acc.dt_hard_floor = Math.min(120, Math.max(0, Number($("#inp-dt-hard-floor").value) || 0));
      acc.dt_gold_keys_today = Math.min(10, Math.max(0, Number($("#inp-dt-gold-today").value) || 0));
      acc.dt_silver_keys_today = Math.min(10, Math.max(0, Number($("#inp-dt-silver-today").value) || 0));
      acc.doom_tower_secret_rooms = acc.doom_tower_secret_rooms || { normal_cleared: [], hard_cleared: [] };
      acc.doom_tower_secret_rooms.normal_frag_champ = $("#inp-sr-norm-champ").value.trim() || "Normal Secret Room Epic";
      acc.doom_tower_secret_rooms.normal_frags = Math.min(100, Math.max(0, Number($("#inp-sr-norm-frags").value) || 0));
      acc.doom_tower_secret_rooms.hard_frag_champ = $("#inp-sr-hard-champ").value.trim() || "Hard Secret Room Legendary";
      acc.doom_tower_secret_rooms.hard_frags = Math.min(100, Math.max(0, Number($("#inp-sr-hard-frags").value) || 0));
      if (store.db.progression_blockers?.[0]) {
        store.db.progression_blockers[0].dt_normal_complete = acc.dt_norm_floor >= 120;
        store.db.progression_blockers[0].current_floor = acc.dt_hard_floor;
      }
      await store.save(store.db);
      render();
      showToast("Saved Doom Tower floor & Secret Room fragment progress!");
    });
  }

  document.querySelectorAll("[data-sr-toggle]").forEach(chk => {
    chk.addEventListener("change", async () => {
      const diff = chk.dataset.srToggle; // "normal" | "hard"
      const id = chk.dataset.srId;
      const acc = store.db.account_snapshot;
      acc.doom_tower_secret_rooms = acc.doom_tower_secret_rooms || { normal_cleared: [], hard_cleared: [] };
      const key = diff === "normal" ? "normal_cleared" : "hard_cleared";
      const set = new Set(acc.doom_tower_secret_rooms[key] || []);
      if (chk.checked) set.add(id); else set.delete(id);
      acc.doom_tower_secret_rooms[key] = [...set];
      await store.save(store.db);
      render();
    });
  });

  document.querySelectorAll("[data-sr-bulk]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const diff = btn.dataset.srBulk;
      const action = btn.dataset.srAction;
      const acc = store.db.account_snapshot;
      acc.doom_tower_secret_rooms = acc.doom_tower_secret_rooms || { normal_cleared: [], hard_cleared: [] };
      const key = diff === "normal" ? "normal_cleared" : "hard_cleared";
      if (action === "none") {
        acc.doom_tower_secret_rooms[key] = [];
      } else if (action === "all") {
        acc.doom_tower_secret_rooms[key] = plan.doomTower.normalRooms.map(r => r.id);
      } else if (action === "unlocked") {
        const list = diff === "normal" ? plan.doomTower.normalRooms : plan.doomTower.hardRooms;
        acc.doom_tower_secret_rooms[key] = list.filter(r => r.unlocked).map(r => r.id);
      }
      await store.save(store.db);
      render();
    });
  });

  document.querySelectorAll("[data-switch-blocker]").forEach(btn => {
    btn.addEventListener("click", () => {
      activeBlockerIdx = Number(btn.dataset.switchBlocker) || 0;
      render();
    });
  });

  const btnAddBlocker = $("#btn-add-blocker");
  if (btnAddBlocker) {
    btnAddBlocker.addEventListener("click", async () => {
      const mode = $("#new-blk-mode").value.trim() || "Custom Mode";
      const stage = $("#new-blk-stage").value.trim();
      if (!stage) return showToast("Enter a blocker stage or boss name");
      store.db.progression_blockers.push({
        blocker_id: "blk-" + Date.now().toString().slice(-5),
        mode,
        stage_name: stage,
        affinity: "Mixed",
        daily_keys_at_risk: 10,
        cycle_end_utc: $("#new-blk-end").value.trim() || "2027-01-05T00:00:00Z",
        current_floor: 50,
        target_floor: 120,
        realistic_reachable_floor: 120,
        dt_normal_complete: (store.db.account_snapshot.dt_norm_floor || 0) >= 120,
        is_recurring_faucet: true,
        rotations_per_year: 4,
        gates: { gate1_zero_cost_exhausted: false, gestal_snapshot_saved: false, hh_solo_checked: false, bloodshield_relics_checked: false },
        selected_tier: "TIER_0",
        benchmarks: { spd: "Verify in HH Stages Tool", res: "Verify", acc: "Verify", ehp: "Verify" },
        notes: $("#new-blk-notes").value.trim()
      });
      activeBlockerIdx = store.db.progression_blockers.length - 1;
      await store.save(store.db);
      render();
      showToast(`Added blocker: ${stage}`);
    });
  }

  // Blocker controls
  const activeBlk = store.db.progression_blockers?.[activeBlockerIdx];
  const selReach = $("#sel-reachable-floor");
  if (selReach && activeBlk) {
    selReach.addEventListener("change", async () => {
      activeBlk.realistic_reachable_floor = Number(selReach.value);
      await store.save(store.db);
      render();
    });
  }
  const chkDtNorm = $("#chk-dt-norm-done");
  if (chkDtNorm && activeBlk) {
    chkDtNorm.addEventListener("change", async () => {
      activeBlk.dt_normal_complete = chkDtNorm.checked;
      store.db.account_snapshot.dt_norm_floor = chkDtNorm.checked ? 120 : 0;
      await store.save(store.db);
      render();
    });
  }
  document.querySelectorAll("[data-gate-chk]").forEach(chk => {
    chk.addEventListener("change", async () => {
      if (!activeBlk) return;
      activeBlk.gates = activeBlk.gates || {};
      activeBlk.gates[chk.dataset.gateChk] = chk.checked;
      await store.save(store.db);
      render();
    });
  });
  document.querySelectorAll("[data-select-tier]").forEach(row => {
    row.addEventListener("click", async () => {
      if (!activeBlk) return;
      activeBlk.selected_tier = row.dataset.selectTier;
      await store.save(store.db);
      render();
    });
  });

  // Schedule & Events editor
  const btnApplySim = $("#btn-apply-sim");
  if (btnApplySim) {
    btnApplySim.addEventListener("click", async () => {
      const val = $("#inp-sim-utc").value.trim();
      if (val && isNaN(new Date(val).getTime())) {
        showToast("Invalid ISO UTC date. Example: 2026-12-26T23:40:00Z");
        return;
      }
      store.db.settings.simulated_utc = val || null;
      await store.save(store.db);
      render();
      showToast(val ? `Simulated UTC set to ${val}` : "Switched to live UTC clock");
    });
  }
  const btnSim26 = $("#btn-sim-dec26");
  if (btnSim26) {
    btnSim26.addEventListener("click", async () => {
      store.db.settings.simulated_utc = "2026-12-26T23:40:00Z";
      await store.save(store.db);
      render();
      showToast("Previewing Dec 26, 2026 23:40 UTC case study");
    });
  }
  const btnSimLive = $("#btn-sim-live");
  if (btnSimLive) {
    btnSimLive.addEventListener("click", async () => {
      store.db.settings.simulated_utc = null;
      await store.save(store.db);
      render();
      showToast("Switched to live system UTC clock");
    });
  }
  const btnSaveEvents = $("#btn-save-events");
  if (btnSaveEvents) {
    btnSaveEvents.addEventListener("click", async () => {
      try {
        const raw = $("#txt-events-editor").value;
        const parsed = parseEventsInput(raw);
        store.db.calendar_events = parsed;
        await store.save(store.db);
        await store.saveEventsYaml(eventsToYaml(parsed));
        render();
        showToast(`Saved ${parsed.length} calendar events!`);
      } catch (err) {
        showToast(`Parse error: ${err.message}`);
      }
    });
  }

  // Roster controls
  const inpSearch = $("#inp-roster-search");
  if (inpSearch) {
    inpSearch.addEventListener("input", () => { rosterSearch = inpSearch.value; render(); });
  }
  const selFilter = $("#sel-roster-filter");
  if (selFilter) {
    selFilter.addEventListener("change", () => { rosterFilter = selFilter.value; render(); });
  }
  document.querySelectorAll("[data-toggle-champ-field]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const c = store.db.roster_champions.find(x => x.champ_id === btn.dataset.toggleChampField);
      if (!c) return;
      const f = btn.dataset.field;
      c[f] = !c[f];
      if (f === "masteries_done") {
        c.role_tags = (c.role_tags || []).filter(t => t !== "minotaur_queue");
        if (!c[f] && (c.rank || 0) >= 6) c.role_tags.unshift("minotaur_queue");
      }
      store.db.roster_overrides = store.db.roster_overrides || {};
      const ovKey = String(c.name || "").trim().toLowerCase();
      store.db.roster_overrides[ovKey] = {
        ...(store.db.roster_overrides[ovKey] || {}),
        [f]: Boolean(c[f])
      };
      await store.save(store.db);
      render();
      showToast(`Saved ${c.name} (${f === "masteries_done" ? (c[f] ? "Masteries Done" : "In Minotaur Queue") : (c[f] ? "Bloodshield On" : "Bloodshield Off")}) — locked across syncs`);
    });
  });
  document.querySelectorAll("[data-delete-champ]").forEach(btn => {
    btn.addEventListener("click", async () => {
      store.db.roster_champions = store.db.roster_champions.filter(x => x.champ_id !== btn.dataset.deleteChamp);
      await store.save(store.db);
      render();
    });
  });
  const btnAddChamp = $("#btn-add-champ");
  if (btnAddChamp) {
    btnAddChamp.addEventListener("click", async () => {
      const name = $("#new-champ-name").value.trim();
      if (!name) return showToast("Enter a champion name");
      const tags = $("#new-champ-tags").value.split(",").map(s => s.trim()).filter(Boolean);
      const rank = Number($("#new-champ-rank").value) || 6;
      store.db.roster_champions.push({
        champ_id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-" + Date.now().toString().slice(-4),
        name,
        rarity: $("#new-champ-rarity").value,
        affinity: $("#new-champ-affinity").value,
        rank,
        level: rank * 10,
        ascension: rank,
        masteries_done: false,
        booked_pct: 0,
        has_bloodshield: false,
        role_tags: tags.length ? tags : ["minotaur_queue"],
        locked_core: false,
        notes: "Added manually"
      });
      await store.save(store.db);
      render();
      showToast(`Added ${name} to roster`);
    });
  }

  // Playbook & Calculators
  const chkReroll = $("#chk-adv-reroll");
  if (chkReroll) {
    chkReroll.addEventListener("change", async () => {
      store.db.daily_task_state = store.db.daily_task_state || { date_utc: plan.utc.dateUtc, completed_ids: [] };
      store.db.daily_task_state.adv_quest_reroll_used = chkReroll.checked;
      await store.save(store.db);
      render();
    });
  }
  const btnAqInc = $("#btn-aq-inc");
  if (btnAqInc) {
    btnAqInc.addEventListener("click", async () => {
      store.db.account_snapshot.adv_quest_cumulative = Math.min(275, (store.db.account_snapshot.adv_quest_cumulative || 0) + 10);
      await store.save(store.db);
      render();
    });
  }
  const btnAqReset = $("#btn-aq-reset");
  if (btnAqReset) {
    btnAqReset.addEventListener("click", async () => {
      store.db.account_snapshot.adv_quest_cumulative = 0;
      await store.save(store.db);
      render();
      showToast("Advanced Quest cumulative counter reset to 0");
    });
  }
  const inpDt = $("#inp-calc-dt");
  const inpGh = $("#inp-calc-gh");
  if (inpDt && inpGh) {
    inpDt.addEventListener("change", () => { dungeonCalcDtPts = Math.max(100, Number(inpDt.value) || 2250); render(); });
    inpGh.addEventListener("change", () => { dungeonCalcGhPts = Math.max(100, Number(inpGh.value) || 3700); render(); });
  }

  // Progression Profile Save
  const btnSaveProfile = $("#btn-save-profile");
  if (btnSaveProfile) {
    btnSaveProfile.addEventListener("click", async () => {
      const acc = store.db.account_snapshot;
      acc.progression_profile = acc.progression_profile || { dungeons: {} };
      acc.progression_profile.dungeons = acc.progression_profile.dungeons || {};
      document.querySelectorAll("[data-prof-field]").forEach(inp => {
        const key = inp.dataset.profField;
        acc.progression_profile[key] = inp.type === "number" ? (Number(inp.value) || 0) : inp.value.trim();
      });
      document.querySelectorAll("[data-dng-field]").forEach(inp => {
        acc.progression_profile.dungeons[inp.dataset.dngField] = inp.value.trim();
      });
      acc.arena_tier = $("#inp-arena-tier").value.trim() || acc.arena_tier;
      acc.progression_profile.account_notes = $("#txt-account-notes").value.trim();
      store.db.meta.is_seed_data = false;
      store.db.meta.profile_name = "My Raid F2P Account";
      await store.save(store.db);
      render();
      showToast("Saved Account Progression & Context Profile!");
    });
  }

  // Sync Hub & 60s Check-In
  const btnSaveCheckin = $("#btn-save-checkin");
  if (btnSaveCheckin) {
    btnSaveCheckin.addEventListener("click", async () => {
      const acc = store.db.account_snapshot;
      document.querySelectorAll("[data-acc-field]").forEach(inp => {
        let val = Number(inp.value) || 0;
        if (inp.dataset.accField === "dt_gold_keys_today" || inp.dataset.accField === "dt_silver_keys_today") {
          val = Math.min(10, Math.max(0, val));
        }
        acc[inp.dataset.accField] = val;
      });
      acc.potions = acc.potions || {};
      acc.potions.void = acc.potions.void || { lesser: 0, greater: 0, superior: 0 };
      document.querySelectorAll("[data-void-pot]").forEach(inp => {
        acc.potions.void[inp.dataset.voidPot] = Math.max(0, Number(inp.value) || 0);
      });
      acc.snapshot_utc = new Date().toISOString();
      store.db.meta.is_seed_data = false;
      store.db.meta.profile_name = "My Raid F2P Account";
      store.db.meta.last_sync_source = "60s Manual Check-In";
      store.db.snapshot_history = store.db.snapshot_history || [];
      store.db.snapshot_history.push({
        snapshot_utc: acc.snapshot_utc,
        gems: acc.gems,
        silver_m: acc.silver_m,
        shards_sacred: acc.shards_sacred,
        shards_void: acc.shards_void,
        shards_ancient: acc.shards_ancient,
        sr_points:
          acc.shards_sacred * SUMMON_RUSH_POINTS.sacred +
          acc.shards_primal * SUMMON_RUSH_POINTS.primal +
          acc.shards_void * SUMMON_RUSH_POINTS.void +
          acc.shards_ancient * SUMMON_RUSH_POINTS.ancient +
          acc.shards_mystery * SUMMON_RUSH_POINTS.mystery
      });
      await store.save(store.db);
      render();
      showToast("Daily snapshot saved & Readiness Deltas updated!");
    });
  }

  const btnScan = $("#btn-scan-local");
  if (btnScan) {
    btnScan.addEventListener("click", async () => {
      const res = await store.detectLocalSyncSources();
      if (res.offline) {
        showToast("Launch via Start-RaidAdvisor.bat to scan local disk export folders.");
        return;
      }
      detectedSources = res.sources || [];
      render();
      showToast("Scanned local Raid Toolkit / RSL export paths.");
    });
  }

  const btnListFolder = $("#btn-list-folder");
  if (btnListFolder) {
    btnListFolder.addEventListener("click", async () => {
      const folder = $("#inp-rsl-folder").value.trim();
      store.db.settings.sync_paths = store.db.settings.sync_paths || {};
      store.db.settings.sync_paths.rsl_export_dir = folder;
      await store.save(store.db);
      const res = await store.listLocalFolder(folder);
      if (!res.ok) return showToast(res.error || "Could not read folder");
      folderFiles = res.files || [];
      render();
      showToast(`Found ${folderFiles.length} CSV/JSON files in folder`);
    });
  }

  document.querySelectorAll("[data-import-local-file]").forEach(btn => {
    btn.addEventListener("click", async () => {
      const filePath = btn.dataset.importLocalFile;
      const res = await store.readLocalFile(filePath);
      if (!res.ok) return showToast(res.error || "Failed to read file");
      await ingestImportedContent(res.name, res.extension, res.content);
    });
  });

  const inpUpload = $("#inp-file-upload");
  if (inpUpload) {
    inpUpload.addEventListener("change", async () => {
      const file = inpUpload.files?.[0];
      if (!file) return;
      const text = await file.text();
      const ext = "." + (file.name.split(".").pop() || "").toLowerCase();
      await ingestImportedContent(file.name, ext, text);
    });
  }

  const btnImportRosterPaste = $("#btn-import-roster-paste");
  if (btnImportRosterPaste) {
    btnImportRosterPaste.addEventListener("click", async () => {
      const text = $("#txt-paste-import").value.trim();
      if (!text) return showToast("Paste CSV or champion list first");
      await ingestImportedContent("pasted-roster.csv", ".csv", text);
    });
  }

  const btnImportJsonPaste = $("#btn-import-json-paste");
  if (btnImportJsonPaste) {
    btnImportJsonPaste.addEventListener("click", async () => {
      const text = $("#txt-paste-import").value.trim();
      if (!text) return showToast("Paste JSON dump first");
      await ingestImportedContent("pasted-dump.json", ".json", text);
    });
  }

  const btnExportDb = $("#btn-export-db");
  if (btnExportDb) {
    btnExportDb.addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(store.db, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `raid-f2p-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("Exported full JSON database backup");
    });
  }

  const btnResetSeed = $("#btn-reset-seed");
  if (btnResetSeed) {
    btnResetSeed.addEventListener("click", async () => {
      await store.resetToSeed();
      render();
      showToast("Reset to Dec 2026 seed dataset");
    });
  }
}

async function ingestImportedContent(fileName, ext, text) {
  try {
    if (ext === ".yaml" || ext === ".yml") {
      const evs = parseEventsInput(text);
      store.db.calendar_events = evs;
      await store.save(store.db);
      render();
      showToast(`Imported ${evs.length} events from ${fileName}`);
      return;
    }

    if (ext === ".csv" || ext === ".txt") {
      const champs = parseRosterCsv(text);
      if (champs.length === 0) return showToast("No champions found in CSV.");
      mergeChampions(champs);
      store.db.meta.last_sync_source = `CSV Import (${fileName})`;
      await store.save(store.db);
      render();
      showToast(`Merged ${champs.length} champions from ${fileName}!`);
      return;
    }

    if (ext === ".json") {
      const raw = JSON.parse(text);
      // Full backup restore
      if (raw.schema_version && raw.account_snapshot && raw.calendar_events) {
        await store.save(raw);
        render();
        showToast(`Restored full database backup from ${fileName}`);
        return;
      }
      // raid-calendar.com or event schedule JSON
      if (Array.isArray(raw.events) || Array.isArray(raw.tournaments) || (Array.isArray(raw) && raw[0]?.start_utc)) {
        const evs = parseEventsInput(text);
        store.db.calendar_events = evs;
        await store.save(store.db);
        render();
        showToast(`Imported ${evs.length} calendar events from ${fileName}`);
        return;
      }
      // Raid Toolkit / RSLTools / RSL Helper Account Dump JSON
      const { patch, importedChamps, summary } = parseAccountDumpJson(text);
      Object.assign(store.db.account_snapshot, patch);
      if (importedChamps.length > 0) mergeChampions(importedChamps);
      store.db.meta.is_seed_data = false;
      store.db.meta.last_sync_source = `Local JSON Sync (${fileName})`;
      await store.save(store.db);
      render();
      showToast(`Synced ${fileName}: ${summary.join(", ") || "updated"}`);
    }
  } catch (err) {
    showToast(`Import failed: ${err.message}`);
  }
}

function mergeChampions(incoming) {
  const map = new Map((store.db.roster_champions || []).map(c => [c.name.toLowerCase(), c]));
  for (const c of incoming) {
    const key = c.name.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      map.set(key, {
        ...existing,
        rank: Math.max(existing.rank || 0, c.rank || 0),
        level: Math.max(existing.level || 0, c.level || 0),
        masteries_done: existing.masteries_done || c.masteries_done,
        rarity: c.rarity || existing.rarity,
        affinity: c.affinity || existing.affinity
      });
    } else {
      map.set(key, c);
    }
  }
  store.db.roster_champions = [...map.values()];
}

function switchTab(tabId) {
  activeTab = tabId;
  document.querySelectorAll(".nav-tab").forEach(b => {
    b.classList.toggle("active", b.dataset.tab === tabId);
  });
  render();
}

async function init() {
  document.querySelectorAll(".nav-tab").forEach(btn => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  $("#playtime-slider").addEventListener("input", (e) => {
    $("#playtime-value").textContent = `${e.target.value}m`;
  });
  $("#playtime-slider").addEventListener("change", async (e) => {
    store.db.settings.available_minutes = Number(e.target.value);
    await store.save(store.db);
    render();
  });

  $("#btn-weekend-preset").addEventListener("click", async () => {
    store.db.settings.available_minutes = 20;
    await store.save(store.db);
    switchTab("dashboard");
    showToast("Weekend Triage Mode activated (20-minute budget)");
  });

  $("#btn-quick-checkin").addEventListener("click", () => switchTab("sync"));

  const btnSyncMcpTop = $("#btn-sync-mcp-now");
  if (btnSyncMcpTop) {
    btnSyncMcpTop.addEventListener("click", () => triggerLiveMcpSync("all", true));
  }

  const btnCopyAiTop = $("#btn-copy-ai-snapshot");
  if (btnCopyAiTop) {
    btnCopyAiTop.addEventListener("click", async () => {
      if (!store.db) return;
      const plan = buildDailyPlan(store.db, getEffectiveNow());
      const ok = await copyTextToClipboard(buildAiSnapshotMarkdown(plan));
      showToast(ok ? "Copied live AI Snapshot (with HH link) — paste into Muse or Gemini!" : "Copy failed — open /api/ai-snapshot to copy manually.");
    });
  }

  const btnToggleHud = $("#btn-toggle-hud");
  if (btnToggleHud) {
    btnToggleHud.addEventListener("click", () => {
      hudMode = !hudMode;
      render();
    });
  }

  const btnPopout = $("#btn-popout-hud");
  if (btnPopout) {
    btnPopout.addEventListener("click", () => {
      const left = Math.max(0, (window.screen?.availWidth || 1920) - 410);
      window.open(
        `${window.location.origin}/?hud=1`,
        "RaidF2PSidekickHUD",
        `width=400,height=920,left=${left},top=20,menubar=no,toolbar=no,location=no,status=no`
      );
    });
  }

  await store.load();
  if (applyAutomaticRollovers(store.db, getEffectiveNow())) {
    await store.save(store.db);
  }
  autoSyncState.lastMtimeUtc = store.db?.meta?.last_updated_utc || "";
  mcpStatus = { ...mcpStatus, ...(await store.getMcpStatus()) };
  historyData = await store.getHistory(historyRange);
  render();

  // Auto-sync live MCP passively via auto-poll every 10s (no forced Gestal trigger on page load)
  setInterval(updateTopClock, 1000);
  // Refresh live passive energy regen & automatic UTC daily/weekly rollovers every 30 seconds
  setInterval(async () => {
    if (!store.db) return;
    if (applyAutomaticRollovers(store.db, getEffectiveNow())) {
      await store.save(store.db);
      showToast("Automatic UTC rollover applied (keys & daily tasks refreshed)");
    }
    render();
  }, 30000);

  // Background auto-sync watcher every 10 seconds for local Raid Toolkit / RSL Helper / RSLTools exports
  runAutoSyncPoll(false);
  setInterval(() => runAutoSyncPoll(false), 10000);
}

async function triggerLiveMcpSync(source = "rsltools", announce = true) {
  if (store.mode !== "local_server" || mcpStatus.syncing) return;
  mcpStatus.syncing = true;
  const topBtn = $("#btn-sync-mcp-now");
  if (topBtn) { topBtn.disabled = true; topBtn.textContent = "Syncing..."; }
  render();
  if (announce) showToast(mcpStatus.direct_raid_configured ? "Reading live Raid 12.x game memory..." : "Triggering full live sync...");
  try {
    const res = await store.syncLiveMcp(source);
    if (res.ok) {
      mcpStatus.lastLiveUtc = new Date().toISOString();
      autoSyncState.lastMtimeUtc = store.db?.meta?.last_updated_utc || autoSyncState.lastMtimeUtc;
      historyData = await store.getHistory(historyRange);
      if (announce) showToast(`${(res.summary || ["Synced!"]).join(", ")}`);
    } else if (announce) {
      showToast(`Sync note: ${(res.errors || [res.error]).filter(Boolean).join(" | ")}`);
    }
  } catch (err) {
    if (announce) showToast(`Live MCP error: ${err.message}`);
  } finally {
    mcpStatus.syncing = false;
    if (topBtn) { topBtn.disabled = false; topBtn.textContent = "Sync Now (All)"; }
    render();
  }
}

async function runAutoSyncPoll(manualTrigger = false) {
  if (store.mode !== "local_server") return;
  try {
    const res = await store.pollAutoSync(autoSyncState.lastMtimeUtc);
    if (!res || !res.ok) return;
    const prevCount = autoSyncState.watchedCount;
    autoSyncState.watchedCount = res.watched_count || 0;
    if (res.changed && res.db) {
      store.db = res.db;
      autoSyncState.lastMtimeUtc = res.last_updated_utc || store.db?.meta?.last_updated_utc || "";
      mcpStatus.lastLiveUtc = new Date().toISOString();
      historyData = await store.getHistory(historyRange);
      render();
      if (manualTrigger) showToast("Loaded fresh live push from Windows!");
    } else if (res.changed && res.file) {
      autoSyncState.lastMtimeUtc = res.file.modified_utc;
      autoSyncState.lastFileName = res.file.name;
      await ingestImportedContent(res.file.name, res.file.extension, res.file.content);
      showToast(`Auto-Synced fresh export: ${res.file.name}`);
    } else if (manualTrigger) {
      showToast(autoSyncState.watchedCount > 0 ? "Already up to date with latest live sync." : "No Raid Toolkit / RSL export folder detected yet.");
    } else if (prevCount !== autoSyncState.watchedCount) {
      render();
    }
  } catch {}
}

init().catch(err => {
  $("#app-root").innerHTML = `<div class="alert fail"><div class="alert-title">Startup Error</div><div class="alert-body">${esc(err.message)}</div></div>`;
});
