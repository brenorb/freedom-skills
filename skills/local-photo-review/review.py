"""Interactive local review. Never capture or forward this terminal."""
import json
import os
from pathlib import Path

FORMATS = {".jpg", ".jpeg", ".png"}


def review(reference, folder, limit, engine, display=print):
    if (not 0 < limit <= 1 or not folder.is_dir() or folder.is_symlink()
            or not reference.is_file() or reference.is_symlink()
            or reference.suffix.lower() not in FORMATS
            or reference.resolve().is_relative_to(folder.resolve())):
        raise ValueError("Invalid scope or distance limit")

    def faces(path):
        return engine.face_encodings(engine.load_image_file(str(path)))

    known = faces(reference)
    if len(known) != 1:
        raise ValueError("Expected one reference face")
    counts = dict(candidates=0, other=0, no_face=0, skipped=0)

    def skipped(_error):
        counts["skipped"] += 1

    for root, dirs, files in os.walk(folder, onerror=skipped, followlinks=False):
        for name in dirs[:]:
            child = Path(root) / name
            if child.is_symlink() or child.is_mount():
                dirs.remove(name)
                counts["skipped"] += 1
        for name in sorted(files):
            path = Path(root) / name
            if (path.is_symlink() or not path.is_file()
                    or path.suffix.lower() not in FORMATS):
                counts["skipped"] += 1
                continue
            try:
                encodings = faces(path)
                if not encodings:
                    counts["no_face"] += 1
                elif any(d <= limit for d in engine.face_distance(encodings, known[0])):
                    counts["candidates"] += 1
                    display("Possible match, review locally " + json.dumps(str(path.relative_to(folder))))
                else:
                    counts["other"] += 1
            except (OSError, RuntimeError, ValueError):
                counts["skipped"] += 1
    return counts


if __name__ == "__main__":
    import sys
    if not sys.stdin.isatty() or not sys.stdout.isatty():
        sys.exit("Use a private interactive terminal.")
    import face_recognition
    try:
        source = Path(input("One reference file: ").strip()).expanduser()
        folder = input("One authorized folder: ").strip()
        if not folder:
            sys.exit("Select a folder explicitly.")
        threshold = float(input("Calibrated distance limit (0 to 1): "))
        print(review(source, Path(folder).expanduser(), threshold, face_recognition))
    except Exception:
        sys.exit("Review stopped. Check the selection, distance and single reference face.")
