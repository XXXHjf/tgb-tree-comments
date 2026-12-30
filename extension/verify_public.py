"""Verify that the committed public package can be rebuilt byte-for-byte."""
from __future__ import annotations

import hashlib
import json
import tempfile
from pathlib import Path
from zipfile import ZipFile

from build_public import PACKAGE_NAME, PUBLIC_FILES, build


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def fail(message: str) -> None:
    raise SystemExit(f"public package verification failed: {message}")


def main() -> None:
    extension = Path(__file__).resolve().parent
    repo = extension.parent
    package = repo / "packages" / PACKAGE_NAME
    archive = package.with_suffix(".zip")
    if not package.is_dir() or not archive.is_file():
        fail("build output is missing")

    manifest = json.loads((extension / "manifest.json").read_text(encoding="utf-8"))
    package_manifest = json.loads((package / "manifest.json").read_text(encoding="utf-8"))
    receipt = json.loads((package / "checksums.json").read_text(encoding="utf-8"))
    version = manifest.get("version")
    if package_manifest.get("version") != version or receipt.get("version") != version:
        fail("manifest and package versions differ")

    expected_names = {name if name != "USAGE.md" else "README.md" for name in PUBLIC_FILES}
    actual_names = {path.name for path in package.iterdir() if path.is_file() and path.name != "checksums.json"}
    if actual_names != expected_names:
        fail(f"package directory contains unexpected files: {sorted(actual_names ^ expected_names)}")
    if set(receipt.get("files", {})) != expected_names:
        fail("checksums.json does not cover exactly the public files")

    expected_data: dict[str, bytes] = {}
    for source_name in PUBLIC_FILES:
        target_name = "README.md" if source_name == "USAGE.md" else source_name
        expected_data[target_name] = (extension / source_name).read_bytes().replace(b"\r\n", b"\n")
        if (package / target_name).read_bytes() != expected_data[target_name]:
            fail(f"package file differs from extension/{source_name}")
        if receipt["files"].get(target_name) != sha256(expected_data[target_name]):
            fail(f"checksum mismatch for {target_name}")

    with ZipFile(archive) as zipped:
        expected_archive_names = [
            f"{PACKAGE_NAME}/{name if name != 'USAGE.md' else 'README.md'}"
            for name in PUBLIC_FILES
        ]
        if zipped.namelist() != expected_archive_names:
            fail("ZIP entries differ from the public allow-list")
        for name, data in expected_data.items():
            if zipped.read(f"{PACKAGE_NAME}/{name}") != data:
                fail(f"ZIP entry differs for {name}")

    with tempfile.TemporaryDirectory(prefix="tgb-enhanced-reader-") as temporary:
        rebuilt = build(extension, Path(temporary) / PACKAGE_NAME)
        if archive.read_bytes() != rebuilt.read_bytes():
            fail("ZIP is not reproducible")
        for name in expected_names | {"checksums.json"}:
            if (package / name).read_bytes() != (Path(temporary) / PACKAGE_NAME / name).read_bytes():
                fail(f"rebuilt package differs for {name}")

    print(f"public package verified: {version}, {archive.name}, {sha256(archive.read_bytes())}")


if __name__ == "__main__":
    main()
