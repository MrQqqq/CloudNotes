"""Offline cross-build. Xcode builds use build.command and the system SDK instead."""
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
from verify import verify

ROOT = Path(__file__).resolve().parents[1]
TOOLS = Path(os.getenv("CN_APPLE_TOOLS", ROOT.parents[1]/"toolchain"/"apple"))
LLVM = TOOLS / "LLVM" / "bin"
RC = next(TOOLS.glob("apple-codesign-*/rcodesign.exe"))
GENERATED = ROOT / "Generated"
OUTPUT = ROOT / "Build"

# Link only imports used by this application. All implementations are provided
# by the destination OS. Unknown symbols are fatal, with no fallback lookup.
LIBS = {
    "System": ("dyld_stub_binder ___stack_chk_fail ___stack_chk_guard __Block_object_assign "
               "__Block_object_dispose __NSConcreteStackBlock __NSConcreteGlobalBlock _memcpy _memset", ""),
    "objc": ("__objc_empty_cache _objc_alloc _objc_alloc_init _objc_autoreleasePoolPop _objc_autoreleasePoolPush "
             "_objc_autoreleaseReturnValue _objc_msgSend _objc_msgSendSuper2 _objc_msgSend_stret _objc_release "
             "_objc_retain _objc_retainAutoreleasedReturnValue _objc_setProperty_nonatomic_copy _objc_storeStrong "
             "_objc_unsafeClaimAutoreleasedReturnValue _objc_retainBlock _objc_retainAutoreleaseReturnValue", "NSObject"),
    "CoreFoundation": ("___CFConstantStringClassReference", ""),
    "Foundation": ("_NSFilePosixPermissions _NSSelectorFromString _NSStringFromClass",
                   "NSArray NSBundle NSData NSDictionary NSFileManager NSHTTPURLResponse NSJSONSerialization "
                   "NSMutableData NSMutableURLRequest NSNumber NSOperationQueue NSString NSURL NSURLComponents "
                   "NSURLRequest NSURLSession NSURLSessionConfiguration NSUserDefaults NSUUID"),
    "WebKit": ("", "WKContentWorld WKUserScript WKWebView WKWebViewConfiguration"),
    "AppKit": ("", "NSAlert NSApplication NSMenu NSMenuItem NSOpenPanel NSSavePanel NSWindow NSWorkspace"),
    "UIKit": ("_UIApplicationMain", "UIAlertAction UIAlertController UIApplication UIColor UIDevice "
              "UIDocumentPickerViewController UIResponder UIViewController UIWindow"),
}

def stubs(folder, mac):
    target = "macos" if mac else "ios-simulator"
    targets = f"[ arm64-{target}, x86_64-{target} ]"
    for lib, (symbols, classes) in LIBS.items():
        if lib == ("UIKit" if mac else "AppKit"):
            continue
        install = {"objc": "/usr/lib/libobjc.A.dylib", "System": "/usr/lib/libSystem.B.dylib"}.get(
            lib, f"/System/Library/Frameworks/{lib}.framework/{lib}")
        lines = ["--- !tapi-tbd", "tbd-version: 4", f"targets: {targets}", f"install-name: '{install}'",
                 "exports:", f"  - targets: {targets}"]
        for key, values in [("symbols", symbols), ("objc-classes", classes)]:
            if values:
                lines.append("    " + key + ": [ " + ", ".join(values.split()) + " ]")
        file = folder/(lib+".tbd")
        file.write_text("\n".join(lines + ["...", ""]), encoding="ascii", newline="\n")
        yield file

def run(*cmd):
    subprocess.run(cmd, check=True)

def universal(output, slices):
    # FAT_MAGIC + two fat_arch entries. Align both slices to 16 KiB.
    blob = bytearray(struct.pack(">II", 0xcafebabe, len(slices)) + bytes(20*len(slices)))
    for n, part in enumerate(slices):
        b = part.read_bytes()
        magic, cpu, subtype, kind = struct.unpack_from("<IIII", b)
        assert magic == 0xfeedfacf and kind == 2
        blob.extend(bytes(-len(blob) % 16384))
        struct.pack_into(">IIIII", blob, 8+n*20, cpu, subtype, len(blob), len(b), 14)
        blob.extend(b)
    output.write_bytes(blob)

def build(name, folder):
    mac = name == "Mac"
    platform, minimum = ("macos", "13.0") if mac else ("ios-simulator", "16.0")
    folder.mkdir()
    libs = list(stubs(folder, mac))
    slices = []
    for arch in ("x86_64", "arm64"):
        target = f"{arch}-apple-" + ("macos13.0" if mac else "ios16.0-simulator")
        objects = []
        for source in ["Browser", "Transport", name]:
            obj = folder/(arch+source+".o")
            run(LLVM/"clang.exe", "-target", target, "-O2", "-Wall", "-Werror", "-fobjc-arc", "-fblocks",
                "-DCN_CROSS=1", f"-DCN_MAC={int(mac)}", "-c", ROOT/"Sources"/(source+".m"), "-o", obj)
            objects.append(obj)
        thin = folder/arch
        run(LLVM/"ld64.lld.exe", "-arch", arch, "-platform_version", platform, minimum, minimum,
            "-no_adhoc_codesign", "-dead_strip", "-o", thin, *objects, *libs)
        slices.append(thin)
    app = folder/"CloudNotes.app"
    contents = app/"Contents" if mac else app
    resources = contents/"Resources" if mac else app
    executable = (contents/"MacOS" if mac else app)/"CloudNotes"
    executable.parent.mkdir(parents=True)
    universal(executable, slices)
    shutil.copyfile(ROOT/"Resources"/(name+"-Info.plist"), contents/"Info.plist")
    shutil.copytree(GENERATED/"Web", resources/"Web")
    for image in (GENERATED/"Icons").glob("*.icns" if mac else "*.png"):
        shutil.copy2(image, resources)
    run(RC, "sign", app)
    # Verify ad-hoc CodeDirectory hashes separately (there is no CMS certificate).
    verify(app, mac)
    return app

def publish(source, final, mac):
    # Windows can deny renaming a signed .app directory while its contents
    # remain copyable. Only replace previously verified build outputs.
    if final.resolve() != final or final.parent.parent != OUTPUT:
        raise ValueError("Unexpected build path")
    stale = []
    if final.exists():
        if any(f.is_symlink() or f.resolve() != f for f in final.rglob("*")):
            raise ValueError("Unexpected link in app bundle")
        # Check the old bundle's integrity even when replacing a build
        # that predates the NSObject layout fix. New bundles must pass both.
        verify(final, mac, replacing=True)
        stale = [f for f in final.rglob("*") if f.is_file() and not (source/f.relative_to(final)).exists()]
    shutil.copytree(source, final, dirs_exist_ok=True)
    for file in stale:
        file.unlink()
    verify(final, mac)

if __name__ == "__main__":
    OUTPUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=OUTPUT) as work:
        for name in ["Mac", "iOS"]:
            source = build(name, Path(work)/name)
            final = OUTPUT/name/"CloudNotes.app"
            publish(source, final, name == "Mac")
            print(final)
