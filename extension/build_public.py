"""Build the public extension package with deterministic, allow-listed output."""
from __future__ import annotations

import hashlib
import json
import shutil
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

PUBLIC_FILES = ("manifest.json", "core.js", "parser.js", "content.js", "reader.css", "USAGE.md")
PACKAGE_NAME = "tgb-enhanced-reader"


def build(source: Path | None = None, destination: Path | None = None) -> Path:
    source = (source or Path(__file__).resolve().parent).resolve()
    destination = destination or source.parent / "packages" / PACKAGE_NAME
    destination = destination.resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists():
        shutil.rmtree(destination)
    destination.mkdir()

    version = json.loads((source / "manifest.json").read_text(encoding="utf-8"))["version"]
    checksums: dict[str, str] = {}
    archive_path = destination.with_suffix(".zip")
    with ZipFile(archive_path, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
        for name in PUBLIC_FILES:
            data = (source / name).read_bytes().replace(b"\r\n", b"\n")
            target = "README.md" if name == "USAGE.md" else name
            (destination / target).write_bytes(data)
            entry = ZipInfo(f"{PACKAGE_NAME}/{target}")
            entry.create_system = 3
            entry.date_time = (1980, 1, 1, 0, 0, 0)
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data, compress_type=ZIP_DEFLATED, compresslevel=9)
            checksums[target] = hashlib.sha256(data).hexdigest()

    receipt = json.dumps({"version": version, "files": checksums}, indent=2) + "\n"
    (destination / "checksums.json").write_text(receipt, encoding="utf-8", newline="\n")
    return archive_path


if __name__ == "__main__":
    build()
