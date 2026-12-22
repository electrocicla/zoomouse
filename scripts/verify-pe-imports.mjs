import fs from "node:fs";
import path from "node:path";

const ALLOWED_SYSTEM_DLLS = new Set([
  "advapi32.dll",
  "bcrypt.dll",
  "bcryptprimitives.dll",
  "combase.dll",
  "comctl32.dll",
  "crypt32.dll",
  "dwmapi.dll",
  "gdi32.dll",
  "imm32.dll",
  "iphlpapi.dll",
  "kernel32.dll",
  "msvcrt.dll",
  "ntdll.dll",
  "ole32.dll",
  "oleaut32.dll",
  "rpcrt4.dll",
  "secur32.dll",
  "shell32.dll",
  "shlwapi.dll",
  "ucrtbase.dll",
  "user32.dll",
  "userenv.dll",
  "version.dll",
  "ws2_32.dll",
]);

function isWindowsSystemDll(dllName) {
  const lower = dllName.toLowerCase();
  if (ALLOWED_SYSTEM_DLLS.has(lower)) {
    return true;
  }
  return (
    lower.startsWith("api-ms-win-") ||
    lower.startsWith("ext-ms-win-")
  );
}

function rvaToOffset(rva, sections) {
  for (const sec of sections) {
    const size = Math.max(sec.virtualSize, sec.rawSize);
    if (rva >= sec.virtualAddress && rva < sec.virtualAddress + size) {
      return rva - sec.virtualAddress + sec.rawPointer;
    }
  }
  return -1;
}

function readCString(buf, offset) {
  if (offset < 0 || offset >= buf.length) {
    return "";
  }
  let end = offset;
  while (end < buf.length && buf[end] !== 0) {
    end += 1;
  }
  return buf.subarray(offset, end).toString("ascii");
}

export function readPeImportedDlls(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 0x100 || buf.readUInt16LE(0) !== 0x5a4d) {
    throw new Error(`Not a valid PE binary: ${filePath}`);
  }
  const peOffset = buf.readUInt32LE(0x3c);
  if (buf.readUInt32LE(peOffset) !== 0x00004550) {
    throw new Error(`Missing PE signature in ${filePath}`);
  }

  const numberOfSections = buf.readUInt16LE(peOffset + 6);
  const sizeOfOptionalHeader = buf.readUInt16LE(peOffset + 20);
  const optionalHeaderOffset = peOffset + 24;
  const magic = buf.readUInt16LE(optionalHeaderOffset);
  if (magic !== 0x20b && magic !== 0x10b) {
    throw new Error(`Unsupported PE optional header magic 0x${magic.toString(16)}`);
  }

  const dataDirectoryOffset =
    optionalHeaderOffset + (magic === 0x20b ? 112 : 96);
  const importTableRva = buf.readUInt32LE(dataDirectoryOffset + 8);
  const importTableSize = buf.readUInt32LE(dataDirectoryOffset + 12);

  const sectionTableOffset = optionalHeaderOffset + sizeOfOptionalHeader;
  const sections = [];
  for (let i = 0; i < numberOfSections; i += 1) {
    const off = sectionTableOffset + i * 40;
    sections.push({
      virtualSize: buf.readUInt32LE(off + 8),
      virtualAddress: buf.readUInt32LE(off + 12),
      rawSize: buf.readUInt32LE(off + 16),
      rawPointer: buf.readUInt32LE(off + 20),
    });
  }

  if (importTableRva === 0 || importTableSize === 0) {
    return [];
  }

  const importOffset = rvaToOffset(importTableRva, sections);
  if (importOffset < 0) {
    throw new Error(`Could not resolve import directory RVA 0x${importTableRva.toString(16)}`);
  }

  const dlls = [];
  for (let cursor = importOffset; cursor + 20 <= buf.length; cursor += 20) {
    const originalFirstThunk = buf.readUInt32LE(cursor);
    const timeDateStamp = buf.readUInt32LE(cursor + 4);
    const forwarderChain = buf.readUInt32LE(cursor + 8);
    const nameRva = buf.readUInt32LE(cursor + 12);
    const firstThunk = buf.readUInt32LE(cursor + 16);
    if (
      originalFirstThunk === 0 &&
      timeDateStamp === 0 &&
      forwarderChain === 0 &&
      nameRva === 0 &&
      firstThunk === 0
    ) {
      break;
    }
    const nameOffset = rvaToOffset(nameRva, sections);
    const name = readCString(buf, nameOffset);
    if (name.length > 0) {
      dlls.push(name);
    }
  }
  return dlls;
}

const args = process.argv.slice(2);
if (args.length > 0) {
  const forbidNonSystem = args.includes("--forbid-non-system");
  const targetArg = args.find((arg) => !arg.startsWith("--"));
  if (!targetArg) {
    console.error("Usage: node scripts/verify-pe-imports.mjs [--forbid-non-system] <exe-path>");
    process.exit(2);
  }
  const resolvedPath = path.resolve(targetArg);
  const dlls = readPeImportedDlls(resolvedPath);
  const nonSystem = dlls.filter((dll) => !isWindowsSystemDll(dll));
  console.log(
    JSON.stringify(
      {
        file: resolvedPath,
        imports: dlls,
        nonSystemImports: nonSystem,
      },
      null,
      2,
    ),
  );
  if (forbidNonSystem && nonSystem.length > 0) {
    console.error(
      `Standalone EXE '${resolvedPath}' has forbidden non-system DLL imports: ${nonSystem.join(", ")}`,
    );
    process.exit(1);
  }
}
