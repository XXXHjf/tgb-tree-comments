"""Package only the public extension sources and the offline usage guide."""
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

source = Path(__file__).resolve().parent
destination = source.parent / "packages" / "tgb-enhanced-reader"
destination.mkdir(parents=True, exist_ok=True)
version = json.loads((source / "manifest.json").read_text(encoding="utf-8"))["version"]
files = ["manifest.json", "core.js", "parser.js", "content.js", "reader.css", "USAGE.md"]
checksums = {}
with ZipFile(destination.with_suffix(".zip"), "w") as archive:
    for name in files:
        data = (source / name).read_bytes().replace(b"\r\n", b"\n")
        target = "README.md" if name == "USAGE.md" else name
        (destination / target).write_bytes(data)
        entry = ZipInfo(f"{destination.name}/{target}")
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, data, compress_type=ZIP_DEFLATED)
        checksums[target] = hashlib.sha256(data).hexdigest()

receipt = json.dumps({"version": version, "files": checksums}, indent=2)
(destination / "checksums.json").write_bytes((receipt + "\n").encode("utf-8"))
