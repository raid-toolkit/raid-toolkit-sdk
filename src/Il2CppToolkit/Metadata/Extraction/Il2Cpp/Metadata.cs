using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;

namespace Il2CppToolkit.Model
{
	public sealed class Metadata : BinaryStream
	{
		public Il2CppGlobalMetadataHeader header;
		public Il2CppImageDefinition[] imageDefs;
		public Il2CppAssemblyDefinition[] assemblyDefs;
		public Il2CppTypeDefinition[] typeDefs;
		public Il2CppMethodDefinition[] methodDefs;
		public Il2CppParameterDefinition[] parameterDefs;
		public Il2CppFieldDefinition[] fieldDefs;
		private readonly Dictionary<int, Il2CppFieldDefaultValue> fieldDefaultValuesDic;
		private readonly Dictionary<int, Il2CppParameterDefaultValue> parameterDefaultValuesDic;
		public Il2CppPropertyDefinition[] propertyDefs;
		public Il2CppCustomAttributeTypeRange[] attributeTypeRanges;
		public Il2CppCustomAttributeDataRange[] attributeDataRanges;
		private readonly Dictionary<Il2CppImageDefinition, Dictionary<uint, int>> attributeTypeRangesDic;
		public Il2CppStringLiteral[] stringLiterals;
		private readonly Il2CppMetadataUsageList[] metadataUsageLists;
		private readonly Il2CppMetadataUsagePair[] metadataUsagePairs;
		public int[] attributeTypes;
		public int[] interfaceIndices;
		public Dictionary<Il2CppMetadataUsage, SortedDictionary<uint, uint>> metadataUsageDic;
		public long metadataUsagesCount;
		public int[] nestedTypeIndices;
		public Il2CppEventDefinition[] eventDefs;
		public Il2CppGenericContainer[] genericContainers;
		public Il2CppFieldRef[] fieldRefs;
		public Il2CppGenericParameter[] genericParameters;
		public int[] constraintIndices;
		public uint[] vtableMethods;
		public Il2CppRGCTXDefinition[] rgctxEntries;

		private readonly Dictionary<uint, string> stringCache = new();

		private readonly struct SectionV38
		{
			public readonly uint Offset;
			public readonly int Size;
			public readonly int Count;

			public SectionV38(uint offset, int size, int count)
			{
				Offset = offset;
				Size = size;
				Count = count;
			}
		}

		private sealed class HeaderCountsV38
		{
			public int stringLiteral;
			public int events;
			public int properties;
			public int methods;
			public int parameterDefaultValues;
			public int fieldDefaultValues;
			public int parameters;
			public int fields;
			public int genericParameters;
			public int genericParameterConstraints;
			public int genericContainers;
			public int nestedTypes;
			public int interfaces;
			public int vtableMethods;
			public int interfaceOffsets;
			public int typeDefinitions;
			public int images;
			public int assemblies;
			public int fieldRefs;
			public int attributeDataRange;
		}

		public Metadata(Stream stream) : base(stream)
		{
			var sanity = ReadUInt32();
			if (sanity != 0xFAB11BAF)
			{
				throw new InvalidDataException("ERROR: Metadata file supplied is not valid metadata file.");
			}
			var version = ReadInt32();
			if (version < 0 || version > 1000)
			{
				throw new InvalidDataException("ERROR: Metadata file supplied is not valid metadata file.");
			}
			if (version < 16 || version > 39)
			{
				throw new NotSupportedException($"ERROR: Metadata file supplied is not a supported version[{version}]. Supported versions: 16-39.");
			}
			Version = version;

			if (Version >= 38)
			{
				var counts = ReadHeaderV38();
				ReadTablesV38(counts, out fieldDefaultValuesDic, out parameterDefaultValuesDic);
			}
			else
			{
				header = ReadClass<Il2CppGlobalMetadataHeader>(0);
				if (version == 24)
				{
					if (header.stringLiteralOffset == 264)
					{
						Version = 24.2;
						header = ReadClass<Il2CppGlobalMetadataHeader>(0);
					}
					else
					{
						imageDefs = ReadMetadataClassArray<Il2CppImageDefinition>(header.imagesOffset, header.imagesSize);
						if (imageDefs.Any(x => x.token != 1))
						{
							Version = 24.1;
						}
					}
				}
				imageDefs = ReadMetadataClassArray<Il2CppImageDefinition>(header.imagesOffset, header.imagesSize);
				if (Version == 24.2 && header.assembliesSize / 68 < imageDefs.Length)
				{
					Version = 24.4;
				}
				var v241Plus = false;
				if (Version == 24.1 && header.assembliesSize / 64 == imageDefs.Length)
				{
					v241Plus = true;
				}
				if (v241Plus)
				{
					Version = 24.4;
				}
				assemblyDefs = ReadMetadataClassArray<Il2CppAssemblyDefinition>(header.assembliesOffset, header.assembliesSize);
				if (v241Plus)
				{
					Version = 24.1;
				}
				typeDefs = ReadMetadataClassArray<Il2CppTypeDefinition>(header.typeDefinitionsOffset, header.typeDefinitionsSize);
				if (Version >= 35)
				{
					foreach (var td in typeDefs)
					{
						td.elementTypeIndex = td.parentIndex;
					}
				}
				methodDefs = ReadMetadataClassArray<Il2CppMethodDefinition>(header.methodsOffset, header.methodsSize);
				parameterDefs = ReadMetadataClassArray<Il2CppParameterDefinition>(header.parametersOffset, header.parametersSize);
				fieldDefs = ReadMetadataClassArray<Il2CppFieldDefinition>(header.fieldsOffset, header.fieldsSize);
				var fieldDefaultValues = ReadMetadataClassArray<Il2CppFieldDefaultValue>(header.fieldDefaultValuesOffset, header.fieldDefaultValuesSize);
				var parameterDefaultValues = ReadMetadataClassArray<Il2CppParameterDefaultValue>(header.parameterDefaultValuesOffset, header.parameterDefaultValuesSize);
				fieldDefaultValuesDic = fieldDefaultValues.ToDictionary(x => x.fieldIndex);
				parameterDefaultValuesDic = parameterDefaultValues.ToDictionary(x => x.parameterIndex);
				propertyDefs = ReadMetadataClassArray<Il2CppPropertyDefinition>(header.propertiesOffset, header.propertiesSize);
				interfaceIndices = ReadClassArray<int>(header.interfacesOffset, header.interfacesSize / 4);
				nestedTypeIndices = ReadClassArray<int>(header.nestedTypesOffset, header.nestedTypesSize / 4);
				eventDefs = ReadMetadataClassArray<Il2CppEventDefinition>(header.eventsOffset, header.eventsSize);
				genericContainers = ReadMetadataClassArray<Il2CppGenericContainer>(header.genericContainersOffset, header.genericContainersSize);
				genericParameters = ReadMetadataClassArray<Il2CppGenericParameter>(header.genericParametersOffset, header.genericParametersSize);
				constraintIndices = ReadClassArray<int>(header.genericParameterConstraintsOffset, header.genericParameterConstraintsSize / 4);
				vtableMethods = ReadClassArray<uint>(header.vtableMethodsOffset, header.vtableMethodsSize / 4);
				stringLiterals = ReadMetadataClassArray<Il2CppStringLiteral>(header.stringLiteralOffset, header.stringLiteralSize);
				if (Version >= 35)
				{
					ComputeStringLiteralLengthsV35();
				}
				if (Version > 16)
				{
					fieldRefs = ReadMetadataClassArray<Il2CppFieldRef>(header.fieldRefsOffset, header.fieldRefsSize);
					if (Version < 27)
					{
						metadataUsageLists = ReadMetadataClassArray<Il2CppMetadataUsageList>(header.metadataUsageListsOffset, header.metadataUsageListsCount);
						metadataUsagePairs = ReadMetadataClassArray<Il2CppMetadataUsagePair>(header.metadataUsagePairsOffset, header.metadataUsagePairsCount);

						ProcessingMetadataUsage();
					}
				}
				if (Version > 20 && Version < 29)
				{
					attributeTypeRanges = ReadMetadataClassArray<Il2CppCustomAttributeTypeRange>(header.attributesInfoOffset, header.attributesInfoCount);
					attributeTypes = ReadClassArray<int>(header.attributeTypesOffset, header.attributeTypesCount / 4);
				}
				if (Version >= 29)
				{
					attributeDataRanges = ReadMetadataClassArray<Il2CppCustomAttributeDataRange>(header.attributeDataRangeOffset, header.attributeDataRangeSize);
				}
				if (Version <= 24.1)
				{
					rgctxEntries = ReadMetadataClassArray<Il2CppRGCTXDefinition>(header.rgctxEntriesOffset, header.rgctxEntriesCount);
				}
			}

			if (Version > 24)
			{
				attributeTypeRangesDic = new Dictionary<Il2CppImageDefinition, Dictionary<uint, int>>();
				foreach (var imageDef in imageDefs)
				{
					var dic = new Dictionary<uint, int>();
					attributeTypeRangesDic[imageDef] = dic;
					var end = imageDef.customAttributeStart + imageDef.customAttributeCount;
					for (int i = imageDef.customAttributeStart; i < end; i++)
					{
						if (Version >= 29)
						{
							dic.Add(attributeDataRanges[i].token, i);
						}
						else
						{
							dic.Add(attributeTypeRanges[i].token, i);
						}
					}
				}
			}
		}

		private SectionV38 ReadSectionV38()
		{
			uint offset = ReadUInt32();
			int size = ReadInt32();
			int count = ReadInt32();
			return new SectionV38(offset, size, count);
		}

		private static int GetIndexWidth(int count) => count switch
		{
			<= byte.MaxValue => sizeof(byte),
			<= ushort.MaxValue => sizeof(ushort),
			_ => sizeof(int),
		};

		private int ReadVarIndex(int width) => width switch
		{
			1 => ReadByte() is byte b && b == byte.MaxValue ? -1 : b,
			2 => ReadUInt16() is ushort u && u == ushort.MaxValue ? -1 : u,
			4 => ReadInt32(),
			_ => throw new NotSupportedException($"Unsupported variable-width index size: {width}"),
		};

		private int[] ReadVarIndexArray(uint offset, int count, int width)
		{
			Position = offset;
			var arr = new int[count];
			for (int i = 0; i < count; i++)
			{
				arr[i] = ReadVarIndex(width);
			}
			return arr;
		}

		private void ComputeStringLiteralLengthsV35()
		{
			for (int i = 0; i < stringLiterals.Length; i++)
			{
				int nextOffset = (i + 1 < stringLiterals.Length)
					? stringLiterals[i + 1].dataIndex
					: header.stringLiteralDataSize;
				int len = nextOffset - stringLiterals[i].dataIndex;
				stringLiterals[i].length = len > 0 ? (uint)len : 0u;
			}
		}

		private HeaderCountsV38 ReadHeaderV38()
		{
			Position = 0;
			var h = new Il2CppGlobalMetadataHeader
			{
				sanity = ReadUInt32(),
				version = ReadInt32(),
			};
			var c = new HeaderCountsV38();

			var s = ReadSectionV38(); h.stringLiteralOffset = s.Offset; h.stringLiteralSize = s.Size; c.stringLiteral = s.Count;
			s = ReadSectionV38(); h.stringLiteralDataOffset = s.Offset; h.stringLiteralDataSize = s.Size;
			s = ReadSectionV38(); h.stringOffset = s.Offset; h.stringSize = s.Size;
			s = ReadSectionV38(); h.eventsOffset = s.Offset; h.eventsSize = s.Size; c.events = s.Count;
			s = ReadSectionV38(); h.propertiesOffset = s.Offset; h.propertiesSize = s.Size; c.properties = s.Count;
			s = ReadSectionV38(); h.methodsOffset = s.Offset; h.methodsSize = s.Size; c.methods = s.Count;
			s = ReadSectionV38(); h.parameterDefaultValuesOffset = s.Offset; h.parameterDefaultValuesSize = s.Size; c.parameterDefaultValues = s.Count;
			s = ReadSectionV38(); h.fieldDefaultValuesOffset = s.Offset; h.fieldDefaultValuesSize = s.Size; c.fieldDefaultValues = s.Count;
			s = ReadSectionV38(); h.fieldAndParameterDefaultValueDataOffset = s.Offset; h.fieldAndParameterDefaultValueDataSize = s.Size;
			s = ReadSectionV38(); h.fieldMarshaledSizesOffset = (int)s.Offset; h.fieldMarshaledSizesSize = s.Size;
			s = ReadSectionV38(); h.parametersOffset = s.Offset; h.parametersSize = s.Size; c.parameters = s.Count;
			s = ReadSectionV38(); h.fieldsOffset = s.Offset; h.fieldsSize = s.Size; c.fields = s.Count;
			s = ReadSectionV38(); h.genericParametersOffset = s.Offset; h.genericParametersSize = s.Size; c.genericParameters = s.Count;
			s = ReadSectionV38(); h.genericParameterConstraintsOffset = s.Offset; h.genericParameterConstraintsSize = s.Size; c.genericParameterConstraints = s.Count;
			s = ReadSectionV38(); h.genericContainersOffset = s.Offset; h.genericContainersSize = s.Size; c.genericContainers = s.Count;
			s = ReadSectionV38(); h.nestedTypesOffset = s.Offset; h.nestedTypesSize = s.Size; c.nestedTypes = s.Count;
			s = ReadSectionV38(); h.interfacesOffset = s.Offset; h.interfacesSize = s.Size; c.interfaces = s.Count;
			s = ReadSectionV38(); h.vtableMethodsOffset = s.Offset; h.vtableMethodsSize = s.Size; c.vtableMethods = s.Count;
			s = ReadSectionV38(); h.interfaceOffsetsOffset = (int)s.Offset; h.interfaceOffsetsSize = s.Size; c.interfaceOffsets = s.Count;
			s = ReadSectionV38(); h.typeDefinitionsOffset = s.Offset; h.typeDefinitionsSize = s.Size; c.typeDefinitions = s.Count;
			s = ReadSectionV38(); h.imagesOffset = s.Offset; h.imagesSize = s.Size; c.images = s.Count;
			s = ReadSectionV38(); h.assembliesOffset = s.Offset; h.assembliesSize = s.Size; c.assemblies = s.Count;
			s = ReadSectionV38(); h.fieldRefsOffset = s.Offset; h.fieldRefsSize = s.Size; c.fieldRefs = s.Count;
			s = ReadSectionV38(); h.referencedAssembliesOffset = (int)s.Offset; h.referencedAssembliesSize = s.Size;
			s = ReadSectionV38(); h.attributeDataOffset = s.Offset; h.attributeDataSize = s.Size;
			s = ReadSectionV38(); h.attributeDataRangeOffset = s.Offset; h.attributeDataRangeSize = s.Size; c.attributeDataRange = s.Count;
			s = ReadSectionV38(); h.unresolvedVirtualCallParameterTypesOffset = (int)s.Offset; h.unresolvedVirtualCallParameterTypesSize = s.Size;
			s = ReadSectionV38(); h.unresolvedVirtualCallParameterRangesOffset = (int)s.Offset; h.unresolvedVirtualCallParameterRangesSize = s.Size;
			s = ReadSectionV38(); h.windowsRuntimeTypeNamesOffset = (int)s.Offset; h.windowsRuntimeTypeNamesSize = s.Size;
			s = ReadSectionV38(); h.windowsRuntimeStringsOffset = (int)s.Offset; h.windowsRuntimeStringsSize = s.Size;
			s = ReadSectionV38(); h.exportedTypeDefinitionsOffset = (int)s.Offset; h.exportedTypeDefinitionsSize = s.Size;

			header = h;
			return c;
		}

		private void ReadTablesV38(
			HeaderCountsV38 counts,
			out Dictionary<int, Il2CppFieldDefaultValue> fieldDefaults,
			out Dictionary<int, Il2CppParameterDefaultValue> paramDefaults)
		{
			int typeDefWidth = GetIndexWidth(counts.typeDefinitions);
			int genericContainerWidth = GetIndexWidth(counts.genericContainers);
			int typeWidth = counts.interfaceOffsets > 0
				? (header.interfaceOffsetsSize / counts.interfaceOffsets) - sizeof(int)
				: sizeof(int);
			int paramWidth = Version >= 39 ? GetIndexWidth(counts.parameters) : sizeof(int);

			// Images
			Position = header.imagesOffset;
			imageDefs = new Il2CppImageDefinition[counts.images];
			for (int i = 0; i < counts.images; i++)
			{
				imageDefs[i] = new Il2CppImageDefinition
				{
					nameIndex = ReadUInt32(),
					assemblyIndex = ReadInt32(),
					typeStart = ReadVarIndex(typeDefWidth),
					typeCount = ReadUInt32(),
					exportedTypeStart = ReadVarIndex(typeDefWidth),
					exportedTypeCount = ReadUInt32(),
					entryPointIndex = ReadInt32(),
					token = ReadUInt32(),
					customAttributeStart = ReadInt32(),
					customAttributeCount = ReadUInt32(),
				};
			}

			// Assemblies
			Position = header.assembliesOffset;
			assemblyDefs = new Il2CppAssemblyDefinition[counts.assemblies];
			for (int i = 0; i < counts.assemblies; i++)
			{
				var asm = new Il2CppAssemblyDefinition
				{
					imageIndex = ReadInt32(),
					token = ReadUInt32(),
					moduleToken = ReadUInt32(),
					referencedAssemblyStart = ReadInt32(),
					referencedAssemblyCount = ReadInt32(),
					aname = new Il2CppAssemblyNameDefinition
					{
						nameIndex = ReadUInt32(),
						cultureIndex = ReadUInt32(),
						publicKeyIndex = ReadUInt32(),
						hash_alg = ReadUInt32(),
						hash_len = ReadInt32(),
						flags = ReadUInt32(),
						major = ReadInt32(),
						minor = ReadInt32(),
						build = ReadInt32(),
						revision = ReadInt32(),
						public_key_token = ReadBytes(8),
					},
				};
				assemblyDefs[i] = asm;
			}

			// TypeDefinitions
			Position = header.typeDefinitionsOffset;
			typeDefs = new Il2CppTypeDefinition[counts.typeDefinitions];
			for (int i = 0; i < counts.typeDefinitions; i++)
			{
				uint nameIdx = ReadUInt32();
				uint nsIdx = ReadUInt32();
				int byvalIdx = ReadVarIndex(typeWidth);
				int declaringIdx = ReadVarIndex(typeWidth);
				int parentIdx = ReadVarIndex(typeWidth);
				int genericContainerIdx = ReadVarIndex(genericContainerWidth);
				uint flags = ReadUInt32();
				typeDefs[i] = new Il2CppTypeDefinition
				{
					nameIndex = nameIdx,
					namespaceIndex = nsIdx,
					byvalTypeIndex = byvalIdx,
					declaringTypeIndex = declaringIdx,
					parentIndex = parentIdx,
					elementTypeIndex = parentIdx, // v35+ removed elementTypeIndex; enums use parentIndex
					genericContainerIndex = genericContainerIdx,
					flags = flags,
					fieldStart = ReadInt32(),
					methodStart = ReadInt32(),
					eventStart = ReadInt32(),
					propertyStart = ReadInt32(),
					nestedTypesStart = ReadInt32(),
					interfacesStart = ReadInt32(),
					vtableStart = ReadInt32(),
					interfaceOffsetsStart = ReadInt32(),
					method_count = ReadUInt16(),
					property_count = ReadUInt16(),
					field_count = ReadUInt16(),
					event_count = ReadUInt16(),
					nested_type_count = ReadUInt16(),
					vtable_count = ReadUInt16(),
					interfaces_count = ReadUInt16(),
					interface_offsets_count = ReadUInt16(),
					bitfield = ReadUInt32(),
					token = ReadUInt32(),
				};
			}

			// MethodDefinitions
			Position = header.methodsOffset;
			methodDefs = new Il2CppMethodDefinition[counts.methods];
			for (int i = 0; i < counts.methods; i++)
			{
				methodDefs[i] = new Il2CppMethodDefinition
				{
					nameIndex = ReadUInt32(),
					declaringType = ReadVarIndex(typeDefWidth),
					returnType = ReadVarIndex(typeWidth),
					returnParameterToken = ReadUInt32(),
					parameterStart = ReadVarIndex(paramWidth),
					genericContainerIndex = ReadVarIndex(genericContainerWidth),
					token = ReadUInt32(),
					flags = ReadUInt16(),
					iflags = ReadUInt16(),
					slot = ReadUInt16(),
					parameterCount = ReadUInt16(),
				};
			}

			// ParameterDefinitions
			Position = header.parametersOffset;
			parameterDefs = new Il2CppParameterDefinition[counts.parameters];
			for (int i = 0; i < counts.parameters; i++)
			{
				parameterDefs[i] = new Il2CppParameterDefinition
				{
					nameIndex = ReadUInt32(),
					token = ReadUInt32(),
					typeIndex = ReadVarIndex(typeWidth),
				};
			}

			// FieldDefinitions
			Position = header.fieldsOffset;
			fieldDefs = new Il2CppFieldDefinition[counts.fields];
			for (int i = 0; i < counts.fields; i++)
			{
				fieldDefs[i] = new Il2CppFieldDefinition
				{
					nameIndex = ReadUInt32(),
					typeIndex = ReadVarIndex(typeWidth),
					token = ReadUInt32(),
				};
			}

			// FieldDefaultValues
			Position = header.fieldDefaultValuesOffset;
			fieldDefaults = new Dictionary<int, Il2CppFieldDefaultValue>(counts.fieldDefaultValues);
			for (int i = 0; i < counts.fieldDefaultValues; i++)
			{
				var fdv = new Il2CppFieldDefaultValue
				{
					fieldIndex = ReadInt32(),
					typeIndex = ReadVarIndex(typeWidth),
					dataIndex = ReadInt32(),
				};
				fieldDefaults[fdv.fieldIndex] = fdv;
			}

			// ParameterDefaultValues
			Position = header.parameterDefaultValuesOffset;
			paramDefaults = new Dictionary<int, Il2CppParameterDefaultValue>(counts.parameterDefaultValues);
			for (int i = 0; i < counts.parameterDefaultValues; i++)
			{
				var pdv = new Il2CppParameterDefaultValue
				{
					parameterIndex = ReadVarIndex(paramWidth),
					typeIndex = ReadVarIndex(typeWidth),
					dataIndex = ReadInt32(),
				};
				paramDefaults[pdv.parameterIndex] = pdv;
			}

			// PropertyDefinitions
			Position = header.propertiesOffset;
			propertyDefs = new Il2CppPropertyDefinition[counts.properties];
			for (int i = 0; i < counts.properties; i++)
			{
				propertyDefs[i] = new Il2CppPropertyDefinition
				{
					nameIndex = ReadUInt32(),
					get = ReadInt32(),
					set = ReadInt32(),
					attrs = ReadUInt32(),
					token = ReadUInt32(),
				};
			}

			// Interfaces & NestedTypes
			interfaceIndices = ReadVarIndexArray(header.interfacesOffset, counts.interfaces, typeWidth);
			nestedTypeIndices = ReadVarIndexArray(header.nestedTypesOffset, counts.nestedTypes, typeDefWidth);

			// EventDefinitions
			Position = header.eventsOffset;
			eventDefs = new Il2CppEventDefinition[counts.events];
			for (int i = 0; i < counts.events; i++)
			{
				eventDefs[i] = new Il2CppEventDefinition
				{
					nameIndex = ReadUInt32(),
					typeIndex = ReadVarIndex(typeWidth),
					add = ReadInt32(),
					remove = ReadInt32(),
					raise = ReadInt32(),
					token = ReadUInt32(),
				};
			}

			// GenericContainers
			Position = header.genericContainersOffset;
			genericContainers = new Il2CppGenericContainer[counts.genericContainers];
			for (int i = 0; i < counts.genericContainers; i++)
			{
				genericContainers[i] = new Il2CppGenericContainer
				{
					ownerIndex = ReadInt32(),
					type_argc = ReadInt32(),
					is_method = ReadInt32(),
					genericParameterStart = ReadInt32(),
				};
			}

			// GenericParameters
			Position = header.genericParametersOffset;
			genericParameters = new Il2CppGenericParameter[counts.genericParameters];
			for (int i = 0; i < counts.genericParameters; i++)
			{
				genericParameters[i] = new Il2CppGenericParameter
				{
					ownerIndex = ReadVarIndex(genericContainerWidth),
					nameIndex = ReadUInt32(),
					constraintsStart = ReadInt16(),
					constraintsCount = ReadInt16(),
					num = ReadUInt16(),
					flags = ReadUInt16(),
				};
			}

			// GenericParameterConstraints & VTableMethods
			constraintIndices = ReadVarIndexArray(header.genericParameterConstraintsOffset, counts.genericParameterConstraints, typeWidth);
			vtableMethods = ReadClassArray<uint>(header.vtableMethodsOffset, counts.vtableMethods);

			// StringLiterals (v35+ stores only dataIndex)
			Position = header.stringLiteralOffset;
			stringLiterals = new Il2CppStringLiteral[counts.stringLiteral];
			for (int i = 0; i < counts.stringLiteral; i++)
			{
				stringLiterals[i] = new Il2CppStringLiteral
				{
					dataIndex = ReadInt32(),
				};
			}
			ComputeStringLiteralLengthsV35();

			// FieldRefs
			Position = header.fieldRefsOffset;
			fieldRefs = new Il2CppFieldRef[counts.fieldRefs];
			for (int i = 0; i < counts.fieldRefs; i++)
			{
				fieldRefs[i] = new Il2CppFieldRef
				{
					typeIndex = ReadVarIndex(typeWidth),
					fieldIndex = ReadInt32(),
				};
			}

			// CustomAttributeDataRanges
			Position = header.attributeDataRangeOffset;
			attributeDataRanges = new Il2CppCustomAttributeDataRange[counts.attributeDataRange];
			for (int i = 0; i < counts.attributeDataRange; i++)
			{
				attributeDataRanges[i] = new Il2CppCustomAttributeDataRange
				{
					token = ReadUInt32(),
					startOffset = ReadUInt32(),
				};
			}
		}

		private T[] ReadMetadataClassArray<T>(uint addr, int count) where T : new()
		{
			return ReadClassArray<T>(addr, count / SizeOf(typeof(T)));
		}

		public bool GetFieldDefaultValueFromIndex(int index, out Il2CppFieldDefaultValue value)
		{
			return fieldDefaultValuesDic.TryGetValue(index, out value);
		}

		public bool GetParameterDefaultValueFromIndex(int index, out Il2CppParameterDefaultValue value)
		{
			return parameterDefaultValuesDic.TryGetValue(index, out value);
		}

		public uint GetDefaultValueFromIndex(int index)
		{
			return (uint)(header.fieldAndParameterDefaultValueDataOffset + index);
		}

		public string GetStringFromIndex(uint index)
		{
			if (!stringCache.TryGetValue(index, out var result))
			{
				result = ReadStringToNull(header.stringOffset + index);
				stringCache.Add(index, result);
			}
			return result;
		}

		public int GetCustomAttributeIndex(Il2CppImageDefinition imageDef, int customAttributeIndex, uint token)
		{
			if (Version > 24)
			{
				if (attributeTypeRangesDic[imageDef].TryGetValue(token, out var index))
				{
					return index;
				}
				else
				{
					return -1;
				}
			}
			else
			{
				return customAttributeIndex;
			}
		}

		public string GetStringLiteralFromIndex(uint index)
		{
			var stringLiteral = stringLiterals[index];
			Position = (uint)(header.stringLiteralDataOffset + stringLiteral.dataIndex);
			return Encoding.UTF8.GetString(ReadBytes((int)stringLiteral.length));
		}

		private void ProcessingMetadataUsage()
		{
			metadataUsageDic = new Dictionary<Il2CppMetadataUsage, SortedDictionary<uint, uint>>();
			for (uint i = 1; i <= 6; i++)
			{
				metadataUsageDic[(Il2CppMetadataUsage)i] = new SortedDictionary<uint, uint>();
			}
			foreach (var metadataUsageList in metadataUsageLists)
			{
				for (int i = 0; i < metadataUsageList.count; i++)
				{
					var offset = metadataUsageList.start + i;
					if (offset >= metadataUsagePairs.Length)
					{
						continue;
					}
					var metadataUsagePair = metadataUsagePairs[offset];
					var usage = GetEncodedIndexType(metadataUsagePair.encodedSourceIndex);
					var decodedIndex = GetDecodedMethodIndex(metadataUsagePair.encodedSourceIndex);
					metadataUsageDic[(Il2CppMetadataUsage)usage][metadataUsagePair.destinationIndex] = decodedIndex;
				}
			}
			metadataUsagesCount = metadataUsageDic.Max(x => x.Value.Select(y => y.Key).DefaultIfEmpty().Max()) + 1;
		}

		public static uint GetEncodedIndexType(uint index)
		{
			return (index & 0xE0000000) >> 29;
		}

		public uint GetDecodedMethodIndex(uint index)
		{
			if (Version >= 27)
			{
				return (index & 0x1FFFFFFEU) >> 1;
			}
			return index & 0x1FFFFFFFU;
		}

		public int SizeOf(Type type)
		{
			var size = 0;
			foreach (var i in type.GetFields())
			{
				var attr = (VersionAttribute)Attribute.GetCustomAttribute(i, typeof(VersionAttribute));
				if (attr != null)
				{
					if (Version < attr.Min || Version > attr.Max)
						continue;
				}
				var fieldType = i.FieldType;
				if (fieldType.IsPrimitive)
				{
					size += GetPrimitiveTypeSize(fieldType.Name);
				}
				else if (fieldType.IsEnum)
				{
					var e = fieldType.GetField("value__").FieldType;
					size += GetPrimitiveTypeSize(e.Name);
				}
				else if (fieldType.IsArray)
				{
					var arrayLengthAttribute = i.GetCustomAttribute<ArrayLengthAttribute>();
					size += arrayLengthAttribute.Length;
				}
				else
				{
					size += SizeOf(fieldType);
				}
			}
			return size;

			static int GetPrimitiveTypeSize(string name)
			{
				return name switch
				{
					"Int32" or "UInt32" => 4,
					"Int16" or "UInt16" => 2,
					_ => 0,
				};
			}
		}
	}
}
