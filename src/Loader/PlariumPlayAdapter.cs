using System;
using System.Collections.Generic;
using System.Diagnostics.CodeAnalysis;
using System.IO;
using System.Runtime.InteropServices;

using Microsoft.Win32;

using Newtonsoft.Json;

namespace Raid.Toolkit.Loader;

public class PlariumPlayAdapter
{
	public class GameInfo
	{
		public string? Name;
		public string? Version;
		public string? InstallPath;
		public string? PlariumPlayPath;

		/// <summary>
		/// Resolves the directory containing GameAssembly.dll and Raid_Data.
		/// Modern Plarium Play installs into &lt;InstallPath&gt;\build\, while legacy installs used &lt;InstallPath&gt;\&lt;Version&gt;\.
		/// </summary>
		public string ResolveBinaryDirectory()
		{
			if (string.IsNullOrEmpty(InstallPath))
				throw new InvalidOperationException("Game InstallPath is not set.");

			string[] candidates =
			{
				Path.Combine(InstallPath, "build"),
				!string.IsNullOrEmpty(Version) ? Path.Combine(InstallPath, Version) : string.Empty,
				InstallPath,
			};

			foreach (string candidate in candidates)
			{
				if (string.IsNullOrEmpty(candidate))
					continue;
				if (File.Exists(Path.Combine(candidate, "GameAssembly.dll")))
					return candidate;
			}

			// Default to modern Plarium Play 'build' layout when probing before first launch
			return Path.Combine(InstallPath, "build");
		}
	}

	private class GameStorageEntry
	{
		public int Id { get; set; }
		public int IntegrationType { get; set; }
		public string? InstallationPath { get; set; }
		[JsonProperty("InsalledGames")]
		public IDictionary<string, string> InstalledGames { get; set; } = new Dictionary<string, string>();
	}

	private class GameStorage
	{
		public IDictionary<string, GameStorageEntry> InstalledGames { get; set; } = new Dictionary<string, GameStorageEntry>();
	}

	private const string kPlariumPlaySubKey = @"Software\PlariumPlayInstaller";
	private const string kPlariumPlayDefaultUserHive = @".DEFAULT\SOFTWARE\PlariumPlayInstaller";
	private const string kInstallFolderKey = @"InstallFolder";
	private const string kGameStoragePath = @"gamestorage.gsfn";
	private const string kGameSubpath = @"StandAloneApps";
	private const string kPlariumPlayExeSubPath = @"PlariumPlay.exe";

	private readonly GameStorage? m_gameStorage;
	private readonly string? m_installDir;

	public PlariumPlayAdapter()
	{
		m_installDir = FindPlariumPlayInstallDir();
		if (!string.IsNullOrEmpty(m_installDir))
		{
			string storageFile = Path.Combine(m_installDir, kGameStoragePath);
			if (File.Exists(storageFile))
			{
				m_gameStorage = JsonConvert.DeserializeObject<GameStorage>(File.ReadAllText(storageFile));
			}
		}
	}

	private static string? FindPlariumPlayInstallDir()
	{
		if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
		{
			// Modern Plarium Play installs per-user under HKCU
			string? dir = (string?)Registry.CurrentUser.OpenSubKey(kPlariumPlaySubKey)?.GetValue(kInstallFolderKey);
			if (!string.IsNullOrEmpty(dir) && Directory.Exists(dir))
				return dir;

			// Legacy fallback: HKEY_USERS\.DEFAULT
			dir = (string?)Registry.Users.OpenSubKey(kPlariumPlayDefaultUserHive)?.GetValue(kInstallFolderKey);
			if (!string.IsNullOrEmpty(dir) && Directory.Exists(dir))
				return dir;
		}

		// Standard LocalAppData fallback
		string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
		if (!string.IsNullOrEmpty(localAppData))
		{
			string candidate = Path.Combine(localAppData, "PlariumPlay");
			if (File.Exists(Path.Combine(candidate, kGameStoragePath)))
				return candidate;
		}

		return null;
	}

	public bool TryGetGameVersion(int gameId, string gameName, [NotNullWhen(true)] out GameInfo? gameInfo)
	{
		if (m_gameStorage?.InstalledGames.TryGetValue(gameId.ToString(), out GameStorageEntry? entry) != true)
		{
			gameInfo = null;
			return false;
		}
		if (entry?.InstalledGames.TryGetValue(gameName, out string? version) != true)
		{
			gameInfo = null;
			return false;
		}

		if (string.IsNullOrEmpty(m_installDir))
		{
			gameInfo = null;
			return false;
		}

		string defaultInstallDir = Path.Combine(m_installDir, kGameSubpath);
		string baseInstallPath = !string.IsNullOrEmpty(entry.InstallationPath) ? entry.InstallationPath : defaultInstallDir;
		string candidateInstallPath = Path.Combine(baseInstallPath, gameName);
		if (!Directory.Exists(candidateInstallPath) && !string.IsNullOrEmpty(entry.InstallationPath))
		{
			// Some PlariumPlay versions store InstallationPath as the game folder itself
			if (Directory.Exists(Path.Combine(entry.InstallationPath, "build")) || File.Exists(Path.Combine(entry.InstallationPath, "GameAssembly.dll")))
			{
				candidateInstallPath = entry.InstallationPath;
			}
		}

		gameInfo = new GameInfo
		{
			InstallPath = candidateInstallPath,
			Name = gameName,
			Version = version,
			PlariumPlayPath = Path.Combine(m_installDir, kPlariumPlayExeSubPath)
		};
		return true;
	}
}
