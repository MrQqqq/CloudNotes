"""Check both 64-bit slices, ad-hoc page hashes and the sealed resources.
This is an integrity check, not Gatekeeper assessment or notarization.
"""
from pathlib import Path
import struct
import plistlib
import hashlib

def digest(data):
    return hashlib.sha256(data).digest()

def check_signature(part, start, total, info, resources, identifier):
    sig = part[start:start+total]
    magic, length, count = struct.unpack_from(">3I", sig)
    assert magic == 0xfade0cc0 and length <= total
    slots = dict(struct.unpack_from(">2I", sig, 12+8*k) for k in range(count))
    pos = slots[0]
    magic, size, version, flags, hashes, ident, special, pages, end, width, kind, _, power = (
        struct.unpack_from(">9I4B", sig, pos))
    assert magic == 0xfade0c02 and flags & 2 and width == 32 and kind == 2
    assert sig[pos+ident:].split(b'\0')[0].decode() == identifier
    assert end == start and special >= 3 and size >= hashes + width*pages
    def match(index, data):
        p = pos + hashes + width*index
        assert sig[p:p+width] == digest(data), f"Digest mismatch in slot {index}"
    match(-1, info)
    requirements = slots[2]
    n = struct.unpack_from(">I", sig, requirements+4)[0]
    match(-2, sig[requirements:requirements+n])
    match(-3, resources)
    block = 1 << power
    assert pages == (end + block - 1)//block
    for i in range(pages):
        match(i, part[i*block:min(end, (i+1)*block)])

def ivar_offsets(part, segment, cpu):
    # LC_SEGMENT_64 followed by section_64 records. Clang stores ivar
    # offsets as 32-bit integers on arm64 and 64-bit integers on x86_64.
    count, = struct.unpack_from("<I", part, segment + 64)
    for i in range(count):
        section = segment + 72 + i * 80
        if part[section:section+16].rstrip(b"\0") == b"__objc_ivar":
            size, start = struct.unpack_from("<QI", part, section + 40)
            fmt = "<I" if cpu == 0x100000c else "<Q"
            for offset, in struct.iter_unpack(fmt, part[start:start+size]):
                yield offset

def verify(app, mac, *, replacing=False):
    if not __debug__:
        raise RuntimeError("Verification requires Python without -O")
    root = app/"Contents" if mac else app
    exe = (root/"MacOS" if mac else root)/"CloudNotes"
    binary = exe.read_bytes()
    info = (root/"Info.plist").read_bytes()
    resources = (root/"_CodeSignature/CodeResources").read_bytes()
    sealed = plistlib.loads(resources)["files2"]
    details = plistlib.loads(info)
    assert details["CFBundleSupportedPlatforms"] == (["MacOSX"] if mac else ["iPhoneSimulator"])
    assert details["CFBundleExecutable"] == exe.name
    actual = {p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()
              and p not in [exe, root/"Info.plist", root/"_CodeSignature/CodeResources"]}
    assert actual == set(sealed)
    for file, hashes in sealed.items():
        assert digest((root/file).read_bytes()) == hashes["hash2"], file
    assert struct.unpack_from(">II", binary) == (0xcafebabe, 2)
    archs = set()
    for i in range(2):
        cpu, sub, offset, size, align = struct.unpack_from(">5I", binary, 8+i*20)
        assert offset % (1<<align) == 0 and len(binary) >= offset+size
        part = binary[offset:offset+size]
        magic, arch, subtype, kind, ncmds = struct.unpack_from("<5I", part)
        assert (magic, arch, subtype, kind) == (0xfeedfacf, cpu, sub, 2)
        archs.add(cpu)
        commands = set()
        offsets = []
        pos = 32
        for _ in range(ncmds):
            cmd, n = struct.unpack_from("<II", part, pos)
            if cmd == 0x19:
                offsets.extend(ivar_offsets(part, pos, cpu))
            if cmd == 0x1d:
                start, total = struct.unpack_from("<II", part, pos+8)
                check_signature(part, start, total, info, resources, details["CFBundleIdentifier"])
            if cmd == 0x32:
                assert struct.unpack_from("<II", part, pos+8) == ((1, 13<<16) if mac else (7, 16<<16))
            if cmd == 12:
                assert part[pos+24:pos+n].startswith((b"/System/Library/Frameworks/", b"/usr/lib/"))
            commands.add(cmd)
            pos += n
        assert {0x1d, 0x32, 0x80000028} <= commands
        if not replacing:
            assert offsets, "Missing Objective-C ivar offsets"
            assert min(offsets) >= 8, f"Objective-C ivar overlaps NSObject.isa on CPU {cpu:#x}"
    assert archs == {0x1000007, 0x100000c}
    print(details["CFBundleSupportedPlatforms"][0], "arm64 + x86_64, ad-hoc hashes and", len(sealed), "resources OK")

if __name__ == "__main__":
    for name in ["Mac", "iOS"]:
        verify(Path(__file__).resolve().parents[1]/"Build"/name/"CloudNotes.app", name=="Mac")
