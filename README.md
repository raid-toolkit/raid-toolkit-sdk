[![License](https://img.shields.io/github/license/Thanory-the-Dad/raid-toolkit-sdk)](LICENSE)

# Raid Toolkit SDK — Raid 12.0+ (Unity 6 / IL2CPP v39 & .NET 8 Fork)

> **Community Maintenance Fork:** This fork of [`raid-toolkit/raid-toolkit-sdk`](https://github.com/raid-toolkit/raid-toolkit-sdk) updates the SDK for modern **Raid: Shadow Legends `12.00.0+`** (**Unity 6 / IL2CPP metadata v31–v39**), **.NET 8**, and the modern **Plarium Play (`\build\`)** install layout.

## What's Updated in This Fork

- **Unity 6 / IL2CPP v31–v39 Support:** Vendored MIT `Il2CppToolkit` under `src/Il2CppToolkit/` and patched metadata & section parsing (`Metadata.cs`, `MetadataClass.cs`, `SectionHelper.cs`) plus Mono.Cecil nested-type emission (`ModuleBuilder.TypeReferences.cs`, `ModuleBuilder.Object.cs`) to cleanly compile `Raid.Interop.dll` against Raid `12.00.0` (IL2CPP v39).
- **Modern Plarium Play Path Resolution:** Updated `PlariumPlayAdapter.cs` and `ModelLoader.cs` to check `HKCU\Software\PlariumPlayInstaller`, `HKU\.DEFAULT`, and `%LOCALAPPDATA%\PlariumPlay\gamestorage.gsfn`, and resolve the modern `\build\` binary directory alongside legacy versioned folders.
- **.NET 8 & Self-Contained Portable Windows Build:** Upgraded all solution projects from `.NET 6` to **`.NET 8`** with `<WindowsAppSDKSelfContained>true</WindowsAppSDKSelfContained>` so `Raid.Toolkit.exe` runs out-of-the-box without requiring a separate Windows App Runtime MSIX install.
- **Automated Windows CI:** `.github/workflows/build-windows.yml` compiles and packages a ready-to-run `RaidToolkit-win-x64.zip` artifact on every push.

---

## Quick Start (Portable Windows Build)

1. Open the **Actions** tab on GitHub and click the latest green **`Build Windows App (.NET 8 / Raid 12+)`** run.
2. Download the **`RaidToolkit-win-x64`** artifact and extract the zip.
3. Run **`Raid.Toolkit.exe`** (no installer or separate `.NET` / Windows App Runtime install needed).

### Building From Source (.NET 8 SDK on Windows x64)

```powershell
dotnet restore SDK-CI.sln -p:Platform=x64
dotnet build SDK-CI.sln -c Release -p:Platform=x64 --no-restore
dotnet publish src\Application\Raid.Toolkit\Raid.Toolkit.csproj -c Release -r win-x64 -p:Platform=x64 -p:SelfContained=true -p:WindowsAppSDKSelfContained=true -o publish\portable --no-restore
```

---

## Original Project Mission

The Raid Toolkit ("RTK") SDK is an open-source set of tools and libraries that allow developers to build companion tools and scripts for **Raid: Shadow Legends** without having to manually track game updates or memory layouts.

- [Developers](./DEVELOPERS.md)
- [Contributing](./CONTRIBUTING.md)
- [Nitty Gritty](./NITTYGRITTY.md)

## Acknowledgements

- Upstream **Raid Toolkit SDK**: [raid-toolkit/raid-toolkit-sdk](https://github.com/raid-toolkit/raid-toolkit-sdk)
- **Il2CppToolkit**: [IL2CPP-Toolkit/Core](https://github.com/IL2CPP-Toolkit/Core) (MIT License, vendored and extended here for IL2CPP v31–v39)
- **Il2CppDumper**: [Perfare/Il2CppDumper](https://github.com/Perfare/Il2CppDumper)
- See [ThirdPartyNotice.txt](./ThirdPartyNotice.txt) for full third-party license notices.
