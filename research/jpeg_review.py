"""Local, interactive, JPEG-only metadata pilot. Never print parser output."""

import io
import json
import os
import subprocess
import sys
import warnings
from getpass import getpass
from pathlib import Path
from uuid import uuid4

from PIL import Image, ImageOps


def inspect(data):
    result = subprocess.run(
        ["exiftool", "-config", "", "-j", "-G0", "-a", "-s", "-"],
        input=data, capture_output=True, check=True, timeout=20,
    )
    if result.stderr:
        raise ValueError("parser diagnostic")
    tags, = json.loads(result.stdout)
    if tags.get("File:FileType") != "JPEG":
        raise ValueError("unsupported")
    categories = set()
    for key in tags:
        group, _, field = key.partition(":")
        if field in ("Warning", "Error"):
            raise ValueError("parser diagnostic")
        if group in {"EXIF", "XMP", "IPTC", "Photoshop", "MakerNotes", "ICC_Profile"}:
            categories.add(group)
        if "GPS" in field or "Location" in field:
            categories.add("location")
        if any(x in field for x in ("Author", "Creator", "Artist", "Copyright")):
            categories.add("attribution")
        if any(x in field for x in ("Serial", "Model", "Make", "Lens")):
            categories.add("equipment")
        if "Date" in field and group != "File":
            categories.add("dates")
        if field == "Comment":
            categories.add("comment")
    return categories


def pixels(data):
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        with Image.open(io.BytesIO(data), formats=["JPEG"]) as source:
            if source.mode not in {"RGB", "L"} or source.width * source.height > 40_000_000:
                raise ValueError("unsupported")
            return ImageOps.exif_transpose(source).convert("RGB")


def verified(data, size):
    if inspect(data):
        return False
    with Image.open(io.BytesIO(data), formats=["JPEG"]) as photo:
        photo.load()
        # A fresh Pillow JPEG should carry only its format's JFIF header.
        return (photo.size == size and not photo.getexif()
                and [name for name, _ in photo.applist] == ["APP0"]
                and data.endswith(b"\xff\xd9"))


def review(source, approve):
    data = source.read_bytes()
    image = pixels(data)
    print("Categories:", ", ".join(sorted(inspect(data))) or "none detected")
    directory = approve()
    if directory is None:
        return False
    # Rebuild from display pixels. Never carry source info, thumbnail or sidecars.
    clean = Image.frombytes("RGB", image.size, image.tobytes())
    output = io.BytesIO()
    clean.save(output, "JPEG", quality=95)
    blob = output.getvalue()
    if not verified(blob, image.size):
        return False
    destination = directory / f"review-{uuid4().hex}.jpg"
    with open(destination, "xb", opener=opener_private) as stream:
        stream.write(blob)
    actual = destination.read_bytes()
    return actual == blob and verified(actual, image.size)


def opener_private(path, flags):
    return os.open(path, flags, 0o600)


def approve():
    if input("Create a separate review copy? Type yes: ") == "yes":
        path = getpass("Existing local output directory (hidden): ")
        if path:
            return Path(path)
    return None


def main():
    ok = False
    if sys.stdin.isatty() and sys.stderr.isatty():
        try:
            ok = review(Path(getpass("Local JPEG (hidden): ")), approve)
        except Exception:
            # Parser diagnostics and exceptions can contain paths and metadata.
            pass
    print("Metadata verified" if ok else "Not verified")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
