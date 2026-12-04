"""Verify and unpack the official offline release for Pages, without changing files."""
import hashlib
import json
import sys
from pathlib import Path, PurePosixPath
from zipfile import ZipFile


def prepare(assets, destination):
    archive = assets / "neural-network-sandbox-offline.zip"
    checksums = dict(line.split(maxsplit=1)[::-1] for line in
                     (assets / "SHA256SUMS.txt").read_text().splitlines() if line.strip())
    expected = checksums[archive.name]
    if hashlib.sha256(archive.read_bytes()).hexdigest() != expected:
        raise ValueError("Release ZIP checksum mismatch")
    if destination.exists():
        raise ValueError("Output directory must not already exist")

    with ZipFile(archive) as bundle:
        files = {}
        for entry in bundle.infolist():
            path = PurePosixPath(entry.filename)
            if (path.is_absolute() or ".." in path.parts or "\\" in entry.filename
                    or path.parts[0] != "neural-network-sandbox"):
                raise ValueError("Unexpected archive path")
            if entry.is_dir():
                continue
            name = path.relative_to("neural-network-sandbox").as_posix()
            if name in files:
                raise ValueError("Duplicate archive entry")
            files[name] = bundle.read(entry)
        manifest = json.loads(files["SHA256SUMS.json"])
        if set(files) != set(manifest) | {"SHA256SUMS.json"}:
            raise ValueError("Release manifest does not match archive contents")
        for name, digest in manifest.items():
            if hashlib.sha256(files[name]).hexdigest() != digest:
                raise ValueError(f"File checksum mismatch: {name}")
        if b"file:///" in files["index.html"]:
            raise ValueError("Release HTML references local files")
        for name, data in files.items():
            target = destination / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
    print(f"Verified and prepared {len(files)} unchanged release files")


if __name__ == "__main__":
    prepare(Path(sys.argv[1]), Path(sys.argv[2]))
