using System.Buffers.Binary;
using System.Text;

namespace Raid.F2P.LiveSync;

public sealed record Il2CppRuntimeLayout(
    int ClassNameOffset,
    int ClassNamespaceOffset,
    int ClassParentOffset,
    int ClassStaticFieldsOffset,
    uint TypeInfoDefinitionTableRva
);

/// <summary>
/// Dynamically extracts Unity / IL2CPP internal runtime struct offsets and global table RVAs
/// directly from GameAssembly.dll's exported C API functions, avoiding hardcoded offsets
/// that break across Unity upgrades.
/// </summary>
public static class PeIl2CppInspector
{
    private readonly record struct Section(uint VirtualAddress, uint Size, uint RawPointer);

    public static Il2CppRuntimeLayout Inspect(string gameAssemblyPath)
    {
        byte[] data = File.ReadAllBytes(gameAssemblyPath);
        int peOffset = BinaryPrimitives.ReadInt32LittleEndian(data.AsSpan(0x3C));
        if (BinaryPrimitives.ReadUInt32LittleEndian(data.AsSpan(peOffset)) != 0x00004550)
            throw new InvalidDataException("Not a valid PE file.");

        ushort numSections = BinaryPrimitives.ReadUInt16LittleEndian(data.AsSpan(peOffset + 6));
        ushort optSize = BinaryPrimitives.ReadUInt16LittleEndian(data.AsSpan(peOffset + 20));
        int optOffset = peOffset + 24;
        ushort magic = BinaryPrimitives.ReadUInt16LittleEndian(data.AsSpan(optOffset));
        if (magic != 0x20B)
            throw new NotSupportedException($"Expected PE32+ (x64) GameAssembly.dll, got 0x{magic:X}");

        uint exportRva = BinaryPrimitives.ReadUInt32LittleEndian(data.AsSpan(optOffset + 112));
        int secStart = optOffset + optSize;
        var sections = new Section[numSections];
        for (int i = 0; i < numSections; i++)
        {
            int s = secStart + i * 40;
            uint vsize = BinaryPrimitives.ReadUInt32LittleEndian(data.AsSpan(s + 8));
            uint vrva = BinaryPrimitives.ReadUInt32LittleEndian(data.AsSpan(s + 12));
            uint rsize = BinaryPrimitives.ReadUInt32LittleEndian(data.AsSpan(s + 16));
            uint rptr = BinaryPrimitives.ReadUInt32LittleEndian(data.AsSpan(s + 20));
            sections[i] = new Section(vrva, Math.Max(vsize, rsize), rptr);
        }

        int RvaToOff(uint rva)
        {
            foreach (var sec in sections)
            {
                if (rva >= sec.VirtualAddress && rva < sec.VirtualAddress + sec.Size)
                    return (int)(sec.RawPointer + (rva - sec.VirtualAddress));
            }
            return -1;
        }

        uint FollowJump(uint rva)
        {
            for (int depth = 0; depth < 4; depth++)
            {
                int off = RvaToOff(rva);
                if (off < 0 || off + 5 > data.Length) break;
                if (data[off] == 0xE9)
                {
                    int rel = BinaryPrimitives.ReadInt32LittleEndian(data.AsSpan(off + 1));
                    rva = (uint)(rva + 5 + rel);
                }
                else break;
            }
            return rva;
        }

        // Read export table
        int expOff = RvaToOff(exportRva);
        uint numNames = BinaryPrimitives.ReadUInt32LittleEndian(data.AsSpan(expOff + 24));
        uint funcsRva = BinaryPrimitives.ReadUInt32LittleEndian(data.AsSpan(expOff + 28));
        uint namesRva = BinaryPrimitives.ReadUInt32LittleEndian(data.AsSpan(expOff + 32));
        uint ordsRva = BinaryPrimitives.ReadUInt32LittleEndian(data.AsSpan(expOff + 36));
        int funcsOff = RvaToOff(funcsRva);
        int namesOff = RvaToOff(namesRva);
        int ordsOff = RvaToOff(ordsRva);

        var exports = new Dictionary<string, uint>(StringComparer.Ordinal);
        for (int i = 0; i < numNames; i++)
        {
            uint nameRva = BinaryPrimitives.ReadUInt32LittleEndian(data.AsSpan(namesOff + i * 4));
            int no = RvaToOff(nameRva);
            int end = Array.IndexOf(data, (byte)0, no);
            string name = Encoding.ASCII.GetString(data, no, end - no);
            ushort ord = BinaryPrimitives.ReadUInt16LittleEndian(data.AsSpan(ordsOff + i * 2));
            uint fnRva = BinaryPrimitives.ReadUInt32LittleEndian(data.AsSpan(funcsOff + ord * 4));
            exports[name] = fnRva;
        }

        int DecodeMovRaxFromRcxOffset(string exportName)
        {
            if (!exports.TryGetValue(exportName, out uint rva))
                throw new InvalidDataException($"Export '{exportName}' not found in GameAssembly.dll.");
            rva = FollowJump(rva);
            int off = RvaToOff(rva);
            // 48 8B 41 <disp8>   => mov rax, [rcx + disp8]
            if (data[off] == 0x48 && data[off + 1] == 0x8B && data[off + 2] == 0x41)
                return data[off + 3];
            // 48 8B 81 <disp32>  => mov rax, [rcx + disp32]
            if (data[off] == 0x48 && data[off + 1] == 0x8B && data[off + 2] == 0x81)
                return BinaryPrimitives.ReadInt32LittleEndian(data.AsSpan(off + 3));
            throw new InvalidDataException($"Unexpected instruction sequence in {exportName} at RVA 0x{rva:X}");
        }

        int nameOff = DecodeMovRaxFromRcxOffset("il2cpp_class_get_name");
        int nsOff = DecodeMovRaxFromRcxOffset("il2cpp_class_get_namespace");
        int parentOff = DecodeMovRaxFromRcxOffset("il2cpp_class_get_parent");
        int staticFieldsOff = DecodeMovRaxFromRcxOffset("il2cpp_class_get_static_field_data");

        // Locate s_TypeInfoDefinitionTable RVA by walking il2cpp_image_get_class -> tail jmp -> GetTypeInfoFromTypeDefinitionIndex
        uint tableRva = FindTypeInfoDefinitionTableRva(data, exports, RvaToOff, FollowJump);

        return new Il2CppRuntimeLayout(nameOff, nsOff, parentOff, staticFieldsOff, tableRva);
    }

    private static uint FindTypeInfoDefinitionTableRva(
        byte[] data,
        Dictionary<string, uint> exports,
        Func<uint, int> rvaToOff,
        Func<uint, uint> followJump)
    {
        if (!exports.TryGetValue("il2cpp_image_get_class", out uint fnRva))
            throw new InvalidDataException("Export 'il2cpp_image_get_class' not found.");

        // BFS a few hops through jmp/call targets looking for:
        //   mov rax, [rip + disp32]  (48 8B 05 xx xx xx xx)
        //   followed immediately by  lea r?, [rax + r?*8] (4C 8D .. F0 / 48 8D ..)
        var visited = new HashSet<uint>();
        var queue = new Queue<(uint Rva, int Depth)>();
        queue.Enqueue((followJump(fnRva), 0));

        while (queue.Count > 0)
        {
            var (rva, depth) = queue.Dequeue();
            if (!visited.Add(rva) || depth > 5) continue;
            int off = rvaToOff(rva);
            if (off < 0 || off + 96 > data.Length) continue;

            for (int i = 0; i < 96; i++)
            {
                // Look for mov rax/rcx/rdx/r?, [rip + disp32] immediately followed by indexed [reg + idx*8] load/lea
                if ((data[off + i] == 0x48 || data[off + i] == 0x4C)
                    && data[off + i + 1] == 0x8B
                    && (data[off + i + 2] & 0xC7) == 0x05)
                {
                    int next = off + i + 7;
                    // Check for SIB scale=8 (byte has top 2 bits = 11 => (sib & 0xC0) == 0xC0) in next instruction
                    if ((data[next] == 0x48 || data[next] == 0x4C)
                        && (data[next + 1] == 0x8D || data[next + 1] == 0x8B)
                        && (data[next + 2] & 0x07) == 0x04 // ModRM indicates SIB
                        && (data[next + 3] & 0xC0) == 0xC0) // scale == 8
                    {
                        int disp = BinaryPrimitives.ReadInt32LittleEndian(data.AsSpan(off + i + 3));
                        return (uint)(rva + i + 7 + disp);
                    }
                }

                // Follow E9 tail jumps / E8 calls
                if (data[off + i] == 0xE9 || data[off + i] == 0xE8)
                {
                    int disp = BinaryPrimitives.ReadInt32LittleEndian(data.AsSpan(off + i + 1));
                    uint target = (uint)(rva + i + 5 + disp);
                    if (rvaToOff(target) >= 0)
                        queue.Enqueue((followJump(target), depth + 1));
                }

                // Stop scanning past padding / ret
                if (data[off + i] == 0xCC && i > 8) break;
            }
        }

        throw new InvalidDataException("Could not locate s_TypeInfoDefinitionTable RVA from il2cpp_image_get_class.");
    }
}
