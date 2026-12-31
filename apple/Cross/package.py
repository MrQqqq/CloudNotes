"""Make portable ZIPs with Unix modes and check their contents after extraction."""
from pathlib import Path
import tempfile
import hashlib
import zipfile
import json
import os
import re
from verify import verify

ROOT = Path(__file__).resolve().parents[2]
APPLE = ROOT/"apple"
OUTPUT = Path(os.getenv("XY_OUTPUT", ROOT.parent/"output")).resolve()
VERSION = json.loads((ROOT/"package.json").read_text("utf-8"))["version"]
PREFIX = "CloudNotes-V"+".".join(VERSION.split(".")[:2])+"-"
README = APPLE/"README.md"

def add(z, src, name):
    if src.is_symlink() or not src.is_file() or not src.resolve().is_relative_to(ROOT):
        raise ValueError(src)
    name = Path(name).as_posix()
    if name.startswith("/") or ".." in name.split("/") or name in z.namelist():
        raise ValueError(name)
    entry = zipfile.ZipInfo.from_file(src, name)
    entry.create_system = 3
    entry.external_attr = (0o100755 if src.name == "CloudNotes" or name.endswith(".command") else 0o100644) << 16
    data = src.read_bytes()
    if name.endswith(".command"):
        data = data.replace(b"\r\n", b"\n")
    z.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=7)

def files(base, patterns):
    for pattern in patterns:
        yield from sorted(base.glob(pattern))

def source_files():
    yield from files(ROOT, [
        "package.json", "package-lock.json", "tsconfig.json", "vite.config.ts", "index.html", "service-worker.js",
        "src/*.ts", "src/*.tsx", "src/*.css", "shared/*.mjs", "public/*.svg", "public/*.png",
        "public/*.webmanifest", "public/fonts/*", "server/*.mjs", "scripts/apple.mjs", "scripts/pdfFonts.mjs", "scripts/shell.mjs", "scripts/icons.mjs",
        "tests/fixture.mjs", "tests/apple.test.mjs", "tests/calendar.test.mjs",
    ])
    yield from files(APPLE, [
        ".gitignore", ".gitattributes", "README.md", "build.command", "install-simulator.command",
        "CloudNotes.xcodeproj/project.pbxproj", "CloudNotes.xcodeproj/xcshareddata/xcschemes/*.xcscheme",
        "Sources/*.m", "Sources/*.h", "Resources/*-Info.plist", "Generated/Icons/*.icns", "Generated/Icons/*.png",
        "Generated/Web/*.png", "Generated/Web/*.svg", "Generated/Web/index.html",
        "Generated/Web/assets/*", "Generated/Web/fonts/*", "Cross/Apple64.h", "Cross/*.py",
    ])

def pack(path, name):
    mac = name == "Mac"
    with zipfile.ZipFile(path, "w") as z:
        if name == "source":
            for file in source_files():
                add(z, file, Path("CloudNotes")/file.relative_to(ROOT))
            add(z, README, "CloudNotes/README.md")
        else:
            app = APPLE/"Build"/name/"CloudNotes.app"
            verify(app, mac)
            for f in sorted(app.rglob("*")):
                if f.is_file():
                    add(z, f, f.relative_to(app.parent))
            add(z, README, "使用与构建说明.md")
            if not mac:
                add(z, APPLE/"install-simulator.command", "install-simulator.command")
    with zipfile.ZipFile(path) as z, tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        assert z.testzip() is None
        for entry in z.infolist():
            key = entry.filename
            assert "\\" not in key and not re.search(
                r"(^|/)(?:node_modules|\.env|\.verify|signing|toolchain|data)(?:/|$)|\.(?:jks|p12|sqlite|key|pem|dpapi|log)$", key, re.I)
            if key.endswith((".command", "/CloudNotes")):
                assert (entry.external_attr >> 16) & 0o111 == 0o111
        z.extractall(tmp)
        if name == "source":
            base = Path(tmp)/"CloudNotes"/"apple"
            assert (base/"CloudNotes.xcodeproj/project.pbxproj").exists() and (base/"build.command").exists()
            web = base/"Generated/Web"
        else:
            base = Path(tmp)/"CloudNotes.app"
            verify(base, mac)
            web = (base/"Contents/Resources" if mac else base)/"Web"
        index = (web/"index.html").read_text("utf-8")
        refs = re.findall(r'(?:src|href)="/([^"]+)"', index)
        assert any(f.endswith(".js") for f in refs) and any(f.endswith(".css") for f in refs)
        assert all((web/f).is_file() for f in refs)
        for file in (APPLE/"Generated/Web").rglob("*"):
            if file.is_file():
                assert (web/file.relative_to(APPLE/"Generated/Web")).read_bytes() == file.read_bytes()
        print(path.name, len(z.namelist()), "files", path.stat().st_size, "bytes OK")

if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Packaging requires Python without -O")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=OUTPUT) as work:
        dest = Path(work)
        checks = []
        for key, label in (("Mac","macOS"), ("iOS","iOS-Simulator"), ("source","Apple-源码")):
            archive = dest/(PREFIX+label+".zip")
            pack(archive, key)
            checks.append(hashlib.sha256(archive.read_bytes()).hexdigest()+"  "+archive.name)
        (dest/(PREFIX+"Apple-SHA256.txt")).write_text("\n".join(checks)+"\n", encoding="utf-8", newline="\n")
        for item in dest.iterdir():
            item.replace(OUTPUT/item.name)
