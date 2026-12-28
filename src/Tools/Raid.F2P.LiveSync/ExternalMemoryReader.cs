using System.Buffers.Binary;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace Raid.F2P.LiveSync;

/// <summary>
/// 100% read-only external Windows process memory reader (PROCESS_VM_READ only; zero DLL injection).
/// </summary>
public sealed class ExternalMemoryReader : IDisposable
{
    private const uint PROCESS_VM_READ = 0x0010;
    private const uint PROCESS_QUERY_INFORMATION = 0x0400;

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, int dwProcessId);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool ReadProcessMemory(IntPtr hProcess, IntPtr lpBaseAddress, [Out] byte[] lpBuffer, int dwSize, out IntPtr lpNumberOfBytesRead);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr hObject);

    private IntPtr _handle;
    public Process Process { get; }
    public ulong GameAssemblyBase { get; }

    public ExternalMemoryReader(Process process)
    {
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            throw new PlatformNotSupportedException("ExternalMemoryReader requires Windows.");

        Process = process;
        _handle = OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, false, process.Id);
        if (_handle == IntPtr.Zero)
            throw new InvalidOperationException($"OpenProcess failed for PID {process.Id} (Win32 error {Marshal.GetLastWin32Error()}).");

        ulong gasmBase = 0;
        foreach (ProcessModule mod in process.Modules)
        {
            if (string.Equals(mod.ModuleName, "GameAssembly.dll", StringComparison.OrdinalIgnoreCase))
            {
                gasmBase = (ulong)mod.BaseAddress.ToInt64();
                break;
            }
        }
        if (gasmBase == 0)
            throw new InvalidOperationException("GameAssembly.dll module not found in Raid.exe process.");
        GameAssemblyBase = gasmBase;
    }

    public bool TryReadBytes(ulong address, byte[] buffer)
    {
        if (address < 0x10000 || _handle == IntPtr.Zero) return false;
        return ReadProcessMemory(_handle, (IntPtr)address, buffer, buffer.Length, out IntPtr read)
            && read.ToInt64() == buffer.Length;
    }

    public byte[] ReadBytes(ulong address, int count)
    {
        var buf = new byte[count];
        if (!TryReadBytes(address, buf))
            throw new IOException($"ReadProcessMemory failed at 0x{address:X} ({count} bytes, err={Marshal.GetLastWin32Error()}).");
        return buf;
    }

    public ulong ReadUInt64(ulong address) => BinaryPrimitives.ReadUInt64LittleEndian(ReadBytes(address, 8));
    public long ReadInt64(ulong address) => BinaryPrimitives.ReadInt64LittleEndian(ReadBytes(address, 8));
    public uint ReadUInt32(ulong address) => BinaryPrimitives.ReadUInt32LittleEndian(ReadBytes(address, 4));
    public int ReadInt32(ulong address) => BinaryPrimitives.ReadInt32LittleEndian(ReadBytes(address, 4));
    public double ReadDouble(ulong address) => BitConverter.ToDouble(ReadBytes(address, 8), 0);
    public bool ReadBool(ulong address) => ReadBytes(address, 1)[0] != 0;

    public bool TryReadUInt64(ulong address, out ulong value)
    {
        var buf = new byte[8];
        if (TryReadBytes(address, buf))
        {
            value = BinaryPrimitives.ReadUInt64LittleEndian(buf);
            return true;
        }
        value = 0;
        return false;
    }

    public string ReadCString(ulong address, int maxLen = 256)
    {
        if (address < 0x10000) return string.Empty;
        var buf = new byte[maxLen];
        if (!TryReadBytes(address, buf)) return string.Empty;
        int end = Array.IndexOf(buf, (byte)0);
        return Encoding.UTF8.GetString(buf, 0, end < 0 ? maxLen : end);
    }

    public string ReadManagedString(ulong strPtr)
    {
        if (strPtr < 0x10000) return string.Empty;
        int len = ReadInt32(strPtr + 0x10);
        if (len <= 0 || len > 4096) return string.Empty;
        byte[] chars = ReadBytes(strPtr + 0x14, len * 2);
        return Encoding.Unicode.GetString(chars);
    }

    public DateTime? ReadManagedDateTimeUtc(ulong address)
    {
        ulong raw = ReadUInt64(address);
        long ticks = (long)(raw & 0x3FFFFFFFFFFFFFFFUL);
        if (ticks <= 0 || ticks > DateTime.MaxValue.Ticks) return null;
        return new DateTime(ticks, DateTimeKind.Utc);
    }

    /// <summary>Reads a managed List&lt;T&gt; of reference pointers.</summary>
    public List<ulong> ReadListPointers(ulong listPtr, int maxItems = 5000)
    {
        var result = new List<ulong>();
        if (listPtr < 0x10000) return result;
        ulong itemsArr = ReadUInt64(listPtr + 0x10);
        int size = ReadInt32(listPtr + 0x18);
        if (itemsArr < 0x10000 || size <= 0) return result;
        size = Math.Min(size, maxItems);
        byte[] raw = ReadBytes(itemsArr + 0x20, size * 8);
        for (int i = 0; i < size; i++)
        {
            ulong ptr = BinaryPrimitives.ReadUInt64LittleEndian(raw.AsSpan(i * 8, 8));
            if (ptr >= 0x10000) result.Add(ptr);
        }
        return result;
    }

    /// <summary>Reads a managed List&lt;int&gt;.</summary>
    public List<int> ReadListInts(ulong listPtr, int maxItems = 5000)
    {
        var result = new List<int>();
        if (listPtr < 0x10000) return result;
        ulong itemsArr = ReadUInt64(listPtr + 0x10);
        int size = ReadInt32(listPtr + 0x18);
        if (itemsArr < 0x10000 || size <= 0) return result;
        size = Math.Min(size, maxItems);
        byte[] raw = ReadBytes(itemsArr + 0x20, size * 4);
        for (int i = 0; i < size; i++)
            result.Add(BinaryPrimitives.ReadInt32LittleEndian(raw.AsSpan(i * 4, 4)));
        return result;
    }

    /// <summary>Reads Dictionary&lt;int/enum, double&gt; (Entry stride 0x18: hash@0, next@4, key@8, val@0x10).</summary>
    public Dictionary<int, double> ReadDictionaryIntDouble(ulong dictPtr, int maxEntries = 2000)
    {
        var result = new Dictionary<int, double>();
        if (dictPtr < 0x10000) return result;
        ulong entriesArr = ReadUInt64(dictPtr + 0x18);
        int count = ReadInt32(dictPtr + 0x20);
        if (entriesArr < 0x10000 || count <= 0) return result;
        count = Math.Min(count, maxEntries);
        const int stride = 0x18;
        byte[] raw = ReadBytes(entriesArr + 0x20, count * stride);
        for (int i = 0; i < count; i++)
        {
            int o = i * stride;
            int hash = BinaryPrimitives.ReadInt32LittleEndian(raw.AsSpan(o, 4));
            if (hash < 0) continue;
            int key = BinaryPrimitives.ReadInt32LittleEndian(raw.AsSpan(o + 8, 4));
            double val = BitConverter.ToDouble(raw, o + 16);
            result[key] = val;
        }
        return result;
    }

    /// <summary>Reads Dictionary&lt;int/enum, TClass&gt; (Entry stride 0x18: hash@0, next@4, key@8, ptr@0x10).</summary>
    public Dictionary<int, ulong> ReadDictionaryIntPointer(ulong dictPtr, int maxEntries = 2000)
    {
        var result = new Dictionary<int, ulong>();
        if (dictPtr < 0x10000) return result;
        ulong entriesArr = ReadUInt64(dictPtr + 0x18);
        int count = ReadInt32(dictPtr + 0x20);
        if (entriesArr < 0x10000 || count <= 0) return result;
        count = Math.Min(count, maxEntries);
        const int stride = 0x18;
        byte[] raw = ReadBytes(entriesArr + 0x20, count * stride);
        for (int i = 0; i < count; i++)
        {
            int o = i * stride;
            int hash = BinaryPrimitives.ReadInt32LittleEndian(raw.AsSpan(o, 4));
            if (hash < 0) continue;
            int key = BinaryPrimitives.ReadInt32LittleEndian(raw.AsSpan(o + 8, 4));
            ulong valPtr = BinaryPrimitives.ReadUInt64LittleEndian(raw.AsSpan(o + 16, 8));
            if (valPtr >= 0x10000) result[key] = valPtr;
        }
        return result;
    }

    /// <summary>Reads Dictionary&lt;int/enum, int&gt; (Entry stride 0x10: hash@0, next@4, key@8, val@0x0C).</summary>
    public Dictionary<int, int> ReadDictionaryIntInt(ulong dictPtr, int maxEntries = 2000)
    {
        var result = new Dictionary<int, int>();
        if (dictPtr < 0x10000) return result;
        ulong entriesArr = ReadUInt64(dictPtr + 0x18);
        int count = ReadInt32(dictPtr + 0x20);
        if (entriesArr < 0x10000 || count <= 0) return result;
        count = Math.Min(count, maxEntries);
        const int stride = 0x10;
        byte[] raw = ReadBytes(entriesArr + 0x20, count * stride);
        for (int i = 0; i < count; i++)
        {
            int o = i * stride;
            int hash = BinaryPrimitives.ReadInt32LittleEndian(raw.AsSpan(o, 4));
            if (hash < 0) continue;
            int key = BinaryPrimitives.ReadInt32LittleEndian(raw.AsSpan(o + 8, 4));
            int val = BinaryPrimitives.ReadInt32LittleEndian(raw.AsSpan(o + 12, 4));
            result[key] = val;
        }
        return result;
    }

    public void Dispose()
    {
        if (_handle != IntPtr.Zero)
        {
            CloseHandle(_handle);
            _handle = IntPtr.Zero;
        }
    }
}
