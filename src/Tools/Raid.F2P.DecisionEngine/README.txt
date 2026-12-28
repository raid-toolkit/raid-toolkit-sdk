Raid F2P Daily Decision Engine — Standalone Windows App
=======================================================

HOW TO RUN (ZERO SETUP):
  1. Open Raid: Shadow Legends and enter the Bastion.
  2. Double-click RaidF2PDecisionEngine.exe.
  3. Your browser opens http://127.0.0.1:8765/ automatically.
     Everything syncs directly from Raid memory (100% read-only, zero injection)
     every 60 seconds — no Gestal, RSLTools, HellHades, Python, or .NET needed!

HUD / OVERLAY VIEW:
  Open http://127.0.0.1:8765/?hud=1 in any browser window.

WHERE YOUR DATA IS SAVED:
  %LOCALAPPDATA%\RaidF2PDecisionEngine\db.json

OPTIONAL — ALSO MIRROR LIVE DATA TO YOUR 24/7 LINUX MINT SCREEN:
  Run from PowerShell:
    .\RaidF2PDecisionEngine.exe --linux-push http://192.168.0.12:8765/api/sync/push --token YOUR_TOKEN

  Or create %LOCALAPPDATA%\RaidF2PDecisionEngine\sync_config.json with:
    {
      "linux_push_url": "http://192.168.0.12:8765/api/sync/push",
      "linux_push_token": "YOUR_TOKEN"
    }
  and double-clicking RaidF2PDecisionEngine.exe will mirror automatically every time!
